import TextDecoder from "text/decoder";
import TextEncoder from "text/encoder";

export type ByteBuffer = ArrayBuffer | SharedArrayBuffer | ArrayBufferView;
export type Value =
  | null
  | boolean
  | number
  | string
  | ByteBuffer
  | readonly Value[]
  | { readonly [key: string]: Value };

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const encodeValue: (
  value: Value,
  describeObject: typeof describe,
  text: typeof encodeText,
) => ArrayBuffer = native("xs_espnow_mpack_encode");
const decodeValue: (
  data: Uint8Array,
  text: typeof decodeText,
  entry: typeof defineEntry,
) => Value = native("xs_espnow_mpack_decode");

function bytes(value: unknown): Uint8Array | undefined {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return new Uint8Array(value);
  return undefined;
}

// C traverses containers. JS handles object policy and Unicode conversion.
// Descriptor kinds shared with messagepack.c: array=0, map=1, binary=2.
function describe(value: Value): [number, unknown, Set<string>?] {
  const data = bytes(value);
  if (data) return [2, data];
  if (Array.isArray(value)) return [0, value.length];
  if (typeof value !== "object" || value === null)
    throw new TypeError("Unsupported MessagePack value");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("MessagePack maps require plain objects");
  return [1, Object.keys(value), new Set<string>()];
}

function encodeText(value: string, names?: Set<string>): Uint8Array {
  const name = value.toWellFormed();
  if (names) {
    if (names.has(name)) throw new TypeError("Duplicate MessagePack map key");
    names.add(name);
  }
  return encoder.encode(name);
}

function decodeText(data: ArrayBuffer): string {
  return decoder.decode(data);
}

function defineEntry(
  map: Record<string, Value>,
  key: string,
  value?: Value,
): void {
  if (Object.hasOwn(map, key))
    throw new SyntaxError("Duplicate MessagePack map key");
  if (value === undefined) return;
  Object.defineProperty(map, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export function encode(value: Value): ArrayBuffer {
  return encodeValue(value, describe, encodeText);
}

export function decode(input: ByteBuffer): Value {
  const data = bytes(input);
  if (!data) throw new TypeError("Expected a MessagePack byte buffer");
  return decodeValue(data, decodeText, defineEntry);
}
