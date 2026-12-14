import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./apps", import.meta.url));
const defaultCodecs = ["json", "cbor", "cdr", "messagepack"];
const stringMode = process.argv.includes("--strings");
const requested = process.argv.slice(2).filter((arg) => arg !== "--strings");
const codecs = requested.length ? requested : defaultCodecs;
const protocolCodecs = ["imu-cbor", "imu-protobuf"];
if (
  codecs.some(
    (codec) =>
      !(
        stringMode ? defaultCodecs : [...defaultCodecs, ...protocolCodecs]
      ).includes(codec),
  )
)
  throw new Error(
    "Choose json, cbor, cdr, messagepack, imu-cbor or imu-protobuf",
  );

const logs = fileURLToPath(new URL("../logs", import.meta.url));
mkdirSync(logs, { recursive: true });
const output = mkdtempSync(join(logs, "data-shapes-"));
const args = ["-dl", "-m", "-p", "esp32/m5stack_cores3"];
if (stringMode) args.push("benchCases=strings");
console.log(`Logs: ${output}`);

const project = fileURLToPath(new URL("../../../", import.meta.url));
function git(cwd, ...args) {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
    }).trim();
  } catch {
    return null;
  }
}
function hashes(directory) {
  const result = {};
  function walk(path, prefix = "") {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (entry.isDirectory()) walk(join(path, entry.name), `${relative}/`);
      else if (!entry.name.startsWith("."))
        result[relative] = createHash("sha256")
          .update(readFileSync(join(path, entry.name)))
          .digest("hex");
    }
  }
  walk(directory);
  return result;
}
const metadata = {
  protocol_version: stringMode ? 2 : 1,
  ...(stringMode
    ? {
        selected_cases: ["ascii64", "unicode64", "mixed6"],
        measurement_scope:
          "String arrays: uint16 sequence plus 64-byte ASCII / Unicode string; mixed six-field array. Includes UTF-8 conversion, validation and CDR array/record adapter; excludes input generation, radio and display.",
      }
    : {}),
  captured_at: new Date().toISOString(),
  target: "esp32/m5stack_cores3",
  build: "debug -dl",
  node: process.version,
  sdk_commit: process.env.MODDABLE
    ? git(process.env.MODDABLE, "rev-parse", "HEAD")
    : null,
  sdk: process.env.MODDABLE
    ? git(process.env.MODDABLE, "describe", "--always", "--dirty")
    : null,
  esp_idf: process.env.IDF_PATH
    ? git(process.env.IDF_PATH, "describe", "--always", "--dirty")
    : null,
  repo_commit: git(project, "rev-parse", "HEAD"),
  repo_status: git(project, "status", "--short"),
  source_hashes: hashes(join(project, "modules/codec")),
  harness_hashes: {
    "main.js": createHash("sha256")
      .update(readFileSync(new URL("./main.js", import.meta.url)))
      .digest("hex"),
    ...hashes(root),
    ...(codecs.some((codec) => protocolCodecs.includes(codec))
      ? Object.fromEntries(
          Object.entries(
            hashes(fileURLToPath(new URL("../imu-packet", import.meta.url))),
          ).map(([path, hash]) => [`imu-packet/${path}`, hash]),
        )
      : {}),
  },
  codecs,
  ...(codecs.some((codec) => protocolCodecs.includes(codec))
    ? {
        measurement_scope:
          "IMU full payload: encode Fields including header; decode including validation and Snapshot reconstruction; no radio or display",
        protocol_hashes: Object.fromEntries(
          [
            "schema.cddl",
            "generate.mjs",
            "schema-model.mjs",
            "shared/schema.ts",
            "shared/protocol.ts",
            "shared/array-protocol.ts",
            "cbor/packet.ts",
            "cbor/protocol.ts",
            ...(codecs.includes("imu-protobuf")
              ? [
                  "protobuf/imu.proto",
                  "protobuf/imu.pb.c",
                  "protobuf/imu.pb.h",
                  "protobuf/codec.c",
                  "protobuf/codec.ts",
                  "protobuf/protocol.ts",
                  "protobuf/manifest_codec.json",
                ]
              : []),
          ].map((path) => [
            path,
            createHash("sha256")
              .update(readFileSync(join(project, "examples/imu-sync", path)))
              .digest("hex"),
          ]),
        ),
      }
    : {}),
};
writeFileSync(
  join(output, "run-metadata.json"),
  `${JSON.stringify(metadata, null, 2)}\n`,
);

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
    let sawSnapshot = false;
    let expectedQuitError = false;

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
        deadline = setTimeout(() => stop("Benchmark did not finish"), 210000);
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
      if (line.includes("phase=") || line.includes("BENCH "))
        console.log(line.trim());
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
