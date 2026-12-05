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

const MAX_DEPTH = 16;
const WORD = 0x100000000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function bytes(value: unknown): Uint8Array | undefined {
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return new Uint8Array(value);
  return undefined;
}

class Writer {
  buffer = new ArrayBuffer(64);
  view = new DataView(this.buffer);
  offset = 0;

  reserve(size: number): number {
    const start = this.offset;
    const end = start + size;
    if (end > this.buffer.byteLength) {
      const buffer = new ArrayBuffer(Math.max(end, this.buffer.byteLength * 2));
      new Uint8Array(buffer).set(new Uint8Array(this.buffer));
      this.buffer = buffer;
      this.view = new DataView(buffer);
    }
    this.offset = end;
    return start;
  }

  byte(value: number): void {
    const offset = this.reserve(1);
    this.view.setUint8(offset, value);
  }

  integer(tag: number, value: number, size: number): void {
    this.byte(tag);
    const offset = this.reserve(size);
    if (size === 1) this.view.setUint8(offset, value);
    else if (size === 2) this.view.setUint16(offset, value);
    else if (size === 4) this.view.setUint32(offset, value);
    else {
      // Two's complement also works for negative safe integers.
      this.view.setUint32(offset, Math.floor(value / WORD));
      this.view.setUint32(offset + 4, value);
    }
  }

  length(
    length: number,
    fix: number,
    limit: number,
    tag: number,
    shortTag?: number,
  ): void {
    if (length > 0xffffffff)
      throw new RangeError("MessagePack value too large");
    if (length < limit) this.byte(fix | length);
    else if (shortTag !== undefined && length <= 0xff)
      this.integer(shortTag, length, 1);
    else if (length <= 0xffff) this.integer(tag, length, 2);
    else this.integer(tag + 1, length, 4);
  }

  raw(value: Uint8Array): void {
    const offset = this.reserve(value.byteLength);
    new Uint8Array(this.buffer, offset, value.byteLength).set(value);
  }

  value(value: Value, depth: number): void {
    if (depth > MAX_DEPTH)
      throw new RangeError("MessagePack nesting exceeds 16 levels");
    if (value === null) {
      this.byte(0xc0);
      return;
    }
    switch (typeof value) {
      case "boolean":
        this.byte(value ? 0xc3 : 0xc2);
        return;
      case "number": {
        if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
          this.byte(0xcb);
          const offset = this.reserve(8);
          this.view.setFloat64(offset, value);
        } else if (value >= 0) {
          if (value <= 0x7f) this.byte(value);
          else if (value <= 0xff) this.integer(0xcc, value, 1);
          else if (value <= 0xffff) this.integer(0xcd, value, 2);
          else if (value <= 0xffffffff) this.integer(0xce, value, 4);
          else this.integer(0xcf, value, 8);
        } else {
          if (value >= -32) this.byte(value);
          else if (value >= -128) this.integer(0xd0, value, 1);
          else if (value >= -32768) this.integer(0xd1, value, 2);
          else if (value >= -2147483648) this.integer(0xd2, value, 4);
          else this.integer(0xd3, value, 8);
        }
        return;
      }
      case "string": {
        const data = encoder.encode(value.toWellFormed());
        this.length(data.byteLength, 0xa0, 32, 0xda, 0xd9);
        this.raw(data);
        return;
      }
      case "object":
        break;
      default:
        throw new TypeError("Unsupported MessagePack value");
    }
    const data = bytes(value);
    if (data) {
      this.length(data.byteLength, 0, 0, 0xc5, 0xc4);
      this.raw(data);
      return;
    }
    if (Array.isArray(value)) {
      const length = value.length;
      this.length(length, 0x90, 16, 0xdc);
      for (let i = 0; i < length; i++) this.value(value[i], depth + 1);
      return;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null)
      throw new TypeError("MessagePack maps require plain objects");
    const record = value as Readonly<Record<string, Value>>;
    const keys = Object.keys(record);
    this.length(keys.length, 0x80, 16, 0xde);
    const names = new Set<string>();
    for (const key of keys) {
      const name = key.toWellFormed();
      if (names.has(name)) throw new TypeError("Duplicate MessagePack map key");
      names.add(name);
      this.value(name, depth + 1);
      this.value(record[key], depth + 1);
    }
  }
}

