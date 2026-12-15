import { decode, encode } from "cbor";
import Timer from "timer";

let assertions = 0;
function assert(condition, message) {
  assertions++;
  if (!condition) throw new Error(message);
}
function same(actual, expected) {
  if (Object.is(actual, expected)) return true;
  if (actual instanceof ArrayBuffer || expected instanceof ArrayBuffer)
    return (
      actual instanceof ArrayBuffer &&
      expected instanceof ArrayBuffer &&
      new Uint8Array(actual).toHex() === new Uint8Array(expected).toHex()
    );
  if (
    !actual ||
    !expected ||
    typeof actual !== "object" ||
    typeof expected !== "object"
  )
    return false;
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  const keys = Object.keys(expected);
  return (
    keys.length === Object.keys(actual).length &&
    keys.every(
      (key) => Object.hasOwn(actual, key) && same(actual[key], expected[key]),
    )
  );
}
function equal(actual, expected, label) {
  assert(same(actual, expected), label);
}
function throws(fn, label) {
  let caught = false;
  try {
    fn();
  } catch {
    caught = true;
  }
  assert(caught, label);
}
function roundtrip(value, expected = value) {
  equal(decode(encode(value)), expected, "CBOR roundtrip");
}
function parse(hex) {
  return decode(Uint8Array.fromHex(hex));
}
function test(name, run) {
  run();
  trace(`PASS CBOR ${name}\n`);
}

