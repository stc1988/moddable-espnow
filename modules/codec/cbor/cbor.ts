import TextDecoder from "text/decoder";
import TextEncoder from "text/encoder";

export type ByteBuffer = ArrayBuffer | SharedArrayBuffer | ArrayBufferView;

export type Value =
  | null
  | undefined
  | boolean
  | number
  | string
  | ByteBuffer
  | readonly Value[]
  | { readonly [key: string]: Value };

type Token = number | boolean | null | undefined | Uint8Array;

const encodeTokens: (tokens: Token[]) => ArrayBuffer = native(
  "xs_espnow_cbor_encode",
);
const decodeValue: (
  view: Uint8Array,
  text: typeof decodeText,
  map: typeof decodeMap,
) => Value = native("xs_espnow_cbor_decode");
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const MAX_DEPTH = 16;

// Token types are shared with cbor.c. Container tokens carry their item count.
const ARRAY = 0;
const MAP = 1;
const TEXT = 2;
const BYTES = 3;
const SCALAR = 4;

function bytes(value: unknown): Uint8Array | undefined {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return new Uint8Array(value);
  return undefined;
}

function tokenize(value: Value, tokens: Token[], depth: number): void {
  if (depth > MAX_DEPTH) throw new RangeError("CBOR nesting exceeds 16 levels");
  switch (typeof value) {
    case "string":
      tokens.push(TEXT, encoder.encode(value.toWellFormed()));
      return;
    case "number":
    case "boolean":
    case "undefined":
      tokens.push(SCALAR, value);
      return;
    case "object":
      break;
    default:
      throw new TypeError("Unsupported CBOR value");
  }

  if (value === null) {
    tokens.push(SCALAR, null);
    return;
  }
  const view = bytes(value);
  if (view) {
    tokens.push(BYTES, view);
    return;
  }
  if (Array.isArray(value)) {
    const length = value.length;
    tokens.push(ARRAY, length);
    for (let i = 0; i < length; i++) tokenize(value[i], tokens, depth + 1);
    return;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("CBOR maps require plain objects");
  const record = value as Readonly<Record<string, Value>>;
  const keys = Object.keys(record);
  tokens.push(MAP, keys.length);
  for (const key of keys) {
    tokenize(key, tokens, depth + 1);
    tokenize(record[key], tokens, depth + 1);
  }
}

function decodeText(buffer: ArrayBuffer): string {
  return decoder.decode(buffer);
}

function decodeMap(entries: Value[]): Record<string, Value> {
  const result: Record<string, Value> = {};
  for (let i = 0; i < entries.length; i += 2) {
    const key = entries[i] as string; // The native decoder enforces text keys.
    if (Object.hasOwn(result, key))
      throw new SyntaxError("Duplicate CBOR map key");
    Object.defineProperty(result, key, {
      value: entries[i + 1],
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

export function encode(value: Value): ArrayBuffer {
  const tokens: Token[] = [];
  tokenize(value, tokens, 0);
  return encodeTokens(tokens);
}

export function decode(input: ByteBuffer): Value {
  const view = bytes(input);
  if (!view) throw new TypeError("Expected a CBOR byte buffer");
  return decodeValue(view, decodeText, decodeMap);
}

// Opt in when the application already knows it is sending a numeric array.
// Avoid a speculative scan that would invoke getters twice on generic arrays.
const encodeNumbersNative: (
  values: readonly number[],
  length: number,
) => ArrayBuffer = native("xs_espnow_cbor_encode_numbers");
export function encodeNumbers(values: readonly number[]): ArrayBuffer {
  if (!Array.isArray(values)) throw new TypeError("Expected a numeric array");
  if (values.length > 0x7fffffff)
    throw new RangeError("CBOR numeric array is too large");
  return encodeNumbersNative(values, values.length);
}
