/*
 * ESP-IDF examples/wifi/espnow wire-format port (Public Domain / CC0).
 * Original example: Espressif Systems. See README.md for source and scope.
 */
import type { CRC16 } from "crc";

export const BROADCAST = "ff:ff:ff:ff:ff:ff";
export const HEADER_LENGTH = 10;
export interface Frame {
  type: 0 | 1;
  state: 0 | 1;
  sequence: number;
  magic: number;
}

// esp_crc16_le(UINT16_MAX, bytes, length): reflected 0x1021,
// complemented input/output. Bytes 4..5 are zero during calculation.
const zeroCRC = new Uint8Array(2);
function checksum(bytes: Uint8Array, crc: CRC16): number {
  crc.reset();
  crc.checksum(bytes.subarray(0, 4));
  crc.checksum(zeroCRC);
  return crc.checksum(bytes.subarray(6));
}

export function encode(frame: Frame, length: number, crc: CRC16): ArrayBuffer {
  if (!Number.isInteger(length) || length < HEADER_LENGTH || length > 1470)
    throw new RangeError("frame length must be 10..1470");
  const data = new ArrayBuffer(length);
  const view = new DataView(data);
  view.setUint8(0, frame.type);
  view.setUint8(1, frame.state);
  view.setUint16(2, frame.sequence, true);
  view.setUint32(6, frame.magic, true);
  // The IDF example ignores payload contents. Zero padding is deterministic.
  view.setUint16(4, checksum(new Uint8Array(data), crc), true);
  return data;
}

export function decode(data: ArrayBuffer, crc: CRC16): Frame | undefined {
  if (data.byteLength < HEADER_LENGTH || data.byteLength > 1470) return;
  const view = new DataView(data);
  const type = view.getUint8(0);
  const state = view.getUint8(1);
  if ((type !== 0 && type !== 1) || (state !== 0 && state !== 1)) return;
  if (view.getUint16(4, true) !== checksum(new Uint8Array(data), crc)) return;
  return {
    type,
    state,
    sequence: view.getUint16(2, true),
    magic: view.getUint32(6, true),
  };
}