Timer.set(() => {
  test("scalar types and integer/float wire fixtures", () => {
    for (const [value, wire] of [
      [
        ["imu", 1, 0, 0, -1, 1024, 0, 65535],
        "8863696d75010000201904000019ffff",
      ],
      [null, "f6"],
      [undefined, "f7"],
      [false, "f4"],
      [true, "f5"],
      [0, "00"],
      [23, "17"],
      [24, "1818"],
      [255, "18ff"],
      [256, "190100"],
      [65535, "19ffff"],
      [65536, "1a00010000"],
      [-2147483648, "3a7fffffff"],
      [2147483647, "1a7fffffff"],
      [2147483648, "1a80000000"],
      [4294967295, "1affffffff"],
      [4294967296, "1b0000000100000000"],
      [Number.MAX_SAFE_INTEGER, "1b001fffffffffffff"],
      [-1, "20"],
      [-24, "37"],
      [-25, "3818"],
      [-256, "38ff"],
      [-257, "390100"],
      [-65536, "39ffff"],
      [-65537, "3a00010000"],
      [-4294967296, "3affffffff"],
      [-4294967297, "3b0000000100000000"],
      [Number.MIN_SAFE_INTEGER, "3b001ffffffffffffe"],
      [1.5, "fa3fc00000"],
      [-0, "fa80000000"],
      [0.1, "fb3fb999999999999a"],
      [Infinity, "fb7ff0000000000000"],
      [-Infinity, "fbfff0000000000000"],
      ["", "60"],
      ["a", "6161"],
      [[], "80"],
      [{}, "a0"],
      [[1, true, null, undefined], "8401f5f6f7"],
      [{ a: 1 }, "a1616101"],
    ]) {
      equal(new Uint8Array(encode(value)).toHex(), wire, `encode ${wire}`);
      equal(parse(wire), value, `decode ${wire}`);
    }
    for (const value of [NaN, Number.MIN_VALUE, Number.MAX_VALUE, 2 ** 53])
      roundtrip(value);
    // Decoder also accepts half precision, independently of encoder choices.
    for (const [wire, value] of [
      ["f93e00", 1.5],
      ["f98000", -0],
      ["f97c00", Infinity],
      ["f97e00", NaN],
    ])
      equal(parse(wire), value, `half ${wire}`);
  });

  test("text, binary, containers and length boundaries", () => {
    for (const text of ["日本語😀\0", "\ufeffBOM", "\ud800"])
      roundtrip(text, text.toWellFormed());
    for (const [size, textPrefix, bytesPrefix, arrayPrefix, mapPrefix] of [
      [23, "77", "57", "97", "b7"],
      [24, "7818", "5818", "9818", "b818"],
      [255, "78ff", "58ff", "98ff", "b8ff"],
      [256, "790100", "590100", "990100", "b90100"],
    ]) {
      for (const [value, prefix] of [
        ["x".repeat(size), textPrefix],
        [new Uint8Array(size).fill(42).buffer, bytesPrefix],
        [Array(size).fill(1), arrayPrefix],
        [
          Object.fromEntries(
            Array.from({ length: size }, (_, i) => [`k${i}`, i]),
          ),
          mapPrefix,
        ],
      ]) {
        assert(
          new Uint8Array(encode(value)).toHex().startsWith(prefix),
          `length ${size}`,
        );
        roundtrip(value);
      }
    }
    roundtrip({
      values: [false, undefined, { text: "日本語", bytes: new ArrayBuffer(0) }],
    });
    roundtrip(Array(2), [undefined, undefined]);
    const backing = Uint8Array.of(99, 1, 2, 99);
    for (const value of [
      backing.subarray(1, 3),
      new DataView(backing.buffer, 1, 2),
    ])
      equal(
        new Uint8Array(encode(value)).toHex(),
        "420102",
        "binary view range",
      );
    const shared = new SharedArrayBuffer(2);
    new Uint8Array(shared).set([1, 2]);
    equal(new Uint8Array(encode(shared)).toHex(), "420102", "shared buffer");
    const frame = Uint8Array.of(99, 0x18, 42, 99);
    equal(decode(new DataView(frame.buffer, 1, 2)), 42, "decode view range");
    const binary = Uint8Array.of(0x42, 1, 2);
    const result = decode(binary);
    binary[1] = 99;
    equal(result, Uint8Array.of(1, 2).buffer, "binary output owns its bytes");
    const first = encode([1, 2]);
    encode(Array(256).fill(42));
    equal(
      new Uint8Array(first).toHex(),
      "820102",
      "encoder output owns its bytes",
    );
  });

  test("unsupported values, malformed input and nesting", () => {
    for (const value of [
      1n,
      Symbol(),
      () => {},
      new Date(),
      new Map(),
      new Set(),
      [1n],
      { a: 1n },
    ])
      throws(() => encode(value), "unsupported value");
    for (const wire of [
      "",
      "18",
      "1900",
      "1a000000",
      "1b00000000000000",
      "fa000000",
      "fb00000000000000",
      "61ff",
      "62c080",
      "5a00000001",
      "81",
      "9affffffff00",
      "baffffffff616100",
      "a16161",
      "a201000102",
      "a2616101616102",
      "0000",
      "c000",
      "ff",
      "1b0020000000000000",
      "3b0020000000000000",
    ])
      throws(() => parse(wire), `malformed ${wire}`);
    for (const value of [null, "00", {}, []])
      throws(() => decode(value), "invalid buffer");
    const bytes = encode({ a: [1.5, 0.1, "日本語"], b: Uint8Array.of(1, 2) });
    for (let end = 0; end < bytes.byteLength; end++)
      throws(() => decode(bytes.slice(0, end)), `truncated ${end}`);
    const cycle = [];
    cycle.push(cycle);
    throws(() => encode(cycle), "cycle");
    let nested = 0;
    for (let i = 0; i < 16; i++) nested = [nested];
    roundtrip(nested);
    throws(() => encode([nested]), "encode depth");
    throws(() => parse(`${"81".repeat(17)}00`), "decode depth");
  });

  test("container boundaries and nested callbacks", () => {
    for (const size of [61, 62, 63, 64, 65]) {
      roundtrip(Array(size).fill(0));
      roundtrip(new Uint8Array(size).fill(42).buffer);
    }
    equal(parse("9f01820203ff"), [1, [2, 3]], "indefinite array");
    equal(parse("bf616101ff"), { a: 1 }, "indefinite map");
    let reads = 0;
    const value = {
      get items() {
        reads++;
        return [decode(encode(["日本語", 42])), { nested: true }];
      },
    };
    roundtrip(value, { items: [["日本語", 42], { nested: true }] });
    equal(reads, 1, "read getter exactly once");
    const bytes = Uint8Array.of(1);
    const frame = encode([
      bytes,
      {
        get update() {
          bytes[0] = 2;
          return true;
        },
      },
      bytes,
    ]);
    equal(
      decode(frame),
      [Uint8Array.of(1).buffer, { update: true }, Uint8Array.of(2).buffer],
      "binary values captured in traversal order",
    );
    throws(
      () =>
        encode({
          first: Array(128).fill(1),
          get last() {
            throw new Error("getter");
          },
        }),
      "getter exception",
    );
    roundtrip([1, 2, 3]);
  });

  test("map keys preserve own properties", () => {
    const value = JSON.parse('{"__proto__":{"polluted":true},"constructor":1}');
    const result = decode(encode(value));
    equal(result, value, "special keys");
    assert(Object.getPrototypeOf(result) === Object.prototype, "map prototype");
    assert({}.polluted === undefined, "prototype pollution");
    roundtrip(Object.assign(Object.create(null), { a: 1 }), { a: 1 });
  });
  trace(`CBOR TESTS PASS assertions=${assertions}\n`);
}, 100);
