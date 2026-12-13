import TextDecoder from "text/decoder";
import TextEncoder from "text/encoder";

export type ByteBuffer = ArrayBuffer | SharedArrayBuffer | ArrayBufferView;
export type Scalar =
  | "bool"
  | "int8"
  | "uint8"
  | "int16"
  | "uint16"
  | "int32"
  | "uint32"
  | "int64"
  | "uint64"
  | "float32"
  | "float64";
export type Type =
  | Scalar
  | "string"
  | "bytes"
  | { readonly type: "string" | "bytes"; readonly maxLength: number }
  | { readonly type: "array"; readonly element: Type; readonly length: number }
  | {
      readonly type: "sequence";
      readonly element: Type;
      readonly maxLength: number;
    }
  | { readonly type: "struct"; readonly fields: Schema };
export type Schema = readonly (readonly [string, Type])[];
export type ValueOf<T extends Type> = T extends "bool"
  ? boolean
  : T extends Scalar
    ? number
    : T extends "string" | { type: "string" }
      ? string
      : T extends "bytes" | { type: "bytes" }
        ? ByteBuffer
        : T extends { type: "struct"; fields: infer S extends Schema }
          ? RecordOf<S>
          : T extends { element: infer E extends Type }
            ? readonly ValueOf<E>[]
            : never;
export type RecordOf<S extends Schema> = {
  [F in S[number] as F[0]]: ValueOf<F[1]>;
};
export type Options = { readonly maxByteLength?: number };

// Node kinds are shared with cdr.c. Each node has kind, name, limit, child, next.
const kinds = [
  "uint8",
  "int8",
  "uint16",
  "int16",
  "uint32",
  "int32",
  "float32",
  "float64",
  "bool",
  "int64",
  "uint64",
  "string",
  "bytes",
];
const sizes = [1, 1, 2, 2, 4, 4, 4, 8, 1, 8, 8];
const ARRAY = 13,
  SEQUENCE = 14,
  STRUCT = 15;
type Node = [number, string, number, number, number];
const compile: (nodes: Node[], fixedSize: number) => object = native(
  "xs_espnow_cdr_compile",
);
const write: (
  plan: object,
  values: unknown,
  limit: number,
  prepare: typeof prepareValue,
  own: typeof Object.hasOwn,
) => ArrayBuffer = native("xs_espnow_cdr_encode");
const read: (
  plan: object,
  bytes: Uint8Array,
  text: typeof decodeText,
) => object | number = native("xs_espnow_cdr_decode");
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function buffer(value: unknown): Uint8Array | undefined {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return new Uint8Array(value);
  return undefined;
}
function prepareValue(value: unknown, kind: number) {
  if (kind === 11) {
    if (typeof value !== "string") throw new TypeError("Expected a CDR string");
    if (value.includes("\0"))
      throw new TypeError("CDR strings cannot contain NUL");
    return encoder.encode(value.toWellFormed());
  }
  if (kind === 12) {
    const bytes = buffer(value);
    if (!bytes) throw new TypeError("Expected CDR bytes");
    return bytes;
  }
  if (kind === STRUCT) {
    if (
      value === null ||
      typeof value !== "object" ||
      (Object.getPrototypeOf(value) !== Object.prototype &&
        Object.getPrototypeOf(value) !== null)
    )
      throw new TypeError("CDR structures require plain objects");
  } else if (!Array.isArray(value)) throw new TypeError("Expected a CDR array");
  return value;
}
function decodeText(bytes: ArrayBuffer): string {
  return decoder.decode(bytes);
}
function bound(value: unknown, allowZero: boolean): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < (allowZero ? 0 : 1) ||
    value > 65535
  )
    throw new RangeError(
      "CDR length must be an integer within 0..65535 (arrays must be nonempty)",
    );
  return value;
}

