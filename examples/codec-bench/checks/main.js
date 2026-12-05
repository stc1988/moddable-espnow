import {
  decode as cborDecode,
  encode as cborEncode,
  encodeNumbers,
} from "cbor";
import { createArrayCodec, createCodec } from "cdr";
import * as imuV1 from "imu-sync/cbor-v1";
import * as imuV2 from "imu-sync/cbor-v2";
import { encode as pack, decode as unpack } from "messagepack";
import Timer from "timer";

let assertions = 0;
function assert(value, message) {
  assertions++;
  if (!value) throw new Error(message);
}
function same(a, b) {
  if (Object.is(a, b)) return true;
  if (a instanceof ArrayBuffer && b instanceof ArrayBuffer)
    return hex(a) === hex(b);
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = Object.keys(a),
      other = Object.keys(b);
    return (
      keys.length === other.length &&
      keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
    );
  }
  return false;
}
function hex(buffer) {
  return new Uint8Array(buffer).toHex();
}
function throws(fn) {
  let caught = false;
  try {
    fn();
  } catch {
    caught = true;
  }
  assert(caught, "Expected rejection");
}
function roundtrip(encode, decode, value) {
  assert(same(value, decode(encode(value))), "Roundtrip failed");
}
function truncated(encode, decode, value) {
  const data = encode(value);
  for (let i = 0; i < data.byteLength; i++)
    throws(() => decode(data.slice(0, i)));
}
Timer.set(() => {
  for (const [value, wire] of [
    [1.5, "fa3fc00000"],
    [-0, "fa80000000"],
    [0.1, "fb3fb999999999999a"],
    [65535, "19ffff"],
    [-32768, "397fff"],
    [Infinity, "fb7ff0000000000000"],
  ]) {
    assert(hex(cborEncode(value)) === wire, "CBOR numeric wire mismatch");
    roundtrip(cborEncode, cborDecode, value);
  }
  const imuFields = [0, 0, -1, 1024, 0, 65535];
  const v1 = imuV1.encode(imuFields),
    v2 = imuV2.encode(imuFields);
  assert(hex(v1) === "8863696d75010000201904000019ffff", "IMU v1 golden bytes");
  assert(hex(v2) === "8800020000201904000019ffff", "IMU v2 golden bytes");
  for (const protocol of [imuV1, imuV2]) {
    for (const packet of [v1, v2]) {
      assert(
        same(protocol.decode(packet), {
          sequence: 0,
          accelerometer: { x: 0, y: -1 / 1024, z: 1 },
          ball: { x: 0, y: 1 },
        }),
        "IMU cross-version decode",
      );
      for (let i = 0; i < packet.byteLength; i++)
        assert(
          protocol.decode(packet.slice(0, i)) === undefined,
          "IMU truncated input",
        );
      const trailing = new Uint8Array(packet.byteLength + 1);
      trailing.set(new Uint8Array(packet));
      assert(
        protocol.decode(trailing.buffer) === undefined,
        "IMU trailing input",
      );
    }
    for (const header of [
      [0, 1],
      [0, 3],
      [1, 2],
      ["imu", 2],
    ])
      assert(
        protocol.decode(cborEncode([...header, ...imuFields])) === undefined,
        "IMU unknown header",
      );
    for (const bad of [-32769, 32768, 0.5, NaN, Infinity, "0", undefined, null])
      assert(
        protocol.decode(cborEncode([0, 2, 0, bad, 0, 0, 0, 0])) === undefined,
        "IMU invalid field",
      );
  }
  const numbers = [
    0,
    -0,
    65535,
    -32768,
    Number.MAX_SAFE_INTEGER,
    Number.MIN_SAFE_INTEGER,
    Math.fround(1.2345),
    0.1,
    Infinity,
    -Infinity,
    NaN,
  ];
  roundtrip(encodeNumbers, cborDecode, numbers);
  assert(
    hex(encodeNumbers(numbers)) === hex(cborEncode(numbers)),
    "Numeric-array wire mismatch",
  );
  roundtrip(encodeNumbers, cborDecode, []);
  for (const value of [
    ["x"],
    [null],
    [undefined],
    Array(1),
    new Float32Array(1),
  ])
    throws(() => encodeNumbers(value));
  let reads = 0;
  const getter = [0];
  Object.defineProperty(getter, 0, {
    get() {
      reads++;
      return 1.5;
    },
  });
  roundtrip(encodeNumbers, cborDecode, getter);
  assert(
    reads === 2,
    "Getter should run once in encoder and once in comparison",
  );
  for (const encode of [cborEncode, pack]) {
    const decode = encode === pack ? unpack : cborDecode;
    for (const value of [
      [1, true, null],
      "日本語😀\0",
      new Uint8Array([1, 2]).buffer,
      JSON.parse('{"__proto__":{"safe":true},"constructor":1}'),
    ])
      roundtrip(encode, decode, value);
    truncated(encode, decode, { a: [1.5, 0.1], b: "日本語" });
    const data = encode([1]);
    const trailing = new Uint8Array(data.byteLength + 1);
    trailing.set(new Uint8Array(data));
    throws(() => decode(trailing.buffer));
  }
  for (const size of [0, 15, 16, 48, 256])
    roundtrip(
      pack,
      unpack,
      Array.from({ length: size }, (_, i) => i - 128),
    );
  for (const size of [31, 32, 255, 256])
    roundtrip(pack, unpack, "x".repeat(size));
  const first = pack([1, 2]);
  const saved = hex(first);
  pack(Array(48).fill(65535));
  assert(hex(first) === saved, "MessagePack buffer reused");
  const types = ["uint8", "float64", "int16", "float32"];
  const array = createArrayCodec(types),
    record = createCodec(types.map((t, i) => [String(i), t]));
  const values = [255, -0, -32768, Math.fround(1.2345)];
  roundtrip(array.encode, array.decode, values);
  assert(
    hex(array.encode(values)) === hex(record.encode(values)),
    "CDR array layout differs",
  );
  for (const bad of [[], [256, 1, 0, 0], [1, 1, 0.5, 0], Array(4)])
    throws(() => array.encode(bad));
  truncated(array.encode, array.decode, values);
  const special = createCodec([["__proto__", "uint8"]]);
  roundtrip(special.encode, special.decode, { ["__proto__"]: 5 });
  trace(`CHECKS PASS assertions=${assertions}\n`);
  Timer.set(() => trace("phase=done start\n"), 1500);
}, 100);
