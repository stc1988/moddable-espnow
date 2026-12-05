import { decode as decodeCBOR, encode as encodeCBOR } from "cbor";
import { createArrayCodec } from "imu-sync/array";
import { decodePacket } from "imu-sync/cbor-packet";

export const name = "cbor";
export const { encode, decode } = createArrayCodec(
  encodeCBOR,
  (buffer) => decodePacket(buffer, decodeCBOR),
  true,
);
