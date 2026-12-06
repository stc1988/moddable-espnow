# コーデックの性能計測

ESP32 1台で、エンコードとデコードの処理時間を個別に測ります。計測中の処理はコーデックの呼び出しとループで、ESP-NOW通信、IMU、画面描画は使いません。

## 現在採用している実装の実機結果（2026-12-06更新）

CDRを **Micro CDR v2.0.2 native版** として採用し、codec間比較と同じ`data-shapes`ベンチで再計測した値へ更新しました。MessagePackはMPack v1.1.1です。JSON・CBORは2026-12-05、MessagePackは2026-12-06の記録を引き継いでいます。各行の取得日と出典は[採用版の比較記録](results/2026-12-06-cores3-adopted/README.md)に保存しています。

全行CoreS3／240 MHz／同じSDK／debug・xsdb接続です。スループットは6値を1件とした件/秒で、整数48値のペイロードは8件として数えます。サイズはペイロード全体のBです。encode・decodeを分け、同じケースでは縦軸の上限を揃えています。

丸め前の処理時間から`1,000,000 ÷ µs/件`で換算し、バッチ内のGCを含め、timer間の待機を除きます。実時間あたりの通信スループットではありません。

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

このアダプター込みの比較では、native CDRは旧JS版から改善したものの、encode／decodeとも全ケースで4形式中最下位です。小さいペイロードと固定スキーマが強みで、現状は速度を理由に選ぶ根拠は弱い結果です。変換・検証・オブジェクト生成の費用は分離していないため、形式やライブラリ単独の性能とは区別してください。

CDRの今回の計測とMessagePackの採用時計測は、各ケース32入力、1コールバックあたり6値×8件（整数48値では1ペイロード）、encode・decode各10秒以上、安定化・baseline・各回復5秒の条件です。CDRは配列入力からスキーマ付きレコードへの変換と、デコード後の配列への変換を含みます。先のJS／native比較の「256回warm-up・128回/バッチ・5ラウンド中央値」は、このcodec間グラフに使っていません。

CDRの出力サイズは旧JS版と同じ16／28／100 Bです。MessagePackは非整数をfloat64で格納するため、同じfloat32精度の入力でもCBORやCDRとサイズが異なります。CBORの汎用処理は維持されていますが、数値専用APIの削除後の再計測は今回行っていません。各実装1セッションの記録で、取得日をまたぐばらつき、release・通信性能は未評価です。

数値配列CBORとCDR配列の専用API・比較アプリは削除済みです。過去の記録には削除前の結果が残っています。

[採用版の比較グラフ・詳細・元ログ](results/2026-12-06-cores3-adopted/README.md)、[CDRのJS／native専用比較](results/2026-12-06-cores3-microcdr/README.md)を参照してください。

## データ特性別の比較とベースライン

[2026-12-05 改善実験](results/2026-12-05-optimization/README.md)に、CBOR・CDRの採用変更とMessagePackの不採用案の実測値を保存しています。

[2026-12-05 CoreS3ベースライン](results/2026-12-05-cores3/README.md)に、整数6値・浮動小数点6値・整数48値の結果、条件、元ログ、計測時のソースを保存しています。以下の名前付きオブジェクトのベンチとは入力とバッチ件数が異なるため、結果を直接混ぜて比較しないでください。

再計測はESP-IDF環境を読み込んで、リポジトリのルートから実行します。

```sh
node examples/codec-bench/data-shapes/collect.mjs
```

結果の解析とベースラインとの差分表示は、リンク先の手順を参照してください。

`messagepack` は採用済みの `messagepack/mpack` を使います。

採取対象は `json`、`cbor`、`cdr`、`messagepack` です。一部だけを測る場合は、採取コマンドの末尾に対象名を指定できます。

```sh
node examples/codec-bench/data-shapes/collect.mjs cbor
```

コーデックの境界値、バイト配置、不正入力の拒否を実機で確認するアプリは `checks` にあります。xsdbで `CHECKS PASS` を確認して終了します。

```sh
(cd examples/codec-bench/checks && mcconfig -dl -m -p esp32/m5stack_cores3)
```

| 形式        | アプリ                     |
| ----------- | -------------------------- |
| CBOR        | [cbor](cbor)               |
| CDR         | [cdr](cdr)                 |
| JSON        | [json](json)               |
| MessagePack | [messagepack](messagepack) |