export function createCodec<const S extends Schema>(
  schema: S,
  options: Options = {},
) {
  const limit = options.maxByteLength ?? 65536;
  if (!Number.isInteger(limit) || limit < 4 || limit > 0x7fffffff)
    throw new RangeError("Invalid CDR maxByteLength");
  let nodes: Node[] = [];
  type Task = { type?: Type; name?: string; depth?: number; close?: number };
  const pending: Task[] = [
    { type: { type: "struct", fields: schema }, name: "", depth: 0 },
  ];
  while (pending.length) {
    const task = pending.pop();
    if (!task) break;
    if (task.close !== undefined) {
      nodes[task.close][4] = nodes.length;
      continue;
    }
    const { type, name = "", depth = 0 } = task;
    if (depth > 16 || nodes.length >= 1024)
      throw new RangeError("CDR schema too complex");
    const index = nodes.length;
    const node: Node = [0, name, 0, 0, index + 1];
    nodes.push(node);
    const kind = typeof type === "string" ? kinds.indexOf(type) : -1;
    if (kind >= 0) {
      node[0] = kind;
      node[2] = 65535;
    } else if (type && typeof type === "object") {
      if (type.type === "string" || type.type === "bytes") {
        node[0] = type.type === "string" ? 11 : 12;
        node[2] = bound(type.maxLength, true);
      } else if (type.type === "struct") {
        node[0] = STRUCT;
        if (!Array.isArray(type.fields) || (depth > 0 && !type.fields.length))
          throw new TypeError("Expected nonempty CDR structure fields");
        if (type.fields.length > 1023)
          throw new RangeError("CDR schema too complex");
        const names = new Set<string>();
        node[3] = nodes.length;
        node[2] = type.fields.length;
        const children: Task[] = [];
        for (const field of type.fields) {
          if (
            !Array.isArray(field) ||
            field.length !== 2 ||
            typeof field[0] !== "string" ||
            names.has(field[0])
          )
            throw new TypeError("Invalid or duplicate CDR field");
          names.add(field[0]);
          children.push({ type: field[1], name: field[0], depth: depth + 1 });
        }
        pending.push({ close: index });
        for (let i = children.length - 1; i >= 0; i--)
          pending.push(children[i]);
      } else if (type.type === "array" || type.type === "sequence") {
        const array = type.type === "array";
        node[0] = array ? ARRAY : SEQUENCE;
        node[2] = bound(array ? type.length : type.maxLength, !array);
        node[3] = nodes.length;
        pending.push(
          { close: index },
          { type: type.element, name: "", depth: depth + 1 },
        );
      } else throw new TypeError("Unsupported CDR type");
    } else throw new TypeError(`Unsupported CDR type: ${String(type)}`);
  }
  // Bottom-up layout in eight alignment states avoids recursive JS stack use.
  const layouts: (number | undefined)[][] = new Array(nodes.length);
  for (let index = nodes.length - 1; index >= 0; index--) {
    const [kind, , count, child, next] = nodes[index];
    const states: (number | undefined)[] = [];
    for (let start = 0; start < 8; start++) {
      let pos: number | undefined = start;
      const advance = (element: number) => {
        if (pos === undefined) return;
        const delta = layouts[element][pos % 8];
        pos = delta === undefined ? undefined : pos + delta;
        // A layout exceeding this bound in an unused alignment state is still
        // fixed, but will be rejected if reached by the root layout.
        if (pos !== undefined && pos > limit) pos = limit + 8;
      };
      if (kind < sizes.length)
        pos = Math.ceil(start / sizes[kind]) * sizes[kind] + sizes[kind];
      else if (kind === STRUCT) {
        for (
          let i = child;
          i < next && pos !== undefined && pos <= limit;
          i = nodes[i][4]
        )
          advance(i);
      } else if (kind === ARRAY) {
        for (let i = 0; i < count && pos !== undefined && pos <= limit; i++)
          advance(child);
      } else pos = undefined;
      states.push(pos === undefined ? undefined : pos - start);
    }
    layouts[index] = states;
  }
  const offset = layouts[0][0];
  if (offset !== undefined && offset > limit - 4)
    throw new RangeError("CDR schema exceeds maxByteLength");
  const byteLength = offset === undefined ? undefined : 4 + offset;
  // Laziness permits createCodec() in preloaded application modules.
  let plan: object;
  function getPlan() {
    if (!plan) {
      plan = compile(nodes, offset ?? 0);
      nodes = [];
    }
    return plan;
  }
  function decodeFrame(input: ByteBuffer, strict: true): RecordOf<S>;
  function decodeFrame(
    input: ByteBuffer,
    strict: false,
  ): RecordOf<S> | undefined;
  function decodeFrame(
    input: ByteBuffer,
    strict: boolean,
  ): RecordOf<S> | undefined {
    const bytes = buffer(input);
    if (!bytes) {
      if (strict) throw new TypeError("Expected a CDR byte buffer");
      return undefined;
    }
    if (bytes.byteLength > limit) {
      if (strict) throw new RangeError("CDR frame exceeds maxByteLength");
      return undefined;
    }
    const result = read(getPlan(), bytes, decodeText);
    if (typeof result === "number") {
      if (strict) {
        if (result === 1)
          throw new RangeError(
            "CDR byte length or value does not match schema",
          );
        throw new SyntaxError("Invalid CDR frame");
      }
      return undefined;
    }
    return result as RecordOf<S>;
  }
  return {
    byteLength,
    encode(values: Readonly<RecordOf<S>>): ArrayBuffer {
      return write(getPlan(), values, limit, prepareValue, Object.hasOwn);
    },
    decode(input: ByteBuffer): RecordOf<S> {
      return decodeFrame(input, true);
    },
    tryDecode(input: ByteBuffer): RecordOf<S> | undefined {
      return decodeFrame(input, false);
    },
  };
}
