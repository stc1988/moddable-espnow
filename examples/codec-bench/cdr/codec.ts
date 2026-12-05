import { createCodec } from "cdr";

export const name = "cdr";
export const { encode, decode } = createCodec([
  ["sequence", "uint16"],
  ["ax", "int16"],
  ["ay", "int16"],
  ["az", "int16"],
  ["bx", "uint16"],
  ["by", "uint16"],
]);
