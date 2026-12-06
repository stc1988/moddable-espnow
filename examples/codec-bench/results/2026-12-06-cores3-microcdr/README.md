# CDR JS / Micro CDR — CoreS3 実機比較 2026-12-06

M5Stack CoreS3向けのESP32-S3実機（240 MHz）で、従来JS版とMicro CDR v2.0.2 native版を同じXS VM上で比較した。コーデック・ベンチ本体・manifest・メモリ設定は変更していない。

## 処理時間

単位は **µs/ペイロード**、5ラウンドの中央値。倍率はJS時間÷native時間。整数48値は48値全体の時間で、6値1件へ換算していない。

| 入力               | JS encode | Native encode |  倍率 | JS decode | Native decode |  倍率 |
| ------------------ | --------: | ------------: | ----: | --------: | ------------: | ----: |
| 整数6値            |   2558.84 |        903.38 | 2.83× |   3679.01 |       1413.69 | 2.60× |
| 整数1値＋float32×5 |   2209.89 |       1013.98 | 2.18× |   4116.31 |       1542.75 | 2.67× |
| 整数48値           |  12054.62 |       1691.29 | 7.13× |  30078.64 |       4684.09 | 6.42× |

サイズは順に16／28／100 Bで両実装共通。3ケース×32入力のバイト列一致と両実装の往復を検証した。全60計測・6集計が完了し、ホスト側でも中央値と倍率を再計算して一致した。

## グラフ

処理時間はペイロード全体のmsで、小さいほど高速です。encodeとdecodeはそれぞれ独立した縦軸です。整数48値を6値単位へ換算していません。

![CoreS3でのCDR encode/decode処理時間：JavaScriptとnativeの比較](processing-time.png)

高速化倍率は「JSの処理時間÷nativeの処理時間」で、大きいほど改善しています。破線の1倍は同じ速度です。

![CoreS3でのnative CDR高速化倍率](speedup.png)

SVG版: [処理時間](processing-time.svg)、[高速化倍率](speedup.svg)。`results.json`の採用済み中央値から生成しています。再生成は `uv run --with matplotlib python plot.py`（このディレクトリで実行）。

## 計測条件

- Target `esp32/m5stack_cores3`、ESP32-S3、240 MHz、USB `/dev/cu.usbmodem1101`、ESP-IDF v6.1。
- SDK `10.1.1-1-g394e7a365` / `394e7a365b19ef888f8cf61f717019dfc466f42a`、SDK作業ツリー変更なし、Node v22.12.0。
- debug `-dl`・xsdb接続、対象Thread 1 `main`。`info threads`ではWorkerは観測されなかった。
- CoreS3標準のchunk 78,848 B、slot 78,832 B（creation.heapは4,928 slots）、JS stack 8,192 B（512 slots）。実際のinstrument容量も元ログに保存。
- 各32入力、5ラウンド、実装順はラウンドごとに反転。各計測前に256回warm-up。128回/バッチでactive時間200 ms以上まで反復。
- 時間にはループ・チェックサム・バッチ内GCを含め、ログとtimer待機を除外。同じVMに両実装・全入力・全jobを保持している。
- 検証後5秒のbaseline待機、計測後3秒の回復観測、1秒間隔で`info instruments`を要求。長いJS処理などで取得できなかった区間がある。

実行したコマンド（リポジトリルート）:

```sh
source "$IDF_PATH/export.sh"
export UPLOAD_PORT=/dev/cu.usbmodem1101
node examples/codec-bench/cdr-compare/collect.mjs esp32/m5stack_cores3
```

最初のセッションで実機テスト **3,368アサーション**が成功。比較ベンチはビルド・書き込みを含むcollectorの180秒上限で未完了となったため、速度結果には採用しない。アプリのabortや未処理例外は観測されなかった。

取得用スクリプトを一時コピーし、時間上限を600秒へ延長、既存ビルド出力を再利用して比較ベンチのみ再実行した。コーデック・アプリ・入力・バッチ・warm-up・メモリ設定は同一で、チェックと再実行のソースハッシュも一致する。一時スクリプトは`raw/collector-hardware.mjs.gz`に保存。

```sh
node /tmp/espnow-cdr-hardware-retry.mjs esp32/m5stack_cores3
```

各collectorがアプリのディレクトリから実行した正確な`mcconfig -dl -m -p ... -o ...`コマンドと時刻は元ログの`command`行に保存した。終了は`done`到達・回復観測後に`quit`。終了時のみ既知の`Error opening network: -1`が発生した場合は、完走条件と切り分けて`hardware.json`に記録した。

## 資源観測

同じ履歴数の再表示を除外した観測範囲。baselineはstart後1〜4.9秒、負荷はstart後6秒〜done、回復はdone後1秒以降。負荷にはwarm-upとtimer待機を含み、JS/native別の資源ピークではない。

採用点数: baseline: 3点, workload: 65点, recovery: 2点。start〜doneは約133.57秒。

| 指標                        | baseline | 負荷中の範囲 |  回復後 |
| --------------------------- | -------: | -----------: | ------: |
| Chunk used (bytes)          |    61048 |  18688–76908 |   49348 |
| Slot used (bytes)           |    76960 |  65648–78592 |   77568 |
| Stack used (bytes)          |      208 |     208–1696 |     208 |
| System bytes free (bytes)   |  8589855 |      8589855 | 8589911 |
| CPU 0 (percent)             |        0 |        0–100 |       0 |
| CPU 1 (percent)             |        0 |            0 |       0 |
| Timers (timers)             |        1 |            1 |       0 |
| Network sockets (sockets)   |        0 |            0 |       0 |
| Files (files)               |        0 |            0 |       0 |
| Garbage collections (times) |        0 |         0–43 |       0 |

Stackは区間ピークの観測値。GCは取得区間ごとにリセットされる値で、取り逃がした区間を含む総回数として合算しない。System bytes freeはPSRAMを含み、内部RAMの余裕を表さない。JSヒープはGCと入力・jobの保持を含むため、終了直後の差からリークを判断しない。native mallocの実装別最大値・長時間リークは未評価。

回復後はCPU両コア0%、Timer・Socket・Fileは0。システム空きメモリは負荷中一定で、回復後はbaselineより56 B増えた。今回の観測で増え続ける資源は確認されなかった。

## 保存物・限界

- `results.json` / `metadata.json`: 全60計測・6集計・SDK・ソースハッシュ。
- `hardware.json` / `resource-analysis.json`: 実機設定、終了状態、全採用snapshotと区間集計。
- `raw/checks.jsonl.gz` / `raw/benchmark.jsonl.gz`: 成功したテストと採用ベンチの元ログ。
- `raw/initial-incomplete-benchmark.jsonl.gz`: 時間上限で不採用とした初回ベンチ。
- `raw/manifest_flat.json`、取得・解析スクリプト、`source-snapshot.tar.gz`: 計測時の設定・実装。

1セッション内5ラウンドのdebug性能。release、通信、描画、実センサー入力、セッション間の再現性は未評価。従来のdata-shapesベンチとは入力オブジェクトのキー・保持データ・warm-up・バッチ条件が異なるため、その記録との速度差を実装変更だけの効果とは扱わない。

参照指針（Guidance consulted）: SDK AGENTS.md、Time Guide（index / Get Microseconds）、Optimizing Embedded JavaScript Guide（index / Know Where to Optimize）、xsdbのinstrument表示実装、ESP32 `espSampleInstrumentation` / `modInstrumentMachineReset`。Time Guideの`microsecondsjson`表記と異なり、既存manifestは実在する`modules/base/microseconds`を使用。
