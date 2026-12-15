import { readTypeScript } from "../../../tests/typescript.mjs";

const asModule = (source) =>
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const read = (path) => readTypeScript(new URL(path, import.meta.url));
// Node reference codec for IMU framing. ESP32 runs TinyCBOR in tests/cbor.
const cborURL = asModule(`
  import * as cbor from "${import.meta.resolve("cborg")}";
  export const encode = values => Uint8Array.from(cbor.encode(values)).buffer;
  export const decode = buffer => cbor.decode(new Uint8Array(buffer));
`);
// XS adds these UTF-8 helpers. Node supplies the equivalent conversions.
ArrayBuffer.fromString ??= (text) => new TextEncoder().encode(text).buffer;
String.fromArrayBuffer ??= (buffer) => new TextDecoder().decode(buffer);

const messagepack = (
  await read("../../../modules/codec/messagepack/messagepack.ts")
)
  .replace('import TextDecoder from "text/decoder";', "")
  .replace('import TextEncoder from "text/encoder";', "");
const moduleURLs = {
  cbor: cborURL,
  json: asModule(await read("../../../modules/codec/json/json.ts")),
  messagepack: asModule(messagepack),
};
export const schemaURL = asModule(await read("../shared/schema.ts"));
export const sharedProtocolURL = asModule(
  (await read("../shared/protocol.ts")).replaceAll(
    'from "imu-sync/schema"',
    `from "${schemaURL}"`,
  ),
);
export const packetURL = asModule(
  (await read("../cbor/packet.ts")).replaceAll(
    'from "imu-sync/schema"',
    `from "${schemaURL}"`,
  ),
);
const arrayURL = asModule(
  (await read("../shared/array-protocol.ts"))
    .replaceAll('from "imu-sync/schema"', `from "${schemaURL}"`)
    .replaceAll('from "imu-sync"', `from "${sharedProtocolURL}"`),
);
export const protocolURLs = {};
const codecs = {};
for (const [name, moduleURL] of Object.entries(moduleURLs)) {
  const source = (await read(`../${name}/protocol.ts`))
    .replace(`from "${name}"`, `from "${moduleURL}"`)
    .replaceAll('from "imu-sync/schema"', `from "${schemaURL}"`)
    .replace('from "imu-sync/cbor-packet"', `from "${packetURL}"`)
    .replace('from "imu-sync"', `from "${sharedProtocolURL}"`)
    .replace('from "imu-sync/array-protocol"', `from "${arrayURL}"`);
  protocolURLs[name] = asModule(source);
  codecs[name] = await import(protocolURLs[name]);
}
const protocol = await import(sharedProtocolURL);

export const prepareSnapshot = (snapshot, codec = "cbor") =>
  protocol.prepareSnapshot(snapshot, codecs[codec].encode);
export const encode = (snapshot, codec) =>
  prepareSnapshot(snapshot, codec).data;
export const decode = (buffer, codec = "cbor") => codecs[codec].decode(buffer);
