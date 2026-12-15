import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

let runId = 0;
async function runBenchmark(transform = (value) => value) {
  globalThis.StringBenchTransform = transform;
  let time = 0;
  const timers = new Set();
  const lines = [];
  globalThis.StringBenchTime = {
    get microseconds() {
      time += 100000;
      return time;
    },
  };
  globalThis.StringBenchTimer = {
    set(callback, ms) {
      const timer = { callback, at: time + ms * 1000 };
      timers.add(timer);
      return timer;
    },
    repeat(callback, ms) {
      const timer = { callback, at: time + ms * 1000, repeat: ms * 1000 };
      timers.add(timer);
      return timer;
    },
    clear(timer) {
      timers.delete(timer);
    },
  };
  globalThis.trace = (line) => lines.push(line.trim());
  try {
    // Node JSON only drives orchestration. Production codecs are verified on XS.
    const source = (
      await readFile(new URL("../data-shapes/main.js", import.meta.url), "utf8")
    )
      .replace(
        'import { configure, decode, encode, name } from "bench-codec";',
        `
        const name = "json", configure = () => {};
        const encode = (value) => new TextEncoder().encode(JSON.stringify(value)).buffer;
        const decode = (value) => globalThis.StringBenchTransform(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(value)));
      `,
      )
      .replace(
        'import Time from "time";',
        "const Time = globalThis.StringBenchTime;",
      )
      .replace(
        'import Timer from "timer";',
        "const Timer = globalThis.StringBenchTimer;",
      )
      .replace(
        'import config from "mc/config";',
        'const config = { benchCases: "strings" };',
      );
    await import(
      `data:text/javascript;base64,${Buffer.from(source).toString("base64")}#${++runId}`
    );
    let callbacks = 0;
    while (timers.size) {
      assert.ok(++callbacks < 2000, "benchmark did not finish");
      const timer = [...timers].sort((a, b) => a.at - b.at)[0];
      time = Math.max(time, timer.at);
      if (!timer.repeat) timers.delete(timer);
      timer.callback(timer);
      if (timers.has(timer)) timer.at = time + timer.repeat;
    }
    return lines;
  } finally {
    delete globalThis.StringBenchTransform;
    delete globalThis.StringBenchTime;
    delete globalThis.StringBenchTimer;
    delete globalThis.trace;
  }
}

test("string benchmark stops on a corrupt decoded shape or value", async () => {
  await assert.rejects(
    runBenchmark(() => []),
    /Roundtrip shape failed/,
  );
  await assert.rejects(
    runBenchmark((values) => [...values.slice(0, -1), null]),
    /Roundtrip value failed/,
  );
});

test("string benchmark validates Unicode, completes both directions and preserves per-payload units", async () => {
  const directory = await mkdtemp(join(tmpdir(), "espnow-string-bench-"));
  try {
    const lines = await runBenchmark();
    assert.ok(lines.at(-1).startsWith("phase=done start"));
    const bench = lines
      .filter((line) => line.startsWith("BENCH "))
      .map((line) => JSON.parse(line.slice(6)));
    const validated = bench.filter((row) => row.event === "validated");
    assert.deepEqual(
      validated.map((row) => row.case),
      ["ascii64", "unicode64", "mixed6"],
    );
    for (const row of validated) {
      assert.equal(row.samples, 32);
      assert.equal(row.records_per_payload, 1);
      assert.deepEqual(
        JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            Uint8Array.from(row.first_wire),
          ),
        ),
        row.first_input,
      );
    }
    for (const row of validated.slice(0, 2))
      assert.equal(new TextEncoder().encode(row.first_input[1]).length, 64);
    assert.ok(validated[1].first_input[1].includes("😀"));
    const results = bench.filter((row) => row.event === "result");
    assert.equal(results.length, 6);
    for (const row of results) {
      assert.equal(row.us_per_record, row.us_per_op);
      assert.ok(row.active_ms > 0);
      assert.ok(Number.isInteger(row.checksum));
    }
    const rows = lines.map((line, ms) => ({
      ms,
      type: "stdout",
      text: JSON.stringify({ event: "log", data: { text: line } }),
    }));
    rows.push({
      ms: rows.length,
      type: "exit",
      text: "synthetic test completion",
    });
    await writeFile(
      join(directory, "json.jsonl"),
      rows.map((row) => JSON.stringify(row)).join("\n"),
    );
    await writeFile(
      join(directory, "run-metadata.json"),
      JSON.stringify({
        synthetic_test: true,
        selected_cases: validated.map((row) => row.case),
      }),
    );
    execFileSync(
      "python3",
      [
        new URL("../data-shapes/analyze.py", import.meta.url).pathname,
        directory,
      ],
      { stdio: "pipe" },
    );
    const analyzed = JSON.parse(
      await readFile(join(directory, "comparison.json"), "utf8"),
    );
    assert.equal(analyzed.summary.length, 3);
    assert.ok(
      analyzed.summary.every(
        (row) =>
          row.encode_us_per_record === row.encode_us_per_payload &&
          row.decode_us_per_record === row.decode_us_per_payload,
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
