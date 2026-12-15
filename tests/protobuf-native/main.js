import { snapshotFromFields } from "imu-sync";
import * as codec from "imu-sync/protobuf";
import { decode, encode } from "imu-sync/protocol";

let count = 0;
function check(ok) {
  if (!ok) throw new Error(`Protobuf check ${count + 1}`);
  count++;
}
const bytes = (hex) => Uint8Array.fromHex(hex).buffer;
const zero = "08491001180020002800300038004000";
for (const [fields, hex] of [
  [[0, 0, 0, 0, 0, 0], zero],
  [
    [65535, -32768, 0, 32767, 0, 65535],
    "0849100118ffff0320ffff03280030feff03380040ffff03",
  ],
  [
    [65535, -32768, 32767, -32768, 65535, 65535],
    "0849100118ffff0320ffff0328feff0330ffff0338ffff0340ffff03",
  ],
]) {
  const data = encode(fields);
  check(new Uint8Array(data).toHex() === hex);
  const expected = JSON.stringify(snapshotFromFields(fields));
  check(JSON.stringify(decode(bytes(hex))) === expected);
  check(JSON.stringify(decode(bytes(`${hex}4801`))) === expected);
  for (let i = 0; i < data.byteLength; i++)
    check(decode(data.slice(0, i)) === undefined);
}
for (const hex of ["00", "0880", "4a0201", "18ffffffffffffffffffff02"])
  check(codec.tryDecode(bytes(hex)) === undefined);
for (let i = 0; i < zero.length; i += 4)
  check(decode(bytes(zero.slice(0, i) + zero.slice(i + 4))) === undefined);
const valid = codec.decode(bytes(zero));
for (const bad of [
  { kind: 1 },
  { version: 2 },
  { ax: -32769 },
  { az: 32768 },
  { sequence: 65536 },
  { by: 65536 },
])
  check(decode(codec.encode({ ...valid, ...bad })) === undefined);
const limits = codec.decode(
  codec.encode({ sequence: 4294967295, ax: -2147483648, ay: 2147483647 }),
);
check(
  limits.sequence === 4294967295 &&
    limits.ax === -2147483648 &&
    limits.ay === 2147483647,
);
check(limits.bx === undefined);
for (let i = 0; i < 32; i++) {
  const fields = [
    i * 2114,
    i * 2114 - 32768,
    1 - i,
    1024,
    i * 127,
    65535 - i * 2114,
  ];
  check(
    JSON.stringify(decode(encode(fields))) ===
      JSON.stringify(snapshotFromFields(fields)),
  );
}
trace(`protobuf PASS ${count}\n`);
