export function encode(value: unknown): ArrayBuffer {
  const text = JSON.stringify(value);
  if (text === undefined) throw new TypeError("Value is not JSON serializable");
  return ArrayBuffer.fromString(text);
}

export function decode(data: ArrayBuffer): unknown {
  return JSON.parse(String.fromArrayBuffer(data));
}
