# コーデックの性能計測

codecの選択に役立つ知見、採用中の4形式の比較表・グラフ、native化の評価は [codecの性能と選択](../../modules/codec/PERFORMANCE.md) にまとめています。

計測・比較値・グラフを更新するときは、最初に [moddable-codec-bench スキル](../../skills/moddable-codec-bench/SKILL.md) を参照してください。入力、バッチ、計時範囲、単位が異なるベンチを混ぜないための手順です。

## アプリの選択

| 目的                         | アプリ／入口                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| codec間の文字列比較          | `data-shapes/collect.mjs --strings`。64 BのASCII／日本語・絵文字、数値との混在             |
| codec間の数値配列比較        | `data-shapes/`。JSON、CBOR、CDR、MessagePack（MPack）                                      |
| 名前付き6フィールドの比較    | `shared/` と `json/`、`cbor/`、`cdr/`、`messagepack/`                                      |
| MessagePackのJS/native比較   | [messagepack-compare](messagepack-compare/README.md)                                       |
| IMU通信パケット全体          | `imu-packet/` と `data-shapes/apps/imu-cbor/`。[IMUの性能計測](../imu-sync/PERFORMANCE.md) |
| コーデックの型・不正入力検証 | [codec単体テスト](../../tests/CODECS.md)、`checks/`                                        |

CDRの数値配列アダプターは配列→構造体と構造体→配列の変換を含みます。名前付きフィールドのベンチではJSON・CBOR・MessagePackもフィールド名を送ります。これらの違いと、48値の8件正規化はスキルの [計測モード](../../skills/moddable-codec-bench/references/measurement.md) で確認してください。

## 実行例

CoreS3を接続し、使用するModdable SDKとESP-IDF環境を確認して、リポジトリのルートから実行します。実機targetを指定するコマンドは接続したボードへ書き込みます。

```sh
source "$IDF_PATH/export.sh"
node examples/codec-bench/data-shapes/collect.mjs cdr
```

4形式を数値配列で比較する場合は末尾の`cdr`を省略します。名前付きフィールドの比較は `node examples/codec-bench/collect.mjs` です。

表示された `Logs:` のディレクトリを解析します。

```sh
python3 examples/codec-bench/data-shapes/analyze.py examples/codec-bench/logs/data-shapes-XXXXXX
```

生成する元ログ、metadata、解析JSONはGit管理外の `logs/` に置く検証用データです。結果から分かったことと条件付きの比較をcodec文書へ反映し、日付別の結果フォルダやソースsnapshotは管理対象へ追加しません。

## 文字列の比較

```sh
node examples/codec-bench/data-shapes/collect.mjs --strings
python3 examples/codec-bench/data-shapes/analyze.py examples/codec-bench/logs/data-shapes-XXXXXX
```

`--strings cdr`のように対象形式を絞れます。引数なしの数値3ケースは従来どおりです。

- `ascii64`：`[sequence, text]`。文字列はASCIIで64 UTF-8 B。
- `unicode64`：同じ構造で、日本語と絵文字を含む64 UTF-8 B。同じバイト数でASCIIと比較します。
- `mixed6`：sequence、ASCII名、int16値、日本語・絵文字の状態、float32値、日本語の説明の6要素。

各ケース32入力を全値往復検証し、8ペイロード/callback、encode・decode各10秒以上、各待機5秒で測ります。1ペイロード＝1件で、48数値のような8件正規化はしません。入力文字列の生成は計測外、UTF-8変換・復元・codec内の検証・CDRの配列↔構造体変換は計測内です。最初の入力のバイト列も計時外で出力し、相互運用を確認できます。

## 検証

ホストテストは `npm test` と `npm run typecheck`。CDRはXS上で検証します。NodeのCBORモックの成功はnative本体の検証を代替しません。実機・simulatorの検証manifestと成功マーカーは [codec単体テスト](../../tests/CODECS.md) を参照してください。

`tests/` には計測処理と解析のホスト検証があります。収集スクリプトと計測本体を変更するときは、対象になるテストを実行してください。
