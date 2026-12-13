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

const encodeValue: (
  value: Value,
  describeObject: typeof describe,
  text: typeof encodeText,
) => ArrayBuffer = native("xs_espnow_cbor_encode");
const decodeValue: (
  view: Uint8Array,
  text: typeof decodeText,
  map: typeof decodeMap,
) => Value = native("xs_espnow_cbor_decode");
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function bytes(value: unknown): Uint8Array | undefined {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return new Uint8Array(value);
  return undefined;
}

// C traverses containers. Only maps need a snapshot of their keys.
function describe(value: Value): [0, number] | [1, string[]] | [2, Uint8Array] {
  if (Array.isArray(value)) return [0, value.length];
  const view = bytes(value);
  if (view) return [2, view];
  if (typeof value !== "object" || value === null)
    throw new TypeError("Unsupported CBOR value");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("CBOR maps require plain objects");
  return [1, Object.keys(value)];
}

function encodeText(value: string): Uint8Array {
  return encoder.encode(value.toWellFormed());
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
  return encodeValue(value, describe, encodeText);
}

export function decode(input: ByteBuffer): Value {
  const view = bytes(input);
  if (!view) throw new TypeError("Expected a CBOR byte buffer");
  return decodeValue(view, decodeText, decodeMap);
}
