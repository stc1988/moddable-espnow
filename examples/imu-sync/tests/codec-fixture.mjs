import { readTypeScript } from "../../../tests/typescript.mjs";

const asModule = (source) =>
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const cdrURL = asModule(
  await readTypeScript(
    new URL("../../../modules/codec/cdr/cdr.ts", import.meta.url),
  ),
);
export const { createCodec } = await import(cdrURL);
// Wire encoding is native on ESP32. Use a compact stand-in for Node app tests.
const mockCBOR = `
const encodeCBOR = ([type, version, sequence, ax, ay, az, bx, by]) => {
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
const decodeCBOR = (buffer) => {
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
const source = (
  await readTypeScript(new URL("../shared/protocol.ts", import.meta.url))
)
  .replace(
    'import { decode as decodeCBOR, encode as encodeCBOR } from "cbor";',
    mockCBOR,
  )
  .replace('from "cdr"', `from "${cdrURL}"`);
export const codecURL = asModule(source);
const protocol = await import(codecURL);
export const { decode, prepareSnapshot } = protocol;
export const encode = (snapshot, codec) =>
  prepareSnapshot(snapshot, codec).data;
export const getDecodeCalls = () => protocol.decodeCalls;
