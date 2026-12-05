export interface Snapshot {
  sequence: number;
  accelerometer: { x: number; y: number; z: number };
  ball: { x: number; y: number };
}

export type Fields = [
  sequence: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
];

const SCALE = 1024;
export const VERSION = 1;

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number");
  return value;
}

function acceleration(value: number): number {
  // Keep quantized zero in the integer representation.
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
  encode: (fields: Fields) => ArrayBuffer,
) {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 65535)
    throw new RangeError("sequence must be uint16");
  const fields: Fields = [
    sequence + 0,
    acceleration(accelerometer.x),
    acceleration(accelerometer.y),
    acceleration(accelerometer.z),
    position(ball.x),
    position(ball.y),
  ];
  return { data: encode(fields), snapshot: snapshotFromFields(fields) };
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
    accelerometer: { x: ax / SCALE, y: ay / SCALE, z: az / SCALE },
    ball: { x: bx / 65535, y: by / 65535 },
  };
}
