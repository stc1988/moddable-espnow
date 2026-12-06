# codec 単体テスト

IMU のスキーマや protocol に依存せず、`modules/codec` の実装を直接検証します。

```sh
npm run test:codec
```

このコマンドは JSON・CDR・MessagePack を Node 上で実行します。`npm test` にも含まれます。
TypeScript の本番ソースを一時ディレクトリへコンパイルして読み込みます。
JSON の XS 固有の文字列変換関数は Node の TextEncoder / TextDecoder で補います。
そのため、このテストは XS 固有の文字コード変換の完全な互換性を保証しません。

| codec       | ファイル               | 検証する型・条件                                                                                                                                                                          |
| ----------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JSON        | `json.test.mjs`        | null、真偽値、整数、浮動小数点、文字列、配列、オブジェクト。非有限数・負のゼロ・undefined・疎配列・Date・バイナリ・Map・Set・toJSON の変換、BigInt・循環参照・不正 JSON の拒否            |
| CDR         | `cdr.test.mjs`         | 全7スカラー型をレコードで検証。整数の上下限、範囲外・非整数・非数値の拒否、float32 の丸め・オーバーフロー・アンダーフロー、NaN・Infinity・負のゼロ、LE/BE、配置・パディング・不正フレーム |
| MessagePack | `messagepack.test.mjs` | null、真偽値、整数幅の境界、安全な整数の上下限、浮動小数点の極値、NaN・Infinity・負のゼロ、Unicode、バイナリとビュー、配列・マップの長さ境界、未対応型・不正データ・深すぎるネストの拒否  |
| CBOR        | `cbor/main.js`         | null・undefined・真偽値、整数幅の境界、float16 の受信、float32/64、NaN・Infinity・負のゼロ、Unicode、バイナリとビュー、配列・マップの長さ境界、不正データ・未対応型・深すぎるネストの拒否 |

encode / decode の往復だけでなく、既知のバイト列との比較や独立に作成した受信データで検証します。
JSON の値の省略や null への変換など、形式ごとの違いも期待結果として明示します。

## ネイティブ CBOR

CBOR は ESP32 の TinyCBOR を使うため、Node の `test:codec` には含みません。
モックに置き換えず、専用 manifest で本番の JS / C 実装を実行します。
IMU サンプルやベンチマークへの依存はありません。

ESP-IDF と Moddable SDK の環境を設定して、使用するボードに合わせて実行してください。
次の例は M5Stack CoreS3 に書き込みます。

```sh
cd tests/cbor
mcconfig -dl -m -p esp32/m5stack_cores3
```

xsdb で各グループの `PASS CBOR ...` と、最後の `CBOR TESTS PASS assertions=...` を確認します。
例外が出た場合や最後の行が出ない場合は成功として扱いません。
書き込みをせずにビルドだけ確認する場合は `-t build` を追加します。

## Native CDR (Micro CDR)

`cdr` is now the native implementation. Node's CDR and IMU fixtures explicitly
use the retained `cdr/js` reference; they do not execute the C binding. Test the
production implementation separately:

```sh
cd tests/cdr-native
mcconfig -dl -m -p sim
```

For CoreS3 replace `sim` with `esp32/m5stack_cores3` (this flashes the device).
Require both `CDR_TESTS_PASS assertions=...` and `CDR_TESTS_DONE`, then `quit`.
For automatic collection of checks and the comparison benchmark, run
`node examples/codec-bench/cdr-compare/collect.mjs` from the repository root.

Checks cover old 7-type wire parity, both byte orders, scalar boundaries,
alignment/padding, special property names, bool/int8/safe int64, UTF-8 and binary
views, fixed arrays, sequences, nested structures, independent mixed-type wire
fixtures, every truncated prefix of nested frames, bounds, invalid schemas,
maximum schema depth and mutation isolation. A test-only native GC function
forces collection between reuse of codecs with dynamically constructed field names.
The tests run with the target's default VM memory settings.
