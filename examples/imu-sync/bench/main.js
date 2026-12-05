import { decode, encode, name } from "imu-bench/protocol";
import { snapshotFromFields } from "imu-sync";
import Time from "time";
import Timer from "timer";

// Full IMU payload benchmark. Keep the existing numeric-array baseline intact.
const inputs = Array.from({ length: 32 }, (_, i) => [
  i * 2114,
  i * 2114 - 32768,
  1 - i,
  1024,
  i * 127,
  65535 - i * 2114,
]);
const payloads = [];
const started = Time.microseconds;
let checksum = 0;
function phase(label) {
  trace(
    `phase=${label} start t_ms=${((Time.microseconds - started) / 1000).toFixed(2)}\n`,
  );
}
function emit(value) {
  trace(
    `BENCH ${JSON.stringify({ codec: `imu-${name}`, case: "imu-packet", ...value })}\n`,
  );
}
function idle(label, done) {
  phase(label);
  Timer.set(done, 5000);
}
function measure(direction, values, operation, done) {
  let index = 0;
  let ops = 0;
  let active = 0;
  phase(`imu-packet:${direction}`);
  const began = Time.microseconds;
  Timer.repeat((timer) => {
    const start = Time.microseconds;
    for (let j = 0; j < 8; j++) {
      const output = operation(values[index]);
      checksum =
        (checksum +
          (direction === "encode" ? output.byteLength : output.sequence)) &
        0x7fffffff;
      index = (index + 1) % inputs.length;
    }
    const end = Time.microseconds;
    active += end - start;
    ops += 8;
    if (end - began < 10000000) return;
    Timer.clear(timer);
    const wall = end - began;
    emit({
      event: "result",
      direction,
      ops,
      records_per_payload: 1,
      wall_ms: wall / 1000,
      active_ms: active / 1000,
      us_per_op: active / ops,
      us_per_record: active / ops,
      ops_per_s: (ops * 1000000) / wall,
      checksum,
    });
    done();
  }, 1);
}

phase("imu-packet:validate");
let index = 0;
Timer.repeat((timer) => {
  const fields = inputs[index];
  const data = encode(fields);
  const actual = decode(data);
  const expected = snapshotFromFields(fields);
  if (
    !actual ||
    actual.sequence !== expected.sequence ||
    !["x", "y", "z"].every((key) =>
      Object.is(actual.accelerometer[key], expected.accelerometer[key]),
    ) ||
    !["x", "y"].every((key) => Object.is(actual.ball[key], expected.ball[key]))
  )
    throw new Error(`IMU roundtrip failed: ${index}`);
  payloads.push(data);
  if (++index < inputs.length) return;
  Timer.clear(timer);
  const sizes = payloads.map((payload) => payload.byteLength);
  emit({
    event: "validated",
    samples: inputs.length,
    values_per_payload: 8,
    records_per_payload: 1,
    size_min: Math.min(...sizes),
    size_max: Math.max(...sizes),
    size_mean: sizes.reduce((a, b) => a + b, 0) / sizes.length,
    first_input: inputs[0],
  });
  idle("imu-packet:stabilize", () =>
    idle("imu-packet:baseline", () => {
      measure("encode", inputs, encode, () =>
        idle("imu-packet:encode-recovery", () => {
          measure("decode", payloads, decode, () =>
            idle("imu-packet:decode-recovery", () => phase("done")),
          );
        }),
      );
    }),
  );
}, 1);
