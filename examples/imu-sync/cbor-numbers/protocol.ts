import { decode as decodeCBOR, encodeNumbers } from "cbor";
import { createNumericArrayCodec } from "imu-sync/array";
import { decodePacket } from "imu-sync/cbor-packet";

export const name = "cbor-numbers";
export const { encode, decode } = createNumericArrayCodec(
  encodeNumbers,
  (buffer) => decodePacket(buffer, decodeCBOR),
);
