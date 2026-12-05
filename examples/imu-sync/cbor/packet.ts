import { CBOR_MAX_BYTES, NUMERIC_CBOR_MIN_BYTES } from "imu-sync/schema";

export function decodePacket(
  buffer: ArrayBuffer,
  decode: (buffer: ArrayBuffer) => unknown,
): unknown {
  if (
    buffer.byteLength < NUMERIC_CBOR_MIN_BYTES ||
    buffer.byteLength > CBOR_MAX_BYTES
  )
    return undefined;
  if ((new Uint8Array(buffer, 0, 1)[0] & 0xe0) !== 0x80) return undefined;
  return decode(buffer);
}
