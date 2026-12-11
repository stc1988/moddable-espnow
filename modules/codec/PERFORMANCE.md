# codecの性能と選択

この文書は、2026-12-05〜06の数値・文字列のCoreS3計測から分かったことと、採用中の実装の条件付き比較をまとめたものです。形式一般の順位や他の機器での性能保証ではありません。再計測時は[計測スキル](../../skills/moddable-codec-bench/SKILL.md)、実行コマンドは[ベンチアプリ](../../examples/codec-bench/README.md)を参照してください。

## 選択に役立つ知見

- **JSON**：整数6値・48値のencodeと全ケースのdecodeが、この比較では最速でした。一方、数値をテキストで送るためペイロードは大きくなります。速度と通信サイズを分けて判断してください。
- **CBOR**：浮動小数点の小さいペイロードと汎用の配列・オブジェクトを両立できます。正確にfloat32で表せる有限数をfloat32で送る変更は、5浮動小数点＋1整数のケースを47.96875 Bから28.46875 Bへ約40.65%縮小しました。入力精度は維持しています。
- **MessagePack**：MPack native版はJS版より速く、既存の出力バイト列も維持しました。この比較の浮動小数点encodeは4形式中最速です。ただし現行実装は非整数をfloat64で格納するので、float32精度の入力でもCBOR・CDRよりペイロードが大きくなります。`messagepack` はJS版、`messagepack/mpack` はnative版というimportの区別があります。
- **CDR**：Micro CDR native化で改善しましたが、今回のアダプター込み比較ではencode/decodeとも全3ケースで最下位でした。現在の強みは最小の16／28／100 Bと共有スキーマで、速度を理由に選ぶ根拠は弱い結果です。配列↔構造体変換・検証・JSオブジェクト生成を含み、それぞれの費用を分離していないため、形式やMicro CDR単独の遅さとは断定しません。

APIの選択は[codecの対応範囲](README.md)と合わせて判断します。サイズ、スキーマの共有、型の互換性、送受信後の検証を含む実際のprotocolを考慮してください。

## 採用中の4形式の比較

### 条件と読み方

M5Stack CoreS3／ESP32-S3、240 MHz、Moddable SDK `394e7a365b19ef888f8cf61f717019dfc466f42a`（10.1.1-1）、ESP-IDF 6.1、debug `-dl`・xsdb接続、各アプリのThread 1 `main`で計測しました。Workerは観測されませんでした。

JSON・CBORは2026-12-05の汎用API、MessagePackは2026-12-06のMPack v1.1.1、CDRは同日のMicro CDR v2.0.2です。JSONとMPackのソースは更新時のハッシュ比較で一致。CBORは数値専用APIだけ削除され、汎用処理は維持されていますが、削除後の再計測はしていません。

`data-shapes` は各32入力、整数6値→整数1値＋float32×5→整数48値の順です。全値を`Object.is`で往復検証し、1callbackあたり6値×8件（48値では1ペイロード）を処理します。各ケースで安定化5秒・baseline 5秒・encode 10秒以上・回復5秒・decode 10秒以上・回復5秒。追加warm-upや中央値化はしていません。CDRの配列→レコードとレコード→配列のアダプター費用も含みます。

グラフは **6値を1件とした件/秒**。48値は8件に正規化し、サイズはペイロード全体のBです。丸め前のactive時間から `1,000,000 ÷ µs/件` で計算しています。ループ・チェックサム・バッチ内GCを含み、timer待機・ESP-NOW通信・描画を除きます。各ケースのencode/decodeは同じ軸上限です。

### 整数6値

```mermaid
xychart-beta
    title "整数6値 encode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（6値＝1件）" 0 --> 4000
    bar [1263.45, 737.86, 501.38, 820.76]
```

```mermaid
xychart-beta
    title "整数6値 decode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（6値＝1件）" 0 --> 4000
    bar [2814.44, 996.19, 441.37, 1023.97]
```

| API                  | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| -------------------- | -----------: | -----------: | ----------------: |
| JSON                 |     1,263.45 |     2,814.44 |             31.97 |
| CBOR                 |       737.86 |       996.19 |             16.94 |
| CDR（Micro CDR）     |       501.38 |       441.37 |             16.00 |
| MessagePack（MPack） |       820.76 |     1,023.97 |             16.72 |

### 整数1値＋float32の5値

```mermaid
xychart-beta
    title "整数1値＋float32の5値 encode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（6値＝1件）" 0 --> 3000
    bar [557.05, 718.36, 482.25, 806.32]
```

```mermaid
xychart-beta
    title "整数1値＋float32の5値 decode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（6値＝1件）" 0 --> 3000
    bar [1226.22, 943.94, 435.85, 1019.05]
```

