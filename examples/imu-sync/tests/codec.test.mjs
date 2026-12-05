import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createArrayCodec,
  createCodec,
  decode,
  encode,
  getDecodeCalls,
  prepareSnapshot,
  schemaURL,
} from "./codec-fixture.mjs";

const { readFields } = await import(schemaURL);

test("schema rejects every field's overflow, noninteger, missing and nonnumeric values", () => {
  const good = [65535, -32768, 0, 32767, 0, 65535];
  assert.deepEqual(readFields(good), good);
  assert.deepEqual(readFields(["imu", 1, ...good], 2), good);
  assert.equal(readFields(good.slice(1)), undefined);
  assert.equal(readFields([...good, 0]), undefined);
  const ranges = [
    [0, 65535],
    [-32768, 32767],
    [-32768, 32767],
    [-32768, 32767],
    [0, 65535],
    [0, 65535],
  ];
  for (let i = 0; i < good.length; i++) {
    for (const bad of [
      ranges[i][0] - 1,
      ranges[i][1] + 1,
      0.5,
      NaN,
      Infinity,
      "0",
      undefined,
      null,
    ]) {
      const fields = good.slice();
      fields[i] = bad;
      assert.equal(readFields(fields), undefined);
    }
    const sparse = good.slice();
    delete sparse[i];
    assert.equal(readFields(sparse), undefined);
  }
});

test("CBOR v1 and v2 preserve golden bytes and both receivers accept both senders", () => {
  const snapshot = {
    sequence: 0,
    accelerometer: { x: 0, y: -1 / 1024, z: 1 },
    ball: { x: 0, y: 1 },
  };
  const legacy = encode(snapshot, "cbor");
  const numeric = encode(snapshot, "cbor-numbers");
  assert.equal(
    Buffer.from(legacy).toString("hex"),
    "8863696d75010000201904000019ffff",
  );
  assert.equal(
    Buffer.from(numeric).toString("hex"),
    "8800020000201904000019ffff",
  );
  assert.equal(legacy.byteLength - numeric.byteLength, 3);
  for (const receiver of ["cbor", "cbor-numbers"]) {
    for (const packet of [legacy, numeric]) {
      assert.deepEqual(decode(packet, receiver), snapshot);
      for (let end = 0; end < packet.byteLength; end++)
        assert.equal(decode(packet.slice(0, end), receiver), undefined);
      const trailing = new Uint8Array(packet.byteLength + 1);
      trailing.set(new Uint8Array(packet));
      assert.equal(decode(trailing.buffer, receiver), undefined);
    }
    for (const [kind, version] of [
      [0, 1],
      [0, 3],
      [1, 2],
    ]) {
      const bad = numeric.slice(0);
      new Uint8Array(bad).set([kind, version], 1);
      assert.equal(decode(bad, receiver), undefined);
    }
  }
});

const state = {
  sequence: 65535,
  accelerometer: { x: -1.234, y: 0, z: 1 },
  ball: { x: 0.23456, y: 1 },
};

test("snapshot fields retain their precision across the native codec boundary", () => {
  const { data, snapshot } = prepareSnapshot(state);
  const decoded = decode(data);
  assert.deepEqual(snapshot, decoded);
  assert.equal(decoded.sequence, 65535);
  assert.ok(
    Math.abs(decoded.accelerometer.x - state.accelerometer.x) <= 0.5 / 1024,
  );
  assert.equal(decoded.accelerometer.z, 1);
  assert.ok(Math.abs(decoded.ball.x - state.ball.x) <= 0.5 / 65535);
  assert.equal(decoded.ball.y, 1);
});

test("negative values that round to zero are encoded as CBOR integers", () => {
  const packet = encode({
    sequence: -0,
    accelerometer: { x: -0.0001, y: -0.0002, z: -0 },
    ball: { x: 0.5, y: 0.5 },
  });
  const snapshot = decode(packet);
  assert.equal(snapshot.sequence, 0);
  assert.deepEqual(snapshot.accelerometer, { x: 0, y: 0, z: 0 });
});

test("values saturate instead of overflowing signed/unsigned fields", () => {
  const result = decode(
    encode({
      sequence: 0,
      accelerometer: { x: -100, y: 100, z: 0 },
      ball: { x: -1, y: 2 },
    }),
  );
  assert.deepEqual(result.accelerometer, { x: -32, y: 32767 / 1024, z: 0 });
  assert.deepEqual(result.ball, { x: 0, y: 1 });
});

test("invalid inputs and packets for other schemas are ignored", () => {
  for (const input of [null, {}, new Uint8Array(16), new ArrayBuffer(0)])
    assert.equal(decode(input), undefined);
  for (const index of [0, 1]) {
    const packet = encode(state);
    new Uint8Array(packet)[index] = 2;
    assert.equal(decode(packet), undefined);
  }
});

