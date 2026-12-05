import { readTypeScript } from "../../../tests/typescript.mjs";

const asModule = (source) =>
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const read = (path) => readTypeScript(new URL(path, import.meta.url));
const cdrURL = asModule(await read("../../../modules/codec/cdr/cdr.ts"));
export const { createCodec, createArrayCodec } = await import(cdrURL);
// Wire encoding is native on ESP32. Use a compact stand-in for Node app tests.
const mockCBOR = `
export const encode = ([type, version, sequence, ax, ay, az, bx, by]) => {
  if ([sequence, ax, ay, az, bx, by].some((field) => Object.is(field, -0)))
    throw new Error("IMU fields must encode zero as a CBOR integer");
  const buffer = new ArrayBuffer(14);
  const view = new DataView(buffer);
  view.setUint8(0, type === "imu" ? 0x88 : 0);
  view.setUint8(1, version);
  view.setUint16(2, sequence);
  view.setInt16(4, ax);
  view.setInt16(6, ay);
  view.setInt16(8, az);
  view.setUint16(10, bx);
  view.setUint16(12, by);
  return buffer;
};
export let decodeCalls = 0;
export const decode = (buffer) => {
  decodeCalls++;
  if (buffer.byteLength !== 14) throw new Error("Invalid fixture");
  const view = new DataView(buffer);
  return [
    view.getUint8(0) === 0x88 ? "imu" : "",
    view.getUint8(1),
    view.getUint16(2),
    view.getInt16(4),
    view.getInt16(6),
    view.getInt16(8),
    view.getUint16(10),
    view.getUint16(12),
  ];
};
`;
// XS adds these UTF-8 helpers. Node supplies the equivalent conversions.
ArrayBuffer.fromString ??= (text) => new TextEncoder().encode(text).buffer;
String.fromArrayBuffer ??= (buffer) => new TextDecoder().decode(buffer);

const cborURL = asModule(mockCBOR);
const messagepack = (
  await read("../../../modules/codec/messagepack/messagepack.ts")
)
  .replace('import TextDecoder from "text/decoder";', "")
  .replace('import TextEncoder from "text/encoder";', "");
const moduleURLs = {
  cbor: cborURL,
  cdr: cdrURL,
  json: asModule(await read("../../../modules/codec/json/json.ts")),
  messagepack: asModule(messagepack),
};
export const sharedProtocolURL = asModule(await read("../shared/protocol.ts"));
const arrayURL = asModule(
  (await read("../shared/array.ts")).replace(
    'from "imu-sync"',
    `from "${sharedProtocolURL}"`,
  ),
);
export const protocolURLs = {};
const codecs = {};
for (const [name, moduleURL] of Object.entries(moduleURLs)) {
  const source = (await read(`../${name}/protocol.ts`))
    .replace(`from "${name}"`, `from "${moduleURL}"`)
    .replace('from "imu-sync"', `from "${sharedProtocolURL}"`)
    .replace('from "imu-sync/array"', `from "${arrayURL}"`);
  protocolURLs[name] = asModule(source);
  codecs[name] = await import(protocolURLs[name]);
}
const protocol = await import(sharedProtocolURL);
const cbor = await import(cborURL);
export const prepareSnapshot = (snapshot, codec = "cbor") =>
  protocol.prepareSnapshot(snapshot, codecs[codec].encode);
export const encode = (snapshot, codec) =>
  prepareSnapshot(snapshot, codec).data;
export const decode = (buffer, codec = "cbor") => codecs[codec].decode(buffer);
export const getDecodeCalls = () => cbor.decodeCalls;
