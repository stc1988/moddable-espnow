import { decode as decodeCBOR, encode as encodeCBOR } from "cbor";
import { createArrayProtocol } from "imu-sync/array-protocol";
import { decodePacket } from "imu-sync/cbor-packet";

export const name = "cbor";
export const { encode, decode } = createArrayProtocol(
  encodeCBOR,
  (buffer) => decodePacket(buffer, decodeCBOR),
  true,
);
