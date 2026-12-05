// CBOR array ["imu", 1, sequence, ax, ay, az, bx, by].
import { decode as decodeCBOR, encode as encodeCBOR } from "cbor";

const SCALE = 1024;

function finite(value) {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number");
  return value;
}

function acceleration(value) {
  // CBOR preserves negative zero as a float, but these fields are integers.
  return (
    Math.round(Math.max(-32, Math.min(32767 / SCALE, finite(value))) * SCALE) +
    0
  );
}

function position(value) {
  return Math.round(Math.max(0, Math.min(1, finite(value))) * 65535);
}

export function prepareSnapshot({ sequence, accelerometer, ball }) {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 65535)
    throw new RangeError("sequence must be uint16");
  sequence += 0;
  const ax = acceleration(accelerometer.x);
  const ay = acceleration(accelerometer.y);
  const az = acceleration(accelerometer.z);
  const bx = position(ball.x);
  const by = position(ball.y);
  return {
    data: encodeCBOR(["imu", 1, sequence, ax, ay, az, bx, by]),
    snapshot: snapshotFromFields(sequence, ax, ay, az, bx, by),
  };
}

function inRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function decode(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength > 24)
    return undefined;
  let fields;
  try {
    fields = decodeCBOR(buffer);
  } catch {
    return undefined;
  }
  if (!Array.isArray(fields) || fields.length !== 8) return undefined;
  const [type, version, sequence, ax, ay, az, bx, by] = fields;
  if (
    type !== "imu" ||
    version !== 1 ||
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

function snapshotFromFields(sequence, ax, ay, az, bx, by) {
  return {
    sequence,
    accelerometer: { x: ax / SCALE, y: ay / SCALE, z: az / SCALE },
    ball: { x: bx / 65535, y: by / 65535 },
  };
}
