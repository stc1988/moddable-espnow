# codec 単体テスト

`modules/codec` の実装を直接検証します。Native CDRの検証アプリには、IMUのprotocolを使った結合テストも含みます。

```sh
npm run test:codec
```

このコマンドは JSON・MessagePack を Node 上で実行します。`npm test` にも含まれます。
TypeScript の本番ソースを一時ディレクトリへコンパイルして読み込みます。
JSON の XS 固有の文字列変換関数は Node の TextEncoder / TextDecoder で補います。
そのため、このテストは XS 固有の文字コード変換の完全な互換性を保証しません。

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

CDRはNative実装のみです。Nodeのテストには含めず、本番のJS / C実装をXS上で検証します。
単体の型・境界・不正入力・GCの検証に加えて、IMUの本番protocolのワイヤー形式と受信検証も含みます。

```sh
cd tests/cdr-native
mcconfig -dl -m -p sim
```

For CoreS3 replace `sim` with `esp32/m5stack_cores3` (this flashes the device).
Require `CDR_TESTS_PASS assertions=...`, `CDR_IMU_TESTS_PASS assertions=...`, and
`CDR_TESTS_DONE`, then `quit`.

The tests run with the target's default VM memory settings.
