import { decode as decodeCBOR, encodeNumbers } from "cbor";
import { createNumericArrayProtocol } from "imu-sync/array-protocol";
import { decodePacket } from "imu-sync/cbor-packet";

export const name = "cbor-numbers";
export const { encode, decode } = createNumericArrayProtocol(
  encodeNumbers,
  (buffer) => decodePacket(buffer, decodeCBOR),
);
