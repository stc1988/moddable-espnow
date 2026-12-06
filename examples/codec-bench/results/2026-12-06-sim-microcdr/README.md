# CDR JS / Micro CDR — simulator 2026-12-06

Micro CDR v2.0.2 native binding versus the retained 7-scalar JS implementation,
measured in the same XS VM on the host simulator (debug `-dl`). These are **not
ESP32 performance measurements**.

Microseconds per whole payload, five-round medians:

| Case      | JS encode | Native encode | Speedup | JS decode | Native decode | Speedup |
| --------- | --------: | ------------: | ------: | --------: | ------------: | ------: |
| integer6  |     25.14 |         10.23 |   2.46× |     34.60 |         11.32 |   3.06× |
| float6    |     21.35 |          9.73 |   2.19× |     36.63 |         12.22 |   3.00× |
| integer48 |    120.48 |         26.15 |   4.61× |    214.01 |         36.06 |   5.93× |

All 96 benchmark inputs passed exact wire parity and round-trip validation. The
separate native suite passed **3,368 assertions**, including forced-GC codec reuse,
512 bounded random frames, UTF-8 rejection, nested containers and safe-int64 limits.
The suite used the simulator's default memory settings. All 60 timed jobs and six
summaries completed, and both collector sessions exited normally with code 0.

32 inputs/case, 256 warm-up calls, 128-call batches, at least 200 ms active time per
job, five rounds with reversed implementation order on alternate rounds. Timing
includes loops, checksum and in-batch GC; logs and timer waits are excluded. Both
implementations and all jobs share the VM. Sizes: integer6 16 B, float6 28 B,
integer48 100 B. Integer48 timing is for all 48 fields, not divided by eight.
Baseline/load/recovery instrument snapshots are in the raw logs; they do not
measure native malloc peaks or prove long-term leak freedom.

Also validated: CoreS3 (`esp32/m5stack_cores3`) debug build with ESP-IDF 6.1, and an
independent minimal ESP-IDF ESP32-S3 application using the local CMake component.
Neither application was flashed. `npm test` passed 75 tests, TypeScript (including
schema inference checks) passed, and Biome passed on changed authored code/docs.
The repository-wide Biome check still reports formatting in existing documents,
recorded results and pristine vendor README files, plus existing unused parameters.

Runtime `.ts`/`.c`/`.h` and manifest hashes match the collector metadata. Documentation
and provenance JSON formatting was adjusted afterward without runtime code changes.
Host/SDK/source hashes are recorded in `metadata.json`; raw sessions, build logs
and the runtime source snapshot accompany this record. No release, hardware runtime,
radio/display load or session-to-session reproducibility claim is made.

Reproduce with `node examples/codec-bench/cdr-compare/collect.mjs`.

Guidance consulted: installed SDK AGENTS.md; Binary (index / UTF-8 errors), Optimizing
Embedded JavaScript (index / Know Where to Optimize), Time (index / Get Microseconds),
XS in C (native functions, slots, host hooks, garbage collection and memory safety),
manifest specification; Micro CDR v2.0.2 public header and implementation. No dedicated
Guide for XS native bindings was found; XS in C and current native modules were used.
The Time Guide's `microsecondsjson` path differs from the installed implementation;
the benchmark uses the existing `modules/base/microseconds` manifest.