| API                  | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| -------------------- | -----------: | -----------: | ----------------: |
| JSON                 |       557.05 |     1,226.22 |             89.31 |
| CBOR                 |       718.36 |       943.94 |             28.47 |
| CDR（Micro CDR）     |       482.25 |       435.85 |             28.00 |
| MessagePack（MPack） |       806.32 |     1,019.05 |             47.94 |

### 整数48値（8件）

```mermaid
xychart-beta
    title "整数48値（8件） encode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（6値＝1件）" 0 --> 10000
    bar [5193.78, 2252.79, 1748.73, 4991.66]
```

```mermaid
xychart-beta
    title "整数48値（8件） decode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（6値＝1件）" 0 --> 10000
    bar [7274.50, 4941.29, 750.05, 5592.05]
```

| API                  | encode 件/秒 | decode 件/秒 | 平均 B/ペイロード |
| -------------------- | -----------: | -----------: | ----------------: |
| JSON                 |     5,193.78 |     7,274.50 |            248.75 |
| CBOR                 |     2,252.79 |     4,941.29 |            129.50 |
| CDR（Micro CDR）     |     1,748.73 |       750.05 |            100.00 |
| MessagePack（MPack） |     4,991.66 |     5,592.05 |            128.75 |

## 文字列を含む4形式の比較

2026-12-06、前述と同じCoreS3／240 MHz／SDK `394e7a3`／ESP-IDF 6.1／debug `-dl`、各アプリのThread 1 `main`で計測しました。Workerは観測されませんでした。`data-shapes/collect.mjs --strings`で再現できます。

ASCIIと日本語・絵文字はどちらも`[sequence, text]`の2要素で、文字列部分を64 UTF-8 Bに揃えています。混在ケースは`[sequence, ASCII名, int16値, 日本語・絵文字の状態, float32値, 日本語の説明]`の6要素です。各32入力を全値往復検証し、各ケースの先頭ワイヤーを独立したデコーダでも検証しました。日本語・絵文字を標準UTF-8として復元できることも確認しています。

各ケースは安定化5秒→baseline 5秒→encode 10秒以上→回復5秒→decode 10秒以上→回復5秒、8ペイロード/callback、追加warm-upなしです。**1ペイロード＝1件**で、数値48値の8件正規化は適用しません。生成済みのJS文字列を渡し、UTF-8変換・復元、入力検証、出力確保、チェックサム、GCを含みます。文字列生成・timer待機・無線・描画は含みません。CDRには従来どおり配列↔構造体変換を含みます。

以下の時間はµs/ペイロード（小さいほど速い）、サイズは32入力の平均です。グラフは同じ丸め前の値から換算した件/秒で、各ケースのencode/decodeの軸を揃えています。

### ASCII 64 B

| API | encode µs | decode µs | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 942.38 | 444.95 | 70.69 |
| CBOR | 1,998.90 | 1,515.51 | 68.25 |
| CDR (Micro CDR) | 2,704.10 | 2,498.00 | 77.00 |
| MessagePack (MPack) | 1,961.43 | 1,298.00 | 68.00 |

```mermaid
xychart-beta
    title "ASCII 64 B encode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（1ペイロード＝1件）" 0 --> 2500
    bar [1061.14, 500.28, 369.81, 509.83]
```

```mermaid
xychart-beta
    title "ASCII 64 B decode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（1ペイロード＝1件）" 0 --> 2500
    bar [2247.44, 659.84, 400.32, 770.41]
```

### 日本語・絵文字 64 B

| API | encode µs | decode µs | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 932.42 | 442.02 | 70.69 |
| CBOR | 2,019.28 | 1,631.01 | 68.25 |
| CDR (Micro CDR) | 2,731.61 | 2,593.18 | 77.00 |
| MessagePack (MPack) | 1,968.32 | 1,456.10 | 68.00 |

```mermaid
xychart-beta
    title "日本語・絵文字 64 B encode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（1ペイロード＝1件）" 0 --> 2500
    bar [1072.48, 495.23, 366.09, 508.05]
```

```mermaid
xychart-beta
    title "日本語・絵文字 64 B decode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（1ペイロード＝1件）" 0 --> 2500
    bar [2262.37, 613.12, 385.63, 686.77]
```

### 数値・文字列の混在6要素

| API | encode µs | decode µs | 平均 B/ペイロード |
| --- | ---: | ---: | ---: |
| JSON | 1,505.10 | 509.42 | 61.88 |
| CBOR | 3,034.58 | 2,116.74 | 50.00 |
| CDR (Micro CDR) | 5,263.40 | 3,954.83 | 67.00 |
| MessagePack (MPack) | 2,514.47 | 1,690.36 | 53.50 |