class Reader {
  view: DataView;
  offset = 0;

  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  take(size: number): number {
    const offset = this.offset;
    if (size > this.data.byteLength - offset)
      throw new RangeError("Truncated MessagePack data");
    this.offset += size;
    return offset;
  }

  uint(size: number): number {
    const offset = this.take(size);
    if (size === 1) return this.view.getUint8(offset);
    if (size === 2) return this.view.getUint16(offset);
    return this.view.getUint32(offset);
  }

  integer64(signed: boolean): number {
    const offset = this.take(8);
    const high = signed
      ? this.view.getInt32(offset)
      : this.view.getUint32(offset);
    const value = high * WORD + this.view.getUint32(offset + 4);
    if (!Number.isSafeInteger(value))
      throw new RangeError("MessagePack integer exceeds safe range");
    return value;
  }

  raw(length: number): Uint8Array {
    const offset = this.take(length);
    return this.data.subarray(offset, offset + length);
  }

  array(length: number, depth: number): Value[] {
    // Every element requires at least one byte. Check before allocating/looping.
    if (length > this.data.byteLength - this.offset)
      throw new RangeError("Truncated MessagePack array");
    const result: Value[] = [];
    for (let i = 0; i < length; i++) result.push(this.value(depth + 1));
    return result;
  }

  map(length: number, depth: number): Record<string, Value> {
    if (length > (this.data.byteLength - this.offset) / 2)
      throw new RangeError("Truncated MessagePack map");
    const result: Record<string, Value> = {};
    for (let i = 0; i < length; i++) {
      const key = this.value(depth + 1);
      if (typeof key !== "string")
        throw new TypeError("MessagePack map keys must be strings");
      if (Object.hasOwn(result, key))
        throw new SyntaxError("Duplicate MessagePack map key");
      Object.defineProperty(result, key, {
        value: this.value(depth + 1),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return result;
  }

  value(depth: number): Value {
    if (depth > MAX_DEPTH)
      throw new RangeError("MessagePack nesting exceeds 16 levels");
    const tag = this.uint(1);
    if (tag <= 0x7f) return tag;
    if (tag >= 0xe0) return tag - 256;
    if (tag >= 0xa0 && tag <= 0xbf) return decoder.decode(this.raw(tag & 31));
    if (tag >= 0x90 && tag <= 0x9f) return this.array(tag & 15, depth);
    if (tag >= 0x80 && tag <= 0x8f) return this.map(tag & 15, depth);
    switch (tag) {
      case 0xc0:
        return null;
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xc4:
      case 0xc5:
      case 0xc6: {
        const data = this.raw(
          this.uint(tag === 0xc4 ? 1 : tag === 0xc5 ? 2 : 4),
        );
        const copy = new Uint8Array(data.byteLength);
        copy.set(data);
        return copy.buffer;
      }
      case 0xca:
        return this.view.getFloat32(this.take(4));
      case 0xcb:
        return this.view.getFloat64(this.take(8));
      case 0xcc:
        return this.uint(1);
      case 0xcd:
        return this.uint(2);
      case 0xce:
        return this.uint(4);
      case 0xcf:
        return this.integer64(false);
      case 0xd0:
        return this.view.getInt8(this.take(1));
      case 0xd1:
        return this.view.getInt16(this.take(2));
      case 0xd2:
        return this.view.getInt32(this.take(4));
      case 0xd3:
        return this.integer64(true);
      case 0xd9:
      case 0xda:
      case 0xdb:
        return decoder.decode(
          this.raw(this.uint(tag === 0xd9 ? 1 : tag === 0xda ? 2 : 4)),
        );
      case 0xdc:
      case 0xdd:
        return this.array(this.uint(tag === 0xdc ? 2 : 4), depth);
      case 0xde:
      case 0xdf:
        return this.map(this.uint(tag === 0xde ? 2 : 4), depth);
      default:
        throw new SyntaxError("Unsupported MessagePack tag");
    }
  }
}

export function encode(value: Value): ArrayBuffer {
  const writer = new Writer();
  writer.value(value, 0);
  return writer.buffer.slice(0, writer.offset);
}

export function decode(input: ByteBuffer): Value {
  const data = bytes(input);
  if (!data) throw new TypeError("Expected a MessagePack byte buffer");
  const reader = new Reader(data);
  const value = reader.value(0);
  if (reader.offset !== data.byteLength)
    throw new SyntaxError("Trailing MessagePack data");
  return value;
}
