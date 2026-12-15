import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decode,
  encode,
  packetURL,
  prepareSnapshot,
  protocolURLs,
  schemaURL,
} from "./codec-fixture.mjs";

const { readFields } = await import(schemaURL);

test("schema rejects every field's overflow, noninteger, missing and nonnumeric values", () => {
  const good = [65535, -32768, 0, 32767, 0, 65535];
  assert.deepEqual(readFields(good), good);
  assert.deepEqual(readFields(["imu", 1, ...good], 2), good);
  assert.equal(readFields(good.slice(1)), undefined);
  assert.equal(readFields([...good, 0]), undefined);
  const ranges = [
    [0, 65535],
    [-32768, 32767],
    [-32768, 32767],
    [-32768, 32767],
    [0, 65535],
    [0, 65535],
  ];
  for (let i = 0; i < good.length; i++) {
    for (const bad of [
      ranges[i][0] - 1,
      ranges[i][1] + 1,
      0.5,
      NaN,
      Infinity,
      "0",
      undefined,
      null,
    ]) {
      const fields = good.slice();
      fields[i] = bad;
      assert.equal(readFields(fields), undefined);
    }
    const sparse = good.slice();
    delete sparse[i];
    assert.equal(readFields(sparse), undefined);
  }
});

test("CBOR rejects invalid sizes and non-array headers before decoding", async (t) => {
  const { decodePacket } = await import(packetURL);
  const spy = t.mock.fn();
  for (const [size, header] of [
    [11, 0x88],
    [25, 0x88],
    [16, 0xa8],
  ]) {
    const bytes = new Uint8Array(size);
    bytes[0] = header;
    decodePacket(bytes.buffer, spy);
  }
  assert.equal(spy.mock.callCount(), 0);
  for (const size of [12, 24]) {
    const bytes = new Uint8Array(size);
    bytes[0] = 0x88;
    decodePacket(bytes.buffer, spy);
  }
  assert.equal(spy.mock.callCount(), 2);
});

test("CBOR preserves golden bytes and rejects malformed or unsupported packets", () => {
  const snapshot = {
    sequence: 0,
    accelerometer: { x: 0, y: -1 / 1024, z: 1 },
    ball: { x: 0, y: 1 },
  };
  const packet = encode(snapshot, "cbor");
  assert.equal(
    Buffer.from(packet).toString("hex"),
    "8863696d75010000201904000019ffff",
  );
  assert.deepEqual(decode(packet), snapshot);
  for (let end = 0; end < packet.byteLength; end++)
    assert.equal(decode(packet.slice(0, end)), undefined);
  const trailing = new Uint8Array(packet.byteLength + 1);
  trailing.set(new Uint8Array(packet));
  assert.equal(decode(trailing.buffer), undefined);
  const badVersion = packet.slice(0);
  new Uint8Array(badVersion)[5] = 2;
  assert.equal(decode(badVersion), undefined);
  // Removed numeric-header format is rejected, including packets within the size limit.
  for (const wire of [
    "8800020000201904000019ffff",
    "88000219ffff397fff397fff397fff19ffff19ffff",
  ])
    assert.equal(
      decode(Uint8Array.from(Buffer.from(wire, "hex")).buffer),
      undefined,
    );
});

const state = {
  sequence: 65535,
  accelerometer: { x: -1.234, y: 0, z: 1 },
  ball: { x: 0.23456, y: 1 },
};

for (const codec of Object.keys(protocolURLs))
  test(`${codec}: IMU packet preserves quantized snapshot precision`, () => {
    const { data, snapshot } = prepareSnapshot(state, codec);
    const decoded = decode(data, codec);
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
  const { data: packet, snapshot } = prepareSnapshot({
    sequence: -0,
    accelerometer: { x: -0.0001, y: -0.0002, z: -0 },
    ball: { x: 0.5, y: 0.5 },
  });
  assert.equal(
    Buffer.from(packet).toString("hex"),
    "8863696d750100000000198000198000",
  );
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
