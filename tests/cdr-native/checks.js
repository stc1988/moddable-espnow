import { createCodec } from "cdr";
import { collectGarbage } from "cdr-test-gc";

export function runChecks() {
  let assertions = 0;
  function check(ok, label) {
    assertions++;
    if (!ok) throw new Error(`CDR check ${assertions}: ${label}`);
  }
  function equal(a, b, label = "equal") {
    if (typeof a === "number") return check(Object.is(a, b), label);
    if (a instanceof ArrayBuffer) {
      check(b instanceof ArrayBuffer, label);
      return equal(
        Array.from(new Uint8Array(a)),
        Array.from(new Uint8Array(b)),
        label,
      );
    }
    if (a && typeof a === "object") {
      check(b && typeof b === "object", label);
      equal(Object.keys(a).join(","), Object.keys(b).join(","), label);
      for (const key of Object.keys(a)) equal(a[key], b[key], label);
    } else check(a === b, label);
  }
  function rejects(fn, type = Error) {
    let caught;
    try {
      fn();
    } catch (error) {
      caught = error;
    }
    check(caught instanceof type, `expected ${type.name}`);
  }
  const scalars = [
    ["uint8", 1, 0, 255],
    ["int16", 2, -32768, 32767],
    ["uint16", 2, 0, 65535],
    ["int32", 4, -2147483648, 2147483647],
    ["uint32", 4, 0, 4294967295],
    ["float32", 4],
    ["float64", 8],
  ];
  for (const [type, size, min, max] of scalars) {
    const schema = [["value", type]],
      codec = createCodec(schema);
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
      const wire = codec.encode({ value });
      // Build the expected frame independently using the standard DataView API.
      const expected = new ArrayBuffer(4 + size);
      const view = new DataView(expected);
      view.setUint8(1, 1);
      view.setUint8(3, (4 - (size % 4)) % 4);
      const [set, get] = {
        uint8: [DataView.prototype.setUint8, DataView.prototype.getUint8],
        int16: [DataView.prototype.setInt16, DataView.prototype.getInt16],
        uint16: [DataView.prototype.setUint16, DataView.prototype.getUint16],
        int32: [DataView.prototype.setInt32, DataView.prototype.getInt32],
        uint32: [DataView.prototype.setUint32, DataView.prototype.getUint32],
        float32: [DataView.prototype.setFloat32, DataView.prototype.getFloat32],
        float64: [DataView.prototype.setFloat64, DataView.prototype.getFloat64],
      }[type];
      set.call(view, 4, value, true);
      const restored = get.call(view, 4, true);
      equal(wire, expected, `${type} wire layout`);
      equal(codec.byteLength, expected.byteLength);
      equal(codec.decode(wire), { value: restored });
      // Independent BE frame: reverse only the scalar body.
      const be = new Uint8Array(wire.slice(0));
      be[1] = 0;
      for (let i = 0; i < size; i++)
        be[4 + i] = new Uint8Array(wire)[4 + size - i - 1];
      equal(codec.decode(be), { value: restored }, `${type} BE`);
      for (let i = 0; i < 4 + size; i++)
        equal(codec.tryDecode(wire.slice(0, i)), undefined);
    }
    for (const value of [null, undefined, true, "1", [], {}])
      rejects(() => codec.encode({ value }), TypeError);
    if (min !== undefined)
      for (const value of [min - 1, max + 1, 0.5, NaN, Infinity])
        rejects(() => codec.encode({ value }), RangeError);
    rejects(() => codec.encode(Object.create({ value: 1 })), TypeError);
  }
  const alignSchema = [
    ["kind", "uint8"],
    ["reading", "float64"],
    ["offset", "int16"],
  ];
  const align = createCodec(alignSchema);
  const alignValues = { kind: 0xab, reading: 1, offset: -2 };
  const wire = align.encode(alignValues);
  equal(
    wire,
    Uint8Array.from([
      0, 1, 0, 2, 0xab, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf0, 0x3f, 0xfe,
      0xff,
    ]).buffer,
  );
  const padded = new Uint8Array(wire.byteLength + 2);
  padded.set(new Uint8Array(wire));
  equal(align.decode(padded), alignValues);
  for (const [offset, value] of [
    [0, 1],
    [1, 2],
    [2, 1],
    [3, 1],
  ]) {
    const bad = wire.slice(0);
    new Uint8Array(bad)[offset] = value;
    equal(align.tryDecode(bad), undefined);
    rejects(() => align.decode(bad));
  }
  rejects(() => align.decode(wire.slice(0, -1)), RangeError);
  const keys = createCodec([
    ["__proto__", "uint8"],
    ["constructor", "uint8"],
    ["0", "uint8"],
  ]);
  const keyValues = { ["__proto__"]: 4, constructor: 5, 0: 6 };
  const keyResult = keys.decode(keys.encode(keyValues));
  equal(keyResult, keyValues);
  check(
    Object.getPrototypeOf(keyResult) === Object.prototype,
    "safe prototype",
  );
  for (const type of ["int8", "int64", "uint64"]) {
    const codec = createCodec([["value", type]]);
    const values =
      type === "int8"
        ? [-128, 127]
        : type === "int64"
          ? [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]
          : [0, Number.MAX_SAFE_INTEGER];
    for (const value of values)
      equal(codec.decode(codec.encode({ value })), { value });
    rejects(
      () => codec.encode({ value: Number.MAX_SAFE_INTEGER + 1 }),
      RangeError,
    );
  }
  const boolean = createCodec([["ok", "bool"]]);
  equal(boolean.decode(boolean.encode({ ok: true })), { ok: true });
  equal(boolean.decode(boolean.encode({ ok: false })), { ok: false });
  rejects(() => boolean.encode({ ok: 1 }), TypeError);
  const badBool = boolean.encode({ ok: true });
  new Uint8Array(badBool)[4] = 2;
  equal(boolean.tryDecode(badBool), undefined);
  const schema = [
    ["ok", "bool"],
    ["label", { type: "string", maxLength: 32 }],
    ["raw", { type: "bytes", maxLength: 8 }],
    [
      "samples",
      {
        type: "sequence",
        maxLength: 3,
        element: {
          type: "struct",
          fields: [
            ["name", "string"],
            ["xyz", { type: "array", length: 3, element: "float32" }],
          ],
        },
      },
    ],
    ["tail", "float64"],
  ];
  const nested = createCodec(schema);
  equal(nested.byteLength, undefined);
  for (const label of ["", "日本語😀", "\ufeffBOM", "\ud800"]) {
    const value = {
      ok: true,
      label,
      raw: Uint8Array.of(9, 1, 2, 8).subarray(1, 3),
      samples: [{ name: "imu", xyz: [1.5, -0, NaN] }],
      tail: 42.25,
    };
    const wire = nested.encode(value),
      decoded = nested.decode(wire);
    equal(decoded.label, label.toWellFormed());
    equal(decoded.ok, true);
    equal(decoded.raw, Uint8Array.of(1, 2).buffer);
    equal(decoded.samples, value.samples);
    equal(decoded.tail, value.tail);
    for (let i = 0; i < wire.byteLength; i++)
      equal(nested.tryDecode(wire.slice(0, i)), undefined);
    const extra = new Uint8Array(wire.byteLength + 4);
    extra.set(new Uint8Array(wire));
    equal(nested.tryDecode(extra), undefined);
    const view = new Uint8Array(wire.byteLength + 8);
    view.set(new Uint8Array(wire), 3);
    equal(nested.decode(view.subarray(3, 3 + wire.byteLength)), decoded);
  }
  const mixed = createCodec([
    ["ok", "bool"],
    ["text", "string"],
    ["values", { type: "sequence", element: "int16", maxLength: 2 }],
  ]);
  const mixedValue = { ok: true, text: "A", values: [-2, 3] };
  equal(
    Array.from(new Uint8Array(mixed.encode(mixedValue))),
    [
      0, 1, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 65, 0, 0, 0, 2, 0, 0, 0, 254, 255, 3,
      0,
    ],
  );
  equal(
    mixed.decode(
      Uint8Array.of(
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        2,
        65,
        0,
        0,
        0,
        0,
        0,
        0,
        2,
        255,
        254,
        0,
        3,
      ),
    ),
    mixedValue,
  );
  const string = createCodec([["value", { type: "string", maxLength: 4 }]]);
  rejects(() => string.encode({ value: "12345" }), RangeError);
  rejects(() => string.encode({ value: "a\0b" }), TypeError);
  for (const bytes of [
    [0, 1, 0, 0, 0, 0, 0, 0],
    [0, 1, 0, 0, 2, 0, 0, 0, 65, 66],
    [0, 1, 0, 0, 3, 0, 0, 0, 192, 128, 0],
    [0, 1, 0, 0, 3, 0, 0, 0, 0, 65, 0],
    [0, 1, 0, 0, 255, 255, 255, 255],
  ])
    equal(string.tryDecode(Uint8Array.from(bytes)), undefined);
  const sequence = createCodec([
    ["v", { type: "sequence", element: "uint8", maxLength: 2 }],
  ]);
  equal(sequence.decode(sequence.encode({ v: [] })), { v: [] });
  rejects(() => sequence.encode({ v: [1, 2, 3] }), RangeError);
  rejects(() => sequence.encode({ v: new Array(2) }), TypeError);
  for (const length of [63, 64, 65]) {
    const codec = createCodec([
      ["v", { type: "array", element: "int16", length }],
    ]);
    const value = { v: Array.from({ length }, (_, i) => i - 32) };
    const frame = codec.encode(value);
    equal(frame.byteLength, 4 + 2 * length);
    equal(codec.decode(frame), value);
    equal(codec.tryDecode(frame.slice(0, -1)), undefined);
  }

  const fixed = createCodec([
    [
      "v",
      {
        type: "array",
        length: 2,
        element: {
          type: "struct",
          fields: [
            ["a", "uint8"],
            ["b", "float64"],
          ],
        },
      },
    ],
  ]);
  equal(fixed.byteLength, 36);
  const fixedValue = {
    v: [
      { a: 1, b: 2 },
      { a: 3, b: 4 },
    ],
  };
  equal(fixed.encode(fixedValue).byteLength, fixed.byteLength);
  equal(fixed.decode(fixed.encode(fixedValue)), fixedValue);
  rejects(() => fixed.encode({ v: [] }), RangeError);
  const empty = createCodec([]);
  equal(empty.decode(empty.encode({})), {});
  equal(empty.byteLength, 4);
  const small = createCodec([["v", "bytes"]], { maxByteLength: 12 });
  equal(
    small.decode(small.encode({ v: new ArrayBuffer(4) })).v,
    new ArrayBuffer(4),
  );
  rejects(() => small.encode({ v: new ArrayBuffer(5) }), RangeError);
  equal(small.tryDecode(new ArrayBuffer(13)), undefined);
  for (const invalid of [null, {}, 1]) {
    equal(nested.tryDecode(invalid), undefined);
    rejects(() => nested.decode(invalid), TypeError);
  }
  for (const invalid of [
    [["x", "wat"]],
    [
      ["x", "bool"],
      ["x", "uint8"],
    ],
    [["x", { type: "sequence", element: "bool", maxLength: -1 }]],
    [["x", { type: "array", element: "bool", length: 0 }]],
    [["x", { type: "struct", fields: [] }]],
  ])
    rejects(() => createCodec(invalid));
  let validDeep = "uint8",
    deepValue = 9;
  for (let i = 0; i < 15; i++) {
    validDeep = { type: "array", length: 1, element: validDeep };
    deepValue = [deepValue];
  }
  const deepCodec = createCodec([["v", validDeep]]);
  let deepResult = deepCodec.decode(deepCodec.encode({ v: deepValue })).v;
  for (let i = 0; i < 15; i++) deepResult = deepResult[0];
  equal(deepResult, 9);
  let deep = "uint8";
  for (let i = 0; i < 18; i++)
    deep = { type: "sequence", element: deep, maxLength: 1 };
  rejects(() => createCodec([["x", deep]]), RangeError);
  const fields = [["x", "uint8"]],
    snapshot = createCodec(fields);
  fields[0][1] = "float64";
  equal(snapshot.encode({ x: 7 }).byteLength, 5);
  for (let i = 0; i < 128; i++) {
    const key = `field${i}`,
      codec = createCodec([[key, "uint16"]]);
    equal(codec.decode(codec.encode({ [key]: i })), { [key]: i });
    rejects(() => codec.encode({ [key]: -1 }), RangeError);
    collectGarbage();
    equal(codec.decode(codec.encode({ [key]: i })), { [key]: i });
  }
  let random = 12345;
  for (let i = 0; i < 512; i++) {
    const bytes = new Uint8Array(4 + (i % 64));
    for (let j = 4; j < bytes.length; j++) {
      random = (Math.imul(random, 1664525) + 1013904223) | 0;
      bytes[j] = random >>> 24;
    }
    bytes[1] = i & 1;
    const decoded = nested.tryDecode(bytes);
    check(
      decoded === undefined || typeof decoded === "object",
      "bounded random input",
    );
  }
  // Unsafe 64-bit integers are rejected before rounding them to JS numbers.
  for (const type of ["int64", "uint64"]) {
    const codec = createCodec([["v", type]]);
    const bytes = Uint8Array.of(0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 32, 0); // 2**53
    equal(codec.tryDecode(bytes), undefined);
    rejects(() => codec.decode(bytes), RangeError);
  }
  trace(`CDR_TESTS_PASS assertions=${assertions}\n`);
}
