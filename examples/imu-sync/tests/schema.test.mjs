import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { readWireSchema } from "../schema-model.mjs";

const source = await readFile(
  new URL("../schema.cddl", import.meta.url),
  "utf8",
);

test("CDDL provides wire headers, field order and ranges without application metadata", () => {
  const schema = readWireSchema(source);
  assert.deepEqual(schema.legacy, { kind: "imu", version: 1 });
  assert.deepEqual(schema.numeric, { kind: 0, version: 2 });
  assert.deepEqual(
    schema.fields.map(({ name, type }) => [name, type]),
    [
      ["sequence", "uint16"],
      ["ax", "int16"],
      ["ay", "int16"],
      ["az", "int16"],
      ["bx", "uint16"],
      ["by", "uint16"],
    ],
  );
  assert.deepEqual(schema.fields[1], {
    name: "ax",
    type: "int16",
    min: -32768,
    max: 32767,
  });
  assert.equal(Object.hasOwn(schema, "cdrKind"), false);
});

test("comments, aliases, direct ranges and optional array labels preserve wire meaning", () => {
  const modified = source
    .replace('kind: "imu", version: 1', '"imu", legacy-version')
    .replace("kind: 0, version: 2", "0, 2")
    .replace("sequence: uint16", "sequence: 0..65535")
    .concat("\nlegacy-version = 1\n")
    .replaceAll("\n", "\r\n");
  assert.deepEqual(
    readWireSchema(`; @app is now just an ordinary comment\r\n${modified}`),
    readWireSchema(source),
  );
});

test("wire header and field ordering changes reach the generation model", () => {
  const schema = readWireSchema(
    source.replace("kind: 0, version: 2", "kind: 3, version: 4"),
  );
  assert.deepEqual(schema.numeric, { kind: 3, version: 4 });
  const lines = source.split("\n");
  const ax = lines.findIndex((line) => line.trimStart().startsWith("ax:"));
  [lines[ax], lines[ax + 1]] = [lines[ax + 1], lines[ax]];
  assert.equal(readWireSchema(lines.join("\n")).fields[1].name, "ay");
});

test("valid CDDL outside the IMU generation subset is rejected explicitly", () => {
  for (const modified of [
    source.replace("0..65535", "uint .size 2"),
    source.replace("0..65535", "0...65536"),
    source.replace("0..65535", "0..255"),
    source.replace("0..65535", "65535..0"),
    source.replace("kind: 0, version: 2", "kind: 0, version: 24"),
    source.replace("sequence: uint16", "? sequence: uint16"),
    source.replace(
      "imu-v2 = [kind: 0, version: 2, imu-fields]",
      "imu-v2 = { 0: imu-fields }",
    ),
    source.replace("uint16 = 0..65535", "uint16 = #6.24(bstr)"),
    source.replace("imu-fields]\n", "imu-fields<uint16>]\n"),
  ])
    assert.throws(() => readWireSchema(modified));
});

test("missing, duplicate, cyclic and unused wire definitions fail generation", () => {
  for (const modified of [
    source.replace("uint16 = 0..65535", ""),
    `${source}\nuint16 = 0..65535`,
    source.replace("uint16 = 0..65535", "uint16 = other\nother = uint16"),
    `${source}\nunreferenced = 42`,
    source.replace("ax: int16", "sequence: int16"),
    source.replace("imu = imu-v1 / imu-v2", "imu = imu-v2 / imu-v1"),
  ])
    assert.throws(() => readWireSchema(modified));
});

test("malformed CDDL is rejected by the library before generation", () => {
  for (const modified of [
    source.replace("imu-fields]", "imu-fields"),
    source.replace("sequence: uint16,", "sequence: uint16,,"),
    source.replace("int16 = -32768..32767", "int16 = -32768.."),
  ])
    assert.throws(() => readWireSchema(modified));
});
