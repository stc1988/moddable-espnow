# MessagePack JS / MPack — simulator比較 2026-12-06

MPack v1.1.1を使うNative版を、変更していないJS版と同じXS VMで比較した。
互換性テスト1,364アサーション、ベンチ入力4ケース×32種類の検証に成功し、
両プロセスは成功マーカー後にxsdbへ `quit` を送り、終了コード0で終了した。

## 処理時間

単位はµs/ペイロード。5ラウンドの中央値。倍率はJS時間÷MPack時間。
整数48値も48値全体の時間であり、既存実機結果の「6値1件あたり」とは異なる。

| 入力 | JS encode | MPack encode | 倍率 | JS decode | MPack decode | 倍率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 整数6値 | 59.34 | 9.93 | 5.98× | 61.91 | 9.02 | 6.87× |
| 整数1値＋float32の5値 | 55.55 | 9.58 | 5.80× | 61.34 | 9.01 | 6.81× |
| 整数48値 | 363.22 | 12.19 | 29.81× | 380.97 | 21.75 | 17.52× |
| 文字列・バイナリを含むマップ | 177.53 | 51.10 | 3.47× | 147.24 | 38.40 | 3.83× |

4ケースすべてで出力バイト列が一致し、平均サイズはそれぞれ16.71875、47.9375、
128.75、68.34375 Bだった。数値はJS版と同じ規則で、非整数はfloat64を維持した。

## 条件

- Apple M2 Pro、macOS Darwin 27.2.0、arm64、Node.js v22.12.0。
- Moddable SDK `10.1.1-1-g394e7a365`、コミット `394e7a365b19ef888f8cf61f717019dfc466f42a`。SDK作業ツリーは変更なし。
- `sim`、debug `-dl`、対象VMは各アプリのThread 1。Workerは観測されなかった。
- 同じVM内で5ラウンド、各ラウンドで実装の実行順を反転。各計測前に256回warm-up。
- 128回単位のバッチを処理時間合計200ms以上まで繰り返す。タイマー待機とログ出力を除外し、バッチ内のGCを含む。
- baseline用に5秒待機し、done後に3秒観測。`info instruments`をホストから毎秒要求。
- MPackのReader/Writerだけを有効化し、初期出力バッファは64 B。デコード時はGCで移動しないC側の入力コピーを作る。
- 互換性テストの大きな境界データ用ヒープ設定は、ベンチマークとは別。ベンチは標準のsimulatorヒープ・スタック設定。

実行コマンド（リポジトリのルート）:

```sh
node examples/codec-bench/messagepack-compare/collect.mjs
```

収集スクリプトはテスト、比較アプリのそれぞれで `mcconfig -dl -m -p sim -o <一時出力先>` を実行した。
`info threads`、`info instruments`、`quit` とその応答はrawログに記録している。

## 資源の観測

比較アプリの同じVMにJS版・Native版・入力・結果を保持した状態での観測。
baselineは最初の負荷前5サンプル、負荷側は終了直後を含む24サンプル、回復側はdoneから1秒以上後の2サンプル。

| 指標 | baseline | 負荷側の観測範囲 | 回復側 |
| --- | ---: | ---: | ---: |
| Chunk used (B) | 93,848 | 93,848–118,824 | 113,912 |
| Slot used (B) | 61,824 | 61,824–86,016 | 87,520 |
| Stack used (B、各サンプル区間のピーク) | 416–6,496 | 416–5,824 | 416–2,944 |
| Timers | 1 | 1 | 0 |
| Network sockets / Files | 0 / 0 | 0 / 0 | 0 / 0 |

回復時にも計測結果オブジェクトなどを保持しており、GCを強制していない。ヒープがbaselineに
戻らないことをリークと判定しない。両実装がヒープを共有するため実装別の最大メモリは未評価。
Nativeのmalloc使用量・リーク有無、CPU負荷はこの値から評価していない。

## 検証と限界

- Native互換性: 1,364アサーション。出力一致、相互decode、整数境界、Unicode、ビュー範囲、独立した出力、異常入力、深さ、getterの割り当てと例外後の復帰。
- `npm test`: 77件成功。`npm run typecheck`、変更したJS/TS/JSONのBiome、自作差分の `git diff --check` も成功。
- 同梱した上流の `mpack.c`／`mpack.h`／`LICENSE` は原本を保持しており、全差分の `git diff --check` では上流由来の末尾空白・空行が報告される。
- 不正入力を拒否するテストのcaught exceptionログは意図したもの。成功した最終実行にabort・未処理例外はない。
- simulatorのホスト上の結果であり、ESP32実機・releaseビルド・通信・描画は未検証。
- 1セッション内の5ラウンド。別セッションや実機での再現性、統計的な信頼区間は未評価。
- ベンダーコードはMITライセンスを含めて同梱。JSの既定実装は変更していない。

## 保存物

- `results.json`: 全80計測、8集計、サイズと実行時metadata。
- `metadata.json`: ホスト、SDK・リポジトリ状態、実行時のソースハッシュ。
- `raw/checks.jsonl.gz` / `raw/benchmark.jsonl.gz`: コマンド・標準出力・標準エラー・終了状態。
- `source-snapshot.tar.gz`: 実行したコーデック、Nativeテスト、比較アプリ。
- README等の説明ファイルは実行後に追記する場合がある。実行コードのハッシュは取得時のもの。

参照した指針: SDK `AGENTS.md`、Binary・Optimizing Embedded JavaScriptのGuide、`XS in C`（Native API・変数・GC・例外・メモリ安全性）、manifest仕様、MPack v1.1.1のReader/Writer APIとソース。
Native binding専用のGuideは見つからず、`XS in C`と既存のCBOR bindingを参照した。
