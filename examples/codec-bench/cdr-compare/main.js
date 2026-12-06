import { createCodec } from "cdr";
import { createCodec as createJS } from "cdr/js";
import Time from "time";
import Timer from "timer";

const SAMPLE_COUNT = 32;
const ROUNDS = 5;
const ACTIVE_US = 200000;
const BATCH = 128;

const results = [];
let checksum = 0;

function integers(i) {
  return [i * 2114, i * 2114 - 32768, 1 - i, 1024, i * 127, 65535 - i * 2114];
}
function sample(kind, i) {
  const a = integers(i);
  if (kind === "float6")
    return [
      a[0],
      Math.fround(a[1] / 1024),
      Math.fround(a[2] / 1024),
      Math.fround(1.2345 + i / 100),
      Math.fround(a[4] / 65535),
      Math.fround(a[5] / 65535),
    ];
  if (kind === "integer48")
    return Array.from({ length: 8 }, (_, j) => integers((i + j) % 32)).flat();

  return a;
}
function emit(event) {
  trace(`CDR_BENCH ${JSON.stringify(event)}\n`);
}

const jobs = [];
for (const kind of ["integer6", "float6", "integer48"]) {
  const types =
    kind === "float6"
      ? ["uint16", "float32", "float32", "float32", "float32", "float32"]
      : ["uint16", "int16", "int16", "int16", "uint16", "uint16"];
  const count = kind === "integer48" ? 48 : 6;
  const schema = Array.from({ length: count }, (_, i) => [
    `v${i}`,
    types[i % 6],
  ]);
  const js = createJS(schema),
    microcdr = createCodec(schema);
  const codecs = [
    { name: "js", ...js },
    { name: "microcdr", ...microcdr },
  ];
  const values = Array.from({ length: SAMPLE_COUNT }, (_, i) =>
    Object.fromEntries(sample(kind, i).map((n, j) => [`v${j}`, n])),
  );
  const payloads = values.map(js.encode);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const expected = new Uint8Array(payloads[i]).toHex();
    if (
      new Uint8Array(microcdr.encode(values[i])).toHex() !==
      new Uint8Array(payloads[i]).toHex()
    )
      throw new Error(`Wire mismatch ${kind}:${i}`);
    for (const codec of codecs)
      if (
        new Uint8Array(js.encode(codec.decode(payloads[i]))).toHex() !==
        expected
      )
        throw new Error(`Roundtrip mismatch ${codec.name} ${kind}:${i}`);
  }
  emit({
    event: "validated",
    case: kind,
    samples: SAMPLE_COUNT,
    size_mean:
      payloads.reduce((sum, data) => sum + data.byteLength, 0) / SAMPLE_COUNT,
  });
  for (let round = 0; round < ROUNDS; round++)
    for (const direction of ["encode", "decode"])
      for (const codec of round % 2 ? [...codecs].reverse() : codecs)
        jobs.push({
          kind,
          round,
          direction,
          codec,
          inputs: direction === "encode" ? values : payloads,
        });
}
emit({
  event: "start",
  rounds: ROUNDS,
  active_us: ACTIVE_US,
  batch: BATCH,
  scope:
    "same XS VM, debug build; numeric inputs match data-shapes benchmark; no radio/display",
});

function runJob(index) {
  if (index === jobs.length) {
    for (const kind of ["integer6", "float6", "integer48"])
      for (const direction of ["encode", "decode"]) {
        const median = (codec) => {
          const values = results
            .filter(
              (r) =>
                r.case === kind &&
                r.direction === direction &&
                r.codec === codec,
            )
            .map((r) => r.us_per_payload)
            .sort((a, b) => a - b);
          return values[Math.floor(values.length / 2)];
        };
        const jsTime = median("js"),
          nativeTime = median("microcdr");
        emit({
          event: "summary",
          case: kind,
          direction,
          js_us: jsTime,
          microcdr_us: nativeTime,
          speedup: jsTime / nativeTime,
        });
      }
    emit({ event: "done", checksum });
    return;
  }
  const { kind, round, direction, codec, inputs } = jobs[index];
  const operation = codec[direction];
  // Warm each operation before measuring it. Trace and timer waits are excluded.
  for (let i = 0; i < 256; i++) operation(inputs[i % SAMPLE_COUNT]);
  let active = 0,
    ops = 0;
  Timer.repeat((timer) => {
    const start = Time.microseconds;
    for (let i = 0; i < BATCH; i++) {
      const value = operation(inputs[(ops + i) % SAMPLE_COUNT]);
      checksum =
        (checksum + (direction === "encode" ? value.byteLength : value.v0)) &
        0x7fffffff;
    }
    active += Time.microseconds - start;
    if (!Number.isFinite(active))
      throw new Error("Microsecond timer unavailable");
    ops += BATCH;
    if (active < ACTIVE_US) return;
    Timer.clear(timer);
    const result = {
      event: "result",
      case: kind,
      round,
      direction,
      codec: codec.name,
      ops,
      active_us: active,
      us_per_payload: active / ops,
    };
    results.push(result);
    emit(result);
    Timer.set(() => runJob(index + 1), 10);
  }, 1);
}
// Leave time for baseline instrument snapshots after connection/validation.
Timer.set(() => runJob(0), 5000);
