import { decode as decodeCBOR, encode as encodeCBOR } from "cbor";
import { createArrayCodec } from "imu-sync/array";

export const name = "cbor";
export const { encode, decode } = createArrayCodec(encodeCBOR, (buffer) => {
  if (buffer.byteLength < 12 || buffer.byteLength > 24) return undefined;
  if ((new Uint8Array(buffer, 0, 1)[0] & 0xe0) !== 0x80) return undefined;
  return decodeCBOR(buffer);
});