```mermaid
xychart-beta
    title "数値・文字列の混在6要素 encode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（1ペイロード＝1件）" 0 --> 2000
    bar [664.41, 329.53, 189.99, 397.70]
```

```mermaid
xychart-beta
    title "数値・文字列の混在6要素 decode スループット"
    x-axis ["JSON", "CBOR", "CDR (Micro CDR)", "MessagePack (MPack)"]
    y-axis "件/秒（1ペイロード＝1件）" 0 --> 2000
    bar [1963.03, 472.42, 252.86, 591.59]
```

### 今回の選択判断

この入力では全3ケースのencode/decodeでJSONが最速でした。64 Bの文字列ではMessagePackが68 Bで最小、混在ケースではCBORが平均50 Bで最小です。CDRは64 B文字列で77 B、混在で67 Bになり、数値ケースの最小サイズという利点はこの文字列入力には当てはまりません。CDRのヘッダー・長さ・NUL終端・アラインメントや、他形式の数値幅などがサイズ差に含まれます。

同じ64 UTF-8 BでASCIIから日本語・絵文字へ変えたときの時間差は次のとおりです。正は遅くなったことを示します。encodeは約±1%、decodeは最大約12%の差がありました。文字列変換だけの費用は分離しておらず、単一セッション・固定順の結果なので、小差の有意性や一般的なUnicode処理の増分を示す値ではありません。

| API | encode時間の変化 | decode時間の変化 |
| --- | ---: | ---: |
| JSON | -1.06% | -0.66% |
| CBOR | +1.02% | +7.62% |
| CDR (Micro CDR) | +1.02% | +3.81% |
| MessagePack (MPack) | +0.35% | +12.18% |

## native化の比較で押さえる点

同じCoreS3／240 MHz／SDK／debug条件でJS版とnative版を比較しました。各32入力、5ラウンドの中央値、ラウンドごとに実装順を反転、各計測前256回warm-up、128回/バッチ、active時間200 ms以上の専用ベンチです。

- **MessagePack（MPack v1.1.1）**：数値3ケースと文字列・バイナリを含むマップで、encodeは1.89〜11.19倍、decodeは2.09〜4.14倍に高速化しました。128入力で出力一致・相互decodeを確認し、バイト列とサイズを維持しています。
- **CDR（Micro CDR v2.0.2）**：数値3ケースで、encodeは2.18〜7.13倍、decodeは2.60〜6.42倍に高速化し、旧7型のバイト列とサイズを維持しました。旧JS実装と比較ベンチは削除済みで、この倍率は削除前の記録です。

専用ベンチはcodec間比較と条件が異なり、CDRには配列↔構造体変換の費用も入りません。native化の改善倍率から、他codecとの順位や実アプリ全体の改善率は判断できません。

## 最適化の判断で残す教訓

- JS MessagePackでバッファ拡張・書き込みを整理した2案は、主な整数6値encodeが約5.43%／16.75%悪化し、不採用でした。他ケースの小さな改善だけで採用せず、必要な入力を実機で評価します。複数変更をまとめた試験で、個別操作の費用は分離していません。
- 数値専用APIで汎用処理を省くと大きく改善した実験もありましたが、そのAPIと比較アプリは削除済みです。現在のCBOR／CDRの比較やIMU実パケットへ、その専用APIの数字を混ぜません。
- JSONの対照計測は約−1.04〜+0.22%の差で、実装は同じでした。CPUコアが違った回もあり、数%の差をコード変更だけの効果とは断定しません。
- CDRではGC後にnative側のフィールド名参照が壊れる問題を修正し、動的な名前を保持したままGCを強制する回帰テストを追加しました。速度だけでなく、実機・長い繰り返し・割り当てを含む互換性検証が必要です。

## 実運用への限界

比較値は各実装1セッションのdebug計測です。セッション間の再現性、release、異なる長さ・エスケープの多い文字列、無線、描画、実センサー、実パケット全体は別途確認が必要です。ベンチでのnative単体改善を、IMU同期全体の改善率として説明しないでください。

## 文書と作業データの扱い

ベンチから残すものは本書のような知見、条件付き比較、採用判断と再利用できる手順です。生ログ、結果JSON、日付別のレポート、ソースsnapshotは検証中の作業データとして扱い、Git管理対象にはしません。新しい計測では条件・取得日・対象実装・検証範囲を明記して本書を更新します。

参照指針：Moddable SDKのAGENTS.md、Time／Optimizing Embedded JavaScript Guide、XS in C、ESP32 instrumentation実装。計測手順の詳細は[スキル](../../skills/moddable-codec-bench/SKILL.md)に集約しています。
