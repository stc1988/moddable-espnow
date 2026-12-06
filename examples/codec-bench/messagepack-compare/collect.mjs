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
import { arch, cpus, platform, release, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const target = process.argv[2] ?? "sim";
const project = fileURLToPath(new URL("../../../", import.meta.url));
const build = mkdtempSync(join(tmpdir(), "espnow-mpack-"));
const logRoot = join(project, "examples/codec-bench/logs");
mkdirSync(logRoot, { recursive: true });
const output = mkdtempSync(join(logRoot, "messagepack-compare-"));
console.log(`Logs: ${output}`);
function git(cwd, ...args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
}
function hashes(directory, prefix = "") {
  return Object.fromEntries(
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name),
        name = prefix + entry.name;
      if (entry.name.startsWith(".")) return [];
      return entry.isDirectory()
        ? Object.entries(hashes(path, `${name}/`))
        : [
            [
              name,
              createHash("sha256").update(readFileSync(path)).digest("hex"),
            ],
          ];
    }),
  );
}
const metadata = {
  captured_at: new Date().toISOString(),
  target,
  build: "debug -dl",
  host: {
    platform: platform(),
    release: release(),
    arch: arch(),
    cpu: cpus()[0]?.model,
  },
  node: process.version,
  sdk_path: process.env.MODDABLE,
  sdk_commit: git(process.env.MODDABLE, "rev-parse", "HEAD"),
  sdk_status: git(process.env.MODDABLE, "status", "--short"),
  repo_commit: git(project, "rev-parse", "HEAD"),
  repo_status: git(project, "status", "--short"),
  source_hashes: hashes(join(project, "modules/codec/messagepack")),
  test_hashes: hashes(join(project, "tests/messagepack-native")),
  harness_hashes: hashes(fileURLToPath(new URL("./", import.meta.url))),
  build_output: build,
};
writeFileSync(
  join(output, "metadata.json"),
  `${JSON.stringify(metadata, null, 2)}\n`,
);

async function run(name, directory, doneMarker) {
  const args = ["-dl", "-m", "-p", target, "-o", build];
  const start = performance.now(),
    events = [];
  const record = (type, text) =>
    appendFileSync(
      join(output, `${name}.jsonl`),
      `${JSON.stringify({ ms: performance.now() - start, type, text })}\n`,
    );
  record("command", `mcconfig ${args.join(" ")}`);
  await new Promise((resolve, reject) => {
    const child = spawn("mcconfig", args, {
      cwd: directory,
      stdio: "pipe",
      detached: true,
    });
    let done = false,
      failure,
      poll,
      quitTimer,
      sawQuitError = false;
    const terminate = () => {
      if (child.pid && child.exitCode === null && child.signalCode === null)
        process.kill(-child.pid, "SIGTERM");
    };
    let deadline = setTimeout(() => {
      failure = "Timed out";
      terminate();
    }, 720000);
    const send = (command) => {
      record("input", command);
      child.stdin.write(`${command}\n`);
    };
    const interrupt = () => {
      failure = "Interrupted";
      terminate();
    };
    process.once("SIGINT", interrupt);
    createInterface({ input: child.stdout }).on("line", (raw) => {
      record("stdout", raw);
      const line = stripVTControlCharacters(raw);
      if (!poll && /\[Thread \d+\] Connected to/.test(line)) {
        clearTimeout(deadline);
        deadline = setTimeout(
          () => {
            failure = "Benchmark timed out after debugger connection";
            terminate();
          },
          target.startsWith("sim") ? 180000 : 600000,
        );
        send("info threads");
        poll = setInterval(() => send("info instruments"), 1000);
      }
      if (line.includes("MPACK_")) console.log(line.trim());
      const match = line.match(/MPACK_BENCH (\{.*\})/);
      if (match) events.push(JSON.parse(match[1]));
      if (line.includes("XS abort:") || line.includes("# Break:")) {
        failure = line;
        terminate();
      }
      if (!done && line.includes(doneMarker)) {
        done = true;
        // Keep collecting resource snapshots during recovery before quitting.
        quitTimer = setTimeout(() => {
          clearInterval(poll);
          send("quit");
          quitTimer = setTimeout(terminate, 5000);
        }, 3000);
      }
    });
    createInterface({ input: child.stderr }).on("line", (line) => {
      record("stderr", line);
      sawQuitError ||= done && line.includes("Error opening network: -1");
    });
    child.stdin.on("error", (error) => record("stdin-error", error.message));
    child.on("error", (error) => {
      failure = error.message;
    });
    child.on("close", (code, signal) => {
      clearInterval(poll);
      clearTimeout(deadline);
      clearTimeout(quitTimer);
      process.removeListener("SIGINT", interrupt);
      record("exit", JSON.stringify({ code, signal, done, failure }));
      if (done && !failure && (code === 0 || (code === 2 && sawQuitError)))
        resolve();
      else
        reject(
          new Error(
            `${name}: ${failure || `incomplete run (${code}, ${signal})`}; see ${output}`,
          ),
        );
    });
  });
  return events;
}

await run(
  "checks",
  join(project, "tests/messagepack-native"),
  "MPACK_TESTS_DONE",
);
const events = await run(
  "benchmark",
  fileURLToPath(new URL("./", import.meta.url)),
  '"event":"done"',
);
if (events.filter((event) => event.event === "summary").length !== 8)
  throw new Error("Missing benchmark summaries");
writeFileSync(
  join(output, "results.json"),
  `${JSON.stringify({ metadata, events }, null, 2)}\n`,
);
console.log(`Complete: ${output}`);
