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
    [Number.MAX_SAFE_INTEGER, "9007199254740991"],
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

test("JSON rejects unsupported root values, BigInt, cycles and malformed text", () => {
  for (const value of [undefined, Symbol(), () => {}, 1n])
    assert.throws(() => encode(value), TypeError);
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => encode(cycle), TypeError);
  for (const text of ["", "[1,]", "{}{}"])
    assert.throws(
      () => decode(new TextEncoder().encode(text).buffer),
      SyntaxError,
    );
  const value = JSON.parse('{"__proto__":{"polluted":true},"constructor":1}');
  assert.deepEqual(decode(encode(value)), value);
  assert.equal({}.polluted, undefined);
});
