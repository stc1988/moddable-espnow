import { createCodec } from "cdr";
import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields, VERSION } from "imu-sync";

export const name = "cdr";
const KIND = 0x49; // 'I'
const cdr = createCodec([
  ["kind", "uint8"],
  ["version", "uint8"],
  ["sequence", "uint16"],
  ["ax", "int16"],
  ["ay", "int16"],
  ["az", "int16"],
  ["bx", "uint16"],
  ["by", "uint16"],
]);

export function encode([sequence, ax, ay, az, bx, by]: Fields): ArrayBuffer {
  return cdr.encode({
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
  const fields = cdr.tryDecode(buffer);
  if (!fields || fields.kind !== KIND || fields.version !== VERSION)
    return undefined;
  const { sequence, ax, ay, az, bx, by } = fields;
  return snapshotFromFields([sequence, ax, ay, az, bx, by]);
}
