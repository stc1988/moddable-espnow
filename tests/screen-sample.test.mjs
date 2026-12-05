import assert from "node:assert/strict";
import { test } from "node:test";
import { readTypeScript } from "./typescript.mjs";

test("screen sender and receiver exchange a sequence and show application reply", async () => {
  const radios = [];
  let timers = 0;
  globalThis.Behavior = class {};
  globalThis.Skin = globalThis.Style = class {};
  globalThis.Label = (data, options) => {
    const label = { ...options };
    if (options.anchor) data[options.anchor] = label;
    return label;
  };
  globalThis.Column = (_data, options) => options;
  globalThis.Application = {
    template: (render) =>
      class {
        constructor(data) {
          const options = render(data);
          this.behavior = new options.Behavior();
          this.behavior.onCreate(this, data);
        }
      },
  };
  globalThis.ESPNowSampleTimer = {
    repeat() {
      timers++;
      return {};
    },
    clear() {
      timers--;
    },
  };
  globalThis.ESPNowSampleRadio = class {
    id = radios.length === 0 ? "00:11:22:33:44:55" : "aa:bb:cc:dd:ee:ff";
    pending = 0;
    info = { channel: 1, peerCount: 1 };
    peers = new Set();
    constructor(options) {
      this.options = options;
      radios.push(this);
    }
    hasPeer(peerId) {
      return this.peers.has(peerId);
    }
    addPeer(peerId, options) {
      this.peers.add(peerId);
      this.peerOptions = options;
    }
    send(peerId, data) {
      for (const radio of radios) {
        if (radio !== this && (!peerId || peerId === radio.id))
          queueMicrotask(() =>
            radio.options.onReceive({
              peerId: this.id,
              data,
              destination: peerId ?? "ff:ff:ff:ff:ff:ff",
              broadcast: !peerId,
              rssi: -55,
              channel: 1,
            }),
          );
      }
      return Promise.resolve();
    }
    close() {
      this.closed = true;
    }
  };
  const codec = await readTypeScript(
    new URL("../modules/codec/json/json.ts", import.meta.url),
  );
  const codecURL = `data:text/javascript;base64,${Buffer.from(codec).toString("base64")}`;
  const source = (
    await readTypeScript(
      new URL("../examples/broadcast/shared/sample.ts", import.meta.url),
    )
  )
    .replace('from "json"', `from "${codecURL}"`)
    .replace(/import ['"]piu\/MC['"]/, "")
    .replace(
      /import config from ['"]mc\/config['"]/,
      "const config = globalThis.ESPNowSampleConfig",
    )
    .replace(
      /import ESPNow from ['"]espnow['"]/,
      "const ESPNow = globalThis.ESPNowSampleRadio",
    )
    .replace(
      /import Timer from ['"]timer['"]/,
      "const Timer = globalThis.ESPNowSampleTimer",
    )
    .replace(
      /import Time from ['"]time['"]/,
      "const Time = { ticks: 0, delta: (start, end = 0) => (end - start) >>> 0 }",
    );
  let run = 0;
  const load = async (role, settings = {}) => {
    globalThis.ESPNowSampleConfig = {
      espnowSample: { role, channel: 1, ...settings },
    };
    return (
      await import(
        `data:text/javascript;base64,${Buffer.from(`${source}\n// ${role} ${run++}`).toString("base64")}`
      )
    ).default;
  };
  // XS adds these embedded helpers; supply the same UTF-8 semantics in Node.
  ArrayBuffer.fromString = (text) => new TextEncoder().encode(text).buffer;
  String.fromArrayBuffer = (buffer) => new TextDecoder().decode(buffer);
  const originalFromHex = Uint8Array.fromHex;
  // Node 22 lacks fromHex; the production implementation uses XS's built-in.
  Uint8Array.fromHex ??= (text) => new Uint8Array(Buffer.from(text, "hex"));
  try {
    const sender = await load("sender");
    sender.behavior.onDisplaying(sender);
    const receiver = await load("receiver");
    receiver.behavior.onDisplaying(receiver);
    sender.behavior.tick();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sender.behavior.sent, 1);
    assert.equal(receiver.behavior.received, 1);
    assert.equal(receiver.behavior.sent, 1);
    assert.equal(sender.behavior.received, 1);
    assert.match(sender.behavior.data.STATUS.string, /^Reply in \d+ ms$/);
    assert.match(receiver.behavior.data.SIGNAL.string, /-55 dBm/);
    assert.equal(sender.behavior.data.PAYLOAD.string, "PONG #1");
    assert.equal(receiver.behavior.data.PAYLOAD.string, "PING #1");
    sender.behavior.onUndisplaying();
    receiver.behavior.onUndisplaying();
    assert.equal(timers, 0);
    assert.ok(radios.every((radio) => radio.closed));
    const hex = "00112233445566778899aAbBcCdDeEfF";
    const encrypted = await load("sender", {
      pmk: hex,
      lmk: hex,
      peerId: "aa:bb:cc:dd:ee:ff",
    });
    encrypted.behavior.onDisplaying(encrypted);
    const expected = new Uint8Array(Buffer.from(hex, "hex"));
    assert.deepEqual(radios.at(-1).options.pmk, expected);
    assert.deepEqual(radios.at(-1).peerOptions.lmk, expected);
    encrypted.behavior.onUndisplaying();
    const baseline = radios.length;
    for (const lmk of ["", "00".repeat(15), "00".repeat(17), "gg".repeat(16)]) {
      const invalid = await load("receiver", { lmk });
      invalid.behavior.onDisplaying(invalid);
      assert.match(invalid.behavior.data.STATUS.string, /32 hex digits/);
    }
    assert.equal(radios.length, baseline);
    assert.equal(timers, 0);
  } finally {
    delete ArrayBuffer.fromString;
    delete String.fromArrayBuffer;
    if (originalFromHex === undefined) delete Uint8Array.fromHex;
    else Uint8Array.fromHex = originalFromHex;
  }
});
