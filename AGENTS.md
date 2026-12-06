# Repository guidance

## Codecの性能計測

codecのベンチ計測、性能比較、比較値・グラフの更新では、最初に
[moddable-codec-bench](skills/moddable-codec-bench/SKILL.md) を読んで計測モードと条件を選ぶ。

- codecの選択・最適化判断には [codecの性能と選択](modules/codec/PERFORMANCE.md) を参照する。
- 検証中のログ・JSON・metadataはGit管理外の `examples/codec-bench/logs/` または一時ディレクトリへ置く。
- 残す知見、比較表・グラフ、採用理由と限界はcodec文書へ反映する。
  日付別の結果アーカイブ、圧縮ログ、ソースsnapshot、ビルド出力は追加しない。
