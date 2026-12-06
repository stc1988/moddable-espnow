# 採用版コーデックの比較 — 2026-12-06

CDRをMicro CDR v2.0.2 native版へ更新した、現在採用中の4形式の比較です。JSON・CBORは2026-12-05、MessagePack（MPack v1.1.1）は2026-12-06の[前回比較](../2026-12-06-cores3/README.md)から継承し、CDRの3ケースだけを今回の同条件実機値へ差し替えました。削除済みの数値配列専用APIは現在の比較に含めません。

## 比較グラフ

![採用版JSON・CBOR・Micro CDR・MPackのencode/decode比較](codec-comparison.png)

[SVG版](codec-comparison.svg)。単位は6値を1件とした件/秒で、大きいほど高速です。整数48値は8件として正規化し、サイズはペイロード全体を示します。encode／decodeで各ケースの縦軸上限を揃えています。

### 整数6値

| API                  | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| -------------------- | -----------: | -----------: | ----------------: |
| JSON                 |     1,263.45 |     2,814.44 |             31.97 |
| CBOR                 |       737.86 |       996.19 |             16.94 |
| CDR（Micro CDR）     |       501.38 |       441.37 |             16.00 |
| MessagePack（MPack） |       820.76 |     1,023.97 |             16.72 |

### 整数1値＋float32の5値

| API                  | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| -------------------- | -----------: | -----------: | ----------------: |
| JSON                 |       557.05 |     1,226.22 |             89.31 |
| CBOR                 |       718.36 |       943.94 |             28.47 |
| CDR（Micro CDR）     |       482.25 |       435.85 |             28.00 |
| MessagePack（MPack） |       806.32 |     1,019.05 |             47.94 |

### 整数48値（8件）

| API                  | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| -------------------- | -----------: | -----------: | ----------------: |
| JSON                 |     5,193.78 |     7,274.50 |            248.75 |
| CBOR                 |     2,252.79 |     4,941.29 |            129.50 |
| CDR（Micro CDR）     |     1,748.73 |       750.05 |            100.00 |
| MessagePack（MPack） |     4,991.66 |     5,592.05 |            128.75 |

## 結果の評価

今回のアダプター込みの比較では、native CDRは旧JS版から改善したものの、encode／decodeとも3ケースすべてで4形式中最下位です。現在のCDR APIを数値配列ベンチに使った場合、速度を理由に選ぶ根拠は弱い結果です。CDRの強みは16／28／100 Bの小さいペイロードと、送受信で共有する固定スキーマにあります。

計測には配列↔構造体の変換、フィールド検証、JSオブジェクト生成も含まれます。それぞれの費用を分離するプロファイルは行っていないため、CDR形式自体やMicro CDRライブラリだけが遅さの原因とは断定しません。

## 条件と採用値の出典

- M5Stack CoreS3、ESP32-S3、240 MHz、`esp32/m5stack_cores3`、SDK `394e7a365b19ef888f8cf61f717019dfc466f42a`、ESP-IDF v6.1、debug `-dl`・xsdb接続。
- 今回はCDRだけを再計測。`data-shapes/main.js`のSHA-256は前回MessagePack計測時と一致し、32入力／ケース、6値×8件／callback、encode／decode各10秒以上、安定化・baseline・回復各5秒を維持。追加warm-upや中央値化はしていない。
- CDRのアダプターは入力配列を`{ ...values }`で数値名のレコードへ変換してnative `createCodec`へ渡し、decode結果を配列へ戻す。両変換費用は時間に含む。コーデック本体とmanifestの変更はない。
- 3ケース計96入力の全値を`Object.is`で往復検証し、6負荷区間と最後の回復観測が完了。バイト数は16／28／100 Bで従来どおり。
- スループットはバッチ内の合計時間から計算した`us_per_record`の逆数。ループ・チェックサム・バッチ内GCを含み、timer間待機を除外。`ops_per_s`という実時間基準のログ項目は、このグラフに使っていない。
- JSONとMPackの現在ソースは前回のソースハッシュと一致。CBORは数値専用APIのみ削除されており、汎用encode/decodeの処理は維持されている。今回CBORの再計測はしていない。
- 取得日・ソース配置・GC・実行コアなどの影響を含む各実装1セッションの値。小差の再現性、release・通信・描画性能は未評価。

別の[CDR JS／native比較](../2026-12-06-cores3-microcdr/README.md)は名前付きレコード、128回/バッチ、warm-up、5ラウンド中央値であり、本表へ直接混ぜていない。

実行コマンド（ルートから）:

