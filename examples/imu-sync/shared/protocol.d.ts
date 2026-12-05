declare module "imu-sync" {
  export interface Snapshot {
    sequence: number;
    accelerometer: { x: number; y: number; z: number };
    ball: { x: number; y: number };
  }
  export function prepareSnapshot(snapshot: Snapshot): {
    data: ArrayBuffer;
    snapshot: Snapshot;
  };
  export function decode(buffer: ArrayBuffer): Snapshot | undefined;
}
