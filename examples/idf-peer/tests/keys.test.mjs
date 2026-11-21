import assert from "node:assert/strict";
import { test } from "node:test";
import { readTypeScript } from "../../../tests/typescript.mjs";

test("IDF example encodes keys as UTF-8 and rejects invalid lengths before opening Wi-Fi", async () => {
  const radios = [];
  const exchanges = [];
  let wifiOpened = 0;
  globalThis.IDFKeyWiFi = class {
    constructor() {
      wifiOpened++;
    }
  };
  globalThis.IDFKeyRadio = class {
    id = "00:11:22:33:44:55";
    info = { maxDataLength: 1470, channel: 1 };
    constructor(options) {
      radios.push(options);
    }
  };
  globalThis.IDFKeyExchange = class {
    constructor(options) {
      exchanges.push(options);
    }
    start() {}
  };
  const source = (await readTypeScript(new URL("../main.ts", import.meta.url)))
    .replace(
      /import WiFi from ["']embedded:network\/interface\/wifi["']/,
      "const WiFi = globalThis.IDFKeyWiFi",
    )
    .replace(
      /import ESPNowCore from ["']espnow\/core["']/,
      "const ESPNowCore = globalThis.IDFKeyRadio",
    )
    .replace(
      /import Exchange from ["']\.\/exchange["']/,
      "const Exchange = globalThis.IDFKeyExchange",
    )
    .replace(
      /import config from ["']mc\/config["']/,
      "const config = globalThis.IDFKeyConfig",
    )
    .replace(
      /import TextEncoder from ["']text\/encoder["']/,
      "const TextEncoder = globalThis.TextEncoder",
    );
  let run = 0;
  const load = async (settings) => {
    globalThis.IDFKeyConfig = { idfPeer: settings };
    await import(
      `data:text/javascript;base64,${Buffer.from(`${source}\n// ${run++}`).toString("base64")}`
    );
  };
  const originalTrace = globalThis.trace;
  globalThis.trace = () => {};
  try {
    for (const value of ["pmk1234567890123", "😀😀😀😀", "ああああabcd"]) {
      await load({ pmk: value, lmk: value });
      const expected = new TextEncoder().encode(value);
      assert.equal(expected.byteLength, 16);
      assert.deepEqual(new Uint8Array(radios.at(-1).pmk), expected);
      assert.deepEqual(new Uint8Array(exchanges.at(-1).lmk), expected);
    }
    const baseline = wifiOpened;
    for (const value of ["", "😀😀😀", "😀😀😀😀a", 123]) {
      await assert.rejects(load({ pmk: value }), /key must be/);
      await assert.rejects(load({ lmk: value }), /key must be/);
    }
    assert.equal(wifiOpened, baseline);
  } finally {
    globalThis.trace = originalTrace;
    for (const name of [
      "IDFKeyWiFi",
      "IDFKeyRadio",
      "IDFKeyExchange",
      "IDFKeyConfig",
    ])
      delete globalThis[name];
  }
});
