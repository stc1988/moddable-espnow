# Protobuf（Nanopb）

[IMU用のスキーマ](../../../examples/imu-sync/protobuf/imu.proto) から生成したコードをXSで実行する試作。端末でのスキーマ解析は不要。[生成・検証手順](../../../examples/imu-sync/SCHEMA-WORKFLOW.md) を参照。

- [Nanopb 0.4.9.3](https://github.com/nanopb/nanopb/tree/0.4.9.3) のCランタイムを [vendor/nanopb](vendor/nanopb/) に収録。[ライセンス](vendor/nanopb/LICENSE.txt) を同梱。
- このディレクトリのmanifestはランタイムとXS用ヘッダーを提供する。IMUでは [manifest_codec.json](../../../examples/imu-sync/protobuf/manifest_codec.json) が生成物も組み込む。
- XSバインディングは `optional uint32` と `optional sint32` 専用。Nanopbのフィールド一覧を使い、送信時は32bit整数の範囲を検証する。出力用のスタック領域は生成された最大サイズを使う。大きいメッセージには未対応。
- `imu-sync/protobuf` の `encode` はオブジェクトをArrayBufferに変換する。未指定のフィールドは省略し、明示した0は送信する。`decode` は不正なバイト列で例外を投げ、`tryDecode` はundefinedを返す。未知フィールドは保持しない。IMUの必須項目や16bit値域はアプリのprotocolが検証する。

## 検証

リポジトリのルートで実行する。XSテストはシミュレーターで実際のCコードを呼び出す。完了時に `protobuf PASS` を確認し、xsdbで `quit` を実行する。

```sh
(cd tests/protobuf-native && mcconfig -dl -m -p sim)
```

CoreS3のビルドのみを行う場合はESP-IDF環境を有効にして次を実行する。

```sh
(cd examples/imu-sync/protobuf/sender && mcconfig -dn -m -p esp32/m5stack_cores3 -t build)
(cd examples/imu-sync/protobuf/receiver && mcconfig -dn -m -p esp32/m5stack_cores3 -t build)
```

## 実機ベンチ

以下はCoreS3に書き込む。1つ目はヘッダーを省略した名前付き6整数、2つ目はkindとversionを含むIMUパケットで、受信検証とSnapshot復元を含む。既定の4形式の計測対象は変更していない。数値配列のpacked encodingには未対応。

```sh
node examples/codec-bench/collect.mjs protobuf
node examples/codec-bench/data-shapes/collect.mjs imu-cbor imu-protobuf
```
