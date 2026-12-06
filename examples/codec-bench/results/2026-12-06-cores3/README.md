# コーデックの実機比較 — 2026-12-06更新

MessagePack実装として採用したMPack v1.1.1を、既存の他コーデック比較と同じ条件で再計測した。JSON・CBOR・CDRは[2026-12-05改善後の記録](../2026-12-05-optimization/README.md)を引き継ぎ、MessagePackの3ケースを今回の実測値へ更新した。

時間は6値のレコード1件あたりのµs。整数48値はペイロード全体の処理時間を8で割り、サイズは48値全体のBを表示します。

## コーデック比較

### 整数6値

| API | encode µs/件 | decode µs/件 | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 791.48 | 355.31 | 31.97 |
| CBOR | 1,355.27 | 1,003.83 | 16.94 |
| CBOR `encodeNumbers` | 311.84 | 1,005.39 | 16.94 |
| CDR | 3,762.69 | 5,076.35 | 16.00 |
| CDR `createArrayCodec` | 2,060.71 | 1,478.49 | 16.00 |
| MessagePack（MPack） | 1,218.38 | 976.59 | 16.72 |

### 整数1値＋float32の5値

| API | encode µs/件 | decode µs/件 | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 1,795.17 | 815.52 | 89.31 |
| CBOR | 1,392.07 | 1,059.39 | 28.47 |
| CBOR `encodeNumbers` | 369.01 | 1,058.04 | 28.47 |
| CDR | 3,472.82 | 5,037.59 | 28.00 |
| CDR `createArrayCodec` | 1,957.67 | 1,497.07 | 28.00 |
| MessagePack（MPack） | 1,240.20 | 981.31 | 47.94 |

### 整数48値（8件）

| API | encode µs/件 | decode µs/件 | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 192.54 | 137.47 | 248.75 |
| CBOR | 443.89 | 202.38 | 129.50 |
| CBOR `encodeNumbers` | 101.79 | 202.45 | 129.50 |
| CDR | 2,955.23 | 4,585.62 | 100.00 |
| CDR `createArrayCodec` | 1,236.96 | 1,348.63 | 100.00 |
| MessagePack（MPack） | 200.33 | 178.83 | 128.75 |


## 計測条件

- CoreS3／ESP32-S3、240 MHz、`esp32/m5stack_cores3`、SDK `394e7a365b19ef888f8cf61f717019dfc466f42a`、ESP-IDF 6.1、debug `-dl`・xsdb接続。対象はThread 1 `main`、Workerは観測されなかった。
- `data-shapes/main.js`を変更せず使用。前回保存した計測本体との差分は整形とimport順だけであることを正規化して確認。
- 整数6値、整数1値＋float32の5値、整数48値の順。各32入力を`Object.is`で全値往復検証し、計96入力が成功。
- 1コールバックあたり6値×8件、整数48値は1ペイロード。encode・decode各10秒以上。安定化5秒・baseline5秒・encode後5秒・decode後5秒。
- 時間はコーデック、ループ、チェックサム、バッチ内GCを含み、タイマー間待機を除外。追加warm-upはない。
- MPackだけを読み込むベンチアダプターに切り替え、JS/MPack同時比較の入力保持や5回中央値の条件は持ち込んでいない。
- CoreS3標準のchunk 78,848 B、slot 78,832 B、stack 8,192 B。`manifest_flat.json`でNativeモジュールとメモリ設定を確認。
- 500msごとのinstrumentポーリングと解析処理も従来どおり。各実装1セッションの結果で、日をまたぐばらつき・実行コア・GC・配置の影響を含む。

実行コマンド（リポジトリのルート、ESP-IDF環境読み込み済み）:

```sh
node examples/codec-bench/data-shapes/collect.mjs messagepack
python3 examples/codec-bench/data-shapes/analyze.py examples/codec-bench/logs/data-shapes-4Icezv
```

