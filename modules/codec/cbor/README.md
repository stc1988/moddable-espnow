# CBOR for Moddable on ESP32

Include the `modules/codec/cbor` manifest in your application's manifest. Moddable resolves the `espressif/cbor` dependency through the ESP Component Registry during the build.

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

- `encode(value)` returns an `ArrayBuffer`. It accepts booleans, numbers, strings, `null`, `undefined`, arrays, plain objects with string keys, and byte buffers. A typed array or `DataView` encodes only the bytes covered by its view.
- `decode(bytes)` accepts an `ArrayBuffer`, `SharedArrayBuffer`, or a view and returns one JavaScript value. CBOR byte strings decode to `ArrayBuffer`. Maps require unique text keys and decode to plain objects.
- Safe integers encode as CBOR integers. Other numbers encode as float64, including negative zero. The decoder accepts float16, float32, and float64, and rejects CBOR integers outside JavaScript's safe integer range.
- Nesting is limited to 16 levels. Cycles, CBOR tags, additional simple values, and indefinite-length text strings are unsupported. Invalid UTF-8, truncated input, and trailing data cause an exception.

Applications define their own message schema and validate decoded values before using them. See [IMU sync](../../../examples/imu-sync/README.md) for one example.
