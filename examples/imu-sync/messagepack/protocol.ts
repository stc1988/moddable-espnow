import { createArrayProtocol } from "imu-sync/array-protocol";
import * as messagepack from "messagepack";

export const name = "messagepack";
export const { encode, decode } = createArrayProtocol(
  messagepack.encode,
  messagepack.decode,
);
