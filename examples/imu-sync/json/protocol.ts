import { createArrayProtocol } from "imu-sync/array-protocol";
import * as json from "json";

export const name = "json";
export const { encode, decode } = createArrayProtocol(json.encode, json.decode);
