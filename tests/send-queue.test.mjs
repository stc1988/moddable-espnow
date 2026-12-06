import assert from "node:assert/strict";
import { test } from "node:test";
import { calls, ESPNow, fireTimer, sent, state, timers } from "./harness.mjs";

const payload = (n) => Uint8Array.of(n);
const latestCall = (suffix) =>
  calls.filter((c) => c.name.endsWith(suffix)).at(-1);

test("latest data replaces only matching queued stream, even at capacity", async () => {
  const radio = new ESPNow({ queueLimit: 3 });
  const first = radio.sendLatest("AABBCCDDEEFF", payload(1), "imu");
  const old = assert.rejects(
    radio.sendLatest("aa:bb:cc:dd:ee:ff", payload(2), "imu"),
    /superseded/,
  );
  const command = radio.send("AA:BB:CC:DD:EE:FF", payload(3));
  const newest = radio.sendLatest("aa:bb:cc:dd:ee:ff", payload(4), "imu");
  await assert.rejects(
    radio.sendLatest("11:22:33:44:55:66", payload(5), "imu"),
    /full/,
  );
  assert.equal(radio.pending, 3);
  sent();
  assert.deepEqual([...new Uint8Array(latestCall("_send").args[1])], [4]);
  sent();
  assert.deepEqual([...new Uint8Array(latestCall("_send").args[1])], [3]);
  sent();
  await Promise.all([first, old, command, newest]);
  radio.close();
  assert.equal(timers.size, 0);
});

test("missing completion faults the radio; recovery restores copied keys and rejects stale completion", async () => {
  const pmk = new Uint8Array(16).fill(7);
  const lmk = new Uint8Array(16).fill(8);
  const failures = [];
  const radio = new ESPNow({
    pmk,
    sendTimeout: 50,
    onError(error) {
      assert.equal(this, radio);
      failures.push(error);
    },
  });
  radio.addPeer("aa:bb:cc:dd:ee:ff", { channel: 6, lmk });
  radio.configure({ channel: 6 });
  pmk.fill(99);
  lmk.fill(99);
  const old = latestCall("_constructor").args[1];
  const first = assert.rejects(
    radio.send("aa:bb:cc:dd:ee:ff", payload(1)),
    /timed out/,
  );
  const queued = assert.rejects(radio.send(undefined, payload(2)), /timed out/);
  assert.equal([...timers.values()][0].interval, 50);
  fireTimer();
  await Promise.all([first, queued]);
  assert.equal(radio.faulted, true);
  assert.equal(radio.pending, 0);
  assert.equal(failures.length, 1);
  await assert.rejects(radio.send(undefined, payload(3)), /recover/);
  state.failure = "xs_espnow_radio_add_peer";
  assert.throws(() => radio.recover(), /native failure/);
  assert.equal(radio.faulted, true);
  radio.recover();
  assert.equal(radio.faulted, false);
  const config = latestCall("_constructor").args[0];
  assert.equal(config.offlineChannel, 6);
  assert.equal(new Uint8Array(config.pmk)[0], 7);
  assert.equal(new Uint8Array(latestCall("add_peer").args[1])[0], 8);
  const next = radio.send("aa:bb:cc:dd:ee:ff", payload(4));
  old.onESPNowSent(true);
  assert.equal(radio.pending, 1);
  sent();
  await next;
  radio.close();
  assert.equal(timers.size, 0);
  assert.throws(() => radio.recover(), /closed/);
});
test("invalid latest replacement leaves previous data intact; timeout options validate before opening", async () => {
  for (const sendTimeout of [
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    0.5,
    0x80000000,
  ])
    assert.throws(() => new ESPNow({ sendTimeout }), /sendTimeout/);
  const radio = new ESPNow({ queueLimit: 2 });
  const first = radio.send(undefined, payload(1));
  const second = radio.sendLatest(undefined, payload(2));
  await assert.rejects(
    radio.sendLatest(undefined, new ArrayBuffer(0)),
    /length/,
  );
  sent();
  assert.deepEqual([...new Uint8Array(latestCall("_send").args[1])], [2]);
  sent();
  await Promise.all([first, second]);
  radio.close();
});