collectorはアプリのディレクトリから`mcconfig -dl -m -p esp32/m5stack_cores3`を実行した。
3ケースの検証・6負荷区間・最後の回復観測を終え、`done`後に`quit`を送った。計測中の例外停止はなく、終了時のみ既知の`Error opening network: -1`によりmcconfigはコード2で終了した。

## MessagePackの資源観測

同じ履歴数の重複と区間境界を従来の解析処理で除外した観測範囲。Slot・StackもB、CPUは%。システム空きメモリはPSRAMを含む。Stackはサンプル区間のピークであり、表の最大は観測最大。未取得と0を区別している。

### 整数6値

| 区間 | 採用点数 | Chunk B | Slot B | Stack B | System free B | CPU 0 % | CPU 1 % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 3 | 43,568 | 32,000 | 208 | 8,591,083 | 0 | 0 |
| encode | 8 | 61,324–63,884 | 59,664–61,904 | 1,424 | 8,591,083 | 100 | 0 |
| encode-recovery | 3 | 48,856 | 48,752 | 208 | 8,591,083 | 0 | 0 |
| decode | 8 | 3,216–77,552 | 11,072–77,792 | 1,248 | 8,591,083 | 100 | 0 |
| decode-recovery | 3 | 9,544 | 16,784 | 208 | 8,591,083 | 0 | 0 |

### 整数1値＋float32の5値

| 区間 | 採用点数 | Chunk B | Slot B | Stack B | System free B | CPU 0 % | CPU 1 % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 3 | 54,672 | 26,768 | 208 | 8,591,083 | 0 | 0 |
| encode | 8 | 17,972–72,736 | 18,464–54,144 | 1,424 | 8,591,083 | 100 | 0 |
| encode-recovery | 3 | 17,208 | 18,272 | 208 | 8,591,083 | 0 | 0 |
| decode | 8 | 4,036–61,860 | 10,976–64,352 | 1,248 | 8,591,083 | 100 | 0 |
| decode-recovery | 3 | 61,440 | 63,824 | 208 | 8,591,083 | 0 | 0 |

### 整数48値（8件）

| 区間 | 採用点数 | Chunk B | Slot B | Stack B | System free B | CPU 0 % | CPU 1 % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 2 | 46,424 | 14,400 | 208 | 8,591,083 | 0 | 0 |
| encode | 7 | 40,080–78,252 | 14,944–30,064 | 1,424 | 8,591,083 | 100 | 0 |
| encode-recovery | 2 | 77,900 | 30,512 | 208 | 8,591,083 | 0 | 0 |
| decode | 7 | 7,016–72,520 | 10,400–18,464 | 1,248 | 8,591,083 | 100 | 0 |
| decode-recovery | 2 | 53,308 | 16,976 | 208 | 8,591,083 | 0 | 0 |

ヒープはGCや前ケースの影響を含む。Nativeのmalloc使用量や長時間リークはこの記録だけでは判断しない。release、ESP-NOW、描画、実センサー入力は未計測。

## 保存物と参照

- `results.json`: 採用済み6 API×3ケースの比較値、各行の実装・取得日・出典、今回のmetadata。
- `metadata.json`: 今回のSDK・リポジトリ状態・ソースハッシュ。
- `raw/messagepack.jsonl.gz`: コマンド・応答・時刻・終了状態。
- `raw/messagepack-comparison.json.gz` / `raw/messagepack-analysis.json.gz`: 今回の全解析・資源観測値。
- `raw/manifest_flat.json`、`source-snapshot.tar.gz`: 実際の設定と計測時ソース。
- 以前のJS実装の値は[2026-12-05ベースライン](../2026-12-05-cores3/README.md)に保存。JS/MPack比較専用ベンチは[別記録](../2026-12-06-cores3-mpack/README.md)。

参照した指針: SDK `AGENTS.md`、Time / Optimizing Embedded JavaScript Guide、manifest仕様、ESP32 instrumentation実装。Time Guideの`microsecondsjson`表記と異なり、既存manifestは実在する`modules/base/microseconds`を使用。
