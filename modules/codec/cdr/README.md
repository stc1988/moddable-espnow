# Micro CDR integration

`cdr` uses eProsima Micro CDR v2.0.2, pinned to commit
`99672492c5ef9fc378a8835b0bce9b2f7fa41306`.
The upstream files under `vendor/microcdr` are unmodified. `UPSTREAM.json` records
their SHA-256 hashes. `microcdr-includes.h` is a local XS include-directory marker,
not an upstream file. `microcdr-config/ucdr/config.h` supplies the equivalent of
upstream's generated config, including compiler-detected machine endianness.

`microcdr-build.c` compiles the five upstream C files together. `cdr.c` owns the XS
binding and native schema plan; `cdr.ts` validates and snapshots schemas, infers
TypeScript types, converts UTF-8, and exposes the public API. Native buffers are
released on success and exceptions. Decode snapshots input before JS allocations;
native plans keep field names in a GC-managed array through a host mark hook.
Every read is bounds-checked before calling Micro CDR, including length prefixes.

For Moddable, include this directory's `manifest.json`. It compiles the vendored
sources directly on ESP32 and the desktop simulator, like the MPack integration.
No registry dependency, SDK edits, or CMake invocation is required.

For a separate ESP-IDF C/C++ application, this directory also works as a **local
component** through `CMakeLists.txt` and `idf_component.yml`. Point a local component
dependency at this directory, or add it to `EXTRA_COMPONENT_DIRS`. That component
exports `<ucdr/microcdr.h>` and compiles Micro CDR only, without the XS binding.
Do not link it a second time into a Moddable build already using `manifest.json`.

Micro CDR is Apache-2.0 licensed. Preserve upstream copyright notices and
[`vendor/microcdr/LICENSE`](vendor/microcdr/LICENSE), and include the license in
third-party notices accompanying distributed firmware. The local integration is
outside the upstream directory; upgrading should replace only the recorded
upstream files and regenerate the config/version metadata, followed by the XS
compatibility tests and benchmark.

The public schema types, bounds, wire format and examples are documented in
[the codec guide](../README.md#cdr). XCDR2, optional/union/map types and automatic
IDL generation are not implemented by this binding.
