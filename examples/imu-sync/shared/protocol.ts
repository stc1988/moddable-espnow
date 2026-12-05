import type { Fields } from "imu-sync/schema";
import { FIELD_RANGES } from "imu-sync/schema";

export type { Fields } from "imu-sync/schema";
export { VERSION } from "imu-sync/schema";

// Application state and physical units belong here, outside the wire schema.
export interface Snapshot {
  sequence: number;
  accelerometer: { x: number; y: number; z: number };
  ball: { x: number; y: number };
}

const ACCELERATION_SCALE = 1024; // Quantized counts per g.
const POSITION_SCALE = 65535; // Normalized 0..1 position to uint16.
const [SEQUENCE_MIN, SEQUENCE_MAX] = FIELD_RANGES[0];
const [ACCELERATION_MIN, ACCELERATION_MAX] = FIELD_RANGES[1];

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number");
  return value;
}

function acceleration(value: number): number {
  return (
    Math.round(
      Math.max(
        ACCELERATION_MIN / ACCELERATION_SCALE,
        Math.min(ACCELERATION_MAX / ACCELERATION_SCALE, finite(value)),
      ) * ACCELERATION_SCALE,
    ) + 0
  );
}

function position(value: number): number {
  return (
    Math.round(Math.max(0, Math.min(1, finite(value))) * POSITION_SCALE) + 0
  );
}

export function quantizeSnapshot({
  sequence,
  accelerometer,
  ball,
}: Snapshot): Fields {
  if (
    !Number.isInteger(sequence) ||
    sequence < SEQUENCE_MIN ||
    sequence > SEQUENCE_MAX
  )
    throw new RangeError("sequence must be uint16");
  return [
    sequence + 0,
    acceleration(accelerometer.x),
    acceleration(accelerometer.y),
    acceleration(accelerometer.z),
    position(ball.x),
    position(ball.y),
  ];
}

export function snapshotFromFields([
  sequence,
  ax,
  ay,
  az,
  bx,
  by,
]: Fields): Snapshot {
  return {
    sequence,
    accelerometer: {
      x: ax / ACCELERATION_SCALE,
      y: ay / ACCELERATION_SCALE,
      z: az / ACCELERATION_SCALE,
    },
    ball: { x: bx / POSITION_SCALE, y: by / POSITION_SCALE },
  };
}

export function prepareSnapshot(
  snapshot: Snapshot,
  encode: (fields: Fields) => ArrayBuffer,
) {
  const fields = quantizeSnapshot(snapshot);
  return { data: encode(fields), snapshot: snapshotFromFields(fields) };
}
