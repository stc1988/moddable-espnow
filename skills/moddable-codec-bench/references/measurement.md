# 計測モードと操作

パスはリポジトリのルートから。`MODDABLE` と `IDF_PATH` は使用する既存環境を確認し、実機のportもその都度調べる。CoreS3の例は `esp32/m5stack_cores3`。そのtargetが明らかでない機器へ推測で書き込まない。

```sh
source "$IDF_PATH/export.sh"
# 必要なら実際のportを UPLOAD_PORT に指定
```

## モード選択

| 目的                       | アプリ／collector                                                          | 入力・範囲                                                     | 単位・条件                                                                         |
| -------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| codec間の文字列比較        | `examples/codec-bench/data-shapes/collect.mjs --strings [json cbor cdr messagepack]` | 64 UTF-8 BのASCII／日本語・絵文字、数値との混在。各32入力 | 1ペイロード＝1件、8件/callback。数値比較と同じ計時・待機条件 |
| codec間の採用版比較        | `examples/codec-bench/data-shapes/collect.mjs [json cbor cdr messagepack]` | 整数6値、整数1＋float32×5、整数48値。各32入力                  | 6値1件。8件/callback、各方向10秒以上、各待機5秒。追加warm-upなし                   |
| MessagePackのJS/native比較 | `examples/codec-bench/messagepack-compare/collect.mjs [target]`            | 数値3ケース＋文字列・バイナリを含むマップ                      | 5ラウンド、順序反転、256回warm-up、128回/バッチ、active 200 ms以上。8集計                                      |
| 名前付きオブジェクトの比較 | `examples/codec-bench/collect.mjs [json cbor cdr messagepack]`             | `sequence, ax, ay, az, bx, by` の6フィールド                   | 各方向10秒以上、各待機5秒。数値配列の結果と混ぜない                                |
| IMUパケット全体            | `examples/codec-bench/data-shapes/collect.mjs imu-cbor`                    | 識別子・version付き8要素のCBOR。decode検証とSnapshot復元を含む | 数値配列の結果から代用しない。センサー取得・量子化・無線・描画は含まない           |

`data-shapes` のCDRは数値名の固定スキーマを使い、encode時の配列→レコードとdecode時のレコード→配列をアダプター内で行う。変換も時間に含む。JSON/CBOR/MPackの配列APIと同じアプリ側の入出力契約を比較している。

## codec間比較

```sh
node examples/codec-bench/data-shapes/collect.mjs cdr
python3 examples/codec-bench/data-shapes/analyze.py examples/codec-bench/logs/data-shapes-XXXXXX
```

全形式なら引数を省略する。collectorの対象はCoreS3で固定されているため、別ボードではtarget設定を合わせてから実行する。ログの `Logs:` が実際の作業ディレクトリ。`main.js`、アダプター、実装、manifestのhashを比較し、意図しない計測条件の変更を除く。

1ケースは、32入力の全値往復→安定化5秒→baseline 5秒→encode 10秒以上→回復5秒→decode 10秒以上→回復5秒。3ケースで約120秒に書き込み時間が加わる。標準collectorはビルド／接続と実行の期限を分けている。

解析JSONの `summary` の `encode_us_per_record` / `decode_us_per_record` を比較表に使う。`encode_us_per_payload` / `decode_us_per_payload`、`records_per_payload` も確認し、48値の8件正規化を二重に行わない。

資源観測の境界は従来の解析に合わせる。別の境界・ポーリング間隔へ変える場合は比較条件の差として記す。`historyCount` は保持上限300に達すると新しいサンプルIDとして使えない。長時間観測では時刻・sample ID等を確認し、更新停止と新しい同値を区別する。

文字列比較は`--strings`で選択します。生成済みのJS文字列をcodecへ渡し、UTF-8変換・復元を含めます。ASCIIと日本語・絵文字は文字列部分を64 UTF-8 Bに揃えます。`mixed6`も含め、1ペイロード＝1件で正規化します。数値の6値1件という意味とは区別してください。`first_wire`は計時外に採った最初の入力のバイト列です。

## native専用比較

```sh
node examples/codec-bench/messagepack-compare/collect.mjs esp32/m5stack_cores3
```

引数省略は `sim`。実機targetを渡すと検証アプリと比較アプリを書き込む。collectorは起動／ビルドに最大12分、debugger接続後の実行に実機10分・simulator 3分を設ける。これは収集を打ち切る期限で、ベンチの計時・負荷時間ではない。過去にビルド込み180秒では実機の最後のラウンドが欠けたため、計測のバッチやwarm-upを減らして期限に合わせない。

検証アプリの完走マーカーは `MPACK_TESTS_DONE`、性能アプリは `event: done`。性能側のsummaryは8件で、各条件5ラウンドが必要。検証アプリだけメモリを増やしている場合、その成功をベンチの標準メモリ条件での成功と同一視しない。

```sh
python3 skills/moddable-codec-bench/scripts/analyze-native.py examples/codec-bench/logs/messagepack-compare-XXXXXX/benchmark.jsonl --marker MPACK_BENCH --output examples/codec-bench/logs/messagepack-compare-XXXXXX/analysis.json
```

解析対象は比較アプリのstdoutを含むJSONL（native collectorのテキストモード、単一VM）。異なるVMが混在する場合は `moddable-performance` に従って対象を分け、JSONモードの応答を確認する。

同じVMに両実装・全入力・結果を置くため、実装単体で走らせるcodec間比較とはGCや配置が異なる。5秒baseline、done後3秒回復のうち、解析はstart後1〜4.9秒／start後6秒〜done／done後1秒以降を使う。取り逃がした区間があるので観測範囲として報告する。

## 互換性とフルプロトコル

- ホスト側は `npm test`、`npm run typecheck`。CDRはXS上で検証する。CBORの一部ホストテストはモックであり、native検証の代わりではない。
- native CDRは `tests/cdr-native`、MessagePackは `tests/messagepack-native`、CBORは `tests/cbor` のmanifestと成功マーカーを使う。詳細は `tests/CODECS.md`。
- IMU全体は `examples/imu-sync/PERFORMANCE.md`。数値配列の高速化を、ヘッダー・検証・変換・無線・描画込みの性能として説明しない。
- 小差や運用判断に再現性が必要なら独立セッションで繰り返し、セッション内の5ラウンドと区別する。simulator、debug、releaseの値はそれぞれ区別する。
