import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields } from "imu-sync";
import * as codec from "imu-sync/protobuf";
import { readFields, VERSION } from "imu-sync/schema";

export const name = "protobuf";
const KIND = 0x49;

export function encode(fields: Fields): ArrayBuffer {
  if (!readFields(fields)) throw new RangeError("Invalid IMU fields");
  const [sequence, ax, ay, az, bx, by] = fields;
  return codec.encode({
    kind: KIND,
    version: VERSION,
    sequence,
    ax,
    ay,
    az,
    bx,
    by,
  });
}

export function decode(buffer: ArrayBuffer): Snapshot | undefined {
  const m = codec.tryDecode(buffer);
  if (m?.kind !== KIND || m.version !== VERSION) return undefined;
  const fields = readFields([m.sequence, m.ax, m.ay, m.az, m.bx, m.by]);
  return fields ? snapshotFromFields(fields) : undefined;
}
