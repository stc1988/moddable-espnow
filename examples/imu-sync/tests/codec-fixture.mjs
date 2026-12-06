import { readTypeScript } from "../../../tests/typescript.mjs";

const asModule = (source) =>
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const read = (path) => readTypeScript(new URL(path, import.meta.url));
const cdrURL = asModule(await read("../../../modules/codec/cdr/cdr.ts"));
export const { createCodec, createArrayCodec } = await import(cdrURL);
// Independent integer/text CBOR subset for app tests; native C runs in device checks.
const mockCBOR = `
export let encodeCalls = 0;
export let decodeCalls = 0;
export const encode = (values) => {
  encodeCalls++;
  const bytes = [0x80 + values.length];
  for (const value of values) {
    if (typeof value === "string") {
      const text = new TextEncoder().encode(value);
      bytes.push(0x60 + text.length, ...text);
      continue;
    }
    if (!Number.isInteger(value) || Object.is(value, -0))
      throw new Error("Expected a CBOR integer");
    const major = value < 0 ? 0x20 : 0;
    const n = value < 0 ? -1 - value : value;
    if (n < 24) bytes.push(major + n);
    else if (n < 256) bytes.push(major + 24, n);
    else bytes.push(major + 25, n >> 8, n & 255);
  }
  return Uint8Array.from(bytes).buffer;
};
export const encodeNumbers = (values) => {
  if (values.some((value) => typeof value !== "number"))
    throw new Error("Expected numeric fields");
  return encode(values);
};
export const decode = (buffer) => {
  decodeCalls++;
  const bytes = new Uint8Array(buffer);
  const count = bytes[0] - 0x80;
  if (count < 0 || count >= 24) throw new Error("Invalid array");
  let offset = 1;
  const result = [];
  for (let i = 0; i < count; i++) {
    if (offset >= bytes.length) throw new Error("Truncated CBOR");
    const tag = bytes[offset++];
    const major = tag >> 5;
    const extra = tag & 31;
    if (major === 3 && extra < 24) {
      if (offset + extra > bytes.length) throw new Error("Truncated text");
      result.push(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(offset, offset + extra)));
      offset += extra;
    } else if (major < 2 && extra <= 25) {
      let n = extra;
      if (extra === 24) {
        if (offset >= bytes.length) throw new Error("Truncated integer");
        n = bytes[offset++];
      } else if (extra === 25) {
        if (offset + 2 > bytes.length) throw new Error("Truncated integer");
        n = bytes[offset++] * 256 + bytes[offset++];
      }
      result.push(major === 1 ? -1 - n : n);
    } else throw new Error("Unsupported test value");
  }
  if (offset !== bytes.length) throw new Error("Trailing data");
  return result;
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
export const schemaURL = asModule(await read("../shared/schema.ts"));
export const sharedProtocolURL = asModule(
  (await read("../shared/protocol.ts")).replaceAll(
    'from "imu-sync/schema"',
    `from "${schemaURL}"`,
  ),
);
const packetURL = asModule(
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
moduleURLs["cbor-numbers"] = cborURL;
for (const [name, moduleURL] of Object.entries(moduleURLs)) {
  const source = (await read(`../${name}/protocol.ts`))
    .replace(
      `from "${name === "cbor-numbers" ? "cbor" : name}"`,
      `from "${moduleURL}"`,
    )
    .replaceAll('from "imu-sync/schema"', `from "${schemaURL}"`)
    .replace('from "imu-sync/cbor-packet"', `from "${packetURL}"`)
    .replace('from "imu-sync"', `from "${sharedProtocolURL}"`)
    .replace('from "imu-sync/array-protocol"', `from "${arrayURL}"`);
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

export const getEncodeCalls = () => cbor.encodeCalls;
