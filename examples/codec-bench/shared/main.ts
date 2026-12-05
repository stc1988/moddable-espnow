import { decode, encode, name } from "bench-codec";
import Time from "time";
import Timer from "timer";

const SAMPLE_COUNT = 32;
const PASSES_PER_BATCH = 8;
const BATCH_OPERATIONS = SAMPLE_COUNT * PASSES_PER_BATCH;
const STABILIZE_MS = 5000;
const BASELINE_MS = 5000;
const LOAD_MS = 10000;
const RECOVERY_MS = 5000;

function now(): number {
  const value = Time.microseconds;
  if (value === undefined) throw new Error("Microsecond timer is unavailable");
  return value;
}

const started = now();

function tracePhase(label: string, state: "start" | "end", details = "") {
  const elapsed = (now() - started) / 1000;
  trace(`phase=${label} ${state} t_ms=${elapsed.toFixed(2)}${details}\n`);
}

// The same named fields and values go through each codec.
const samples = Array.from({ length: SAMPLE_COUNT }, (_, index) => ({
  sequence: index * 2114,
  ax: index * 2114 - 32768,
  ay: 1 - index,
  az: 1024,
  bx: index * 127,
  by: 65535 - index * 2114,
}));

// Prepare the decode inputs and check every round trip before timing.
const payloads = samples.map((sample) => {
  const payload = encode(sample);
  const value = decode(payload) as Partial<typeof sample> | null;
  if (
    value?.sequence !== sample.sequence ||
    value.ax !== sample.ax ||
    value.ay !== sample.ay ||
    value.az !== sample.az ||
    value.bx !== sample.bx ||
    value.by !== sample.by
  )
    throw new Error(`Round trip failed for sample ${sample.sequence}`);
  return payload;
});

const sizes = payloads.map((payload) => payload.byteLength);
const meanSize = sizes.reduce((sum, size) => sum + size, 0) / SAMPLE_COUNT;
trace(`Codec: ${name}, samples: ${SAMPLE_COUNT}\n`);
trace(
  `Payload: ${Math.min(...sizes)}–${Math.max(...sizes)} B, mean ${meanSize.toFixed(2)} B\n`,
);

function observeIdle(label: string, duration: number, done: () => void) {
  tracePhase(label, "start", ` duration_ms=${duration}`);
  Timer.set(() => done(), duration);
}

function measure<T>(
  label: string,
  inputs: readonly T[],
  operation: (value: T) => unknown,
  done: () => void,
) {
  let operations = 0;
  let active = 0;
  tracePhase(label, "start", ` duration_ms=${LOAD_MS}`);
  const phaseStart = now();
  Timer.repeat((timer) => {
    const start = now();
    for (let pass = 0; pass < PASSES_PER_BATCH; pass++) {
      for (const input of inputs) operation(input);
    }
    const end = now();
    active += end - start;
    operations += BATCH_OPERATIONS;
    const wall = end - phaseStart;
    if (wall < LOAD_MS * 1000) return;
    Timer.clear(timer);
    tracePhase(
      label,
      "end",
      ` ops=${operations} wall_ms=${(wall / 1000).toFixed(2)}` +
        ` active_ms=${(active / 1000).toFixed(2)} us_per_op=${(active / operations).toFixed(2)}` +
        ` ops_per_s=${((operations * 1000000) / wall).toFixed(2)}`,
    );
    done();
  }, 1);
}

function measureDecode() {
  measure("decode", payloads, decode, () => {
    observeIdle("decode-recovery", RECOVERY_MS, () =>
      tracePhase("done", "start"),
    );
  });
}

function measureEncode() {
  measure("encode", samples, encode, () => {
    observeIdle("encode-recovery", RECOVERY_MS, measureDecode);
  });
}

observeIdle("stabilize", STABILIZE_MS, () => {
  observeIdle("baseline", BASELINE_MS, measureEncode);
});
