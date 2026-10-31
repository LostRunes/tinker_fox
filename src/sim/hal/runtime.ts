// The board side of the HAL: everything a program running in a sketch worker needs to drive the
// simulated hardware, taking turns with the simulator over shared memory (see protocol.ts).
// Language adapters sit on top: worker.ts for WebAssembly sketches (ESP32…), py-worker.ts for
// Python programs (Raspberry Pi).
import { PinMode } from '../mcu-api';
import { ACCEPT_SLOTS, MAX_LISTENERS, MAX_SOCKETS, type NetRequest, RX_BYTES, SockState, listenInt, rxOffset, sockInt } from './net-protocol';
import {
  ANALOG_MV,
  CTL,
  DATA,
  DATA_BYTES,
  F64,
  IN_LEVEL,
  IRQ_MODE,
  LOG_BUF,
  OUT_MODE,
  PINS,
  PWM_DUTY,
  PWM_HZ,
  Reason,
  RX_BUF,
  SERIAL_BYTES,
  TX_BUF,
  I2S_SAMPLES,
} from './protocol';

export interface RuntimeStart {
  sab: SharedArrayBuffer;
  /** Network: shared socket state and the port to the network worker (started on first use). */
  netSab: SharedArrayBuffer;
  netPort: MessagePort;
}

/** Pin modes requested by programs. */
export const enum Mode {
  Input = 0,
  Output = 1,
  InputPullUp = 2,
  InputPullDown = 3,
  OutputOpenDrain = 4,
}

export type Runtime = ReturnType<typeof createRuntime>;

