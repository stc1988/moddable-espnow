# MessagePack JS / MPack — CoreS3実機比較 2026-12-06

M5Stack CoreS3で既存JS版とMPack v1.1.1 Native版を同じXS VM上で比較した。
4ケースすべてでMPack版が速く、encodeは1.89–11.19倍、decodeは2.09–4.14倍だった。

## 処理時間

単位はµs/ペイロード、5ラウンドの中央値。倍率はJS時間÷MPack時間。
整数48値も48値全体の時間であり、既存ベースラインの「6値1件あたり」とは単位が異なる。

| 入力 | JS encode | MPack encode | 倍率 | JS decode | MPack decode | 倍率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 整数6値 | 3,577.19 | 1,309.85 | 2.73× | 2,382.72 | 1,002.60 | 2.38× |
| 整数1値＋float32の5値 | 3,309.27 | 1,438.12 | 2.30× | 2,255.25 | 1,025.74 | 2.20× |
| 整数48値 | 18,389.22 | 1,644.00 | 11.19× | 8,542.84 | 2,062.29 | 4.14× |
| 文字列・バイナリを含むマップ | 14,299.16 | 7,582.57 | 1.89× | 10,108.22 | 4,835.02 | 2.09× |

平均サイズは整数6値16.71875 B、float6 47.9375 B、整数48値128.75 B、マップ68.34375 B。
4ケース×32入力で出力バイト列の一致と両実装のデコード往復を確認した。
float6の入力5値はfloat32精度だが、両実装の非整数出力は既存仕様どおりfloat64。

## 条件と実行

- 実機: M5Stack CoreS3、ESP32-S3、240 MHz、`esp32/m5stack_cores3`、USB `/dev/cu.usbmodem1101`。
- SDK: `10.1.1-1-g394e7a365`、`394e7a365b19ef888f8cf61f717019dfc466f42a`、SDK作業ツリー変更なし。
- ESP-IDF: `v6.1`、Node.js `v22.12.0`。
- debug `-dl`、xsdb接続、対象はThread 1 `main`。Workerは観測されなかった。
- コーデック・比較アプリ・manifestは変更せず使用。CoreS3標準のchunk 78,848 B、slot 78,832 B、stack 8,192 B。
- 各ケース5ラウンド、ラウンドごとに実装の順序を反転。各計測前に256回warm-up。
- 128回/バッチで、バッチ内の合計処理時間が200 ms以上になるまで実行。ループ・チェックサム・バッチ内GCを含み、ログとタイマー待機を除外。
- 入力検証後にbaseline用5秒待機、負荷区間はwarm-up・待機込み約162.43秒、done後3秒の回復観測。
- `info threads`と毎秒の`info instruments`を取得。速度はアプリ内`Time.microseconds`で算出。
- 既存simulator用collectorを一時コピーしてtarget・出力先・期限を変更した。採取スクリプトは`raw/collect-hardware.mjs`、実行時ソースはsnapshotに保存。

実際のコマンド（リポジトリのルート）:

```sh
export IDF_PATH=/Users/satoshi/.local/share/esp32/esp-idf-v6.1
source "$IDF_PATH/export.sh"
export UPLOAD_PORT=/dev/cu.usbmodem1101
node /tmp/espnow-mpack-hardware-collect.mjs
```

collectorが比較アプリのディレクトリから実行したコマンド:

```sh
mcconfig -dl -m -p esp32/m5stack_cores3 -o /Users/satoshi/Projects/moddable/build
```

事前ビルドには同じディレクトリから`mcconfig -dl -m -p esp32/m5stack_cores3 -t build`を使用した。
collectorはローカルの絶対パスを含む実行記録として保存している。

## 資源の観測

同じVMに両実装・全入力・結果を保持した状態の値。baseline 4点、
負荷側 95点、回復側 2点。
`Captured`の履歴数が変わった読み取りのみ採用した（保持上限300に未到達）。
baselineはstart後1秒〜4.9秒、負荷側はstart後6秒〜done、回復側はdone後1秒以降。
長いJS処理などにより全更新を取得できておらず、観測最大は絶対ピークを保証しない。

| 指標 | baseline | 負荷側の観測範囲 | 回復側 |
| --- | ---: | ---: | ---: |
| Chunk used (B) | 69,204 | 52,620–77,848 | 65,188 |
| Slot used (B) | 71,840 | 35,056–78,448 | 61,392 |
| Stack used (B、区間ピーク) | 208 | 208–2,656 | 208 |
| System bytes free (B、PSRAMを含む) | 8,591,083 | 8,591,083 | 8,591,139 |
| CPU 0 (%) | 0 | 0–100 | 0 |
| CPU 1 (%) | 0 | 0 | 0 |
| Timers | 1 | 1 | 0 |
| Network sockets | 0 | 0 | 0 |
| Files | 0 | 0 | 0 |
| GC (回/取得した区間) | 0 | 0–14 | 0 |

システム空きメモリは負荷中一定で、回復後に56 B増えた。CPUは回復後両コア0%、
Timerは0、Socket・Fileは0。今回の観測では増え続ける資源は確認されなかった。
結果オブジェクトを保持し、GCを強制していないため、ヒープ差だけからリークを判断しない。
両実装が同じヒープを共有するため、実装別最大メモリとNativeのmallocのリーク有無は未評価。
GC値はSDKがサンプルごとにリセットする区間値で、全期間の回数や毎秒回数として合算していない。

## 検証と限界

- 128入力の出力一致・相互decode検証、全80計測と8集計の完了を確認。中央値と倍率をホスト側で再計算し一致。
- 大きな境界データを含む互換性テスト1,364アサーションは今回実機では実行していない。既存simulator検証は[別記録](../2026-12-06-sim-mpack/README.md)。
- 計測中にabort・未処理例外・例外停止は観測されなかった。doneと回復観測後にxsdbへ`quit`。
- 終了時だけ接続ツールが`Error opening network: -1`を出し、mcconfigは終了コード2。既存採取処理と同じ既知の終了条件として受理した。
- 採取の最初の2試行はログのJSON形式の扱いで失敗し、速度結果に含めていない。保存したbenchmarkログは最後の完走セッション。
- 1セッション内5ラウンドのdebug性能。release、無線通信、描画、実センサー、長時間リーク、セッション間の再現性は未評価。
- 前日のdata-shapesベースラインとはバッチ件数・メモリ共有・入力保持・warm-upが異なるため、その速度変化を実装変更の効果と扱わない。

## 保存物

- `results.json`: 全80計測・8集計・サイズ・metadata・資源要約・終了状態。
- `metadata.json`: ホスト・SDK・リポジトリ状態・実行時ソースハッシュ。
- `resource-analysis.json`: 取得時刻・重複除外後の観測値・集計境界。
- `raw/benchmark.jsonl.gz`: コマンド、標準出力・標準エラー、xsdb入力、終了状態。
- `raw/build.log.gz`、`raw/manifest_flat.json`: 事前ビルドと実際の設定。
- `raw/collect-hardware.mjs`、`raw/analyze.py`: 採取・解析スクリプト。
- `source-snapshot.tar.gz`: 計測時のコーデック・比較アプリ・互換性テスト。実行コードは変更していない。

参照した指針 (Guidance consulted): SDK `AGENTS.md`、Time Guide（index / Get Microseconds）、Optimizing Embedded JavaScript Guide（index / Know Where to Optimize）、xsdb実装、ESP32 `espSampleInstrumentation` / `modInstrumentMachineReset`。
Time Guideの`microsecondsjson`表記は実装と異なり、既存manifestは実在する`modules/base/microseconds`を使用している。
