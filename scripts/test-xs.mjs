import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";

const suites = {
  "cdr-native": [
    /CDR_TESTS_PASS assertions=[1-9]/,
    /CDR_IMU_TESTS_PASS assertions=[1-9]/,
    /CDR_TESTS_DONE/,
  ],
  "messagepack-native": [
    /MPACK_CHECKS .*"assertions":[1-9]/,
    /MPACK_TESTS_DONE/,
  ],
};

if (existsSync(new URL("../tests/protobuf-native/", import.meta.url))) {
  suites["protobuf-native"] = [/protobuf PASS [1-9]/];
}

for (const [suite, markers] of Object.entries(suites)) {
  console.log("Testing", suite);
  const child = spawn("mcconfig", ["-dl", "-m", "-p", "sim"], {
    cwd: new URL(`../tests/${suite}/`, import.meta.url),
    stdio: ["pipe", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  let output = "";
  let passed = false;
  for await (const chunk of child.stdout) {
    process.stdout.write(chunk);
    output += chunk;
    if (!passed && markers.every((marker) => marker.test(output))) {
      passed = true;
      child.stdin.end("quit\n");
    }
  }
  const [code, signal] = await closed;
  if (code !== 0) throw new Error(`${suite} failed (${signal ?? code})`);
  if (!passed) throw new Error(`${suite} ended without all success markers`);
}
