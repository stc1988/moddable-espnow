import assert from "node:assert/strict";
import { test } from "node:test";
import { readTypeScript } from "./typescript.mjs";

const source = await readTypeScript(
  new URL("../modules/codec/cdr/cdr.ts", import.meta.url),
);
const { createCodec, createArrayCodec } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);

for (const [type, size, suffix, min, max] of [
  ["uint8", 1, "Uint8", 0, 255],
  ["int16", 2, "Int16", -32768, 32767],
  ["uint16", 2, "Uint16", 0, 65535],
  ["int32", 4, "Int32", -2147483648, 2147483647],
  ["uint32", 4, "Uint32", 0, 4294967295],
  ["float32", 4, "Float32"],
  ["float64", 8, "Float64"],
]) {
  test(`CDR ${type}: record/array wire layout, both byte orders and invalid values`, () => {
    const record = createCodec([["value", type]]);
    const array = createArrayCodec([type]);
    const values =
      min === undefined
        ? [
            0,
            -0,
            1.5,
            -1.5,
            0.1,
            Number.MIN_VALUE,
            Number.MAX_VALUE,
            NaN,
            Infinity,
            -Infinity,
          ]
        : [min, min + 1, 0, max - 1, max];
    for (const value of values) {
      // DataView supplies the independent CDR scalar encoding and float32 rounding.
      const body = new ArrayBuffer(size);
      new DataView(body)[`set${suffix}`](0, value, true);
      const expected = new DataView(body)[`get${suffix}`](0, true);
      const wire = record.encode({ value });
      assert.equal(wire.byteLength, 4 + size);
      assert.deepEqual(
        new Uint8Array(wire, 0, 4),
        Uint8Array.of(0, 1, 0, (4 - (size % 4)) % 4),
      );
      assert.deepEqual(new Uint8Array(wire, 4), new Uint8Array(body));
      assert.deepEqual(array.encode([value]), wire);
      for (const littleEndian of [true, false]) {
        const input = wire.slice(0);
        const view = new DataView(input);
        view.setUint16(0, littleEndian ? 1 : 0);
        view[`set${suffix}`](4, value, littleEndian);
        assert.deepEqual(record.decode(input), { value: expected });
        assert.deepEqual(array.decode(input), [expected]);
      }
    }
    for (const value of [null, undefined, true, "1", 1n, [], {}]) {
      assert.throws(() => record.encode({ value }), TypeError);
      assert.throws(() => array.encode([value]), TypeError);
    }
    if (min !== undefined)
      for (const value of [min - 1, max + 1, 0.5, NaN, Infinity, -Infinity]) {
        assert.throws(() => record.encode({ value }), RangeError);
        assert.throws(() => array.encode([value]), RangeError);
      }
  });
}

test("CDR rejects malformed headers, lengths and non-buffer inputs", () => {
  const codec = createCodec([["value", "uint16"]]);
  const wire = codec.encode({ value: 42 });
  const invalid = [null, {}, new Uint8Array(wire), new SharedArrayBuffer(6)];
  for (let end = 0; end < wire.byteLength; end++)
    invalid.push(wire.slice(0, end));
  for (const [offset, value] of [
    [0, 1],
    [1, 2],
    [2, 1],
    [3, 1],
  ]) {
    const bad = wire.slice(0);
    new Uint8Array(bad)[offset] = value;
    invalid.push(bad);
  }
  invalid.push(new ArrayBuffer(7), new ArrayBuffer(9));
  for (const data of invalid) {
    assert.throws(() => codec.decode(data));
    assert.equal(codec.tryDecode(data), undefined);
  }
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