```sh
source "$IDF_PATH/export.sh"
export UPLOAD_PORT=/dev/cu.usbmodem1101
node examples/codec-bench/data-shapes/collect.mjs cdr
python3 examples/codec-bench/data-shapes/analyze.py examples/codec-bench/logs/data-shapes-wEs7II
```

collectorはCDRアプリのディレクトリから`mcconfig -dl -m -p esp32/m5stack_cores3`を実行。Thread 1 `main`を観測し、Workerは観測されなかった。`done`後に`quit`し、終了時のみ既知の`Error opening network: -1`によりコード2で終了した。途中のdebugger停止はなく、完走とsnapshot取得を確認した。

## CDRの資源観測

500 ms間隔のinstrument要求を、異なる履歴数の応答だけに重複排除。前のdistinct応答−1000 msが区間開始以降、現在応答が区間終了−500 msより前、という従来と同じ保守的な境界条件で採用した。Stackは取得区間ピークで、観測最大を絶対最大とは扱わない。System freeはPSRAMを含む。JSヒープの変動はGC・前ケースの影響も含み、native mallocの最大値や長時間リークは未評価。

### 整数6値の資源観測

| 区間            | 点数 |    Chunk B |      Slot B | Stack B | System free B | CPU 0 % | CPU 1 % |
| --------------- | ---: | ---------: | ----------: | ------: | ------------: | ------: | ------: |
| baseline        |    3 |      65308 |       50288 |     208 |       8590943 |       0 |       0 |
| encode          |    8 | 9560–73048 | 13216–63344 |    1248 |       8590943 |     100 |       0 |
| encode-recovery |    3 |      46632 |       76912 |     208 |       8590943 |       0 |       0 |
| decode          |    8 | 6480–73824 | 12640–30304 |    1520 |       8590943 |     100 |       0 |
| decode-recovery |    3 |      43348 |       22992 |     208 |       8590943 |       0 |       0 |

### 整数1値＋float32の5値の資源観測

| 区間            | 点数 |     Chunk B |      Slot B | Stack B | System free B | CPU 0 % | CPU 1 % |
| --------------- | ---: | ----------: | ----------: | ------: | ------------: | ------: | ------: |
| baseline        |    2 |       33820 |       23984 |     208 |       8590943 |       0 |       0 |
| encode          |    8 | 10308–77508 | 17584–77488 |    1248 |       8590943 |     100 |       0 |
| encode-recovery |    3 |       52972 |       14304 |     208 |       8590943 |       0 |       0 |
| decode          |    8 | 13456–76896 | 14368–31008 |    1520 |       8590943 |     100 |       0 |
| decode-recovery |    3 |       29328 |       19216 |     208 |       8590943 |       0 |       0 |

### 整数48値（8件）の資源観測

| 区間            | 点数 |     Chunk B |      Slot B | Stack B | System free B | CPU 0 % | CPU 1 % |
| --------------- | ---: | ----------: | ----------: | ------: | ------------: | ------: | ------: |
| baseline        |    3 |       68732 |       15104 |     208 |       8590263 |       0 |       0 |
| encode          |    8 | 32868–73532 | 13680–54160 |    1248 |       8590263 |     100 |       0 |
| encode-recovery |    3 |       57108 |       37648 |     208 |       8590263 |       0 |       0 |
| decode          |    8 | 11824–71752 | 11744–12128 |    1520 |       8590263 |     100 |       0 |
| decode-recovery |    3 |       20672 |       12752 |     208 |       8590263 |       0 |       0 |

## 保存物

- `results.json`: 4 API×3ケースの採用値、実装名・取得日・出典と今回のmetadata。
- `metadata.json`: 今回の取得日時・SDK・リポジトリ状態・ソースハッシュ。
- `raw/cdr.jsonl.gz`: 正確なコマンド、時刻、アプリログ、xsdbの応答、終了状態。
- `raw/cdr-analysis.json.gz` / `raw/cdr-comparison.json.gz`: 今回の全解析と区間別資源観測。
- `raw/manifest_flat.json` / `source-snapshot.tar.gz`: 実際の設定と計測時ソース。
- `plot.py`: `results.json`からPNG/SVGグラフを生成。`uv run --with matplotlib python plot.py`で再生成。

参照指針（Guidance consulted）: SDK AGENTS.md、Time Guide（index / Get Microseconds）、Optimizing Embedded JavaScript Guide（index / Know Where to Optimize）、既存data-shapesの計測・解析手順、ESP32 instrumentation実装。Time Guideの`microsecondsjson`表記と異なり、既存manifestは実在する`modules/base/microseconds`を使用。
