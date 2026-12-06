import assert from "node:assert/strict";
import { test } from "node:test";
import { readTypeScript } from "./typescript.mjs";

// XS string helpers; the codec itself is loaded from the production source.
ArrayBuffer.fromString ??= (text) => new TextEncoder().encode(text).buffer;
String.fromArrayBuffer ??= (data) => new TextDecoder().decode(data);
const source = await readTypeScript(
  new URL("../modules/codec/json/json.ts", import.meta.url),
);
const { encode, decode } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);

test("JSON scalar and container types have known wire bytes and decode independently", () => {
  for (const [value, text] of [
    [null, "null"],
    [true, "true"],
    [false, "false"],
    [0, "0"],
    [-12, "-12"],
    [1.5, "1.5"],
    [Number.MAX_SAFE_INTEGER, "9007199254740991"],
    [Number.MIN_SAFE_INTEGER, "-9007199254740991"],
    ["", '""'],
    ["日本語", '"日本語"'],
    ['\0\n"', '"\\u0000\\n\\""'],
    [[], "[]"],
    [{}, "{}"],
    [[null, true, 1, "x"], '[null,true,1,"x"]'],
    [{ nested: { values: [1, 2] } }, '{"nested":{"values":[1,2]}}'],
  ]) {
    assert.deepEqual(
      new Uint8Array(encode(value)),
      new TextEncoder().encode(text),
    );
    assert.deepEqual(decode(new TextEncoder().encode(text).buffer), value);
  }
});

test("JSON documents lossy conversions, omitted values and toJSON behavior", () => {
  for (const [value, expected] of [
    [-0, 0],
    [NaN, null],
    [Infinity, null],
    [-Infinity, null],
    [
      [undefined, () => {}, Symbol()],
      [null, null, null],
    ],
    [Array(2), [null, null]],
    [{ a: undefined, b: () => {}, c: Symbol(), d: 1 }, { d: 1 }],
    [new Date("2026-01-01T00:00:00Z"), "2026-01-01T00:00:00.000Z"],
    [new Uint8Array([1, 2]), { 0: 1, 1: 2 }],
    [new ArrayBuffer(2), {}],
    [new Map([["x", 1]]), {}],
    [new Set([1]), {}],
    [{ toJSON: () => ({ value: 42 }) }, { value: 42 }],
  ])
    assert.deepEqual(decode(encode(value)), expected);
});

test("JSON rejects unsupported root values, BigInt, cycles and malformed text", () => {
  for (const value of [undefined, Symbol(), () => {}, 1n, [1n], { a: 1n }])
    assert.throws(() => encode(value), TypeError);
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => encode(cycle), TypeError);
  for (const text of [
    "",
    "undefined",
    "NaN",
    "[1,]",
    '{"a":}',
    "{}{}",
    "null x",
  ])
    assert.throws(
      () => decode(new TextEncoder().encode(text).buffer),
      SyntaxError,
    );
  const value = JSON.parse('{"__proto__":{"polluted":true},"constructor":1}');
  assert.deepEqual(decode(encode(value)), value);
  assert.equal({}.polluted, undefined);
});
