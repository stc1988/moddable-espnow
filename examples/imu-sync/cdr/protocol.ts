import { createCodec } from "cdr";
import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields } from "imu-sync";
import { CDR_FIELDS, readFields, VERSION } from "imu-sync/schema";

export const name = "cdr";
const CDR_KIND = 0x49; // CDR discriminator is independent of the CBOR headers.
const cdr = createCodec([
  ["kind", "uint8"],
  ["version", "uint8"],
  ...CDR_FIELDS,
]);

export function encode(fields: Fields): ArrayBuffer {
  const [sequence, ax, ay, az, bx, by] = fields;
  return cdr.encode({
    kind: CDR_KIND,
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
  const message = cdr.tryDecode(buffer);
  if (!message || message.kind !== CDR_KIND || message.version !== VERSION)
    return undefined;
  const fields = readFields(CDR_FIELDS.map(([name]) => message[name]));
  return fields ? snapshotFromFields(fields) : undefined;
}
