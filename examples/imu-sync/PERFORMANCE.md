# IMUの性能計測

計測時は[codecベンチスキル](../../skills/moddable-codec-bench/SKILL.md)を参照してください。codec単体の知見は[codecの性能と選択](../../modules/codec/PERFORMANCE.md)にまとめています。

CBORとProtobufの実パケット全体のencode/decodeを測る手順です。数値配列専用のCBOR APIと比較アプリは削除しました。過去の数値配列ベンチの結果を、現在のIMUパケットの性能として扱わないでください。

## ホスト検証

リポジトリのルートで実行します。

```sh
npm run typecheck
npm test
```

ホストテストでは既知のCBOR・CDRバイト列、量子化の精度・飽和処理、不正入力、ベンチの進行と解析を確認します。CBORは整数・文字列の部分実装を使うため、実Cコーデックの検証は次の実機チェックで行います。模擬時計の時間値は性能結果として扱いません。

## Cコーデックの確認

書き換えてよいCoreS3を1台接続し、対応するESP-IDFの`export.sh`を読み込みます。次のコマンドは実機への書き込みを行います。

```sh
cd examples/codec-bench/checks
mcconfig -dl -m -p esp32/m5stack_cores3
```

`CHECKS PASS`と`phase=done`を確認し、xsdbで`quit`します。例外停止や切断は成功扱いにしません。

## 実パケットのencode/decode

リポジトリのルートから実行します。このコマンドも接続した実機を書き換えます。

```sh
source "$IDF_PATH/export.sh"
node examples/codec-bench/data-shapes/collect.mjs imu-protobuf imu-cbor
```

表示された`Logs:`のディレクトリを解析します。

```sh
python3 examples/codec-bench/data-shapes/analyze.py examples/codec-bench/logs/data-shapes-XXXXXX
```

ベンチは32種類の入力を使い、6つの整数に識別子とバージョンを加えます。CBORは文字列 `"imu"` を先頭に置く配列、Protobufは数値 `0x49` を識別子に使う8フィールドのメッセージです。Protobufのencodeは送信前の値域検証も含みます。decodeにはヘッダー・範囲検証とSnapshotの復元を含みます。センサー入力、量子化、ESP-NOW送受信、描画は含みません。

32入力の往復を確認し、安定化5秒、baseline 5秒、encode 10秒以上、回復5秒、decode 10秒以上、回復5秒の順に進めます。1回8件の処理をまとめて計時し、ループ・チェックサム・実行中のGCを含み、Timer間の待機は除きます。元ログ、SDK情報、コーデック・protocol・ベンチのハッシュを保存します。

再現性を評価するときは独立セッションを最低3回繰り返し、検証中は各回の作業ログを上書きせず、中央値と最小値・最大値を報告します。検証後は知見と条件を文書へ反映し、生ログや日付別の結果アーカイブはGitへ追加しません。SDK、CPUクロック、debug設定、入力、タイミング、実行コアが違う場合は条件の差として記録します。`info instruments`のChunk/Slot、GC、CPU、System Free Memoryも確認します。空きシステムメモリにはPSRAMが含まれるため、内部RAMの余裕と同一視しません。

## 無線と表示を含む確認

2台に`cbor/sender`と`cbor/receiver`を書き込み、[同期の確認手順](README.md#同期と確認)を実施します。比較時は両端のチャネル、peer、更新間隔、描画設定、設置位置を固定します。

両端を5秒安定させ、10秒以上の通常動作を観測します。送信中のスキップ、連番の欠落、`radio.info.receiveDropped`、送信失敗、GC、CPU負荷を区別して記録します。現在の画面・ログはこれらを全件自動集計しないため、定量的な比較には両端でカウンターを採取する処理が必要です。連番の欠落には送信スキップも含まれます。

クロックを同期していない2台の時刻差から片道遅延を求めません。RTTを測る場合は計測用の応答を追加し、その通信負荷も条件に含めます。描画あり・なしの比較では同じcodecどうしで描画の負荷を確認します。
