import { parse } from "cddlparser";
import * as ast from "cddlparser/ast.js";

// CDDL syntax belongs to cddlparser. This adapter checks the wire shapes that
// the IMU code generator supports and resolves their aliases and integer ranges.
export function readWireSchema(source) {
  const rules = new Map();
  for (const rule of parse(source).rules) {
    const name = rule.name.name;
    if (
      rule.assign.type !== "=" ||
      rules.has(name) ||
      rule.name.parameters ||
      rule.name.unwrapped
    )
      throw new Error(`Duplicate or extended CDDL rule: ${name}`);
    rules.set(name, rule.type);
  }
  const used = new Set();
  function resolve(node, seen = new Set()) {
    if (node instanceof ast.Typename) {
      if (node.parameters || node.unwrapped)
        throw new Error(
          "Generic and unwrapped references are unsupported by IMU generation",
        );
      if (seen.has(node.name))
        throw new Error(`Cyclic CDDL alias: ${node.name}`);
      if (!rules.has(node.name))
        throw new Error(`Missing CDDL rule: ${node.name}`);
      used.add(node.name);
      seen.add(node.name);
      return resolve(rules.get(node.name), seen);
    }
    if (node instanceof ast.Type && node.types.length === 1)
      return resolve(node.types[0], seen);
    if (node instanceof ast.GroupEntry) {
      if (node.key || node.occurrence)
        throw new Error("Unsupported standalone group entry");
      return resolve(node.type, seen);
    }
    return node;
  }
  function rule(name) {
    if (!rules.has(name)) throw new Error(`Missing CDDL rule: ${name}`);
    used.add(name);
    return resolve(rules.get(name), new Set([name]));
  }
  function literal(node) {
    const value = resolve(node);
    if (value instanceof ast.Value && value.type === "text") return value.value;
    if (
      value instanceof ast.Value &&
      value.type === "number" &&
      Number.isSafeInteger(Number(value.value))
    )
      return Number(value.value);
    throw new Error("Expected a text or safe integer literal");
  }
  function entries(node, containerClass) {
    if (node?.constructor !== containerClass || node.groupChoices.length !== 1)
      throw new Error("Unsupported wire container or group choices");
    const members = node.groupChoices[0].groupEntries;
    if (members.some((member) => member.occurrence))
      throw new Error(
        "Variable occurrences are unsupported by IMU code generation",
      );
    return members;
  }
  const root = rule("imu");
  if (
    !(root instanceof ast.Type) ||
    root.types.length !== 2 ||
    !(root.types[0] instanceof ast.Typename) ||
    root.types[0].name !== "imu-v1" ||
    !(root.types[1] instanceof ast.Typename) ||
    root.types[1].name !== "imu-v2"
  )
    throw new Error("Expected imu = imu-v1 / imu-v2");
  if (root.types.some((node) => node.parameters || node.unwrapped))
    throw new Error("Expected plain IMU version references");
  const small = (value) => Number.isInteger(value) && value >= 0 && value <= 23;
  function header(name, numeric) {
    const members = entries(rule(name), ast.Array);
    const body = members[2]?.type;
    if (
      members.length !== 3 ||
      !(body instanceof ast.Type) ||
      body.types.length !== 1 ||
      !(body.types[0] instanceof ast.Typename) ||
      body.types[0].name !== "imu-fields"
    )
      throw new Error(`Expected header followed by imu-fields: ${name}`);
    if (body.types[0].parameters || body.types[0].unwrapped)
      throw new Error("Expected a plain imu-fields reference");
    const kind = literal(members[0].type);
    const version = literal(members[1].type);
    if (!(numeric ? small(kind) : kind === "imu") || !small(version))
      throw new Error(`Unsupported IMU header: ${name}`);
    return { kind, version };
  }
  const legacy = header("imu-v1", false);
  const numeric = header("imu-v2", true);
  const names = new Set();
  const fields = entries(rule("imu-fields"), ast.Group).map((member) => {
    const name = member.key?.type;
    if (
      !(name instanceof ast.Typename) ||
      !member.key.hasColon ||
      name.parameters ||
      name.unwrapped ||
      !/^[a-z][a-zA-Z0-9]*$/.test(name.name) ||
      names.has(name.name)
    )
      throw new Error("Expected a unique field label");
    names.add(name.name);
    const range = resolve(member.type);
    if (!(range instanceof ast.Range) || range.rangeop.type !== "..")
      throw new Error(`Expected inclusive integer range: ${name.name}`);
    const min = literal(range.min);
    const max = literal(range.max);
    const type =
      min === 0 && max === 65535
        ? "uint16"
        : min === -32768 && max === 32767
          ? "int16"
          : undefined;
    if (!type) throw new Error(`Unsupported wire integer range: ${name.name}`);
    return { name: name.name, min, max, type };
  });
  if (fields.length !== 6) throw new Error("Expected six IMU fields");
  for (const name of rules.keys()) {
    if (!used.has(name)) throw new Error(`Unused CDDL rule: ${name}`);
  }
  return { legacy, numeric, fields };
}
