import "piu/MC";
import type { ReceiveEvent } from "espnow";
import ESPNow from "espnow";
import * as codec from "json";
import config from "mc/config";
import type { Application as PiuApplication, Label as PiuLabel } from "piu/MC";
import Time from "time";
import Timer from "timer";

interface SampleOptions {
  role: "sender" | "receiver";
  channel: number;
  peerId?: string;
  pmk?: string;
  lmk?: string;
}
interface SampleMessage {
  sample: "espnow-screen-v1";
  kind: "ping" | "pong";
  sequence: number;
}
type SampleData = Record<
  "MAC" | "CHANNEL" | "COUNTS" | "PEER" | "SIGNAL" | "PAYLOAD" | "STATUS",
  PiuLabel
>;
const options = config.espnowSample as SampleOptions;
const sender = options.role === "sender";
const background = new Skin({ fill: "#111827" });
const normal = new Style({
  font: "18px Open Sans",
  color: "#E5E7EB",
  horizontal: "left",
});
const title = new Style({
  font: "18px Open Sans",
  color: "#38BDF8",
  horizontal: "left",
});

function hexKey(value: string | undefined): Uint8Array | undefined {
  if (value === undefined) return undefined;
  if (!/^[0-9a-f]{32}$/i.test(value))
    throw new Error("Sample keys must be 32 hex digits");
  return Uint8Array.fromHex(value);
}

class SampleBehavior extends Behavior {
  declare data: SampleData;
  declare sent: number;
  declare received: number;
  declare failed: number;
  declare sequence: number;
  declare status: string;
  declare peer: string;
  declare signal: string;
  declare payload: string;
  declare lastSend: number | undefined;
  declare waiting: { sequence: number; time: number } | undefined;
  declare lmk: Uint8Array | undefined;
  declare radio: ESPNow | undefined;
  declare timer: ReturnType<typeof Timer.repeat> | undefined;
  override onCreate(_application: PiuApplication, data: SampleData) {
    this.data = data;
    this.sent = this.received = this.failed = this.sequence = 0;
    this.status = "Starting";
    this.peer = "-";
    this.signal = "-";
    this.payload = "-";
    this.lastSend = undefined;
    this.waiting = undefined;
  }

  override onDisplaying(_application: PiuApplication) {
    try {
      this.lmk = hexKey(options.lmk);
      this.radio = new ESPNow({
        channel: options.channel,
        pmk: hexKey(options.pmk),
        onReceive: (event) => this.receive(event),
      });
      if (this.lmk && !options.peerId)
        throw new Error("Encrypted sample needs peerId");
      if (options.peerId) this.radio.addPeer(options.peerId, { lmk: this.lmk });
      this.data.MAC.string = `MAC ${this.radio.id}`;
      this.data.CHANNEL.string =
        "CH " +
        this.radio.info.channel +
        (this.lmk
          ? "  Encrypted unicast"
          : options.peerId
            ? "  Unicast"
            : "  Broadcast");
      this.status = sender ? "Sending every second" : "Waiting for packets";
      this.timer = Timer.repeat(() => this.tick(), 100);
    } catch (error: unknown) {
      this.status = error instanceof Error ? error.message : String(error);
      this.radio?.close();
    }
    this.refresh();
  }

  tick() {
    const now = Time.ticks;
    if (sender && this.waiting && Time.delta(this.waiting.time, now) > 800) {
      this.status = "No application reply";
      this.waiting = undefined;
    }
    if (
      sender &&
      (this.lastSend === undefined || Time.delta(this.lastSend, now) >= 1000) &&
      this.radio?.pending === 0
    ) {
      this.lastSend = now;
      const sequence = ++this.sequence;
      this.waiting = { sequence, time: now };
      this.payload = `PING #${sequence}`;
      this.transmit(options.peerId, {
        sample: "espnow-screen-v1",
        kind: "ping",
        sequence,
      });
    }
    this.refresh();
  }

