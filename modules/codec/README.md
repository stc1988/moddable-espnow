# ペイロードコーデック

codec 単体の型・境界値・不正入力の検証方法は[単体テストの説明](../../tests/CODECS.md)を参照してください。

ESP-NOWはペイロードをバイト列で送受信します。どの形式でも `codec.encode(message)` でメッセージを送信用の `ArrayBuffer` に変換し、`codec.decode(data)` で受信したバイト列からメッセージを復元できます。

標準manifestにはJSONコーデックが含まれます。CBOR、CDR、MessagePackを使う場合は、送信側と受信側のアプリで `include` に対応するmanifestを追加します。

| コーデック                  | manifest                    | 変換対象                             | メッセージの定義                       |
| --------------------------- | --------------------------- | ------------------------------------ | -------------------------------------- |
| [JSON](#json)               | 標準manifestに含まれる      | JSONで表現できるJavaScriptの値       | アプリ側で定義し、デコード後に検証する |
| [CBOR](#cbor)               | `modules/codec/cbor`        | JavaScriptの値                       | アプリ側で定義し、デコード後に検証する |
| [CDR](#cdr)                 | `modules/codec/cdr`         | 数値フィールドのオブジェクト／固定長の数値配列 | 送受信で同じ固定長スキーマを共有する   |
| [MessagePack](#messagepack) | `modules/codec/messagepack` | JavaScriptの値                       | アプリ側で定義し、デコード後に検証する |

## ESPNow・codec・protocolの責務

| 層               | 責務                                                         | このリポジトリでの例                 |
| ---------------- | ------------------------------------------------------------ | ------------------------------------ |
| ESPNow           | バイト列の送受信、送信キュー、通信エラーの処理               | `espnow`                             |
| codec            | 値とバイト列の相互変換、形式としての妥当性の検証             | `json`、`cbor`、`cdr`、`messagepack` |
| アプリのprotocol | メッセージの構造、種類、バージョン、値の制約、必要な単位変換 | IMUサンプルの `protocol.ts`          |

`ESPNow` にはエンコード済みのバイト列を渡します。受信時はアプリのprotocolがcodecでデコードし、アプリが扱えるメッセージかを検証します。デコードの成功だけでは期待するメッセージだとは判断できません。

CDRのスキーマはフィールドの配置と数値型を定めます。どのバージョンを受け付けるか、数値がアプリの条件を満たすかはprotocolで検証します。JSONやCBORでは、デコードした値の構造もprotocolで検証します。

ここでいうprotocolはアプリ側の役割で、共通の基底クラスやライブラリAPIを要求するものではありません。小さなアプリでは関数として定義し、処理が増えたら `protocol.ts` などにまとめます。

## メッセージ定義とコード生成

JSON、CBOR、MessagePackのコーデックを使うために、CDDLやコード生成を導入する必要はありません。アプリがメッセージの構造・種類・バージョン・値の制約を定め、デコード後に検証します。TypeScriptの型だけでは受信データを検証できないため、実行時の検証処理も用意してください。次の[共通の送受信例](#共通の送受信例)は型と検証関数をアプリに直接記述する方法です。

CDDLでメッセージを定義することもできますが、このリポジトリの`cbor`モジュールはCDDLの読み込みや型・検証コードの生成を提供していません。CDDLを使う場合はアプリ側で解析・生成の手順を用意し、codecにはそのアプリのメッセージを渡します。CDRでは`createCodec()`または`createArrayCodec()`にフィールドの型と並びを指定します。

[IMU同期サンプルのデータ定義](../../examples/imu-sync/SCHEMA-WORKFLOW.md)は、CDDLを使うアプリ側の実装例です。`cddlparser`で構文を解析し、サンプル専用の`schema-model.mjs`と`generate.mjs`で型・検証コードなどを生成します。生成対象は`imu-v1`／`imu-v2`と6つの整数フィールドに限られ、他のアプリのCDDLをそのまま処理する汎用の生成ツールではありません。加速度や座標と通信整数の変換は、サンプル内の通常のアプリ関数で実装しています。

## 共通の送受信例

アプリの `main.ts` はprotocolを呼び出し、protocolがcodecを呼び出します。次の3ファイルを同じディレクトリに置く例では、JSONを使います。

| ファイル      | 組み合わせ方                                              |
| ------------- | --------------------------------------------------------- |
| `codec.ts`    | 利用するコーデックを選ぶ                                  |
| `protocol.ts` | `codec.ts` をimportし、アプリのメッセージを変換・検証する |
| `main.ts`     | `protocol.ts` とESPNowをimportし、メッセージを送受信する  |

送信は `main → protocol.encode → codec.encode → radio.send`、受信は `onReceive → protocol.decode → codec.decode → メッセージの検証 → アプリの処理` の順です。

### codec.ts：形式の選択

```ts
export { encode, decode } from "json";
```

CBORやCDRを選ぶ場合は、後述の各節にある内容にこのファイルを置き換え、対応するmanifestを追加します。この例の `main.ts` と `protocol.ts` は共通で使えます。送受信で同じ形式とメッセージ定義を共有してください。

### protocol.ts：メッセージの変換と検証

この例では `version` を1、`sequence` をuint16の範囲、`value` をint16の範囲に限定します。これらはこのサンプルのメッセージ定義です。

```ts
import * as codec from "sample-codec";

type SampleMessage = {
  version: 1;
  sequence: number;
  value: number;
};

function isMessage(message: unknown): message is SampleMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    "version" in message &&
    message.version === 1 &&
    "sequence" in message &&
    typeof message.sequence === "number" &&
    Number.isInteger(message.sequence) &&
    message.sequence >= 0 &&
    message.sequence <= 65535 &&
    "value" in message &&
    typeof message.value === "number" &&
    Number.isInteger(message.value) &&
    message.value >= -32768 &&
    message.value <= 32767
  );
}

export const protocol = {
  encode(message: SampleMessage): ArrayBuffer {
    if (!isMessage(message)) throw new TypeError("Invalid sample message");
    return codec.encode(message);
  },
  decode(data: ArrayBuffer): SampleMessage | undefined {
    let message: unknown;
    try {
      message = codec.decode(data);
    } catch {
      return undefined;
    }
    return isMessage(message) ? message : undefined;
  },
};
```

不正な受信データを無視する方針は、このprotocolで決めています。診断が必要なアプリでは、形式の不正や未対応のバージョンを区別して記録することもできます。`isMessage` は `unknown` の値の構造と値の範囲を検証し、型を `SampleMessage` に絞り込みます。`version: 1` のような型の指定だけでは、受信データの実行時の検証はできません。

### main.ts：アプリからの利用

アプリは受信したメッセージを扱い、送信するメッセージをprotocolに渡します。codecの呼び出しと受信データの検証は `protocol.ts` にまとめています。

```ts
import ESPNow from "espnow";
import { protocol } from "sample-protocol";

const radio = new ESPNow({
  channel: 1,
  onReceive({ data, peerId }) {
    const message = protocol.decode(data);
    if (message === undefined) return;
    trace(`${peerId}: #${message.sequence} value=${message.value}\n`);
  },
});

async function sendSample(): Promise<void> {
  try {
    const data = protocol.encode({ version: 1, sequence: 42, value: -5 });
    await radio.send(undefined, data);
  } catch (error) {
    trace(`${error instanceof Error ? error.message : String(error)}\n`);
  }
}

void sendSample();
```

この例は起動時に1回ブロードキャストします。2台とも同じチャネルに設定し、受信を確認する側を先に起動してください。利用を終えるときはアプリから `radio.close()` を呼びます。

### manifestへの登録

アプリのmanifestで、このリポジトリのルートmanifestをincludeし、3ファイルを次のモジュール名で登録します。既存のアプリでは `include` と `modules` の内容を既存の設定に追加してください。

```json
{
  "include": [
    "$(MODDABLE)/examples/manifest_base.json",
    "./path/to/moddable-espnow"
  ],
  "modules": {
    "main": "./main",
    "sample-codec": "./codec",
    "sample-protocol": "./protocol"
  }
}
```

`sample-codec` と `sample-protocol` はこのアプリで付けたモジュール名です。小さなアプリでは `protocol.ts` から直接 `json` や `cbor` をimportしても構いません。ここでは形式を選ぶ場所が分かるように `codec.ts` を分けています。

実際のprotocolの例は [IMU同期サンプル](../../examples/imu-sync/README.md) を参照してください。形式ごとの変換と受信検証は各コーデック用のアプリが定義し、加速度や座標の量子化・復元は [IMUサンプル内の共通処理](../../examples/imu-sync/shared/protocol.ts) にまとめています。

## JSON

組み込みの `JSON.stringify()` と `JSON.parse()` でJavaScriptの値とJSON文字列を相互に変換します。JSON文字列とUTF-8のバイト列の変換には、Moddableの `ArrayBuffer.fromString()` と `String.fromArrayBuffer()` を使います。外部コンポーネントなしで利用できます。

`espnow` と `json` が含まれるリポジトリルートの `manifest.json` を使います。共通の送受信例の `codec.ts` を次の内容にします。

```ts
export { encode, decode } from "json";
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

共通の送受信例の `codec.ts` を次の内容にします。

```ts
export { encode, decode } from "cbor";
```

- `encode(value)` は `ArrayBuffer` を返します。真偽値、数値、文字列、`null`、`undefined`、配列、文字列キーを持つプレーンオブジェクト、バイトバッファを受け付けます。型付き配列や `DataView` は、ビューが参照する範囲のバイトだけをエンコードします。
- `decode(bytes)` は `ArrayBuffer`、`SharedArrayBuffer`、またはビューを受け取り、JavaScriptの値を1つ返します。CBORのバイト文字列は `ArrayBuffer` に、マップはプレーンオブジェクトに変換します。マップには重複のない文字列キーが必要です。
- 安全な整数はCBORの整数にエンコードします。それ以外の有限数は値を正確に保持できる場合にfloat32を使い、その他はfloat64を使います。負のゼロの符号は保持します。デコード時はfloat16、float32、float64を受け付け、JavaScriptの安全な整数範囲を超えるCBOR整数は拒否します。従来のfloat64出力とバイト列が異なる場合がありますが、数値の精度は維持します。
- ネストは最大16階層です。循環参照、CBORタグ、上記以外の単純値、長さ未定のテキスト文字列は対象外です。不正なUTF-8、途中で切れた入力、末尾の余分なデータは例外になります。

数値だけの通常の配列には専用の `encodeNumbers(values: readonly number[])` を使えます。JS側の中間トークン配列を作らず、C側で各要素を1回ずつ読みます。非数値、疎配列の穴、型付き配列は拒否します。出力は同じ値を `encode()` に渡した場合と同じCBOR配列で、通常の `decode()` で復元できます。

```ts
import { encodeNumbers, decode } from "cbor";

const data = encodeNumbers([123, -10, Math.fround(1.2345)]);
const values = decode(data);
```

IMU-syncの `"imu"` のような文字列識別子を含む配列には、汎用の `encode()` を使います。

[IMU-syncの数値CBOR比較アプリ](../../examples/imu-sync/cbor-numbers)は識別子を数値にしたv2配列を`encodeNumbers()`で送ります。v1/v2はIMU同期サンプルのメッセージ定義のバージョンです。従来の文字列識別子を使うv1とは送信形式が異なります。更新したCBOR receiverは両方を受け付けますが、更新前のreceiverはv2に対応しません。[移行・計測の手順](../../examples/imu-sync/PERFORMANCE.md)を確認してください。

## MessagePack

Moddable XS向けのMessagePackコーデックです。既定はTypeScriptによるJS実装です。IDLやコード生成は不要で、外部コンポーネントなしで利用できます。[MessagePack仕様](https://github.com/msgpack/msgpack/blob/master/spec.md)の基本型に対応し、拡張型は対象外です。

アプリのmanifestに追加します。

```json
{
  "include": ["./path/to/moddable-espnow/modules/codec/messagepack"]
}
```

共通の送受信例の `codec.ts` は次の内容にします。

```ts
export { encode, decode } from "messagepack";
```

- `encode(value)` は `ArrayBuffer` を返します。`null`、真偽値、数値、文字列、配列、文字列キーを持つプレーンオブジェクト、バイトバッファを受け付けます。型付き配列や `DataView` はビューが参照する範囲だけをバイナリとしてエンコードします。
- `decode(bytes)` は `ArrayBuffer`、`SharedArrayBuffer`、またはビューを受け取り、値を1つ返します。バイナリは入力から独立した `ArrayBuffer` に、マップはプレーンオブジェクトに変換します。マップには重複のない文字列キーが必要です。
- 安全な整数は最小幅の整数形式に、それ以外の数値は負のゼロを含めfloat64にエンコードします。デコードはfloat32とfloat64にも対応し、安全な整数範囲を超えるint64/uint64は拒否します。`BigInt` は対象外です。
- 文字列はUTF-8です。送信時の不正なサロゲートは置換文字に変換し、受信時の不正なUTF-8は拒否します。先頭のBOMは保持します。
- ネストはルートを深さ0として最大16階層です。`undefined`、疎配列の穴、循環参照、`Date`、`Map`、拡張型（Timestampを含む）は対象外です。未対応の値、不正な入力、途中で切れた入力、末尾の余分なデータは例外になります。

メッセージの必須項目や値の範囲は、CBORと同様にアプリのprotocolで検証してください。

### MPackによるNative版

`messagepack/mpack` はMPack v1.1.1を使うXS Native実装です。JS版と同じ
`encode`／`decode` APIと数値表現・検証方針を持ちます。配列・マップの走査と
MessagePackの読み書きをCで行い、文字列変換とJSオブジェクトの検証にはJSの
ヘルパーを使います。MPackのCソースは同梱しており、IDF componentの取得は不要です。

```json
{
  "include": ["./path/to/moddable-espnow/modules/codec/messagepack/mpack"]
}
```

```ts
export { encode, decode } from "messagepack/mpack";
```

JS版とNative版は別名なので、同じアプリに両方をincludeして比較できます。
既存の `messagepack` importの実装は変更しません。Native版の検証済み環境と
計測結果は[比較ベンチマーク](../../examples/codec-bench/messagepack-compare/README.md)を参照してください。

MPackはMITライセンスです。同梱ソースの著作権表示と
[ライセンス全文](messagepack/mpack/vendor/mpack/LICENSE)を保持し、組み込んだ
ファームウェアを配布するときも第三者ライセンス文書などに含めてください。
この義務によってアプリのソース公開が必要になることはありません。

## CDR

Moddable XS向けの固定長スカラー構造体用のCDRコーデックです。外部コンポーネントなしで利用できます。送信は4バイトのカプセル化ヘッダー付きの CDR_LE（XCDR1 PLAIN_CDR）で、受信は CDR_LE と CDR_BE に対応します。[OMG DDS-XTypes 1.3](https://www.omg.org/spec/DDS-XTypes/1.3)

CDRの型定義にはOMG IDLを利用できますが、この実装はIDLファイルの読み込みやIDLからのコード生成には未対応です。フィールドの型と並び順は、次のように `createCodec()` のスキーマに直接指定してください。

アプリのmanifestの `include` に `modules/codec/cdr` を追加します。共通の送受信例の `codec.ts` を次の内容にし、送受信で同じスキーマを共有します。

```ts
import { createCodec } from "cdr";

const codec = createCodec([
  ["version", "uint8"],
  ["sequence", "uint16"],
  ["value", "int16"],
]);

export const { encode, decode } = codec;
```

`protocol.ts` はこの `encode` と `decode` を利用します。

スキーマの並び順でバイト配置が決まり、フィールド名から入出力のオブジェクト型を推論します。対応するCDR型は `uint8`、`int16`、`uint16`、`int32`、`uint32`、`float32`、`float64` です。整数型の範囲と整数性はエンコード時に検証します。

カプセル化ヘッダーの直後を基準に、各フィールドの開始位置を型のバイト幅に揃えます。`codec.byteLength` はヘッダーとフィールド間のパディングを含むサイズです。

送信データは最後のフィールドで終わります。ヘッダーのオプションにはデータの末尾を4バイト境界に揃えるためのパディング長を記録します。デコード時は末尾パディング付きのデータも受け付けます。

フレーム形式が不正な場合、`codec.decode(buffer)` は例外を投げ、`codec.tryDecode(buffer)` は `undefined` を返します。

フィールド名が不要な場合は `createArrayCodec()` で型だけを指定できます。配列を直接入出力するため、構造体オブジェクトと配列を相互変換する必要がありません。配列の長さ、各要素の所有、数値型、整数の範囲を検証します。型の並びが同じなら、レコード用APIとバイト配置は共通です。

```ts
import { createArrayCodec } from "cdr";

const codec = createArrayCodec(["uint16", "int16", "float32"]);
const data = codec.encode([123, -10, Math.fround(1.2345)]);
const values = codec.decode(data); // number[]
```

CBORとCDRを切り替えるアプリの例は [IMU同期サンプル](../../examples/imu-sync/README.md) を参照してください。
