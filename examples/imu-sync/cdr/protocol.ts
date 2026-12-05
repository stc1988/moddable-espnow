import { createArrayCodec } from "cdr";
import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields } from "imu-sync";
import { CDR_FIELD_TYPES, readFields, VERSION } from "imu-sync/schema";

export const name = "cdr";
const CDR_KIND = 0x49; // CDR discriminator is independent of the CBOR headers.
const cdr = createArrayCodec(["uint8", "uint8", ...CDR_FIELD_TYPES]);

export function encode(fields: Fields): ArrayBuffer {
  return cdr.encode([CDR_KIND, VERSION, ...fields]);
}

export function decode(buffer: ArrayBuffer): Snapshot | undefined {
  const message = cdr.tryDecode(buffer);
  if (!message || message[0] !== CDR_KIND || message[1] !== VERSION)
    return undefined;
  const fields = readFields(message, 2);
  return fields ? snapshotFromFields(fields) : undefined;
}
