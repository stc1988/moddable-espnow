# CDR JS / Micro CDR comparison

Run from the repository root:

```sh
node examples/codec-bench/cdr-compare/collect.mjs
```

The collector first runs `tests/cdr-native` using the actual XS/C implementation,
then compares `cdr/js` (the former 7-scalar JS implementation) with `cdr` (Micro
CDR native). The optional first argument selects a target, e.g.
`esp32/m5stack_cores3`; that builds and flashes the device. Simulator is the default.
ESP32 requires an initialized ESP-IDF environment.

Three cases use 32 inputs each: integer6, one integer plus five float32 values,
and integer48. Inputs are named-field records. Both implementations use the same
schema, exact output bytes, payloads and decoded values. Sizes are 16, 28 and
100 B. Larger structures added by the native implementation are covered by its
separate tests, not compared with the limited JS implementation.

Each direction has five rounds with alternating implementation order, 256 warm-up
calls, and batches of 128 until at least 200 ms active time. Reported microseconds
are per **whole payload**, including loops, checksum and in-batch GC, excluding
logs and timer waits. The collector records baseline/load/recovery instruments,
metadata, source hashes, raw logs and results under the ignored `logs` directory.

Only completed runs with six summaries are accepted. Expected exceptions from
negative tests are logged; aborts and debugger breaks fail the run. Simulator
measurements describe host XS performance and do not establish ESP32 speed,
release performance, radio throughput, native malloc peaks or long-term leaks.

## Reference and data policy

Consult the [codec benchmark skill](../../../skills/moddable-codec-bench/SKILL.md)
before measuring. Read the retained findings in [codec performance](../../../modules/codec/PERFORMANCE.md).
The collector separates the build/connection deadline (12 minutes) from runtime
(10 minutes on hardware, 3 minutes on simulator). This avoids truncating hardware
rounds to fit a build-inclusive timeout; application timing remains unchanged.

Raw logs and JSON summaries are temporary working data under the ignored `logs/`
directory. Update codec documentation with validated findings and conditions;
do not commit dated result archives, build outputs, or source snapshots.
