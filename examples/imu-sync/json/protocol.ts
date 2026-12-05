import { createArrayCodec } from "imu-sync/array";
import * as json from "json";

export const name = "json";
export const { encode, decode } = createArrayCodec(json.encode, json.decode);
