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

## Recorded results

- [CoreS3 hardware comparison](../results/2026-12-06-cores3-microcdr/README.md): native checks and five-round comparison on ESP32-S3.
- [Simulator comparison](../results/2026-12-06-sim-microcdr/README.md).

The original collector has a 180-second limit per app, including build and flash.
The hardware record includes the temporary collector with a 600-second deadline
used to finish all rounds; the application and benchmark settings are unchanged.
