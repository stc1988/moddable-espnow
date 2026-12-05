# IMUでボール位置を同期する

320×240のディスプレイを持つESP32端末を2台使います。senderにはIMUが必要ですが、receiverには不要です。senderを傾けると、双方の画面でボールが動き、XYZの加速度を表示します。ボールの移動方向は加速度Xの正方向が左、Yの正方向が下です。UIはPocoで描画しています。

送信側と受信側で同じ形式のアプリを選びます。

| 形式        | 送信アプリ                               | 受信アプリ                                   |
| ----------- | ---------------------------------------- | -------------------------------------------- |
| CBOR        | [cbor/sender](cbor/sender)               | [cbor/receiver](cbor/receiver)               |
| CBOR数値配列（比較用） | [cbor-numbers/sender](cbor-numbers/sender) | [cbor-numbers/receiver](cbor-numbers/receiver) |
| CDR         | [cdr/sender](cdr/sender)                 | [cdr/receiver](cdr/receiver)                 |
| JSON        | [json/sender](json/sender)               | [json/receiver](json/receiver)               |
| MessagePack | [messagepack/sender](messagepack/sender) | [messagepack/receiver](messagepack/receiver) |

CDRの場合は書き込む端末だけを接続し、リポジトリのルートから次のコマンドを実行します。他の形式ではパスの `cdr` を表にあるディレクトリ名に置き換えます。

```sh
(cd examples/imu-sync/cdr/sender && mcconfig -dl -m -p esp32/m5stack_cores3)
(cd examples/imu-sync/cdr/receiver && mcconfig -dl -m -p esp32/m5stack_cores3)
```

各manifestの `config.imuSync` で設定します。

| 設定              | 既定値            | 内容                                               |
| ----------------- | ----------------- | -------------------------------------------------- |
| role              | sender / receiver | 役割                                               |
| channel           | 1                 | 両端末で同じWi-Fiチャネル                          |
| interval          | 33                | 更新間隔（ms）、約30 Hz                            |
| accelerationScale | 9.80665           | IMU値をgへ換算する除数。gを返すセンサーなら1       |
| peerId            | 未設定            | senderでは送信先MAC、receiverでは受信を許可するMAC |

CoreS3のBMI270は `device.sensor.IMU` がm/s²で返すため、そのまま利用できます。`device.sensors.IMU` を持つproviderにも対応しています。異なる端末ではIMUの単位・軸方向を確認してください。両端末で同じ描画領域ならボールのピクセル位置も一致します。異なる画面サイズでは相対位置を合わせます。

既定は暗号化なしのブロードキャストです。receiverは最初の有効なsenderを選び、2秒間受信がない場合に別のsenderを受け入れます。複数組を動かす場合は、双方に `peerId` を設定してください。画面下段とログに各端末のMACを表示します。通常のWi-Fi接続は行いません。既存のWi-Fi接続があるとチャネルが制約されるため、このexampleは単独で実行してください。

senderが物理演算を行い、加速度XYZ・連番・正規化したボール座標を送ります。sender自身も送信時と同じ量子化された値を描画します。receiverは受信した位置を表示するため、欠落による積分誤差が蓄積しません。無線・描画の遅延による短い時間差はあります。

