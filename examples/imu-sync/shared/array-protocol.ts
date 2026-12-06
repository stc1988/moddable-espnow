// IMU array messages: headers, version and field validation, and Snapshot restoration.
import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields } from "imu-sync";
import {
  KIND,
  NUMERIC_KIND,
  NUMERIC_VERSION,
  readFields,
  VERSION,
} from "imu-sync/schema";

type Message = [kind: typeof KIND, version: number, ...Fields];

function reader(
  decodeMessage: (buffer: ArrayBuffer) => unknown,
  acceptNumeric: boolean,
) {
  return (buffer: ArrayBuffer): Snapshot | undefined => {
    if (!(buffer instanceof ArrayBuffer)) return undefined;
    let message: unknown;
    try {
      message = decodeMessage(buffer);
    } catch {
      return undefined;
    }
    if (!Array.isArray(message)) return undefined;
    const [kind, version] = message;
    if (
      !(kind === KIND && version === VERSION) &&
      !(acceptNumeric && kind === NUMERIC_KIND && version === NUMERIC_VERSION)
    )
      return undefined;
    const fields = readFields(message, 2);
    return fields ? snapshotFromFields(fields) : undefined;
  };
}

export function createArrayProtocol(
  encodeMessage: (message: Message) => ArrayBuffer,
  decodeMessage: (buffer: ArrayBuffer) => unknown,
  acceptNumeric = false,
) {
  return {
    encode(fields: Fields): ArrayBuffer {
      return encodeMessage([KIND, VERSION, ...fields]);
    },
    decode: reader(decodeMessage, acceptNumeric),
  };
}

// Numeric CBOR is opt-in for sending. Both CBOR receivers accept v1 and v2.
export function createNumericArrayProtocol(
  encodeMessage: (message: readonly number[]) => ArrayBuffer,
  decodeMessage: (buffer: ArrayBuffer) => unknown,
) {
  return {
    encode(fields: Fields): ArrayBuffer {
      return encodeMessage([NUMERIC_KIND, NUMERIC_VERSION, ...fields]);
    },
    decode: reader(decodeMessage, true),
  };
}
