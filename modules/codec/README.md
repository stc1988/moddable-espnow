# ペイロードコーデック

アプリのmanifestの `include` に、使うコーデックのmanifestを追加します。使用例は [IMU同期サンプル](../../examples/imu-sync/README.md) を参照してください。

| コーデック    | manifest             | 入出力                               | メッセージの定義                       |
| ------------- | -------------------- | ------------------------------------ | -------------------------------------- |
| [CBOR](#cbor) | `modules/codec/cbor` | JavaScriptの値                       | アプリ側で定義し、デコード後に検証する |
| [CDR](#cdr)   | `modules/codec/cdr`  | 名前付き数値フィールドのオブジェクト | 送受信で同じ固定長スキーマを共有する   |

## CBOR

ESP32向けのCBORコーデックです。ビルド時に ESP Component Registry から `espressif/cbor` を取得します。

```json
{
  "include": ["./path/to/moddable-espnow/modules/codec/cbor"]
}
```

```js
import { decode, encode } from "cbor";

const payload = encode({ sequence: 42, acceleration: [0.1, -0.2, 1] });
const sample = decode(payload);

// With ESP-NOW:
// await radio.send(peerId, payload);
```

- `encode(value)` は `ArrayBuffer` を返します。真偽値、数値、文字列、`null`、`undefined`、配列、文字列キーを持つプレーンオブジェクト、バイトバッファを受け付けます。型付き配列や `DataView` は、ビューが参照する範囲のバイトだけをエンコードします。
- `decode(bytes)` は `ArrayBuffer`、`SharedArrayBuffer`、またはビューを受け取り、JavaScriptの値を1つ返します。CBORのバイト文字列は `ArrayBuffer` に、マップはプレーンオブジェクトに変換します。マップには重複のない文字列キーが必要です。
- 安全な整数はCBORの整数に、それ以外の数値は負のゼロも含めてfloat64にエンコードします。デコード時はfloat16、float32、float64を受け付け、JavaScriptの安全な整数範囲を超えるCBOR整数は拒否します。
- ネストは最大16階層です。循環参照、CBORタグ、上記以外の単純値、長さ未定のテキスト文字列は対象外です。不正なUTF-8、途中で切れた入力、末尾の余分なデータは例外になります。

## CDR

Moddable XS向けの固定長スカラー構造体用のCDRコーデックです。外部コンポーネントなしで利用できます。送信は4バイトのカプセル化ヘッダー付きの CDR_LE（XCDR1 PLAIN_CDR）で、受信は CDR_LE と CDR_BE に対応します。[OMG DDS-XTypes 1.3](https://www.omg.org/spec/DDS-XTypes/1.3)

アプリのmanifestの `include` に `modules/codec/cdr` を追加します。

```ts
import { createCodec } from "cdr";

const codec = createCodec([
  ["version", "uint8"],
  ["sequence", "uint16"],
  ["value", "int16"],
]);
const data = codec.encode({ version: 1, sequence: 42, value: -5 });
const { version, sequence, value } = codec.decode(data);
```

送受信で同じスキーマを使います。スキーマの並び順でバイト配置が決まり、フィールド名から入出力のオブジェクト型を推論します。対応するCDR型は `uint8`、`int16`、`uint16`、`int32`、`uint32`、`float32`、`float64` です。整数型の範囲と整数性はエンコード時に検証します。

各フィールドをカプセル化ヘッダー直後を起点に型の幅に揃えます。`codec.byteLength` はヘッダーとフィールド間のパディングを含むサイズです。ヘッダーのオプションに4バイト境界までの末尾パディング長を記録し、送信データは最後のフィールドで終わります。デコード時は末尾パディング付きのデータも受け付けます。フレーム形式が不正な場合、`codec.decode(buffer)` は例外を投げ、`codec.tryDecode(buffer)` は `undefined` を返します。
