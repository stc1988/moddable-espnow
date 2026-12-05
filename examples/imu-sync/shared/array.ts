import type { Fields, Snapshot } from "imu-sync";
import { snapshotFromFields, VERSION } from "imu-sync";

type Message = [kind: "imu", version: number, ...Fields];

function inRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function createArrayCodec(
  encodeMessage: (message: Message) => ArrayBuffer,
  decodeMessage: (buffer: ArrayBuffer) => unknown,
) {
  return {
    encode(fields: Fields): ArrayBuffer {
      return encodeMessage(["imu", VERSION, ...fields]);
    },
    decode(buffer: ArrayBuffer): Snapshot | undefined {
      if (!(buffer instanceof ArrayBuffer)) return undefined;
      let message: unknown;
      try {
        message = decodeMessage(buffer);
      } catch {
        return undefined;
      }
      if (!Array.isArray(message) || message.length !== 8) return undefined;
      const [kind, version, sequence, ax, ay, az, bx, by] = message;
      if (
        kind !== "imu" ||
        version !== VERSION ||
        !inRange(sequence, 0, 65535) ||
        !inRange(ax, -32768, 32767) ||
        !inRange(ay, -32768, 32767) ||
        !inRange(az, -32768, 32767) ||
        !inRange(bx, 0, 65535) ||
        !inRange(by, 0, 65535)
      )
        return undefined;
      return snapshotFromFields([sequence, ax, ay, az, bx, by]);
    },
  };
}
