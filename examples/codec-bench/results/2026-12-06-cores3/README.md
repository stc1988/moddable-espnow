# コーデックの実機比較 — 2026-12-06更新

現在採用中の4形式の比較は[Micro CDR採用後の比較記録](../2026-12-06-cores3-adopted/README.md)を参照してください。以下はMPack採用時点の履歴です。

この文書は計測当時の記録です。数値配列CBORとCDR配列の専用API・比較アプリは現在の実装から削除されています。

MessagePack実装として採用したMPack v1.1.1を、既存の他コーデック比較と同じ条件で再計測した。JSON・CBOR・CDRは[2026-12-05改善後の記録](../2026-12-05-optimization/README.md)を引き継ぎ、MessagePackの3ケースを今回の実測値へ更新した。

スループットの単位は6値を1件とした件/秒です。整数48値のペイロードは8件として数え、サイズは48値全体のBを表示します。

## コーデック比較

グラフはencode・decodeを分け、同じケースでは縦軸の上限を揃えています。CBOR数値専用は`encodeNumbers`、CDR配列は`createArrayCodec`、MessagePackはMPack版です。

スループットは、丸め前の処理時間から`1,000,000 ÷ µs/件`で換算しています。バッチ内のGCを含む処理時間に基づき、タイマー間の待機時間を除いた値です。待機を含む実時間あたりの処理件数とは異なります。

### 整数6値

```mermaid
xychart-beta
    title "整数6値 encode スループット"
    x-axis ["JSON", "CBOR", "CBOR数値専用", "CDR", "CDR配列", "MessagePack"]
    y-axis "件/秒（6値＝1件）" 0 --> 4000
    bar [1263.45, 737.86, 3206.81, 265.77, 485.27, 820.76]
```

```mermaid
xychart-beta
    title "整数6値 decode スループット"
    x-axis ["JSON", "CBOR", "CBOR数値専用", "CDR", "CDR配列", "MessagePack"]
    y-axis "件/秒（6値＝1件）" 0 --> 4000
    bar [2814.44, 996.19, 994.64, 196.99, 676.36, 1023.97]
```

| API | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 1,263.45 | 2,814.44 | 31.97 |
| CBOR | 737.86 | 996.19 | 16.94 |
| CBOR `encodeNumbers` | 3,206.81 | 994.64 | 16.94 |
| CDR | 265.77 | 196.99 | 16.00 |
| CDR `createArrayCodec` | 485.27 | 676.36 | 16.00 |
| MessagePack（MPack） | 820.76 | 1,023.97 | 16.72 |

### 整数1値＋float32の5値

```mermaid
xychart-beta
    title "整数1値＋float32の5値 encode スループット"
    x-axis ["JSON", "CBOR", "CBOR数値専用", "CDR", "CDR配列", "MessagePack"]
    y-axis "件/秒（6値＝1件）" 0 --> 3000
    bar [557.05, 718.36, 2709.98, 287.95, 510.81, 806.32]
```

```mermaid
xychart-beta
    title "整数1値＋float32の5値 decode スループット"
    x-axis ["JSON", "CBOR", "CBOR数値専用", "CDR", "CDR配列", "MessagePack"]
    y-axis "件/秒（6値＝1件）" 0 --> 3000
    bar [1226.22, 943.94, 945.14, 198.51, 667.97, 1019.05]
```

| API | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 557.05 | 1,226.22 | 89.31 |
| CBOR | 718.36 | 943.94 | 28.47 |
| CBOR `encodeNumbers` | 2,709.98 | 945.14 | 28.47 |
| CDR | 287.95 | 198.51 | 28.00 |
| CDR `createArrayCodec` | 510.81 | 667.97 | 28.00 |
| MessagePack（MPack） | 806.32 | 1,019.05 | 47.94 |

### 整数48値（8件）

```mermaid
xychart-beta
    title "整数48値（8件） encode スループット"
    x-axis ["JSON", "CBOR", "CBOR数値専用", "CDR", "CDR配列", "MessagePack"]
    y-axis "件/秒（6値＝1件）" 0 --> 10000
    bar [5193.78, 2252.79, 9824.36, 338.38, 808.44, 4991.66]
```

```mermaid
xychart-beta
    title "整数48値（8件） decode スループット"
    x-axis ["JSON", "CBOR", "CBOR数値専用", "CDR", "CDR配列", "MessagePack"]
    y-axis "件/秒（6値＝1件）" 0 --> 10000
    bar [7274.50, 4941.29, 4939.39, 218.07, 741.49, 5592.05]
```

| API | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 5,193.78 | 7,274.50 | 248.75 |
| CBOR | 2,252.79 | 4,941.29 | 129.50 |
| CBOR `encodeNumbers` | 9,824.36 | 4,939.39 | 129.50 |
| CDR | 338.38 | 218.07 | 100.00 |
| CDR `createArrayCodec` | 808.44 | 741.49 | 100.00 |
| MessagePack（MPack） | 4,991.66 | 5,592.05 | 128.75 |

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
