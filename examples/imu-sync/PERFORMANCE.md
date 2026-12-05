# IMUの性能比較

今回の実装では実機計測を行っていない。数値CBORの3 B削減はバイト列で確認できるが、実パケット全体の速度改善率、無線遅延、GC、描画への効果は未評価。既存の数値6値ベンチの結果を実パケットの改善率には使わない。

2026-12-05の検証: ホストテスト65件、生成物の一致、型チェック、変更したコードのBiome検査が成功した。SDK `394e7a365b19ef888f8cf61f717019dfc466f42a`、ESP-IDF 6.1、`esp32/m5stack_cores3`で、数値CBOR sender、従来CBOR receiver、CDR sender、実機チェック、両IMUベンチを`mcconfig -d -m -p esp32/m5stack_cores3 -t build`でビルドした。

8アプリの展開済みmanifestも確認し、従来CBOR senderは変更前後で既存モジュール・資産の対応が同一だった。CDDLを正本に変更した後も、生成された端末用コードは生成元を示すコメント以外が同一で、型チェックと65件のホストテストを再確認した。

実機への書き込み、Cコーデックの実行、無線通信は検証していない。ベンチの進行と解析は模擬時計を使ったホストテストでも確認しており、その時間値を性能結果として扱わない。

## ホスト検証

2026-12-06の更新ではCDDLの構文解析を開発依存の`cddlparser` 0.6.0へ置き換え、`Snapshot`型と単位変換・量子化・復元を通常の`shared/protocol.ts`へ移した。CDDLの独自注釈とCDR用識別子は削除した。

ホストテスト65件、生成物の一致、型チェック、変更したコードのBiome検査が成功した。同じSDK・ESP-IDF・targetで上記6アプリを再ビルドし、展開済みmanifestにアプリ処理と生成済み通信定義が含まれ、`cddlparser`・生成ツールが含まれないことを確認した。

ベンチ2種とチェックアプリのmanifestでは変更前のモジュールを残し、アプリ処理のモジュールだけを追加している。CBOR v1/v2とCDRの既知バイト列、量子化の精度・飽和処理・不正入力のホストテストは維持している。今回も実機への書き込み・実行・計測は行っていない。

リポジトリのルートで実行する。

```sh
npm run typecheck
PATH="$PWD/node_modules/.bin:$PATH" node --test tests/*.test.mjs examples/imu-sync/tests/*.test.mjs
```

## Cコーデックの確認

後日、書き換えてよいCoreS3を1台接続し、対応するESP-IDFの`export.sh`を読み込む。次のコマンドは実機への書き込みを行う。

```sh
cd examples/codec-bench/checks
mcconfig -dl -m -p esp32/m5stack_cores3
```

`CHECKS PASS`と`phase=done`を確認し、xsdbで`quit`する。例外停止や切断は成功扱いにしない。

## 実パケットのencode/decode

リポジトリのルートから実行する。このコマンドも接続した実機を書き換える。

```sh
source "$IDF_PATH/export.sh"
node examples/codec-bench/characteristics/collect.mjs imu-cbor imu-cbor-numbers
```

表示された`Logs:`のディレクトリを解析する。

```sh
python3 examples/codec-bench/characteristics/analyze.py examples/codec-bench/logs/characteristics-XXXXXX
```

ベンチは同じ32種類の入力を使い、6つの整数から8要素のIMUペイロード全体を生成する。decodeにはヘッダー・範囲検証とSnapshotの復元を含む。センサー入力、量子化、ESP-NOW送受信、描画は含まない。単独レコード1件ごとの時間とペイロードのサイズを比較する。サイズ差は全入力で3 Bとなる。

各アプリで32入力の往復を確認し、安定化5秒、baseline 5秒、encode 10秒以上、回復5秒、decode 10秒以上、回復5秒の順に進める。1回8件の処理をまとめて計時し、ループ・チェックサム・実行中のGCを含み、Timer間の待機は除く。元ログ、SDK情報、コーデック・protocol・ベンチのハッシュを保存する。既存の数値配列ベンチの`main.js`とベースラインは変更していない。

最低3回は繰り返し、順序も`imu-cbor-numbers imu-cbor`に入れ替える。各回の結果を上書きせず保存し、中央値と最小値・最大値を報告する。SDK、CPUクロック、debug設定、入力、タイミング、実行コアが違う場合は比較条件の差として記録する。`info instruments`のChunk/Slot、GC、CPU、System Free Memoryも確認する。空きシステムメモリにはPSRAMが含まれるため、内部RAMの余裕と同一視しない。

## 無線と表示を含む確認

2台を用意したら、先に`cbor/receiver`を書き込み、その後senderを`cbor/sender`と`cbor-numbers/sender`で切り替える。両端のチャネル、peer、更新間隔、描画設定、設置位置を固定する。[同期の確認手順](README.md#同期と確認)を両方で実施する。

比較時は両端を5秒安定させ、10秒以上の通常動作を観測する。送信中のスキップ、連番の欠落、`radio.info.receiveDropped`、送信失敗、GC、CPU負荷を区別して記録する。現在の画面・ログはこれらを全件自動集計しないため、定量的な無線比較には両端でカウンターを採取する処理を追加する必要がある。連番の欠落には送信スキップも含まれ、すべてを無線損失とは数えない。

クロックを同期していない2台の時刻差から片道遅延を求めない。RTTを測る場合は計測用の応答を追加し、その通信負荷も条件に含める。描画あり・なしの比較では同じcodecどうしで描画による負荷を分けて確認する。これらの確認後に数値CBORを標準の送信形式へ切り替えるか判断する。

参照したSDK指針: `AGENTS.md`、Binary Guide、Time Guide、最適化Guide、manifest仕様。CDDL専用のGuideはなく、構文と構文木の扱いはRFC 8610と`cddlparser`の文書・型定義・実装を確認した。Time Guideの`microsecondsjson`表記と実装に相違があり、既存ベンチと同じ実在する`modules/base/microseconds`を使用している。