export function createRuntime({ sab, netSab, netPort }: RuntimeStart) {
  const ctl = new Int32Array(sab, 0, 32);
  const f64 = new Float64Array(sab, F64.OFFSET, 4);
  const bytes = new Uint8Array(sab);
  const analog = new Int32Array(sab, ANALOG_MV, PINS);
  const pwmHz = new Float64Array(sab, PWM_HZ, PINS);
  const pwmDuty = new Float64Array(sab, PWM_DUTY, PINS);
  const encoder = new TextEncoder();

  let t = 0; // program time, seconds
  let target = 0;
  let inIsr = false;
  const lastLevel = new Uint8Array(PINS);
  let dispatchPin: (pin: number) => void = () => {};
  let dispatchTimer: (id: number) => void = () => {};

  /** Hands the turn to the simulator and waits for it back. */
  function stop(reason: Reason) {
    ctl[CTL.REASON] = reason;
    f64[F64.SKETCH_T] = t;
    Atomics.store(ctl, CTL.TURN, 0);
    Atomics.notify(ctl, CTL.TURN);
    Atomics.wait(ctl, CTL.TURN, 0);
    target = f64[F64.TARGET_T];
    // Time the simulator spent while this program was busy computing counts as passed.
    t = Math.max(t, f64[F64.SIM_T]);
    checkInterrupts();
  }

  /** Runs interrupt handlers for watched pins whose input changed the right way. */
  function checkInterrupts() {
    if (inIsr) return;
    for (let pin = 0; pin < PINS; pin++) {
      const level = bytes[IN_LEVEL + pin];
      if (level === lastLevel[pin]) continue;
      lastLevel[pin] = level;
      const mode = bytes[IRQ_MODE + pin];
      if (mode === 1 || (mode === 2 && !level) || (mode === 3 && level)) {
        inIsr = true;
        try {
          dispatchPin(pin);
        } finally {
          inIsr = false;
        }
      }
    }
  }

  /** Tones started with a duration: pin → end time. */
  const toneEnds = new Map<number, number>();
  /** Hardware timer alarms: id → next fire time, period and auto-reload. */
  const alarms = new Map<number, { at: number; period: number; reload: boolean }>();

  /** Lets `seconds` of program time pass, firing tone ends and timer alarms on the way. */
  function advance(seconds: number) {
    const end = t + seconds;
    for (;;) {
      let next = end;
      let tonePin = -1;
      let alarm = -1;
      for (const [pin, at] of toneEnds)
        if (at <= next) {
          next = at;
          tonePin = pin;
        }
      if (!inIsr)
        for (const [id, a] of alarms)
          if (a.at <= next) {
            next = a.at;
            alarm = id;
            tonePin = -1;
          }
      if (next >= target) {
        t = Math.max(t, target);
        stop(Reason.Time);
        continue;
      }
      t = Math.max(t, next);
      if (alarm >= 0) {
        const a = alarms.get(alarm)!;
        if (a.reload) a.at += a.period;
        else alarms.delete(alarm);
        inIsr = true;
        try {
          dispatchTimer(alarm);
        } finally {
          inIsr = false;
        }
        continue;
      }
      if (tonePin < 0) return;
      toneEnds.delete(tonePin);
      rt.pwm(tonePin, 0, 0);
    }
  }

  // Pin state as the program set it: output enable, output latch, pulls, open drain.
  const dir = new Uint8Array(PINS);
  const latch = new Uint8Array(PINS);
  const pull = new Uint8Array(PINS); // 0 none, 1 up, 2 down
  const openDrain = new Uint8Array(PINS);

  function pinState(pin: number): PinMode {
    if (dir[pin]) {
      if (!openDrain[pin]) return latch[pin] ? PinMode.High : PinMode.Low;
      if (!latch[pin]) return PinMode.Low;
    }
    return pull[pin] === 1 ? PinMode.PullUp : pull[pin] === 2 ? PinMode.PullDown : PinMode.Input;
  }

  function setOut(pin: number, mode: PinMode) {
    if (pin < 0 || pin >= PINS || bytes[OUT_MODE + pin] === mode) return;
    bytes[OUT_MODE + pin] = mode;
    stop(Reason.Pin);
  }
  const update = (pin: number) => pin >= 0 && pin < PINS && setOut(pin, pinState(pin));

  // ── Network (see net-protocol.ts) ─────────────────────────────────────────
  const netInts = new Int32Array(netSab);
  const netBytes = new Uint8Array(netSab);
  let netStarted = false;
  function netPost(req: NetRequest, transfer: Transferable[] = []) {
    if (!netStarted) {
      // Ask the simulator to start the network worker (it queues our messages until then).
      netStarted = true;
      stop(Reason.NetStart);
    }
    netPort.postMessage(req, transfer);
  }
  const sockState = (sock: number) => (sock >= 0 && sock < MAX_SOCKETS ? Atomics.load(netInts, sockInt(sock, 0)) : SockState.Failed);
  const rxAvailable = (sock: number) => Atomics.load(netInts, sockInt(sock, 1)) - Atomics.load(netInts, sockInt(sock, 2));

  let i2cHz = 100_000;
  let spiHz = 4_000_000;

  const rt = {
    // ── Pins ─────────────────────────────────────────────────────────────────
    pinMode(pin: number, mode: Mode) {
      if (pin < 0 || pin >= PINS) return;
      dir[pin] = mode === Mode.Output || mode === Mode.OutputOpenDrain ? 1 : 0;
      openDrain[pin] = mode === Mode.OutputOpenDrain ? 1 : 0;
      pull[pin] = mode === Mode.InputPullUp ? 1 : mode === Mode.InputPullDown ? 2 : 0;
      update(pin);
    },
    digitalWrite(pin: number, high: boolean | number) {
      if (pin < 0 || pin >= PINS) return;
      latch[pin] = high ? 1 : 0;
      update(pin);
    },
    gpioDirection(pin: number, output: boolean | number) {
      if (pin < 0 || pin >= PINS) return;
      dir[pin] = output ? 1 : 0;
      update(pin);
    },
    digitalRead(pin: number): number {
      if (pin < 0 || pin >= PINS) return 0;
      // Pads are always readable; a push-pull output reads back its own level.
      if (dir[pin] && !openDrain[pin]) return latch[pin];
      return bytes[IN_LEVEL + pin];
    },
    analogReadMv: (pin: number) => analog[pin & (PINS - 1)],
    pwm(pin: number, hz: number, duty: number) {
      if (pin < 0 || pin >= PINS || (pwmHz[pin] === hz && pwmDuty[pin] === duty)) return;
      pwmHz[pin] = hz;
      pwmDuty[pin] = duty;
      if (hz) {
        dir[pin] = 1;
        bytes[OUT_MODE + pin] = pinState(pin);
      }
      stop(Reason.Pin);
    },
    /** RMT items ({duration0:15, level0:1, duration1:15, level1:1} in ticks of `tickNs`). */
    rmtWrite(pin: number, items: Uint32Array, tickNs: number) {
      let total = 0;
      let count = items.length;
      for (let i = 0; i < items.length; i++) {
        const d0 = items[i] & 0x7fff;
        const d1 = (items[i] >>> 16) & 0x7fff;
        total += d0 + d1;
        if (!d0 || !d1) {
          count = i + 1;
          break;
        }
      }
      dir[pin] = 1;
      bytes[OUT_MODE + pin] = pinState(pin);
      // Chunks of the shared buffer; the simulator queues them back to back.
      const per = DATA_BYTES / 4;
      const raw = new Uint8Array(items.buffer, items.byteOffset, count * 4);
      for (let off = 0; off < count; off += per) {
        const n = Math.min(per, count - off);
        bytes.set(raw.subarray(off * 4, (off + n) * 4), DATA);
        ctl[CTL.ARG0] = pin;
        ctl[CTL.ARG2] = n;
        f64[F64.RMT_TICK_NS] = tickNs;
        stop(Reason.Rmt);
      }
      advance((total * tickNs) / 1e9);
    },
    neopixelShow(pin: number, data: Uint8Array, khz = 800) {
      const n = Math.min(data.length, DATA_BYTES);
      bytes.set(data.subarray(0, n), DATA);
      ctl[CTL.ARG0] = pin;
      ctl[CTL.ARG2] = n;
      ctl[CTL.ARG3] = khz;
      dir[pin] = 1;
      bytes[OUT_MODE + pin] = pinState(pin);
      stop(Reason.Neopixel);
      // The bit stream takes 1.25 µs per bit at 800 kHz, plus the 300 µs latch.
      advance((n * 8) / (khz * 1000) + 300e-6);
    },
    dacWriteMv(pin: number, mv: number) {
      ctl[CTL.ARG0] = pin;
      ctl[CTL.ARG1] = mv;
      stop(Reason.Dac);
    },
    tone(pin: number, hz: number, ms: number) {
      rt.pwm(pin, hz, hz ? 0.5 : 0);
      if (hz && ms) toneEnds.set(pin, t + ms / 1000);
      else toneEnds.delete(pin);
    },
    /** Watches a pin for interrupts (1 change, 2 falling, 3 rising; 0 stops). */
    attachInterrupt(pin: number, mode: number) {
      bytes[IRQ_MODE + pin] = mode;
      lastLevel[pin] = bytes[IN_LEVEL + pin];
    },
    timerAlarm(id: number, periodUs: number, reload: boolean | number) {
      if (periodUs > 0) alarms.set(id, { at: t + periodUs * 1e-6, period: periodUs * 1e-6, reload: !!reload });
      else alarms.delete(id);
    },

    // ── Time ─────────────────────────────────────────────────────────────────
    /** Program time in seconds. */
    now: () => t,
    micros: () => t * 1e6,
    sleepUs(us: number) {
      advance(Math.max(0, us) * 1e-6);
    },

    // ── Serial ───────────────────────────────────────────────────────────────
    serialWrite(port: number, data: Uint8Array) {
      for (let i = 0; i < data.length; i++) {
        if (ctl[CTL.TX_COUNT + port] >= SERIAL_BYTES) stop(Reason.Flush);
        bytes[TX_BUF + port * SERIAL_BYTES + ctl[CTL.TX_COUNT + port]++] = data[i];
      }
    },
    serialAvailable: (port: number) => ctl[CTL.RX_COUNT + port] - ctl[CTL.RX_READ + port],
    serialRead(port: number, peek = false): number {
      const r = ctl[CTL.RX_READ + port];
      if (r >= ctl[CTL.RX_COUNT + port]) return -1;
      if (!peek) ctl[CTL.RX_READ + port] = r + 1;
      return bytes[RX_BUF + port * SERIAL_BYTES + r];
    },

    // ── Buses ────────────────────────────────────────────────────────────────
    i2cBegin(hz: number) {
      if (hz) i2cHz = hz;
    },
    /** Returns 0 on success, 2 if the address NACKs, 3 if data NACKs. */
    i2cWrite(bus: number, addr: number, data: Uint8Array, sendStop = true): number {
      const n = Math.min(data.length, DATA_BYTES);
      bytes.set(data.subarray(0, n), DATA);
      ctl[CTL.ARG0] = bus;
      ctl[CTL.ARG1] = addr;
      ctl[CTL.ARG2] = n;
      ctl[CTL.ARG3] = sendStop ? 1 : 0;
      advance(((n + 1) * 9) / i2cHz);
      stop(Reason.I2CWrite);
      return ctl[CTL.RESULT];
    },
    /** Reads up to `len` bytes; an empty result means the address NACKed. */
    i2cRead(bus: number, addr: number, len: number, sendStop = true): Uint8Array {
      const n = Math.min(len, DATA_BYTES);
      ctl[CTL.ARG0] = bus;
      ctl[CTL.ARG1] = addr;
      ctl[CTL.ARG2] = n;
      ctl[CTL.ARG3] = sendStop ? 1 : 0;
      advance(((n + 1) * 9) / i2cHz);
      stop(Reason.I2CRead);
      return bytes.slice(DATA, DATA + ctl[CTL.RESULT]);
    },
    spiBegin(hz: number) {
      if (hz) spiHz = hz;
    },
    /** Full-duplex transfer, in place. */
    spiTransfer(bus: number, data: Uint8Array) {
      for (let off = 0; off < data.length; off += DATA_BYTES) {
        const n = Math.min(DATA_BYTES, data.length - off);
        bytes.set(data.subarray(off, off + n), DATA);
        ctl[CTL.ARG0] = bus;
        ctl[CTL.ARG2] = n;
        advance((n * 8) / spiHz);
        stop(Reason.Spi);
        data.set(bytes.subarray(DATA, DATA + n), off);
      }
    },

    // ── I²S ──────────────────────────────────────────────────────────────────
    /** Interleaved 16-bit frames out on BCK/WS/SD; blocks for their duration like a DMA write. */
    i2sWrite(port: number, samples: Int16Array, frames: number, channels: number, rate: number, bck: number, ws: number, sd: number) {
      const per = Math.floor((DATA_BYTES - I2S_SAMPLES) / 2 / Math.max(1, channels));
      const hdr = new Int32Array(sab, DATA, 8);
      for (let f = 0; f < frames; f += per) {
        const n = Math.min(per, frames - f);
        hdr.set([rate, channels, bck, ws, sd, n]);
        new Int16Array(sab, DATA + I2S_SAMPLES, n * channels).set(samples.subarray(f * channels, (f + n) * channels));
        ctl[CTL.ARG0] = port;
        stop(Reason.I2SWrite);
        advance(n / Math.max(1, rate));
      }
    },
    /** Interleaved 32-bit (left-justified) frames in from the device on SD. */
    i2sRead(port: number, frames: number, channels: number, rate: number, bck: number, ws: number, sd: number): Int32Array {
      const out = new Int32Array(frames * channels);
      const per = Math.floor((DATA_BYTES - I2S_SAMPLES) / 4 / Math.max(1, channels));
      const hdr = new Int32Array(sab, DATA, 8);
      for (let f = 0; f < frames; f += per) {
        const n = Math.min(per, frames - f);
        hdr.set([rate, channels, bck, ws, sd, n]);
        ctl[CTL.ARG0] = port;
        stop(Reason.I2SRead);
        out.set(new Int32Array(sab, DATA + I2S_SAMPLES, n * channels), f * channels);
        advance(n / Math.max(1, rate));
      }
      return out;
    },

    // ── Camera ───────────────────────────────────────────────────────────────
    /** The sensor id on the camera at these SCCB pins (−1, −1: the CSI connector), or −1 if none answers. */
    cameraProbe(sda: number, scl: number): number {
      ctl[CTL.ARG0] = 0;
      ctl[CTL.ARG1] = sda;
      ctl[CTL.ARG2] = scl;
      stop(Reason.Camera);
      return ctl[CTL.RESULT];
    },
    /** Grabs one frame (blocking for the sensor's frame time) and returns its bytes. */
    cameraCapture(sda: number, scl: number, width: number, height: number, format: number, quality: number, flags = 0, brightness = 0): Uint8Array {
      new Int32Array(sab, DATA, 6).set([width, height, format, quality, flags, brightness]);
      ctl[CTL.ARG0] = 1;
      ctl[CTL.ARG1] = sda;
      ctl[CTL.ARG2] = scl;
      stop(Reason.Camera);
      const total = Math.max(0, ctl[CTL.RESULT]);
      const out = new Uint8Array(total);
      for (let off = 0; off < total; off += DATA_BYTES) {
        ctl[CTL.ARG0] = 2;
        ctl[CTL.ARG3] = off;
        stop(Reason.Camera);
        out.set(bytes.subarray(DATA, DATA + ctl[CTL.RESULT]), off);
      }
      // Sensor frame rate: ≈ 25 fps up to QVGA, slower for bigger frames.
      const px = width * height;
      advance(px <= 320 * 240 ? 0.04 : px <= 800 * 600 ? 0.08 : 0.2);
      return out;
    },

    // ── Bluetooth LE ─────────────────────────────────────────────────────────
    /** Scans for `ms` (simulated) and returns the advertisers heard, encoded as in Reason.Ble. */
    bleScan(ms: number): Uint8Array {
      ctl[CTL.ARG0] = 0;
      ctl[CTL.ARG1] = ms;
      stop(Reason.Ble);
      const out = bytes.slice(DATA, DATA + ctl[CTL.RESULT]);
      advance(ms / 1000);
      return out;
    },

    // ── Display (HDMI 0 / DSI 1) ─────────────────────────────────────────────
    /** [width, height] of the screen on the connector, or null. */
    displaySize(link: number): [number, number] | null {
      ctl[CTL.ARG0] = 0;
      ctl[CTL.ARG1] = link;
      stop(Reason.Display);
      const v = ctl[CTL.RESULT];
      return v < 0 ? null : [v >>> 16, v & 0xffff];
    },
    /** Draws a JSON list of commands (see raster.ts); a frame takes about one 60 Hz refresh. */
    displayDraw(link: number, json: string) {
      const data = new TextEncoder().encode(json);
      for (let off = 0; off < Math.max(1, data.length); off += DATA_BYTES) {
        const n = Math.min(DATA_BYTES, data.length - off);
        bytes.set(data.subarray(off, off + n), DATA);
        ctl[CTL.ARG0] = 1;
        ctl[CTL.ARG1] = link;
        ctl[CTL.ARG2] = data.length;
        ctl[CTL.ARG3] = off;
        stop(Reason.Display);
      }
      advance(1 / 60);
    },
    /** Touch / mouse events since the last call, as JSON. */
    displayEvents(link: number): string {
      ctl[CTL.ARG0] = 2;
      ctl[CTL.ARG1] = link;
      stop(Reason.Display);
      return new TextDecoder().decode(bytes.slice(DATA, DATA + ctl[CTL.RESULT]));
    },

    // ── Network ──────────────────────────────────────────────────────────────
    netConnect(sock: number, host: string, port: number, tls: boolean | number): number {
      if (sock < 0 || sock >= MAX_SOCKETS / 2) return -1;
      Atomics.store(netInts, sockInt(sock, 0), SockState.Connecting);
      netPost({ op: 'connect', sock, host, port, tls: !!tls });
      return 0;
    },
    netState: (sock: number) => sockState(sock),
    netAvailable: (sock: number) => (sock >= 0 && sock < MAX_SOCKETS ? rxAvailable(sock) : 0),
    netRead(sock: number, len: number, peek = false): Uint8Array {
      if (sock < 0 || sock >= MAX_SOCKETS) return new Uint8Array();
      const n = Math.min(len, rxAvailable(sock));
      const tail = Atomics.load(netInts, sockInt(sock, 2));
      const base = rxOffset(sock);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = netBytes[base + ((tail + i) % RX_BYTES)];
      if (!peek) Atomics.store(netInts, sockInt(sock, 2), tail + n);
      return out;
    },
    netSend(sock: number, data: Uint8Array): number {
      if (sockState(sock) !== SockState.Open) return 0;
      const copy = data.slice();
      netPost({ op: 'send', sock, data: copy }, [copy.buffer]);
      return data.length;
    },
    /** Opens a UDP socket on a local port; datagrams arrive framed in the receive buffer (see tf_hal.h). */
    netUdp(sock: number, port: number): number {
      if (sock < 0 || sock >= MAX_SOCKETS / 2) return -1;
      Atomics.store(netInts, sockInt(sock, 0), SockState.Connecting);
      netPost({ op: 'udp', sock, port });
      return 0;
    },
    netSendTo(sock: number, host: string, port: number, data: Uint8Array): number {
      const state = sockState(sock);
      if (state !== SockState.Open && state !== SockState.Connecting) return 0;
      const copy = data.slice();
      netPost({ op: 'sendto', sock, host, port, data: copy }, [copy.buffer]);
      return data.length;
    },
    netClose(sock: number) {
      if (sock < 0 || sock >= MAX_SOCKETS) return;
      if (netStarted) netPost({ op: 'close', sock });
      Atomics.store(netInts, sockInt(sock, 0), SockState.Free);
    },
    netListen(listener: number, port: number): number {
      if (listener < 0 || listener >= MAX_LISTENERS) return -1;
      netPost({ op: 'listen', listener, port });
      return 0;
    },
    netAccept(listener: number): number {
      const head = Atomics.load(netInts, listenInt(listener, 1));
      const tail = Atomics.load(netInts, listenInt(listener, 2));
      if (head === tail) return -1;
      const sock = Atomics.load(netInts, listenInt(listener, 3 + (tail % ACCEPT_SLOTS)));
      Atomics.store(netInts, listenInt(listener, 2), tail + 1);
      return sock;
    },

    // ── Program lifecycle ────────────────────────────────────────────────────
    /** Shows a message to the user (Serial Monitor notice). */
    log(text: string | Uint8Array) {
      const data = typeof text === 'string' ? encoder.encode(text) : text;
      bytes.set(data.subarray(0, 1024), LOG_BUF);
      ctl[CTL.ARG0] = Math.min(data.length, 1024);
      stop(Reason.Log);
    },
    /** A chip reset (deep-sleep wake-up, esp_restart): every pin back to a floating input, PWM, tones,
     *  interrupts and timer alarms off. */
    resetPeripherals() {
      alarms.clear();
      toneEnds.clear();
      for (let pin = 0; pin < PINS; pin++) {
        bytes[IRQ_MODE + pin] = 0;
        if (!dir[pin] && !pull[pin] && !pwmHz[pin]) continue;
        dir[pin] = latch[pin] = pull[pin] = openDrain[pin] = 0;
        pwmHz[pin] = pwmDuty[pin] = 0;
        update(pin);
      }
    },
    /** Sets the functions that run pin-interrupt and timer handlers. */
    setHandlers(pin: (pin: number) => void, timer: (id: number) => void) {
      dispatchPin = pin;
      dispatchTimer = timer;
    },
    /** Reports the program loaded and waits for the first turn. */
    begin() {
      Atomics.store(ctl, CTL.READY, 1);
      Atomics.notify(ctl, CTL.READY);
      Atomics.wait(ctl, CTL.TURN, 0);
      target = f64[F64.TARGET_T];
      t = Math.max(t, f64[F64.SIM_T]);
    },
    /** The program ended: keep answering turns so the simulator never waits on it. */
    finish(): never {
      for (;;) stop(Reason.Exit);
    },
  };
  return rt;
}

/** Node worker thread or browser Web Worker: calls `run` with the start message. */
export function onStart<T>(run: (data: T) => void) {
  const nodeThreads =
    typeof process !== 'undefined' ? (process as { getBuiltinModule?: (id: string) => any }).getBuiltinModule?.('node:worker_threads') : undefined;
  if (nodeThreads && !nodeThreads.isMainThread) run(nodeThreads.workerData as T);
  else (self as unknown as Worker).onmessage = (e: MessageEvent<T>) => run(e.data);
}
declare const process: unknown;
