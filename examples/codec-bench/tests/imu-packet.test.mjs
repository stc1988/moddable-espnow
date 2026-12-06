import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  protocolURLs,
  sharedProtocolURL,
} from "../../imu-sync/tests/codec-fixture.mjs";

test("full-packet bench completes both variants and analyzer reads its results", async () => {
  const directory = await mkdtemp(join(tmpdir(), "espnow-imu-bench-"));
  const results = [];
  try {
    for (const codec of ["cbor", "cbor-numbers"]) {
      let time = 0;
      const timers = new Set();
      const lines = [];
      globalThis.IMUBenchTime = {
        get microseconds() {
          // Simulated clock exercises orchestration, not target performance.
          time += 100000;
          return time;
        },
      };
      globalThis.IMUBenchTimer = {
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
      const source = (
        await readFile(
          new URL("../imu-packet/main.js", import.meta.url),
          "utf8",
        )
      )
        .replace('from "imu-bench/protocol"', `from "${protocolURLs[codec]}"`)
        .replace('from "imu-sync"', `from "${sharedProtocolURL}"`)
        .replace(
          'import Time from "time";',
          "const Time = globalThis.IMUBenchTime;",
        )
        .replace(
          'import Timer from "timer";',
          "const Timer = globalThis.IMUBenchTimer;",
        );
      await import(
        `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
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
      assert.ok(lines.at(-1).startsWith("phase=done start"));
      const bench = lines
        .filter((line) => line.startsWith("BENCH "))
        .map((line) => JSON.parse(line.slice(6)));
      assert.equal(bench.length, 3);
      assert.equal(bench[0].samples, 32);
      assert.equal(bench[1].direction, "encode");
      assert.equal(bench[2].direction, "decode");
      results.push(bench[0]);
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
        join(directory, `imu-${codec}.jsonl`),
        `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`,
      );
    }
    assert.equal(results[0].size_mean - results[1].size_mean, 3);
    await writeFile(
      join(directory, "run-metadata.json"),
      '{"synthetic_test":true}',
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
    assert.equal(analyzed.summary.length, 2);
    assert.ok(analyzed.summary.every((row) => row.case === "imu-packet"));
  } finally {
    delete globalThis.IMUBenchTime;
    delete globalThis.IMUBenchTimer;
    delete globalThis.trace;
    await rm(directory, { recursive: true, force: true });
  }
});
