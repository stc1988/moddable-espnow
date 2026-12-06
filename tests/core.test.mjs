import assert from "node:assert/strict";
import { test } from "node:test";
import { calls, ESPNowCore, receivers } from "./harness.mjs";

const payload = (n) => Uint8Array.of(n);
const latestCall = (suffix) =>
  calls.filter((c) => c.name.endsWith(suffix)).at(-1);

test("read releases native receive credits only after a successful complete read", () => {
  const radio = new ESPNowCore({ receiveQueueLength: 2 });
  assert.equal(latestCall("_constructor").args[0].receiveQueueLength, 2);
  const receive = receivers.get(radio).onESPNowReceive;
  receive("aa:bb:cc:dd:ee:ff", payload(1).buffer, "00:11:22:33:44:55", -50, 1);
  const count = () =>
    calls.filter((c) => c.name.endsWith("consume_receive")).length;
  const baseline = count();
  assert.throws(() => radio.read(new ArrayBuffer(0)), /small/);
  assert.equal(count(), baseline);
  radio.read();
  assert.equal(count(), baseline + 1);
  radio.read();
  assert.equal(count(), baseline + 1);
  radio.close();
  assert.throws(() => new ESPNowCore({ receiveQueueLength: 65536 }), /65535/);
});