test("invalid local state is rejected before being silently coerced", () => {
  for (const sequence of [-1, 65536, 1.5, Number.NaN])
    assert.throws(() => encode({ ...state, sequence }), RangeError);
  for (const x of [Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
    assert.throws(
      () => encode({ ...state, accelerometer: { ...state.accelerometer, x } }),
      RangeError,
    );
    assert.throws(() => encode({ ...state, ball: { x, y: 0 } }), RangeError);
  }
});

test("CDR uses the same quantization and the encapsulated IMU wire layout", () => {
  const state = {
    sequence: 0x1234,
    accelerometer: { x: 0, y: -1 / 1024, z: 1 },
    ball: { x: 0, y: 1 },
  };
  const { data, snapshot } = prepareSnapshot(state, "cdr");
  assert.equal(
    Buffer.from(data).toString("hex"),
    "00010002490134120000ffff00040000ffff",
  );
  assert.equal(data.byteLength, 18);
  assert.deepEqual(decode(data, "cdr"), snapshot);
  assert.deepEqual(snapshot, prepareSnapshot(state).snapshot);
  const bigEndian = Uint8Array.from(
    Buffer.from("00000000490112340000ffff04000000ffff", "hex"),
  ).buffer;
  assert.deepEqual(decode(bigEndian, "cdr"), snapshot);
  const padded = new Uint8Array(data.byteLength + 2);
  padded.set(new Uint8Array(data));
  assert.deepEqual(decode(padded.buffer, "cdr"), snapshot);
  const decodeCalls = getDecodeCalls();
  assert.equal(decode(data), undefined);
  assert.equal(getDecodeCalls(), decodeCalls);
  assert.equal(decode(encode(state), "cdr"), undefined);
});

test("CDR rejects malformed IMU frames without exposing decoder errors", () => {
  const data = encode(state, "cdr");
  for (const [offset, value] of [
    [1, 7],
    [3, 1],
    [4, 0],
    [5, 2],
  ]) {
    const bad = data.slice(0);
    new Uint8Array(bad)[offset] = value;
    assert.equal(decode(bad, "cdr"), undefined);
  }
  assert.equal(decode(data.slice(0, -1), "cdr"), undefined);
  assert.equal(decode(new ArrayBuffer(data.byteLength + 1), "cdr"), undefined);
});

test("CDR scalar alignment is relative to the end of the encapsulation header", () => {
  const codec = createCodec([
    ["kind", "uint8"],
    ["reading", "float64"],
    ["offset", "int16"],
  ]);
  const values = { offset: -2, kind: 0xab, reading: 1 };
  const data = codec.encode(values);
  assert.equal(
    Buffer.from(data).toString("hex"),
    "00010002ab00000000000000000000000000f03ffeff",
  );
  assert.deepEqual(codec.decode(data), values);
  const padded = new Uint8Array(data.byteLength + 2);
  padded.set(new Uint8Array(data));
  assert.deepEqual(codec.decode(padded.buffer), values);
  assert.deepEqual(codec.tryDecode(padded.buffer), values);
  assert.equal(codec.tryDecode(data.slice(0, -1)), undefined);
  assert.throws(() => codec.decode(data.slice(0, -1)), RangeError);
  assert.throws(() => codec.encode({ ...values, kind: 256 }), RangeError);
  assert.throws(() => codec.encode({ ...values, offset: 2.5 }), RangeError);
  assert.throws(() => codec.encode({ kind: 1, reading: 1 }), TypeError);
});

test("CDR schemas reject duplicate field names and preserve own properties", () => {
  assert.throws(
    () =>
      createCodec([
        ["value", "uint8"],
        ["value", "uint16"],
      ]),
    TypeError,
  );
  const codec = createCodec([["__proto__", "uint8"]]);
  const value = { ["__proto__"]: 5 };
  assert.deepEqual(codec.decode(codec.encode(value)), value);
});

test("CDR array codec preserves scalar layout, endianness and validation", () => {
  const types = ["uint8", "float64", "int16", "float32"];
  const codec = createArrayCodec(types);
  const record = createCodec(types.map((type, i) => [String(i), type]));
  const value = [255, -0, -32768, Math.fround(1.2345)];
  assert.deepEqual(codec.encode(value), record.encode(value));
  assert.deepEqual(codec.decode(codec.encode(value)), value);
  const big = new ArrayBuffer(codec.byteLength);
  const view = new DataView(big);
  view.setUint16(0, 0);
  view.setUint8(4, 255);
  view.setFloat64(12, -0);
  view.setInt16(20, -32768);
  view.setFloat32(24, Math.fround(1.2345));
  assert.deepEqual(codec.decode(big), value);
  assert.equal(codec.tryDecode(big.slice(0, -1)), undefined);
  for (const values of [
    [],
    [1],
    [256, 1, 0, 1],
    [1, 1, 32768, 1],
    [1, 1, 0.5, 1],
    [1, 1, 0, "1"],
    Array(4),
  ])
    assert.throws(() => codec.encode(values));
  assert.throws(
    () => codec.encode({ length: 4, 0: 1, 1: 1, 2: 1, 3: 1 }),
    TypeError,
  );
  assert.throws(() => createArrayCodec(["bad"]), TypeError);
});
