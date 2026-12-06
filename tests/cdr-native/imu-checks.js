import { prepareSnapshot } from "imu-sync";
import { decode, encode } from "imu-sync/protocol";

// Exercise the application's production protocol against the native codec.
export function runIMUChecks() {
  let assertions = 0;
  function equal(actual, expected) {
    assertions++;
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error(`CDR IMU check ${assertions}`);
  }
  const bytes = (hex) =>
    Uint8Array.from(hex.match(/../g).map((byte) => Number.parseInt(byte, 16)))
      .buffer;
  const state = {
    sequence: 0x1234,
    accelerometer: { x: 0, y: -1 / 1024, z: 1 },
    ball: { x: 0, y: 1 },
  };
  const { data, snapshot } = prepareSnapshot(state, encode);
  equal(
    Array.from(new Uint8Array(data)),
    Array.from(new Uint8Array(bytes("00010002490134120000ffff00040000ffff"))),
  );
  equal(data.byteLength, 18);
  equal(decode(data), snapshot);
  equal(decode(bytes("00000000490112340000ffff04000000ffff")), snapshot);
  const padded = new Uint8Array(data.byteLength + 2);
  padded.set(new Uint8Array(data));
  equal(decode(padded.buffer), snapshot);
  for (const [offset, value] of [
    [1, 7],
    [3, 1],
    [4, 0],
    [5, 2],
  ]) {
    const bad = data.slice(0);
    new Uint8Array(bad)[offset] = value;
    equal(decode(bad), undefined);
  }
  equal(decode(data.slice(0, -1)), undefined);
  equal(decode(new ArrayBuffer(data.byteLength + 1)), undefined);
  const fractional = {
    sequence: 65535,
    accelerometer: { x: -1.234, y: 0, z: 1 },
    ball: { x: 0.23456, y: 1 },
  };
  const prepared = prepareSnapshot(fractional, encode);
  equal(decode(prepared.data), prepared.snapshot);
  trace(`CDR_IMU_TESTS_PASS assertions=${assertions}\n`);
}
