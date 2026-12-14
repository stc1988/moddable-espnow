// Generated from imu.proto by generate.py. Do not edit.
export interface ImuV1 {
  kind?: number;
  version?: number;
  sequence?: number;
  ax?: number;
  ay?: number;
  az?: number;
  bx?: number;
  by?: number;
}

export const encode: (message: ImuV1) => ArrayBuffer = native(
  "xs_espnow_imu_ImuV1_encode",
);
export const tryDecode: (data: ArrayBuffer) => ImuV1 | undefined = native(
  "xs_espnow_imu_ImuV1_tryDecode",
);

export function decode(data: ArrayBuffer): ImuV1 {
  const message = tryDecode(data);
  if (!message) throw new Error("Invalid Protobuf message");
  return message;
}
