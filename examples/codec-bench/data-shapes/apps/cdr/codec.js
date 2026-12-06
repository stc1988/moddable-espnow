import { createCodec } from "cdr";
export const name = "cdr";
let current, length;
export function configure(kind) {
  length = kind === "integer48" ? 48 : 6;
  const types =
    kind === "float6"
      ? ["uint16", "float32", "float32", "float32", "float32", "float32"]
      : ["uint16", "int16", "int16", "int16", "uint16", "uint16"];
  current = createCodec(
    Array.from({ length }, (_, i) => [String(i), types[i % 6]]),
  );
}
export function encode(values) {
  // CDR accepts a schema-defined record. Include array-to-record conversion
  // in the adapter cost, just as decode includes record-to-array conversion.
  return current.encode({ ...values });
}
export function decode(data) {
  const values = current.decode(data);
  const result = new Array(length);
  for (let i = 0; i < length; i++) result[i] = values[i];
  return result;
}
