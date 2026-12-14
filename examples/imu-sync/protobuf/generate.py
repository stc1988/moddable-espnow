"""Regenerate the IMU Nanopb descriptor and XS bindings from imu.proto."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from google.protobuf.descriptor_pb2 import FieldDescriptorProto, FileDescriptorSet

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--check", action="store_true")
args = parser.parse_args()

with tempfile.TemporaryDirectory() as directory:
    out = Path(directory)
    descriptor = out / "schema.bin"
    subprocess.run([
        sys.executable, "-m", "grpc_tools.protoc", "-I.",
        f"--descriptor_set_out={descriptor}", f"--nanopb_out={out}", "imu.proto",
    ], cwd=root, check=True, env={
        **os.environ,
        "PATH": str(Path(sys.executable).parent) + os.pathsep + os.environ["PATH"],
    })
    schema, = FileDescriptorSet.FromString(descriptor.read_bytes()).file
    message, = schema.message_type
    if schema.package != "espnow.imu" or message.name != "ImuV1":
        sys.exit("Expected espnow.imu.ImuV1")
    properties = []
    for field in message.field:
        if not field.proto3_optional or field.type not in (
            FieldDescriptorProto.TYPE_UINT32, FieldDescriptorProto.TYPE_SINT32
        ):
            sys.exit(f"Unsupported IMU field: {field.name}")
        properties.append(f"  {field.name}?: number;")

    header = "// Generated from imu.proto by generate.py. Do not edit.\n"
    (out / "codec.c").write_text(header + '''#include "imu.pb.h"
#include "xs-protobuf.h"

ESPNOW_PROTOBUF(espnow_imu_ImuV1)
''')
    (out / "codec.ts").write_text(header + "export interface ImuV1 {\n" +
        "\n".join(properties) + '''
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
''')
    for name in ("imu.pb.h", "imu.pb.c", "codec.c", "codec.ts"):
        path = root / name
        data = (out / name).read_bytes().rstrip() + b"\n"
        if args.check:
            if not path.exists() or path.read_bytes() != data:
                sys.exit(f"Outdated {name}. Run generate.py")
        else:
            path.write_bytes(data)