無線ヘッダーを除く送信ペイロードは [CDR](../../modules/codec/README.md#cdr) が固定18バイト、[CBOR](../../modules/codec/README.md#cbor) v1が12〜24バイト、CBOR数値配列のv2が9〜21バイトです。CBORアプリの初回ビルドでは ESP Component Registry から依存コンポーネントを取得します。起動ログには、そのアプリが使うコーデックが表示されます。

各形式のペイロード変換は、その形式のディレクトリにある `protocol.ts` が担当します。このサンプルの通信構造の正本は [schema.cddl](schema.cddl) です。開発時に`cddlparser`で解析し、サンプル専用の生成処理で通信用の型・範囲検証・CDRのフィールド型・CBORサイズ上限・[仕様表](SCHEMA.md)を生成します。

アプリの状態を表す`Snapshot`型と、加速度・座標を通信整数へ変換して元に戻す処理は通常の[shared/protocol.ts](shared/protocol.ts)で管理します。ここで単位・倍率・量子化・復元を定義し、CDDLに独自注釈は付けません。定義の更新と互換性の維持については[IMU同期サンプルのデータ定義](SCHEMA-WORKFLOW.md)、計測については[性能比較の手順](PERFORMANCE.md)を参照してください。

### CBOR ペイロード

1パケットに長さ確定の CBOR 配列を1つ格納します。各整数は最短表現で符号化します。受信側は配列の長さ、識別子、バージョン、各整数の範囲、末尾に余分なデータがないことを確認します。アプリ固有のサイズ制限を設けているため、任意のCBOR表現をすべて受け付けるわけではありません。

```text
["imu", 1, sequence, ax, ay, az, bx, by]
```

| フィールド       | 意味                                                                |
| ---------------- | ------------------------------------------------------------------- |
| `"imu"`, `1`     | メッセージ種別（CBOR テキスト文字列）とプロトコルバージョン（整数） |
| `sequence`       | 0〜65535 の連番。65535 の次は 0                                     |
| `ax`, `ay`, `az` | −32768〜32767 の整数。1024 で割ると加速度（g）                      |
| `bx`, `by`       | 0〜65535 の整数。65535 で割ると画面内の正規化座標                   |

たとえば `["imu", 1, 0, 0, -1, 1024, 0, 65535]` は16進で `88 63 69 6d 75 01 00 00 20 19 04 00 00 19 ff ff` です。別言語の CBOR ライブラリでも、同じ配列を符号化すれば送受信できます。旧16バイト形式の端末とは互換性がないため、sender と receiver の両方を更新してください。

数値配列の比較用アプリは識別子0・バージョン2の次の配列を`encodeNumbers()`で送ります。同じフィールド値のv1より3バイト小さく、文字列と中間トークン配列の生成を省きます。

```text
[0, 2, sequence, ax, ay, az, bx, by]
```

上の例をv2で表すと `88 00 02 00 00 20 19 04 00 00 19 ff ff` です。今回更新した両CBOR receiverはv1とv2を受け付けます。更新前のreceiverはv2を受け付けないので、先にreceiverを更新し、その後に送信形式を切り替えてください。`cbor/sender`は従来どおりv1を送ります。速度の比較に基づく採否は実パケットの比較計測後に決めます。

### CDR ペイロード

4バイトのカプセル化ヘッダーに、以下のIDLで表した14バイトの構造体が続きます。量子化と連番の範囲はCBORと共通です。

```idl
@final
struct ImuSnapshot {
  octet kind;          // 0x49 ('I')
  octet version;       // 1
  unsigned short sequence_number;
  short ax;
  short ay;
  short az;
  unsigned short bx;
  unsigned short by;
};
```

送信ヘッダーは `00 01 00 02`（CDR_LE、4バイト境界までの末尾パディング長は2）です。ESP-NOWの送信データは最後のフィールドで終わります。受信はCDR_BEにも対応し、ヘッダー、長さ、種別、バージョンを確認します。上のCBOR例と同じ値を CDR_LE で表すと次の18バイトです。

```text
00 01 00 02 49 01 00 00 00 00 ff ff 00 04 00 00 ff ff
```

### JSONとMessagePackのペイロード

CBORと同じ配列を、JSONではUTF-8のJSONテキスト、MessagePackではMessagePackの配列として符号化します。受信時に配列の長さ、識別子、バージョン、各整数の範囲を確認します。

### 同期と確認

古いフレームの再送・アプリケーションACK・補間は行いません。送信中ならその時点のencodeと送信をスキップして、次回の最新状態を送ります。その間も物理演算、連番、量子化した値の描画は進みます。receiverは重複・逆順の連番を破棄し、2秒の無通信後はsenderの再起動による連番リセットも受け入れます。1秒以上受信がない場合は `waiting` と表示し、最後の位置を保持します。senderの `TX` は相手の受信確認を意味しません。

確認手順

1. receiverを起動し、`waiting`を確認する。
2. senderを起動して傾け、双方のXYZ・ボール位置・連番が追従することを確認する。
3. senderを停止し、receiverが最後の位置を保持して`waiting`になることを確認する。
4. senderを再起動し、同期が復帰することを確認する。

JavaScriptの検証

```sh
PATH="$PWD/node_modules/.bin:$PATH" node --test examples/imu-sync/tests/*.test.mjs
```
