# IMU同期サンプルのデータ定義

この文書は`examples/imu-sync`のデータ定義と更新手順を説明する。コーデック全般の使い方は[ペイロードコーデック](../../modules/codec/README.md)を参照。

このサンプルの通信構造は[schema.cddl](schema.cddl)、アプリの状態を表す型と整数への変換処理は[shared/protocol.ts](shared/protocol.ts)で管理する。次のファイルと生成コマンドはIMU同期サンプル用であり、他のアプリにそのまま使える汎用の生成ツールではない。

```text
schema.cddl（通信構造・値域・バージョン）
  → cddlparser（標準CDDLの構文解析）
  → schema-model.mjs（生成対象の形と参照・値域を確認）
  → generate.mjs（IMU同期サンプル用のコード生成）
  → shared/schema.ts と SCHEMA.md

shared/protocol.ts（手書きのアプリ処理）
  アプリの状態を表す型と、送受信する整数との変換処理
```

リポジトリのルートで次を実行する。

```sh
npm run generate:imu
npm run typecheck
PATH="$PWD/node_modules/.bin:$PATH" node --test examples/imu-sync/tests/*.test.mjs
```

配列形式のメッセージに共通するヘッダーの付与、受信時のバージョン・値域検証、状態の復元は[shared/array-protocol.ts](shared/array-protocol.ts)が担当する。各形式の`protocol.ts`がこの処理と汎用codecを組み合わせる。CDRは自身の`protocol.ts`でヘッダーと値域を検証する。

生成物はCDDLと一緒にコミットし、直接編集しない。`npm run check:imu-schema`は生成物を変更せず、CDDLと生成物が一致するかを確認する。この検証は型チェックからも呼び出す。生成には開発依存の`cddlparser`とBiomeを使うため、先に`npm ci`で環境を準備する。端末にはCDDLやこれらのライブラリを含めない。

CDDLは配列の並び、各フィールドの整数範囲、識別子、バージョンを定める。`kind:`と`version:`は配列要素の説明用ラベルで、送信バイト列には含まれない。通常のCDDLコメントに独自の機能は持たせない。生成するものは`Fields`タプル、整数範囲、ヘッダー定数、範囲検証、CDRのフィールド型配列、最短整数表現に基づくペイロードのサイズ範囲と仕様表である。

`cddlparser`が字句・構文解析を担当し、コード生成はこのサンプル用の`generate.mjs`で実装している。自作のCDDLパーサーは削除した。`schema-model.mjs`はライブラリの構文木からIMUのコード生成に必要な情報を読み取り、参照を解決し、重複・循環を検出し、生成対象の形を確認する。

現在は同じ6つの整数フィールドを持つ`imu-v1`／`imu-v2`配列とuint16/int16の値域を生成対象としている。map、タグ、可変長、`.size`などが標準CDDLとして解析できても、この生成処理では未対応として拒否する。メッセージ構造や型を増やす場合はアダプターと生成処理の対応も確認する。

g単位の加速度は1024倍し、0〜1の位置は65535倍して整数へ丸める。送信時の範囲外の加速度・位置は飽和させ、非有限値と範囲外の連番は拒否する。負のゼロは整数0へ正規化する。これらは`shared/protocol.ts`の通常の関数で実装し、CDDLから生成しない。受信時は生成された`readFields()`で整数範囲を検証し、範囲外を補正しない。CDRの識別子・ヘッダーは`cdr/protocol.ts`に置き、共通の整数値域からフィールド型だけを導出する。

フィールドの並び、単位、倍率、整数範囲、意味を変えると既存端末の解釈と食い違う。既存バージョンの解釈を固定し、新バージョンを追加する。現在の生成処理は同じ6フィールドに付ける旧・新ヘッダーを扱い、異なる構造のバージョンは自動生成しない。その場合は旧定義とdecoderを残して分岐を追加する。未知の識別子・バージョン・余分な要素は拒否する。

CBOR v1の送信は文字列識別子、v2の送信は数値識別子を使う。更新したCBOR receiverは両方に対応する。receiverを先に更新してから送信形式を切り替える。JSON、MessagePack、CDRの送信形式とバージョンも維持している。

CDDLは最短整数表現やアプリ固有のサイズ制限までは保証しない。他言語側でも同じ長さ確定配列・最短整数表現を使う。CDDLの記法は[RFC 8610](https://www.rfc-editor.org/rfc/rfc8610.html)、CBORの符号化は[RFC 8949](https://www.rfc-editor.org/rfc/rfc8949.html)を参照。

既知のバイト列は往復テストとは別に維持する。NodeのCBORテストは整数・文字列の部分実装でアプリの構造を検証し、ESP32のC実装は実行しない。[実機チェック](../codec-bench/checks/main.js)には実Cコーデックによるv1/v2の既知バイト列・相互受信・切断入力・範囲外の検証がある。実行方法は[性能比較の手順](PERFORMANCE.md)を参照。
