import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const defaultCodecs = ["json", "cbor", "cdr", "messagepack"];
const codecs = process.argv.length > 2 ? process.argv.slice(2) : defaultCodecs;
if (codecs.some((codec) => ![...defaultCodecs, "protobuf"].includes(codec)))
  throw new Error(
    "Choose one or more of json, cbor, cdr, messagepack, protobuf",
  );

const logs = join(root, "logs");
mkdirSync(logs, { recursive: true });
const output = mkdtempSync(join(logs, "codec-bench-"));
const args = ["-dl", "-m", "-p", "esp32/m5stack_cores3"];
console.log(`Logs: ${output}`);

function collect(codec) {
  return new Promise((resolve, reject) => {
    const file = join(output, `${codec}.jsonl`);
    const start = performance.now();
    function record(type, text) {
      const ms = Math.round(performance.now() - start);
      appendFileSync(file, `${JSON.stringify({ ms, type, text })}\n`);
    }

    record("command", `mcconfig ${args.join(" ")}`);
    console.log(`Building and measuring ${codec}…`);
    const child = spawn("mcconfig", args, {
      cwd: join(root, codec),
      detached: true,
      stdio: "pipe",
    });
    let poll;
    let deadline;
    let failure;
    let done = false;
    let expectedQuitError = false;
    let sawSnapshot = false;

    function stop(reason) {
      failure = reason;
      clearInterval(poll);
      clearTimeout(deadline);
      if (child.pid && child.exitCode === null && child.signalCode === null)
        process.kill(-child.pid, "SIGTERM");
    }
    const interrupt = () => stop("Interrupted");
    process.once("SIGINT", interrupt);
    deadline = setTimeout(
      () => stop("Build or debugger connection timed out"),
      720000,
    );

    function send(command) {
      record("input", command);
      child.stdin.write(`${command}\n`);
    }

    createInterface({ input: child.stdout }).on("line", (line) => {
      record("stdout", line);
      if (failure || done) return;
      if (!poll && line.includes("Connected to") && line.includes("main")) {
        clearTimeout(deadline);
        deadline = setTimeout(() => stop("Benchmark did not finish"), 65000);
        send("set output json");
        send("info threads");
        poll = setInterval(() => send("info instruments"), 500);
      }
      if (line.includes('"historyCount":')) sawSnapshot = true;
      if (line.includes('"event": "stopped"')) {
        // Preserve the debugger's stop reason in the transcript.
        clearInterval(poll);
        failure = "Debugger stopped during the benchmark";
        send("quit");
        clearTimeout(deadline);
        deadline = setTimeout(() => stop(failure), 5000);
      }
      if (line.includes("phase=")) console.log(line.trim());
      if (line.includes("phase=done start")) {
        done = true;
        clearInterval(poll);
        send("quit");
        clearTimeout(deadline);
        deadline = setTimeout(() => stop("Debugger did not exit"), 5000);
      }
    });
    createInterface({ input: child.stderr }).on("line", (line) => {
      record("stderr", line);
      expectedQuitError ||= done && line.includes("Error opening network: -1");
    });
    child.stdin.on("error", (error) => record("stdin-error", error.message));
    child.on("error", (error) => {
      failure = error.message;
    });
    child.on("close", (code, signal) => {
      clearInterval(poll);
      clearTimeout(deadline);
      process.removeListener("SIGINT", interrupt);
      record(
        "exit",
        `code=${code} signal=${signal} done=${done} snapshots=${sawSnapshot}`,
      );
      if (
        (code === 0 || (code === 2 && expectedQuitError)) &&
        done &&
        sawSnapshot &&
        !failure
      )
        resolve();
      else
        reject(
          new Error(
            `${codec}: ${failure || "incomplete measurement"} (${file})`,
          ),
        );
    });
  });
}

for (const codec of new Set(codecs)) await collect(codec);
console.log(`Complete: ${output}`);