M5Stack CoreS3の場合は、リポジトリのルートから次のコマンドを実行します。ほかの形式ではパスの `cdr` を表にあるディレクトリ名に置き換えます。

```sh
(cd examples/codec-bench/cdr && mcconfig -dl -m -p esp32/m5stack_cores3)
```

起動すると32種類の値の往復を検証します。デコードの負荷にはこのとき作ったペイロードを使います。`Payload` にはペイロードの最小・最大・平均サイズを表示します。

## 4形式を自動で計測する

CoreS3をUSBで接続し、ESP-IDF環境を読み込んだMacのターミナルで、リポジトリのルートから実行します。アプリの書き込み、`xsdb` の起動、計測値の採取を4形式について順に行います。

```sh
node examples/codec-bench/collect.mjs
```

一部だけ計測するには、末尾に `json cdr` のように形式名を渡します。計測結果は、実行時に表示される `examples/codec-bench/logs/codec-bench-*` ディレクトリに形式別のJSONLとして保存されます。ログには `xsdb` のコマンドと応答、各区間のマーカー、ホスト側の経過時刻を記録します。`info instruments` は500msごとに問い合わせるため、同じサンプルが複数回記録されることがあります。

## xsdbで個別に計測する

アプリは起動後、自動で次の区間を進みます。ログの `phase` と `t_ms` で各区間の開始を確認できます。`t_ms` はアプリ内の計測開始からの経過ミリ秒です。

| `phase`           | 目安     | 動作                     |
| ----------------- | -------- | ------------------------ |
| `stabilize`       | 5秒      | 往復検証後の安定化       |
| `baseline`        | 5秒      | 負荷をかける前の待機     |
| `encode`          | 10秒     | エンコードを繰り返す     |
| `encode-recovery` | 5秒      | エンコード後の待機       |
| `decode`          | 10秒     | デコードを繰り返す       |
| `decode-recovery` | 5秒      | デコード後の待機         |
| `done`            | 計測終了 | アイドル状態で接続を維持 |

アプリを実行したまま、xsdbで `info instruments` をおおむね1秒間隔で実行します。`baseline`、各負荷区間、回復区間で `Chunk used`、`Slot used`、`Stack used`、`Garbage collections`、`System bytes free`、`CPU 0` / `CPU 1` など、表示される項目を記録します。区間の境目をまたぐサンプルは集計から外します。GC回数を処理件数で割る場合は、カウンタの集計方式を確認し、GC回数と処理件数で同じ時間範囲を使います。

エンコードとデコードの終了ログには、処理件数 `ops`、区間全体の時間 `wall_ms`、バッチ内の合計時間 `active_ms`、処理1回あたりの `us_per_op`、区間全体のスループット `ops_per_s` を出します。`us_per_op` にはバッチ内で発生したGCの時間を含み、バッチ間の待ち時間を除きます。比較には同じ端末、SDK、ビルド条件を使います。

## 入力データ

すべての形式で `sequence`、`ax`、`ay`、`az`、`bx`、`by` を持つ同じオブジェクトを渡します。JSON、CBOR、MessagePackはフィールド名もペイロードに含めます。CDRはフィールドの型と順序をスキーマで共有します。この計測は名前付きフィールドのケースです。IMU-syncのCBOR・JSON・MessagePackは配列を使うため、計測結果をそのまま当てはめることはできません。

## ファイル構成

- `shared/` と形式別ディレクトリ: 名前付きオブジェクトの計測。
- `data-shapes/`: 整数・浮動小数点・配列長を変えた計測アプリ、収集、解析。
- `imu-packet/`: IMU通信パケット全体の計測本体。`data-shapes/apps/imu-*` から形式を選択する。
- `checks/`: 実機上でのコーデック検証。
- [messagepack-compare/](messagepack-compare/README.md): JS版とMPack Native版のsimulator比較、互換性検証、ログ収集。
- `tests/`: 計測処理と解析のホストテスト。
- `results/<日付・条件>/`: 保存済みの計測記録。ベースラインか実験結果かは各READMEに記載する。
- `logs/`: 再計測時の作業ログ（Git管理外）。

ホストテストはリポジトリのルートから `npm test` でまとめて実行します。
