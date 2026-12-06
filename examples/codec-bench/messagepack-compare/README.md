# MessagePack JS / MPack 比較

同じXS VMで、既存の `messagepack` とNative版の `messagepack/mpack` を比較します。
計測前に[codecベンチスキル](../../../skills/moddable-codec-bench/SKILL.md)を参照してください。既存の知見は[codecの性能と選択](../../../modules/codec/PERFORMANCE.md)にまとめています。

既定はsimulatorで、引数に `esp32/m5stack_cores3` を指定すると実機の検証と比較を行います。simulatorの結果はESP32の速度・RAM使用量・release性能を示しません。

リポジトリのルートから実行します。`MODDABLE` と `mcconfig` が使える環境が必要です。

```sh
node examples/codec-bench/messagepack-compare/collect.mjs
# 実機（書き込みを行う。ESP-IDF環境が必要）
# node examples/codec-bench/messagepack-compare/collect.mjs esp32/m5stack_cores3
```

最初に `tests/messagepack-native` を指定targetで実行し、成功した場合に比較アプリを
起動します。ログ、SDKコミット、ホスト情報、ソースハッシュ、計測値は表示される
`examples/codec-bench/logs/messagepack-compare-*` に保存します。ビルド出力は一時
ディレクトリです。`done` 後は3秒間の回復観測を行い、xsdbに `quit` を送ります。

手動で実行する場合は、このディレクトリで次を実行します。

```sh
mcconfig -dl -m -p sim
```

検証アプリだけなら `tests/messagepack-native` で同じコマンドを実行します。
`MPACK_TESTS_DONE` が成功マーカーです。大きな境界データの検証に備え、検証アプリ
にはベンチマークと別のヒープ・スタック設定を指定しています。

## 比較条件

- `integer6`、`float6`、`integer48` は既存の `data-shapes` と同じ32入力。
  `object` は数値配列・日本語・絵文字・NUL・バイナリを含むマップ。
- 計測前に全入力の出力バイト列の一致と両実装のデコード結果を検証。
- 同じVM・同じ入力で各実装を5回測り、ラウンドごとに実行順を反転。
- 各計測の前に256回warm-up。128回単位のバッチで、処理時間の合計が200ms以上に
  なるまで計測。GCを含み、バッチ間のタイマー待機とログ出力を除外。
- 表示する `us_per_payload` はペイロード全体1件あたりのµs。
  `integer48` も48値全体の時間で、既存実機結果の「6値1件あたり」と単位が異なる。
- `summary` は5回の中央値と `JS時間 / Native時間`。サイズは両実装で同じ。
- 収集スクリプトは `info threads` と毎秒の `info instruments` を記録。
  数値の速度比較はアプリ内タイマーによる。両実装が同じVM内でヒープを共有するため、
  instrumentの値から実装別の最大メモリやNative側mallocのリーク有無は断定しない。

## 互換性検証

整数の全幅と安全範囲、float32入力・float64出力、負のゼロ・NaN、Unicodeと不正UTF-8、
バッファ境界とビュー範囲、特殊なマップキー、重複キー、深さ制限、未対応型、切断入力を
確認します。出力の独立性、入力との非共有、getterによる割り当てと例外後の復帰も検証します。

MPack v1.1.1のソースとMITライセンス、取得元・ハッシュは
[`modules/codec/messagepack/mpack/vendor/mpack`](../../../modules/codec/messagepack/mpack/vendor/mpack) にあります。

起動・ビルドは最大12分、接続後の計測は実機10分／simulator 3分の収集期限です。計測の負荷時間とは別です。ログ・metadata・結果JSONは検証中の作業データとしてGit管理外の`logs/`へ置き、知見と条件をcodec文書へ反映します。日付別の結果アーカイブやソースsnapshotは追加しません。
