import { configure, decode, encode, name } from "bench-codec";
import config from "mc/config";
import Time from "time";
import Timer from "timer";

const SAMPLE_COUNT = 32;
const stringMode = config.benchCases === "strings";
const cases = stringMode
  ? ["ascii64", "unicode64", "mixed6"]
  : ["integer6", "float6", "integer48"];
const started = Time.microseconds;
let checksum = 0;
function now() {
  return Time.microseconds;
}
function phase(label, detail = "") {
  trace(
    `phase=${label} start t_ms=${((now() - started) / 1000).toFixed(2)}${detail}\n`,
  );
}
function emit(value) {
  trace(`BENCH ${JSON.stringify({ codec: name, ...value })}\n`);
}
function integers(i) {
  return [i * 2114, i * 2114 - 32768, 1 - i, 1024, i * 127, 65535 - i * 2114];
}
function sample(kind, i) {
  const a = integers(i);
  if (kind === "ascii64")
    return [i, `sensor-${i.toString(16).padStart(2, "0")}-`.padEnd(64, "x")];
  if (kind === "unicode64")
    return [i, "温度😀".repeat(6) + i.toString(16).padStart(4, "0")];
  if (kind === "mixed6")
    return [
      i,
      `sensor-${i.toString(16).padStart(2, "0")}`,
      a[1],
      "正常😀",
      Math.fround(1.25 + i / 16),
      "温度センサー",
    ];
  if (kind === "float6")
    return [
      a[0],
      Math.fround(a[1] / 1024),
      Math.fround(a[2] / 1024),
      Math.fround(1.2345 + i / 100),
      Math.fround(a[4] / 65535),
      Math.fround(a[5] / 65535),
    ];
  if (kind === "integer48") {
    const values = [];
    for (let j = 0; j < 8; j++) values.push(...integers((i + j) % 32));
    return values;
  }
  return a;
}
function idle(label, done) {
  phase(label);
  Timer.set(done, 5000);
}
function measure(kind, direction, inputs, operation, done) {
  const records = kind === "integer48" ? 8 : 1;
  const batch = 8 / records;
  let ops = 0,
    active = 0,
    index = 0;
  phase(`${kind}:${direction}`);
  const began = now();
  Timer.repeat((timer) => {
    const t0 = now();
    for (let j = 0; j < batch; j++) {
      const output = operation(inputs[index]);
      checksum =
        (checksum + (direction === "encode" ? output.byteLength : output[0])) &
        0x7fffffff;
      index = (index + 1) % SAMPLE_COUNT;
    }
    const t1 = now();
    active += t1 - t0;
    ops += batch;
    if (t1 - began < 10000000) return;
    Timer.clear(timer);
    const wall = t1 - began;
    emit({
      event: "result",
      case: kind,
      direction,
      ops,
      records_per_payload: records,
      wall_ms: wall / 1000,
      active_ms: active / 1000,
      us_per_op: active / ops,
      us_per_record: active / ops / records,
      ops_per_s: (ops * 1000000) / wall,
      checksum,
    });
    done();
  }, 1);
}
function runCase(caseIndex) {
  if (caseIndex === cases.length) {
    phase("done");
    return;
  }
  const kind = cases[caseIndex];
  configure(kind);
  const inputs = Array.from({ length: SAMPLE_COUNT }, (_, i) =>
    sample(kind, i),
  );
  const payloads = [];
  let validationIndex = 0;
  phase(`${kind}:validate`);
  Timer.repeat((timer) => {
    const input = inputs[validationIndex];
    const encoded = encode(input),
      decoded = decode(encoded);
    if (!Array.isArray(decoded) || decoded.length !== input.length)
      throw new Error(`Roundtrip shape failed ${kind}`);
    for (let j = 0; j < input.length; j++)
      if (!Object.is(decoded[j], input[j]))
        throw new Error(
          `Roundtrip value failed ${kind} ${validationIndex}:${j}`,
        );
    payloads.push(encoded);
    if (++validationIndex < SAMPLE_COUNT) return;
    Timer.clear(timer);
    const sizes = payloads.map((p) => p.byteLength);
    emit({
      event: "validated",
      case: kind,
      samples: SAMPLE_COUNT,
      values_per_payload: inputs[0].length,
      records_per_payload: kind === "integer48" ? 8 : 1,
      size_min: Math.min(...sizes),
      size_max: Math.max(...sizes),
      size_mean: sizes.reduce((a, b) => a + b, 0) / SAMPLE_COUNT,
      first_input: inputs[0],
      ...(stringMode
        ? { first_wire: Array.from(new Uint8Array(payloads[0])) }
        : {}),
    });
    idle(`${kind}:stabilize`, () => {
      idle(`${kind}:baseline`, () => {
        measure(kind, "encode", inputs, encode, () => {
          idle(`${kind}:encode-recovery`, () => {
            measure(kind, "decode", payloads, decode, () => {
              idle(`${kind}:decode-recovery`, () => runCase(caseIndex + 1));
            });
          });
        });
      });
    });
  }, 1);
}
trace(`Codec: ${name}, characteristic benchmark, microseconds=${now()}\n`);
runCase(0);
