import { createArrayCodec } from "cdr";
export const name = "cdr-array";
let current;
export function configure(kind) {
  const length = kind === "integer48" ? 48 : 6;
  const types =
    kind === "float6"
      ? ["uint16", "float32", "float32", "float32", "float32", "float32"]
      : ["uint16", "int16", "int16", "int16", "uint16", "uint16"];
  current = createArrayCodec(Array.from({ length }, (_, i) => types[i % 6]));
}
export function encode(values) {
  return current.encode(values);
}
export function decode(data) {
  return current.decode(data);
}
