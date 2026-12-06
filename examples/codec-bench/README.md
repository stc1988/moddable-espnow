# コーデックの性能計測

ESP32 1台で、エンコードとデコードの処理時間を個別に測ります。計測中の処理はコーデックの呼び出しとループで、ESP-NOW通信、IMU、画面描画は使いません。

## 現在採用している実装の実機結果（2026-12-06更新）

MessagePack欄を、MPack v1.1.1を採用した実装の再計測値へ更新しました。JSON・CBOR・CDRは2026-12-05の改善後の記録を引き継いでいます。全行CoreS3／240 MHz／同じSDK／debug・xsdb接続で、既存の`data-shapes`ベンチを使っています。

時間は6値のレコード1件あたりのµs。整数48値はペイロード全体の処理時間を8で割り、サイズは48値全体のBを表示します。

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

MessagePackは各ケース32入力、1コールバックあたり6値×8件（整数48値では1ペイロード）、encode・decode各10秒以上、安定化・baseline・各回復5秒で計測しました。先のJS/MPack比較の「256回warm-up・128回/バッチ・5回の中央値」とは別の計測です。CBORの数値配列専用APIとCDRの配列APIは汎用APIと区別してください。

MessagePackの出力サイズは旧JS版と同じです。浮動小数点ケースは同じfloat32精度の入力でも、MessagePackは非整数をfloat64で格納するため、改善後CBORやCDRとサイズが異なります。各実装1セッションの結果であり、小差の再現性やrelease・通信性能は未評価です。

詳細・元ログ・ソースは[2026-12-06 CoreS3比較記録](results/2026-12-06-cores3/README.md)に保存しています。

## データ特性別の比較とベースライン

[2026-12-05 改善実験](results/2026-12-05-optimization/README.md)に、CBOR・CDRの採用変更とMessagePackの不採用案の実測値を保存しています。

[2026-12-05 CoreS3ベースライン](results/2026-12-05-cores3/README.md)に、整数6値・浮動小数点6値・整数48値の結果、条件、元ログ、計測時のソースを保存しています。以下の名前付きオブジェクトのベンチとは入力とバッチ件数が異なるため、結果を直接混ぜて比較しないでください。

再計測はESP-IDF環境を読み込んで、リポジトリのルートから実行します。

```sh
node examples/codec-bench/data-shapes/collect.mjs
```

結果の解析とベースラインとの差分表示は、リンク先の手順を参照してください。

`messagepack` は採用済みの `messagepack/mpack` を使います。

採取対象は `json`、`cbor`、`cbor-numbers`、`cdr`、`cdr-array`、`messagepack` です。`cbor-numbers` は数値配列専用の `encodeNumbers()`、`cdr-array` は `createArrayCodec()` を使います。専用APIと汎用APIの結果は区別して比較してください。一部だけを測る場合は、採取コマンドの末尾に対象名を指定できます。

```sh
node examples/codec-bench/data-shapes/collect.mjs cbor cbor-numbers
```

各専用APIの解析結果は、対応する汎用コーデックのベースラインと比較します。数値配列の長さ・入力値・計測本体は共通です。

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
