# ペイロードコーデック

ESP-NOWはペイロードをバイト列で送受信します。どの形式でも `codec.encode(message)` でメッセージを送信用の `ArrayBuffer` に変換し、`codec.decode(data)` で受信したバイト列からメッセージを復元できます。

標準manifestにはJSONコーデックが含まれます。CBORやCDRを使う場合は、送信側と受信側のアプリで `include` に対応するmanifestを追加します。

| コーデック    | manifest               | 変換対象                             | メッセージの定義                       |
| ------------- | ---------------------- | ------------------------------------ | -------------------------------------- |
| [JSON](#json) | 標準manifestに含まれる | JSONで表現できるJavaScriptの値       | アプリ側で定義し、デコード後に検証する |
| [CBOR](#cbor) | `modules/codec/cbor`   | JavaScriptの値                       | アプリ側で定義し、デコード後に検証する |
| [CDR](#cdr)   | `modules/codec/cdr`    | 名前付き数値フィールドのオブジェクト | 送受信で同じ固定長スキーマを共有する   |

送信例の `radio` は初期化済みの `ESPNow` インスタンスです。受信側では各例の `onReceive` 関数を `new ESPNow({ channel: 1, onReceive })` で登録します。初期化の例はルートREADMEの [Minimal Usage](../../README.md#minimal-usage) を参照してください。

2台で試す場合は同じチャネルを設定します。送信が1回だけの場合は受信側を先に起動します。

## JSON

組み込みの `JSON.stringify()` と `JSON.parse()` でJavaScriptの値とJSON文字列を相互に変換します。JSON文字列とUTF-8のバイト列の変換には、Moddableの `ArrayBuffer.fromString()` と `String.fromArrayBuffer()` を使います。外部コンポーネントなしで利用できます。

次の例は `espnow` と `json` が含まれるリポジトリルートの `manifest.json` を使います。送信側と受信側の両方で `import * as codec from "json"` を追加します。

### 送信

```js
const payload = codec.encode({ version: 1, sequence: 42, value: -5 });
radio.send(undefined, payload).catch((error) => trace(`${error.message}\n`));
```

### 受信

```js
function onReceive({ data, peerId }) {
  let message;
  try {
    message = codec.decode(data);
  } catch {
    return;
  }
  if (
    message?.version !== 1 ||
    !Number.isInteger(message.sequence) ||
    !Number.isFinite(message.value)
  )
    return;
  trace(`${peerId}: #${message.sequence} value=${message.value}\n`);
}
```

`encode()` はトップレベルの `undefined` など、JSON文字列に変換できない値を受け取ると例外を投げます。`decode()` は `ArrayBuffer` を受け取り、内容が不正なJSONなら例外を投げます。TypeScriptでの戻り値の型は `unknown` です。

`espnow/core` を直接使うアプリでは `modules/codec/json` のmanifestを個別に追加できます。

アプリでの利用例は [broadcastサンプル](../../examples/broadcast/shared/sample.ts) を参照してください。

## CBOR

ESP32向けのCBORコーデックです。ビルド時に ESP Component Registry から `espressif/cbor` を取得します。

```json
{
  "include": ["./path/to/moddable-espnow/modules/codec/cbor"]
}
```

送信側と受信側の両方で `import * as codec from "cbor"` を追加します。

### 送信

```js
const payload = codec.encode({ version: 1, sequence: 42, value: -5 });
radio.send(undefined, payload).catch((error) => trace(`${error.message}\n`));
```

### 受信

```js
function onReceive({ data, peerId }) {
  let message;
  try {
    message = codec.decode(data);
  } catch {
    return;
  }
  if (
    message?.version !== 1 ||
    !Number.isInteger(message.sequence) ||
    !Number.isFinite(message.value)
  )
    return;
  trace(`${peerId}: #${message.sequence} value=${message.value}\n`);
}
```

- `encode(value)` は `ArrayBuffer` を返します。真偽値、数値、文字列、`null`、`undefined`、配列、文字列キーを持つプレーンオブジェクト、バイトバッファを受け付けます。型付き配列や `DataView` は、ビューが参照する範囲のバイトだけをエンコードします。
- `decode(bytes)` は `ArrayBuffer`、`SharedArrayBuffer`、またはビューを受け取り、JavaScriptの値を1つ返します。CBORのバイト文字列は `ArrayBuffer` に、マップはプレーンオブジェクトに変換します。マップには重複のない文字列キーが必要です。
- 安全な整数はCBORの整数にエンコードします。負のゼロを含むそれ以外の数値はfloat64にエンコードします。デコード時はfloat16、float32、float64を受け付け、JavaScriptの安全な整数範囲を超えるCBOR整数は拒否します。
- ネストは最大16階層です。循環参照、CBORタグ、上記以外の単純値、長さ未定のテキスト文字列は対象外です。不正なUTF-8、途中で切れた入力、末尾の余分なデータは例外になります。

## CDR

Moddable XS向けの固定長スカラー構造体用のCDRコーデックです。外部コンポーネントなしで利用できます。送信は4バイトのカプセル化ヘッダー付きの CDR_LE（XCDR1 PLAIN_CDR）で、受信は CDR_LE と CDR_BE に対応します。[OMG DDS-XTypes 1.3](https://www.omg.org/spec/DDS-XTypes/1.3)

アプリのmanifestの `include` に `modules/codec/cdr` を追加し、送受信で同じスキーマを使って `codec` を作ります。

```ts
import { createCodec } from "cdr";

const codec = createCodec([
  ["version", "uint8"],
  ["sequence", "uint16"],
  ["value", "int16"],
]);
```

### 送信

```ts
const payload = codec.encode({ version: 1, sequence: 42, value: -5 });
radio.send(undefined, payload).catch((error) => trace(`${error.message}\n`));
```

### 受信

```ts
import type { ReceiveEvent } from "espnow";

function onReceive({ data, peerId }: ReceiveEvent) {
  let message;
  try {
    message = codec.decode(data);
  } catch {
    return;
  }
  if (message.version !== 1) return;
  trace(`${peerId}: #${message.sequence} value=${message.value}\n`);
}
```

スキーマの並び順でバイト配置が決まり、フィールド名から入出力のオブジェクト型を推論します。対応するCDR型は `uint8`、`int16`、`uint16`、`int32`、`uint32`、`float32`、`float64` です。整数型の範囲と整数性はエンコード時に検証します。

カプセル化ヘッダーの直後を基準に、各フィールドの開始位置を型のバイト幅に揃えます。`codec.byteLength` はヘッダーとフィールド間のパディングを含むサイズです。

送信データは最後のフィールドで終わります。ヘッダーのオプションには、データの末尾を4バイト境界に揃えるためのパディング長を記録します。デコード時は末尾パディング付きのデータも受け付けます。

フレーム形式が不正な場合、`codec.decode(buffer)` は例外を投げ、`codec.tryDecode(buffer)` は `undefined` を返します。

CBORとCDRを切り替えるアプリの例は [IMU同期サンプル](../../examples/imu-sync/README.md) を参照してください。
