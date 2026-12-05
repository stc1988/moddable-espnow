import { createArrayCodec } from "imu-sync/array";
import * as messagepack from "messagepack";

export const name = "messagepack";
export const { encode, decode } = createArrayCodec(
  messagepack.encode,
  messagepack.decode,
);
