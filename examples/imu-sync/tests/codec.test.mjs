import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, prepareSnapshot } from "./codec-fixture.mjs";

const state = {
  sequence: 65535,
  accelerometer: { x: -1.234, y: 0, z: 1 },
  ball: { x: 0.23456, y: 1 },
};

test("snapshot fields retain their precision across the native codec boundary", () => {
  const { data, snapshot } = prepareSnapshot(state);
  const decoded = decode(data);
  assert.deepEqual(snapshot, decoded);
  assert.equal(decoded.sequence, 65535);
  assert.ok(
    Math.abs(decoded.accelerometer.x - state.accelerometer.x) <= 0.5 / 1024,
  );
  assert.equal(decoded.accelerometer.z, 1);
  assert.ok(Math.abs(decoded.ball.x - state.ball.x) <= 0.5 / 65535);
  assert.equal(decoded.ball.y, 1);
});

test("negative values that round to zero are encoded as CBOR integers", () => {
  const packet = encode({
    sequence: -0,
    accelerometer: { x: -0.0001, y: -0.0002, z: -0 },
    ball: { x: 0.5, y: 0.5 },
  });
  const snapshot = decode(packet);
  assert.equal(snapshot.sequence, 0);
  assert.deepEqual(snapshot.accelerometer, { x: 0, y: 0, z: 0 });
});

test("values saturate instead of overflowing signed/unsigned fields", () => {
  const result = decode(
    encode({
      sequence: 0,
      accelerometer: { x: -100, y: 100, z: 0 },
      ball: { x: -1, y: 2 },
    }),
  );
  assert.deepEqual(result.accelerometer, { x: -32, y: 32767 / 1024, z: 0 });
  assert.deepEqual(result.ball, { x: 0, y: 1 });
});

test("invalid inputs and packets for other schemas are ignored", () => {
  for (const input of [null, {}, new Uint8Array(16), new ArrayBuffer(0)])
    assert.equal(decode(input), undefined);
  for (const index of [0, 1]) {
    const packet = encode(state);
    new Uint8Array(packet)[index] = 2;
    assert.equal(decode(packet), undefined);
  }
});

test("invalid local state is rejected before being silently coerced", () => {
  for (const sequence of [-1, 65536, 1.5, Number.NaN])
    assert.throws(() => encode({ ...state, sequence }), RangeError);
  for (const x of [Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
    assert.throws(
      () => encode({ ...state, accelerometer: { ...state.accelerometer, x } }),
      RangeError,
    );
    assert.throws(() => encode({ ...state, ball: { x, y: 0 } }), RangeError);
  }
});