  receive(event: ReceiveEvent) {
    const radio = this.radio;
    if (!radio) return;
    const waiting = this.waiting;
    this.received++;
    this.peer = event.peerId;
    this.signal = `${event.rssi} dBm / CH ${event.channel}`;
    let message: unknown;
    try {
      message = codec.decode(event.data);
    } catch {
      this.payload = `Binary: ${event.data.byteLength} bytes`;
      this.refresh();
      return;
    }
    if (
      typeof message !== "object" ||
      message === null ||
      !("sample" in message) ||
      message.sample !== "espnow-screen-v1" ||
      !("kind" in message) ||
      (message.kind !== "ping" && message.kind !== "pong") ||
      !("sequence" in message) ||
      typeof message.sequence !== "number" ||
      !Number.isInteger(message.sequence) ||
      message.sequence < 1
    )
      return;
    this.payload = `${message.kind.toUpperCase()} #${message.sequence}`;
    if (!sender && message.kind === "ping") {
      try {
        if (!radio.hasPeer(event.peerId)) {
          if (this.lmk) return; // Only the configured encrypted peer may receive replies.
          if (radio.info.peerCount >= 20) throw new Error("Peer table full");
          radio.addPeer(event.peerId);
        }
        this.transmit(event.peerId, {
          sample: "espnow-screen-v1",
          kind: "pong",
          sequence: message.sequence,
        });
      } catch (error: unknown) {
        this.failed++;
        this.status = error instanceof Error ? error.message : String(error);
      }
    } else if (
      sender &&
      message.kind === "pong" &&
      waiting !== undefined &&
      waiting.sequence === message.sequence &&
      (!options.peerId ||
        event.peerId ===
          options.peerId
            .replaceAll(":", "")
            .toLowerCase()
            .replace(/(..)(?=.)/g, "$1:"))
    ) {
      this.status = `Reply in ${Time.delta(waiting.time)} ms`;
      this.waiting = undefined;
    }
    this.refresh();
  }

  transmit(peerId: string | undefined, message: SampleMessage) {
    const radio = this.radio;
    if (!radio) return;
    radio.send(peerId, codec.encode(message)).then(
      () => {
        if (!this.radio) return;
        this.sent++;
        // A send callback confirms the MAC result, not application reception.
        if (!sender) this.status = "Reply sent (MAC)";
        else if (this.waiting) this.status = "Sent (MAC), waiting reply";
        this.refresh();
      },
      (error) => {
        if (!this.radio) return;
        this.failed++;
        this.status = error instanceof Error ? error.message : String(error);
        this.refresh();
      },
    );
  }

  refresh() {
    this.data.COUNTS.string = `TX ${this.sent} / RX ${this.received} / ERR ${this.failed}`;
    this.data.PEER.string = `Peer ${this.peer}`;
    this.data.SIGNAL.string = `RSSI ${this.signal}`;
    this.data.PAYLOAD.string = this.payload;
    this.data.STATUS.string = this.status;
  }

  onUndisplaying() {
    if (this.timer) Timer.clear(this.timer);
    this.timer = undefined;
    const radio = this.radio;
    this.radio = undefined;
    radio?.close();
  }
}

const SampleApplication = Application.template<SampleData>(($) => ({
  skin: background,
  style: normal,
  Behavior: SampleBehavior,
  contents: [
    Column($, {
      left: 10,
      right: 10,
      top: 8,
      contents: [
        Label($, {
          left: 0,
          right: 0,
          height: 30,
          style: title,
          string: sender ? "ESP-NOW / SENDER" : "ESP-NOW / RECEIVER",
        }),
        ...[
          "MAC",
          "CHANNEL",
          "COUNTS",
          "PEER",
          "SIGNAL",
          "PAYLOAD",
          "STATUS",
        ].map((anchor) =>
          Label($, { left: 0, right: 0, height: 26, anchor, string: "-" }),
        ),
      ],
    }),
  ],
}));

// Eight text rows need room for glyph drawing commands on a full-screen redraw.
// The default Poco display list is too small for the initial screen.
export default new SampleApplication({} as SampleData, {
  displayListLength: 8192,
  touchCount: 0,
});
