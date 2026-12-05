import { decode as decodeCBOR, encode as encodeCBOR } from "cbor";
import { createCodec } from "cdr";

export type Codec = "cbor" | "cdr";

export interface Snapshot {
  sequence: number;
  accelerometer: { x: number; y: number; z: number };
  ball: { x: number; y: number };
}

const SCALE = 1024;
const VERSION = 1;
const CDR_IMU = 0x49; // 'I'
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

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number");
  return value;
}

function acceleration(value: number): number {
  // CBOR preserves negative zero as a float, but these fields are integers.
  return (
    Math.round(Math.max(-32, Math.min(32767 / SCALE, finite(value))) * SCALE) +
    0
  );
}

function position(value: number): number {
  return Math.round(Math.max(0, Math.min(1, finite(value))) * 65535);
}

export function prepareSnapshot(
  { sequence, accelerometer, ball }: Snapshot,
  codec: Codec = "cbor",
) {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 65535)
    throw new RangeError("sequence must be uint16");
  sequence += 0;
  const ax = acceleration(accelerometer.x);
  const ay = acceleration(accelerometer.y);
  const az = acceleration(accelerometer.z);
  const bx = position(ball.x);
  const by = position(ball.y);
  return {
    data:
      codec === "cdr"
        ? cdr.encode({
            kind: CDR_IMU,
            version: VERSION,
            sequence,
            ax,
            ay,
            az,
            bx,
            by,
          })
        : encodeCBOR(["imu", VERSION, sequence, ax, ay, az, bx, by]),
    snapshot: snapshotFromFields(sequence, ax, ay, az, bx, by),
  };
}

function inRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function decode(
  buffer: ArrayBuffer,
  codec: Codec = "cbor",
): Snapshot | undefined {
  if (!(buffer instanceof ArrayBuffer)) return undefined;
  if (codec === "cdr") {
    const fields = cdr.tryDecode(buffer);
    if (!fields || fields.kind !== CDR_IMU || fields.version !== VERSION)
      return undefined;
    const { sequence, ax, ay, az, bx, by } = fields;
    return snapshotFromFields(sequence, ax, ay, az, bx, by);
  }
  // The CBOR snapshot is an array with a minimum wire size of 12 bytes.
  if (buffer.byteLength < 12 || buffer.byteLength > 24) return undefined;
  if ((new Uint8Array(buffer, 0, 1)[0] & 0xe0) !== 0x80) return undefined;
  let fields: unknown;
  try {
    fields = decodeCBOR(buffer);
  } catch {
    return undefined;
  }
  if (!Array.isArray(fields) || fields.length !== 8) return undefined;
  const [type, version, sequence, ax, ay, az, bx, by] = fields;
  if (
    type !== "imu" ||
    version !== VERSION ||
    !inRange(sequence, 0, 65535) ||
    !inRange(ax, -32768, 32767) ||
    !inRange(ay, -32768, 32767) ||
    !inRange(az, -32768, 32767) ||
    !inRange(bx, 0, 65535) ||
    !inRange(by, 0, 65535)
  )
    return undefined;
  return snapshotFromFields(sequence, ax, ay, az, bx, by);
}

function snapshotFromFields(
  sequence: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
): Snapshot {
  return {
    sequence,
    accelerometer: { x: ax / SCALE, y: ay / SCALE, z: az / SCALE },
    ball: { x: bx / 65535, y: by / 65535 },
  };
}
