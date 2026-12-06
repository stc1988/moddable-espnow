// IMU array messages: headers, version and field validation, and Snapshot restoration.
import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields } from "imu-sync";
import { KIND, readFields, VERSION } from "imu-sync/schema";

type Message = [kind: typeof KIND, version: number, ...Fields];

function reader(decodeMessage: (buffer: ArrayBuffer) => unknown) {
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
    if (kind !== KIND || version !== VERSION) return undefined;
    const fields = readFields(message, 2);
    return fields ? snapshotFromFields(fields) : undefined;
  };
}

export function createArrayProtocol(
  encodeMessage: (message: Message) => ArrayBuffer,
  decodeMessage: (buffer: ArrayBuffer) => unknown,
) {
  return {
    encode(fields: Fields): ArrayBuffer {
      return encodeMessage([KIND, VERSION, ...fields]);
    },
    decode: reader(decodeMessage),
  };
}
