import assert from "node:assert/strict";
import { test } from "node:test";
import { readTypeScript } from "./typescript.mjs";

const source = (
  await readTypeScript(
    new URL("../modules/codec/messagepack/messagepack.ts", import.meta.url),
  )
)
  .replace('import TextDecoder from "text/decoder";', "")
  .replace('import TextEncoder from "text/encoder";', "");
const { encode, decode } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
const hex = (value) => Buffer.from(encode(value)).toString("hex");
const parse = (value) => decode(Uint8Array.from(Buffer.from(value, "hex")));

test("MessagePack preserves numeric extremes and container type distinctions", () => {
  for (const value of [
    Number.MIN_VALUE,
    -Number.MIN_VALUE,
    Number.MAX_VALUE,
    -Number.MAX_VALUE,
    0.1,
    Math.fround(1.2345),
    [],
    {},
    { nested: [false, null, { text: "", data: new ArrayBuffer(0) }] },
  ])
    assert.deepEqual(decode(encode(value)), value);
  for (const view of [
    new Uint16Array([0x1234, 0xabcd]),
    new Int32Array([-1, 42]),
    new Float32Array([1.5, -0]),
  ])
    assert.deepEqual(
      new Uint8Array(decode(encode(view))),
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
    );
  class Custom {
    value = 1;
  }
  for (const value of [Array(1), { nested: [undefined] }, new Custom()])
    assert.throws(() => encode(value), TypeError);
});

test("MessagePack wire fixtures cover scalar formats and safe integer boundaries", () => {
  for (const [value, wire] of [
    [null, "c0"],
    [false, "c2"],
    [true, "c3"],
    [0, "00"],
    [127, "7f"],
    [128, "cc80"],
    [255, "ccff"],
    [256, "cd0100"],
    [65535, "cdffff"],
    [65536, "ce00010000"],
    [4294967295, "ceffffffff"],
    [4294967296, "cf0000000100000000"],
    [Number.MAX_SAFE_INTEGER, "cf001fffffffffffff"],
    [-1, "ff"],
    [-32, "e0"],
    [-33, "d0df"],
    [-128, "d080"],
    [-129, "d1ff7f"],
    [-32768, "d18000"],
    [-32769, "d2ffff7fff"],
    [-2147483648, "d280000000"],
    [-2147483649, "d3ffffffff7fffffff"],
    [Number.MIN_SAFE_INTEGER, "d3ffe0000000000001"],
    [1.5, "cb3ff8000000000000"],
    [-0, "cb8000000000000000"],
    [Infinity, "cb7ff0000000000000"],
    [-Infinity, "cbfff0000000000000"],
    ["", "a0"],
    ["hello", "a568656c6c6f"],
    [[1, true, null], "9301c3c0"],
    [{ a: 1 }, "81a16101"],
  ]) {
    assert.equal(hex(value), wire);
    assert.deepEqual(parse(wire), value);
  }
  assert.equal(parse("ca3fc00000"), 1.5);
  assert.ok(Number.isNaN(decode(encode(NaN))));
  assert.equal(decode(encode(2 ** 53)), 2 ** 53); // Float64, not an unsafe integer token.
});

