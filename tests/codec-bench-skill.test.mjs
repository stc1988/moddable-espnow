import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const analyzer = join(
  root,
  "skills/moddable-codec-bench/scripts/analyze-native.py",
);
function fixture() {
  const rows = [];
  const record = (ms, type, text) => rows.push({ ms, type, text });
  const emit = (ms, value) =>
    record(ms, "stdout", `CDR_BENCH ${JSON.stringify(value)}`);
  emit(0, { event: "validated", case: "integer6", samples: 32 });
  emit(1, { event: "start", rounds: 5, active_us: 200000 });
  for (let round = 0; round < 5; round++) {
    for (const direction of ["encode", "decode"]) {
      for (const codec of ["js", "microcdr"]) {
        const us = (direction === "encode" ? 100 : 200) + round * 10;
        const value = codec === "js" ? us : us / 2;
        emit(100 + round, {
          event: "result",
          case: "integer6",
          direction,
          codec,
          round,
          ops: 10000,
          active_us: value * 10000,
          us_per_payload: value,
        });
      }
    }
  }
  for (const [ms, count, chunk] of [
    [2000, 1, 100],
    [3500, 1, 999],
    [7000, 2, 200],
  ]) {
    record(ms, "stdout", `  Chunk used              ${chunk} / 1000 bytes`);
    record(ms, "stdout", `  (Captured ${count} snapshots)`);
  }
  emit(9000, {
    event: "summary",
    case: "integer6",
    direction: "encode",
    js_us: 120,
    microcdr_us: 60,
    speedup: 2,
  });
  emit(9001, {
    event: "summary",
    case: "integer6",
    direction: "decode",
    js_us: 220,
    microcdr_us: 110,
    speedup: 2,
  });
  emit(10000, { event: "done" });
  record(12000, "stdout", "  Chunk used              150 / 1000 bytes");
  record(12000, "stdout", "  (Captured 3 snapshots)");
  record(13000, "input", "quit");
  record(13001, "exit", JSON.stringify({ code: 0, done: true }));
  return rows;
}
function analyze(t, rows) {
  const directory = mkdtempSync(join(tmpdir(), "codec-skill-analysis-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "benchmark.jsonl");
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n"));
  return spawnSync("python3", [analyzer, file, "--marker", "CDR_BENCH"], {
    encoding: "utf8",
  });
}

test("native analysis recomputes medians and deduplicates resource observations", (t) => {
  const result = analyze(t, fixture());
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.summaries.length, 2);
  assert.equal(report.resources.baseline.samples, 1);
  assert.equal(report.resources.baseline.metrics["Chunk used"].max, 100);
  assert.equal(report.resources.workload.metrics["Chunk used"].max, 200);
  assert.equal(report.resources.recovery.metrics["Chunk used"].max, 150);
});

test("native analysis refuses incomplete rounds, false summaries and premature errors", (t) => {
  const missing = fixture();
  missing.splice(
    missing.findIndex((r) => r.text.includes('"event":"result"')),
    1,
  );
  assert.notEqual(analyze(t, missing).status, 0);
  const wrong = fixture();
  const summary = wrong.find((r) => r.text.includes('"event":"summary"'));
  summary.text = summary.text.replace('"microcdr_us":60', '"microcdr_us":61');
  assert.notEqual(analyze(t, wrong).status, 0);
  const incomplete = fixture();
  incomplete.at(-1).text = JSON.stringify({
    code: null,
    done: false,
    failure: "Timed out",
  });
  assert.notEqual(analyze(t, incomplete).status, 0);
  const earlyError = fixture();
  earlyError.splice(-2, 0, {
    ms: 12999,
    type: "stderr",
    text: "Error opening network: -1",
  });
  earlyError.at(-1).text = JSON.stringify({ code: 2, done: true });
  assert.notEqual(analyze(t, earlyError).status, 0);
  const quitError = fixture();
  quitError.splice(-1, 0, {
    ms: 13000,
    type: "stderr",
    text: "Error opening network: -1",
  });
  quitError.at(-1).text = JSON.stringify({ code: 2, done: true });
  assert.equal(analyze(t, quitError).status, 0);
});

test("comparison collectors forward target and wait for debugger rather than esptool", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "codec-skill-collector-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls = join(directory, "calls.jsonl");
  writeFileSync(
    join(directory, "mcconfig"),
    `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(process.env.CODEC_FIXTURE_CALLS, JSON.stringify(process.argv.slice(2)) + "\\n");
const cdr = process.cwd().includes("cdr");
const checks = process.cwd().includes("/tests/");
let connected = false;
console.log("Connected to ESP32-S3 on fixture-port:");
process.stdin.setEncoding("utf8");
process.stdin.on("data", (text) => {
  if (text.includes("info threads") && !connected) process.exit(9);
  if (text.includes("quit")) process.exit(0);
});
setTimeout(() => {
  connected = true;
  console.log('[Thread 1] Connected to "fixture"');
  if (checks) console.log(cdr ? "CDR_TESTS_DONE" : "MPACK_TESTS_DONE");
  else {
    const marker = cdr ? "CDR_BENCH" : "MPACK_BENCH";
    for (let i = 0; i < (cdr ? 6 : 8); i++) console.log(marker + ' {"event":"summary"}');
    console.log(marker + ' {"event":"done"}');
  }
}, 100);
`,
    { mode: 0o755 },
  );
  for (const codec of ["messagepack"]) {
    const output = execFileSync(
      process.execPath,
      [
        join(root, `examples/codec-bench/${codec}-compare/collect.mjs`),
        "fixture-target",
      ],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 20000,
        env: {
          ...process.env,
          // The fake mcconfig needs only a Git checkout for SDK metadata.
          MODDABLE: root,
          PATH: `${directory}:${process.env.PATH}`,
          CODEC_FIXTURE_CALLS: calls,
        },
      },
    );
    const logs = output.match(/^Logs: (.+)$/m)?.[1];
    assert.ok(logs);
    t.after(() => rmSync(logs, { recursive: true, force: true }));
    const result = JSON.parse(readFileSync(join(logs, "results.json"), "utf8"));
    assert.equal(result.metadata.target, "fixture-target");
    assert.equal(result.metadata.sdk_path, root);
    assert.equal(result.metadata.sdk_commit, result.metadata.repo_commit);
    assert.equal(result.events.filter((r) => r.event === "summary").length, 8);
  }
  const args = readFileSync(calls, "utf8")
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
  assert.equal(args.length, 2);
  for (const call of args)
    assert.equal(call[call.indexOf("-p") + 1], "fixture-target");
});
