# CDR codec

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

各フィールドをカプセル化ヘッダー直後を起点に型の幅に揃えます。`codec.byteLength` はヘッダーとフィールド間のパディングを含むサイズです。ヘッダーのオプションに4バイト境界までの末尾パディング長を記録し、送信データは最後のフィールドで終わります。デコード時は末尾パディング付きのデータも受け付け、表現識別子、オプション、長さが不正な場合は例外を投げます。