test("length formats, Unicode and binary views round trip", () => {
  for (const [size, prefix] of [
    [31, "bf"],
    [32, "d920"],
    [255, "d9ff"],
    [256, "da0100"],
    [65536, "db00010000"],
  ]) {
    const value = "x".repeat(size);
    assert.ok(hex(value).startsWith(prefix));
    assert.equal(decode(encode(value)), value);
  }
  for (const [size, prefix] of [
    [0, "c400"],
    [255, "c4ff"],
    [256, "c50100"],
    [65536, "c600010000"],
  ]) {
    const value = new Uint8Array(size).fill(42);
    assert.ok(hex(value).startsWith(prefix));
    assert.deepEqual(new Uint8Array(decode(encode(value))), value);
  }
  for (const size of [15, 16, 65536]) {
    const array = Array(size).fill(0);
    assert.deepEqual(decode(encode(array)), array);
    assert.equal(
      new Uint8Array(encode(array))[0],
      size === 15 ? 0x9f : size === 16 ? 0xdc : 0xdd,
    );
    const map = Object.fromEntries(array.map((_, i) => [`k${i}`, i]));
    assert.deepEqual(decode(encode(map)), map);
    assert.equal(
      new Uint8Array(encode(map))[0],
      size === 15 ? 0x8f : size === 16 ? 0xde : 0xdf,
    );
  }
  for (const text of ["日本語😀\0", "\ufeffBOM", "\ud800"]) {
    assert.equal(decode(encode(text)), text.toWellFormed());
  }
  const backing = Uint8Array.of(99, 1, 2, 99);
  for (const view of [
    backing.subarray(1, 3),
    new DataView(backing.buffer, 1, 2),
  ]) {
    assert.equal(hex(view), "c4020102");
  }
  const shared = new SharedArrayBuffer(2);
  new Uint8Array(shared).set([1, 2]);
  assert.equal(hex(shared), "c4020102");
  const framed = Uint8Array.of(99, 0x81, 0xa1, 0x61, 1, 99);
  assert.deepEqual(decode(new DataView(framed.buffer, 1, 4)), { a: 1 });
  const binary = Uint8Array.of(0xc4, 1, 42);
  const result = decode(binary);
  binary[2] = 0;
  assert.equal(new Uint8Array(result)[0], 42);
});

test("reject malformed frames and unsupported MessagePack values", () => {
  for (const wire of [
    "",
    "c1",
    "0000",
    "cc",
    "cd00",
    "ce000000",
    "cf00000000000000",
    "d0",
    "d100",
    "d2000000",
    "d300000000000000",
    "ca000000",
    "cb00000000000000",
    "a16100",
    "a2fffe",
    "d901ff",
    "da0100",
    "dbffffffff",
    "c401",
    "c50100",
    "c6ffffffff",
    "91",
    "dcffff",
    "ddffffffff",
    "810000",
    "81a161",
    "deffff",
    "dfffffffff",
    "82a16101a16102",
    "cf0020000000000000",
    "d3ffdfffffffffffff",
    "c70000",
    "c8000000",
    "c90000000000",
    "d40000",
    "d5000000",
    "d60000000000",
    "d7000000000000000000",
    "d80000000000000000000000000000000000",
  ])
    assert.throws(() => parse(wire), undefined, wire);
  for (const value of [
    undefined,
    1n,
    Symbol(),
    () => {},
    new Date(),
    new Map(),
    new Set(),
    [undefined],
    { a: undefined },
  ])
    assert.throws(() => encode(value), TypeError);
  assert.throws(() => decode("00"), TypeError);
  const cycle = [];
  cycle.push(cycle);
  assert.throws(() => encode(cycle), RangeError);
  let nested = 0;
  for (let i = 0; i < 16; i++) nested = [nested];
  assert.deepEqual(decode(encode(nested)), nested);
  assert.throws(() => encode([nested]), RangeError);
  assert.throws(() => parse(`${"91".repeat(17)}00`), RangeError);
  // Check every truncated prefix of a representative nested frame.
  const frame = new Uint8Array(
    encode({
      text: "日本語",
      data: Uint8Array.of(1, 2),
      values: [1.5, 2 ** 40],
    }),
  );
  for (let i = 0; i < frame.length; i++)
    assert.throws(() => decode(frame.subarray(0, i)));
});

test("map decoding preserves special keys without prototype mutation", () => {
  const value = JSON.parse('{"__proto__":{"polluted":true},"constructor":1}');
  const result = decode(encode(value));
  assert.deepEqual(result, value);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(
    decode(encode(Object.assign(Object.create(null), { a: 1 }))),
    { a: 1 },
  );
  assert.throws(() => encode({ "\ud800": 1, "\ud801": 2 }), TypeError);
});

test("writer returns independent fixed-length buffers around capacity boundaries", () => {
  for (const size of [0, 60, 61, 62, 63, 64, 65, 126, 127, 128, 129]) {
    const value = new Uint8Array(size).fill(42);
    const first = encode(value);
    const saved = Buffer.from(first).toString("hex");
    assert.equal(first.resizable, false);
    assert.deepEqual(new Uint8Array(decode(first)), value);
    encode(new Uint8Array(size + 100));
    assert.equal(Buffer.from(first).toString("hex"), saved);
  }
});
