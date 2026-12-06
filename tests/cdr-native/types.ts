import { createCodec } from "cdr";

// Compile-only API regression: nested const schemas retain field/value types.
const codec = createCodec([
  ["ok", "bool"],
  ["label", { type: "string", maxLength: 64 }],
  ["raw", "bytes"],
  [
    "samples",
    {
      type: "sequence",
      maxLength: 8,
      element: {
        type: "struct",
        fields: [
          ["id", "uint16"],
          ["xyz", { type: "array", length: 3, element: "float32" }],
        ],
      },
    },
  ],
]);
const input = {
  ok: true,
  label: "imu",
  raw: new Uint8Array(2),
  samples: [{ id: 1, xyz: [1, 2, 3] }],
};
codec.encode(input);
const decoded = codec.decode(codec.encode(input));
const label: string = decoded.label;
const number: number = decoded.samples[0].xyz[0];
const size: number | undefined = codec.byteLength;
void label;
void number;
void size;
// @ts-expect-error bool fields cannot take numbers
codec.encode({ ...input, ok: 1 });
// @ts-expect-error nested element types are retained
codec.encode({ ...input, samples: [{ id: "1", xyz: [1, 2, 3] }] });
// @ts-expect-error all schema fields are required
codec.encode({ ok: true });
// @ts-expect-error unsupported CDR type
createCodec([["x", "date"]]);
