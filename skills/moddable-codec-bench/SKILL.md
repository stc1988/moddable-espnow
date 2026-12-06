---

name: moddable-codec-bench
description: moddable-espnow のcodec性能を実機・simulatorで計測し、条件を揃えて比較・グラフ更新する。codec間比較、JS/native比較、IMU実パケットのencode/decode計測に使う。
---

# Codec benchmark

このリポジトリのベンチは入力・バッチ・単位が異なる。最初に作業ツリーのルートを確認し、[計測モードとコマンド](references/measurement.md)から目的に合うものを選ぶ。既存の知見はリポジトリの `modules/codec/PERFORMANCE.md` を読む。

## 計測前

- `moddable-sdk-development` と `moddable-performance` の指針、使用中SDKの `AGENTS.md` を確認する。環境・計測・instrumentの共通説明はそれらを参照する。
- 対象ボード、SDKコミット、ESP-IDF、CPUクロック、debug/release、メモリ設定、アダプター、入力、バッチ、warm-upを確認する。明示された実機をsimulatorへ置き換えない。
- 速度計測と互換性確認を分ける。native実装はXS上の本体を検証し、Node用の参照実装やモックの成功で代用しない。
- 比較対象の値・ワイヤー表現を検証する。`Object.is`、既知のバイト列、両実装の相互decodeを使い、float32への丸めなど意図した差を記録する。

## 比較を成立させる条件

- codec間の数値配列比較は `data-shapes` の条件を維持する。JS/native専用ベンチの中央値をそこへ差し込まない。
- `integer48` の `us_per_payload` は48値全体。codec間グラフの6値1件は8件分で、`us_per_record = us_per_payload / 8`。サイズは常にペイロード全体のB。
- 待機を除いたスループットは `1_000_000 / us_per_record`。ログの `ops_per_s` は待機込みの別指標なので混同しない。encode/decodeは分けて示す。
- native化・バッファ変更だけで高速化を推定しない。CDRの配列↔構造体変換など、計測に入る費用を明記する。形式・ライブラリ単独の速さと同一視しない。
- 同じVMで複数実装・入力・結果を保持するベンチのヒープは共有される。実装別の最大RAM・native mallocのピーク・リーク有無を推定しない。
- 条件や実行コアの違う値、小差、1セッションだけの順位を一般化しない。過去値を継承する場合は取得日・実装・変更点・未再計測の範囲を残す。削除済みAPIは現在の比較へ戻さない。

## 採取・解析・報告

1. 対象アプリから起動し、実際のdebugger接続後に対象VMを確認してinstrumentを採る。ビルド中のesptoolの `Connected to ESP32...` を接続完了と扱わない。
2. 完走マーカー、全ケース・全方向・必要なラウンド数、往復検証、snapshot、終了状態を確認する。時間上限で途中終了した回は採用しない。計測設定を変えず収集期限を延長して再実行できる。
3. `data-shapes/analyze.py` は複数行のxsdb JSONをデコーダーで読み、同じ履歴数と区間境界のサンプルを除く。native専用ベンチのテキスト出力は [scripts/analyze-native.py](scripts/analyze-native.py) で中央値・倍率・資源観測を検証する。
4. CPU・JSヒープ・stack・GC・system free・Timer/Socket/Fileをbaseline／負荷／回復で読む。Stackは区間ピーク、GCはSDKのリセット方式を確認し、取り逃がした区間を含む総回数にしない。PSRAM込みの空きメモリを内部RAMの空きと呼ばない。
5. 終了は `quit`。終了コード2を許容できるのは、全検証・計測・回復観測が完了し、quit後だけに既知の `Error opening network: -1` が出た場合。途中の例外停止・abort・切断を成功扱いしない。負例テストのcaught exceptionと停止を区別する。
6. 速度・サイズ・採否・条件・限界を `modules/codec/PERFORMANCE.md` と必要なcodec説明へ反映する。グラフは文書の表と同じ値から作り、丸め前の値で換算し、同じケースのencode/decodeの軸を揃える。

## 記録の扱い

元ログ・metadata・一時JSON・ソースsnapshotは検証中に `examples/codec-bench/logs/` や一時ディレクトリへ置く。ログはGit管理外。検証後に残す成果物はcodecの知見・条件付き比較表／グラフと再利用できる計測手順であり、日付別の結果アーカイブを作らない。結果JSON・圧縮ログ・ビルド出力・ソースsnapshotをリポジトリへ追加しない。

新しい知見で本スキルを更新するのは、再現手順や比較判断が変わる場合。計測値やcodecの選択理由はcodec文書へ書き、スキルへ蓄積しない。
