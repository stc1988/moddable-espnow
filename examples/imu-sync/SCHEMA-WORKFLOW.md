# IMU同期サンプルのデータ定義

この文書は`examples/imu-sync`のデータ定義と更新手順を説明する。コーデック全般の使い方は[ペイロードコーデック](../../modules/codec/README.md)を参照。

このサンプルの通信構造は[schema.cddl](schema.cddl)、アプリの状態を表す型と整数への変換処理は[shared/protocol.ts](shared/protocol.ts)で管理する。生成コマンドはIMU同期サンプル用であり、他のアプリにそのまま使える汎用の生成ツールではない。

リポジトリのルートで次を実行する。

```sh
npm run generate:imu
npm run typecheck
PATH="$PWD/node_modules/.bin:$PATH" node --test examples/imu-sync/tests/*.test.mjs
```

生成物はCDDLと一緒にコミットし、直接編集しない。`npm run check:imu-schema`は生成物を変更せず、CDDLと生成物が一致するかを確認する。この検証は型チェックからも呼び出す。生成には開発依存の`cddlparser`とBiomeを使うため、先に`npm ci`で環境を準備する。端末にはCDDLやこれらのライブラリを含めない。

現在は6つの整数フィールドを持つ`imu-v1`配列とuint16/int16の値域を生成対象としている。map、タグ、可変長、`.size`などが標準CDDLとして解析できても、この生成処理では未対応として拒否する。メッセージ構造や型を増やす場合はアダプターと生成処理の対応も確認する。

フィールドの並び、単位、倍率、整数範囲、意味を変えると既存端末の解釈と食い違う。既存バージョンの解釈を固定し、新バージョンを追加する。現在の生成処理は同じ6フィールドに付ける旧・新ヘッダーを扱い、異なる構造のバージョンは自動生成しない。その場合は旧定義とdecoderを残して分岐を追加する。未知の識別子・バージョン・余分な要素は拒否する。

CDDLは最短整数表現やアプリ固有のサイズ制限までは保証しない。他言語側でも同じ長さ確定配列・最短整数表現を使う。CDDLの記法は[RFC 8610](https://www.rfc-editor.org/rfc/rfc8610.html)、CBORの符号化は[RFC 8949](https://www.rfc-editor.org/rfc/rfc8949.html)を参照。

既知のバイト列は往復テストとは別に維持する。NodeのCBORテストは整数・文字列の部分実装でアプリの構造を検証し、ESP32のC実装は実行しない。[実機チェック](../codec-bench/checks/main.js)には実CコーデックによるCBORの既知バイト列・受信・切断入力・範囲外の検証がある。実行方法は[性能比較の手順](PERFORMANCE.md)を参照。

## Protobuf版の試作

Protobufの通信定義は [imu.proto](protobuf/imu.proto) で管理する。既存のCDDL生成処理は変更しない。単位と値域は既存のIMUと共通で、フィールド番号は固定する。削除した番号は `reserved` にして再利用しない。

1パケットに1メッセージを格納する。v1では8項目すべてを送信する。proto3の `optional` はゼロと欠落を区別するために使う。受信側はNanopbの各 `has_*`、kind（0x49）、version（1）、6値の範囲を検証してからSnapshotへ変換する。未知フィールドは読み飛ばす。[protocol.ts](protobuf/protocol.ts) がこの検証を行う。

リポジトリのルートから一時環境へPythonとCのコードを生成できる。

```sh
out=$(mktemp -d)
python3 -m venv "$out/venv"
(
  . "$out/venv/bin/activate"
  python -m pip install grpcio-tools==1.86.0 nanopb==0.4.9.3
  python examples/imu-sync/protobuf/generate.py --check
  cd examples/imu-sync/protobuf
  python -m grpc_tools.protoc -I. --python_out="$out" --nanopb_out="$out" imu.proto
)
```

スキーマを変更したら上の `--check` を外して再生成し、`imu.pb.c`、`imu.pb.h`、`codec.c`、`codec.ts` を一緒にコミットする。生成済みのコードを使うビルドではPythonは不要。生成ツールはこのIMU専用で、単一のメッセージと `optional uint32`、`optional sint32` に対応する。

Pythonで生成した受信テスト用の例。6値はsequence、ax、ay、az、bx、byの順。フィールドの送信順は受信条件に含めない。

| 6値                                        | バイト数 | hex                                                        |
| ------------------------------------------ | -------: | ---------------------------------------------------------- |
| 0, 0, 0, 0, 0, 0                           |       16 | `08491001180020002800300038004000`                         |
| 65535, -32768, 0, 32767, 0, 65535          |       24 | `0849100118ffff0320ffff03280030feff03380040ffff03`         |
| 65535, -32768, 32767, -32768, 65535, 65535 |       28 | `0849100118ffff0320ffff0328feff0330ffff0338ffff0340ffff03` |
