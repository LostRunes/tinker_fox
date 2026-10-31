// Simulator side of an API-level board (ESP32, ESP8266…): the sketch is WebAssembly built against
// the Tinker Fox core and runs in its own worker; this class takes turns with it over shared memory.
//
// The sketch keeps its own clock, which moves only through delays and per-call costs. Each turn,
// the simulator hands it a target time; it runs until then or until it needs the circuit (an
// output changed, an I²C/SPI transfer…). PWM and NeoPixel waveforms are generated here, so the
// sketch isn't woken for every edge. If a sketch computes for a long time without any hardware
// call, the simulator doesn't wait for it: time moves on, and the sketch's clock catches up.
import type { McuPin } from '../../parts/types';
import { type BleHandler, type CameraHandler, type DisplayHandler, type I2CHandler, type I2SHandler, type McuRunner, PinMode, type SerialPort } from '../mcu-api';
import {
  ANALOG_MV,
  CTL,
  DATA,
  DATA_BYTES,
  F64,
  IN_LEVEL,
  LOG_BUF,
  OUT_MODE,
  PINS,
  PWM_DUTY,
  PWM_HZ,
  Reason,
  RX_BUF,
  SAB_BYTES,
  SERIAL_BYTES,
  SERIAL_PORTS,
  TX_BUF,
  I2S_SAMPLES,
} from './protocol';
import { NET_SAB_BYTES, type NetEvent } from './net-protocol';

/** Wall-clock time the simulator waits for a sketch turn before letting time move on. */
const TURN_TIMEOUT_MS = 50;
/** Wall-clock time to wait for the sketch worker to load. */
const BOOT_TIMEOUT_MS = 15_000;

interface Waveform {
  /** Edge times (seconds) and the level after each. */
  times: number[];
  levels: boolean[];
  index: number;
}

declare const process: { getBuiltinModule?: (id: string) => any } | undefined;

interface WorkerHandle {
  terminate(): void;
}

let spawned = 0;

/**
 * Starts a worker (sketch or network): a Web Worker in the app, a worker thread under Node, where a
 * bootstrap registers tsx and loads the TypeScript entry. `transfer` lists MessagePorts in `data`.
 */
export function spawn(entry: 'worker' | 'py-worker' | 'net-worker', data: Record<string, unknown>, transfer: Transferable[]): WorkerHandle {
  const nodeThreads = typeof process !== 'undefined' ? process.getBuiltinModule?.('node:worker_threads') : undefined;
  // FreeRTOS tasks use WebAssembly JSPI, on by default in browsers but behind a flag in Node; the flag
  // applies to workers started after it is set.
  if (nodeThreads && entry === 'worker') process!.getBuiltinModule?.('node:v8')?.setFlagsFromString('--experimental-wasm-jspi');
  if (nodeThreads)
    // The bootstrap path is built at run time so the app bundler leaves it out.
    return new nodeThreads.Worker(new URL(['.', 'node-worker.mjs'].join('/'), import.meta.url), {
      workerData: { ...data, entry: `./${entry}.ts` },
      transferList: transfer,
    });
  // Inside the simulation worker the page starts board workers for us: the desktop app's WebView only serves
  // scripts requested by the page, so a worker started from a worker never loads there.
  if (typeof window === 'undefined') {
    const id = ++spawned;
    (self as unknown as Worker).postMessage({ type: 'spawn-worker', id, entry, data }, transfer);
    return { terminate: () => (self as unknown as Worker).postMessage({ type: 'terminate-worker', id }) };
  }
  const worker =
    entry === 'worker'
      ? new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      : entry === 'py-worker'
        ? new Worker(new URL('./py-worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./net-worker.ts', import.meta.url), { type: 'module' });
  worker.postMessage(data, transfer);
  return worker;
}

const isNode = typeof process !== 'undefined' && !!process.getBuiltinModule?.('node:worker_threads');

/** WebSocket bridge used for networking in the app (unset under Node, which has real sockets). */
let netBridge: string | undefined;
export function setNetBridge(url: string | undefined) {
  netBridge = url;
}
export const getNetBridge = () => netBridge;

export class HalMcu implements McuRunner {
  readonly clockHz: number;
  readonly serials: SerialPort[];
  pinsChanged = false;
  /** Called with sketch log lines (tf_log, crashes). */
  onLog: ((text: string) => void) | null = null;

  private now = 0;
  private readonly sab = new SharedArrayBuffer(SAB_BYTES);
  private readonly ctl = new Int32Array(this.sab, 0, 32);
  private readonly f64 = new Float64Array(this.sab, F64.OFFSET, 4);
  private readonly bytes = new Uint8Array(this.sab);
  private readonly analog = new Int32Array(this.sab, ANALOG_MV, PINS);
  private readonly pwmHz = new Float64Array(this.sab, PWM_HZ, PINS);
  private readonly pwmDuty = new Float64Array(this.sab, PWM_DUTY, PINS);
  private readonly worker: WorkerHandle;
  private netWorker: WorkerHandle | null = null;
  private readonly netSab = new SharedArrayBuffer(NET_SAB_BYTES);
  private readonly netChannel = new MessageChannel();
  private readonly netEvents = new MessageChannel();
  /** Called when a sketch server starts listening (the URL to open it at). */
  onListening: ((boardPort: number, url: string) => void) | null = null;
  private started = false;
  /** True while the sketch holds the turn. */
  private running = false;
  /** The sketch held its last turn past the timeout (computing without hardware calls). */
  private busy = false;
  private exited = false;
  private readonly listeners: (() => void)[] = [];
  private readonly timers: { t: number; fn: () => void }[] = [];
  private readonly pwmStart = new Float64Array(PINS);
  private readonly levels = new Uint8Array(PINS);
  private readonly waves = new Map<number, Waveform>();
  private readonly waveEnds = new Map<number, number>();
  private readonly dacVolts = new Map<number, number>();
  private readonly rxPending: number[][] = Array.from({ length: SERIAL_PORTS }, () => []);
  private i2c: I2CHandler | null = null;
  private i2s: I2SHandler | null = null;
  private camera: CameraHandler | null = null;
  private display: DisplayHandler | null = null;
  private ble: BleHandler | null = null;
  private drawBuf: Uint8Array = new Uint8Array(0);
  private frame: Uint8Array = new Uint8Array(0);
  private spi: ((byte: number) => number) | null = null;
  private readonly decoder = new TextDecoder();

  /** `program`: a WebAssembly sketch, or Python source for Raspberry Pi and MicroPython boards (`board` names
   *  the board, e.g. "pico", for the Python libraries). */
  constructor(program: { wasm: Uint8Array } | { python: string; board?: string }, clockHz = 240e6) {
    this.clockHz = clockHz;
    this.bytes.fill(PinMode.Input, OUT_MODE, OUT_MODE + PINS);
    this.serials = Array.from({ length: SERIAL_PORTS }, (_, port) => ({
      onByte: null,
      send: (data: Iterable<number>) => {
        for (const b of data) this.rxPending[port].push(b);
        if (!this.running) this.flushRx();
      },
    }));
    this.ready = this.whenReady();
    const shared = { sab: this.sab, netSab: this.netSab, netPort: this.netChannel.port1 };
    this.worker =
      'wasm' in program
        ? spawn('worker', { ...shared, wasm: program.wasm }, [this.netChannel.port1])
        : spawn('py-worker', { ...shared, python: program.python, board: program.board ?? 'rpi' }, [this.netChannel.port1]);
    this.netEvents.port2.onmessage = (e: MessageEvent<NetEvent>) => {
      if (e.data.type === 'listening') this.onListening?.(e.data.boardPort, e.data.url);
      else this.onLog?.(e.data.text);
    };
  }

  get seconds() {
    return this.now;
  }

  readonly ready: Promise<void>;

  /** Resolves when the sketch worker reports it has loaded (without blocking this thread). */
  private whenReady(): Promise<void> {
    const wait = (Atomics as unknown as { waitAsync?: (a: Int32Array, i: number, v: number) => { async: boolean; value: Promise<unknown> | string } }).waitAsync;
    if (!wait) {
      return new Promise((resolve) => {
        const poll = () => (Atomics.load(this.ctl, CTL.READY) ? resolve() : setTimeout(poll, 10));
        poll();
      });
    }
    const r = wait(this.ctl, CTL.READY, 0);
    return r.async ? (r.value as Promise<unknown>).then(() => {}) : Promise.resolve();
  }

  /** Stops the sketch worker. */
  dispose() {
    this.worker.terminate();
    this.netWorker?.terminate();
    this.netEvents.port2.close();
  }

  /** Sim time and wall-clock time when networking started (see paceToNetwork). */
  private netEpoch: [sim: number, wall: number] | null = null;

  /**
   * Once a sketch uses the network, its timeouts and the real network's latency have to agree, so
   * simulated time may not run ahead of the wall clock (the app already runs in real time; this
   * matters when the simulation runs flat out, as in tests).
   */
  private paceToNetwork() {
    if (!this.netEpoch) return;
    const ahead = this.now - this.netEpoch[0] - (performance.now() - this.netEpoch[1]) / 1000;
    if (ahead > 0.005) Atomics.wait(this.pace, 0, 0, Math.min(100, ahead * 1000));
  }
  private readonly pace = new Int32Array(new SharedArrayBuffer(4));

  /** Starts the network worker the first time the sketch uses the network. */
  private startNet() {
    if (this.netWorker) return;
    this.netEpoch = [this.now, performance.now()];
    const { port2 } = this.netChannel;
    const events = this.netEvents.port1;
    this.netWorker = spawn('net-worker', { sab: this.netSab, port: port2, events, bridge: netBridge }, [port2, events]);
  }

  runUntil(target: number, stopOnPinChange = false) {
    this.pinsChanged = false;
    while (this.now < target) {
      this.paceToNetwork();
      const until = Math.min(target, this.nextEvent());
      const status = this.turn(until);
      if (status === 'changed') {
        if (stopOnPinChange) return;
        continue;
      }
      // New waveform edges were queued during the turn: replan before letting time move on.
      if (status === 'events') continue;
      // The sketch reached `until`, is busy computing, or isn't running: time moves on.
      this.now = Math.max(this.now, until);
      if (this.fireDue() && stopOnPinChange) return;
    }
  }

  /**
   * Lets the sketch run up to `until`, handling its stops on the way. 'changed' means an output
   * changed at the current time (before `until`), so the caller may stop there.
   */
  private turn(until: number): 'reached' | 'changed' | 'events' | 'busy' | 'idle' {
    if (this.exited) return 'idle';
    if (!this.started) {
      // Boot: under Node (tests drive time synchronously), wait once for the worker to load the
      // sketch so it starts at time zero. In the app, the simulator waits for `ready` instead,
      // since a browser worker can't finish starting while this thread blocks.
      this.started = true;
      if (isNode) Atomics.wait(this.ctl, CTL.READY, 0, BOOT_TIMEOUT_MS);
    }
    if (Atomics.load(this.ctl, CTL.READY) !== 1) return 'idle';
    for (;;) {
      if (!this.running) {
        if (this.f64[F64.SKETCH_T] >= until && this.ctl[CTL.REASON] === Reason.Time) return 'reached';
        this.flushRx();
        this.f64[F64.TARGET_T] = until;
        this.f64[F64.SIM_T] = this.now;
        this.running = true;
        Atomics.store(this.ctl, CTL.TURN, 1);
        Atomics.notify(this.ctl, CTL.TURN);
      }
      // A sketch already found busy gets no further waiting until it stops by itself.
      if (Atomics.wait(this.ctl, CTL.TURN, 1, this.busy ? 0 : TURN_TIMEOUT_MS) === 'timed-out') {
        this.busy = true;
        return 'busy';
      }
      this.busy = false;
      this.running = false;
      const changed = this.handleStop();
      if (this.exited) return changed ? 'changed' : 'idle';
      if (changed) return 'changed';
      const reason = this.ctl[CTL.REASON];
      if ((reason === Reason.Rmt || reason === Reason.Neopixel) && this.nextEvent() < until) return 'events';
      if (this.ctl[CTL.REASON] === Reason.Time) return 'reached';
    }
  }

  /** Acts on the reason the sketch handed back the turn; true if an output changed. */
  private handleStop(): boolean {
    const { ctl, bytes } = this;
    const at = Math.max(this.now, this.f64[F64.SKETCH_T]);
    this.drainTx();
    switch (ctl[CTL.REASON]) {
      case Reason.Pin:
        this.now = at;
        for (let pin = 0; pin < PINS; pin++) if (this.pwmHz[pin] && !this.pwmStart[pin]) this.pwmStart[pin] = at || 1e-12;
        for (let pin = 0; pin < PINS; pin++) if (!this.pwmHz[pin]) this.pwmStart[pin] = 0;
        return this.notifyIfChanged();
      case Reason.I2CWrite: {
        this.now = at;
        const [addr, len, stop] = [ctl[CTL.ARG1], ctl[CTL.ARG2], ctl[CTL.ARG3]];
        ctl[CTL.RESULT] = this.i2cWrite(addr, bytes.subarray(DATA, DATA + len), !!stop);
        return false;
      }
      case Reason.I2CRead: {
        this.now = at;
        const [addr, len, stop] = [ctl[CTL.ARG1], ctl[CTL.ARG2], ctl[CTL.ARG3]];
        ctl[CTL.RESULT] = this.i2cRead(addr, bytes.subarray(DATA, DATA + len), !!stop);
        return false;
      }
      case Reason.I2SWrite:
      case Reason.I2SRead: {
        this.now = at;
        const [rate, channels, bck, ws, sd, frames] = new Int32Array(this.sab, DATA, 8);
        const block = { port: ctl[CTL.ARG0], rate, channels, bck, ws, sd, frames, t: at };
        const dest = new Int32Array(this.sab, DATA + I2S_SAMPLES, frames * channels);
        if (ctl[CTL.REASON] === Reason.I2SWrite) this.i2s?.write(block, new Int16Array(this.sab, DATA + I2S_SAMPLES, frames * channels).slice());
        else dest.set(this.i2s?.read(block)?.subarray(0, dest.length) ?? new Int32Array(dest.length));
        return false;
      }
      case Reason.Camera: {
        this.now = at;
        const [op, sda, scl, off] = [ctl[CTL.ARG0], ctl[CTL.ARG1], ctl[CTL.ARG2], ctl[CTL.ARG3]];
        if (op === 0) ctl[CTL.RESULT] = this.camera?.probe(sda, scl) ?? -1;
        else if (op === 1) {
          const [w, h, format, quality, flags, brightness] = new Int32Array(this.sab, DATA, 6);
          const settings = { vflip: !!(flags & 1), hmirror: !!(flags & 2), colorbar: !!(flags & 4), brightness };
          this.frame = this.camera?.capture(sda, scl, w, h, format, quality, at, settings) ?? new Uint8Array(0);
          ctl[CTL.RESULT] = this.frame.length;
        } else {
          const chunk = this.frame.subarray(off, off + DATA_BYTES);
          bytes.set(chunk, DATA);
          ctl[CTL.RESULT] = chunk.length;
        }
        return false;
      }
      case Reason.Ble: {
        this.now = at;
        const data = (this.ble?.scan() ?? new Uint8Array([0])).subarray(0, DATA_BYTES);
        bytes.set(data, DATA);
        ctl[CTL.RESULT] = data.length;
        return false;
      }
      case Reason.Display: {
        this.now = at;
        const [op, link, total, off] = [ctl[CTL.ARG0], ctl[CTL.ARG1], ctl[CTL.ARG2], ctl[CTL.ARG3]];
        if (op === 0) {
          const size = this.display?.size(link);
          ctl[CTL.RESULT] = size ? (size[0] << 16) | size[1] : -1;
        } else if (op === 1) {
          if (off === 0) this.drawBuf = new Uint8Array(total);
          const n = Math.min(DATA_BYTES, total - off);
          this.drawBuf.set(bytes.subarray(DATA, DATA + n), off);
          if (off + n >= total && this.display) this.display.draw(link, JSON.parse(new TextDecoder().decode(this.drawBuf)));
          ctl[CTL.RESULT] = 0;
        } else {
          const json = new TextEncoder().encode(JSON.stringify(this.display?.events(link) ?? []));
          const n = Math.min(DATA_BYTES, json.length);
          bytes.set(json.subarray(0, n), DATA);
          ctl[CTL.RESULT] = n;
        }
        return false;
      }
      case Reason.Spi: {
        this.now = at;
        const buf = bytes.subarray(DATA, DATA + ctl[CTL.ARG2]);
        for (let i = 0; i < buf.length; i++) buf[i] = this.spi ? this.spi(buf[i]) : 0xff;
        return false;
      }
      case Reason.Neopixel:
        this.now = at;
        this.startNeopixel(ctl[CTL.ARG0], bytes.slice(DATA, DATA + ctl[CTL.ARG2]), ctl[CTL.ARG3]);
        return false;
      case Reason.Rmt: {
        this.now = at;
        const items = new Uint32Array(bytes.slice(DATA, DATA + ctl[CTL.ARG2] * 4).buffer);
        this.startRmt(ctl[CTL.ARG0], items, this.f64[F64.RMT_TICK_NS]);
        return false;
      }
      case Reason.Dac:
        this.now = at;
        this.dacVolts.set(ctl[CTL.ARG0], ctl[CTL.ARG1] / 1000);
        bytes[OUT_MODE + ctl[CTL.ARG0]] = PinMode.Analog;
        this.fire();
        return true;
      case Reason.Log:
        this.onLog?.(this.decoder.decode(bytes.slice(LOG_BUF, LOG_BUF + ctl[CTL.ARG0])));
        return false;
      case Reason.NetStart:
        this.startNet();
        return false;
      case Reason.Exit:
        this.exited = true;
        return false;
      default:
        return false;
    }
  }

  /** Fires pin listeners if any pin's level differs from what they last saw. */
  private notifyIfChanged(): boolean {
    let changed = false;
    for (let pin = 0; pin < PINS; pin++) {
      const mode = this.modeAt(pin);
      if (mode !== this.levels[pin]) {
        this.levels[pin] = mode;
        changed = true;
      }
    }
    if (changed) this.fire();
    return changed;
  }

  private fire() {
    this.pinsChanged = true;
    for (const l of this.listeners) l();
  }

  private drainTx() {
    const { ctl, bytes } = this;
    for (let port = 0; port < SERIAL_PORTS; port++) {
      const n = ctl[CTL.TX_COUNT + port];
      if (!n) continue;
      const base = TX_BUF + port * SERIAL_BYTES;
      const sink = this.serials[port].onByte;
      if (sink) for (let i = 0; i < n; i++) sink(bytes[base + i]);
      ctl[CTL.TX_COUNT + port] = 0;
    }
  }

  /** Moves Serial Monitor input into the shared receive buffers (only while the simulator has the turn). */
  private flushRx() {
    const { ctl, bytes } = this;
    for (let port = 0; port < SERIAL_PORTS; port++) {
      const pending = this.rxPending[port];
      if (!pending.length) continue;
      const base = RX_BUF + port * SERIAL_BYTES;
      // Compact what the sketch has already read.
      const read = ctl[CTL.RX_READ + port];
      const count = ctl[CTL.RX_COUNT + port];
      bytes.copyWithin(base, base + read, base + count);
      let n = count - read;
      while (pending.length && n < SERIAL_BYTES) bytes[base + n++] = pending.shift()!;
      ctl[CTL.RX_READ + port] = 0;
      ctl[CTL.RX_COUNT + port] = n;
    }
  }

  // ── Generated waveforms (PWM, NeoPixel) and timers ───────────────────────

  /** Time of the next timer or generated edge after now. */
  private nextEvent(): number {
    let next = this.timers.length ? this.timers[0].t : Infinity;
    for (let pin = 0; pin < PINS; pin++) {
      const hz = this.pwmHz[pin];
      const duty = this.pwmDuty[pin];
      if (!hz || duty <= 0 || duty >= 1 || this.waves.has(pin)) continue;
      const period = 1 / hz;
      const start = this.pwmStart[pin];
      const k = Math.floor((this.now - start) / period + 1e-7);
      const rise = start + k * period;
      const fall = rise + duty * period;
      const edge = fall > this.now + 1e-12 ? fall : rise + period;
      if (edge < next) next = edge;
    }
    for (const w of this.waves.values()) if (w.index < w.times.length && w.times[w.index] < next) next = w.times[w.index];
    return Math.max(next, this.now + 1e-12);
  }

  /** Runs timers and edges due by now; true if a pin changed. */
  private fireDue(): boolean {
    while (this.timers.length && this.timers[0].t <= this.now) this.timers.shift()!.fn();
    for (const [pin, w] of this.waves) {
      while (w.index < w.times.length && w.times[w.index] <= this.now) w.index++;
      if (w.index >= w.times.length) this.waves.delete(pin);
    }
    return this.notifyIfChanged();
  }

  /** Effective mode of a pin at the current time. */
  private modeAt(pin: number): PinMode {
    const base = this.bytes[OUT_MODE + pin] as PinMode;
    const wave = this.waves.get(pin);
    if (wave) return wave.index > 0 && wave.levels[wave.index - 1] ? PinMode.High : PinMode.Low;
    const hz = this.pwmHz[pin];
    if (!hz) return base;
    const duty = this.pwmDuty[pin];
    if (duty <= 0) return PinMode.Low;
    if (duty >= 1) return PinMode.High;
    // Edges land exactly on period boundaries, where float error must not flip the level.
    const cycles = (this.now - this.pwmStart[pin]) * hz;
    const phase = cycles - Math.floor(cycles + 1e-7);
    return phase < duty - 1e-7 ? PinMode.High : PinMode.Low;
  }

  /** Queues level changes on a pin, after whatever stream is still playing there. */
  private queueWave(pin: number, segments: [boolean, number][]) {
    let wave = this.waves.get(pin);
    if (!wave || wave.index >= wave.times.length) {
      wave = { times: [], levels: [], index: 0 };
      this.waves.set(pin, wave);
    }
    let t = Math.max(this.now, this.waveEnds.get(pin) ?? 0);
    for (const [level, seconds] of segments) {
      wave.times.push(t);
      wave.levels.push(level);
      t += seconds;
    }
    this.waveEnds.set(pin, t);
  }

  /** Queues a WS2812 bit stream on a pin. */
  private startNeopixel(pin: number, data: Uint8Array, khz: number) {
    const bit = 1 / (khz * 1000);
    const segs: [boolean, number][] = [];
    for (const byte of data)
      for (let i = 7; i >= 0; i--) {
        const high = (byte >> i) & 1 ? 0.64 : 0.32;
        segs.push([true, high * bit], [false, (1 - high) * bit]);
      }
    this.queueWave(pin, segs);
  }

  /** Queues RMT items ({duration0:15, level0:1, duration1:15, level1:1} in ticks) on a pin. */
  private startRmt(pin: number, items: Uint32Array, tickNs: number) {
    const tick = tickNs * 1e-9;
    const segs: [boolean, number][] = [];
    for (const item of items) {
      const d0 = item & 0x7fff;
      const d1 = (item >>> 16) & 0x7fff;
      if (d0) segs.push([!!((item >>> 15) & 1), d0 * tick]);
      if (d1) segs.push([!!(item >>> 31), d1 * tick]);
      if (!d0 || !d1) break;
    }
    // After the stream the pin idles at its last level until the sketch changes it.
    this.queueWave(pin, segs);
  }

  // ── Buses ────────────────────────────────────────────────────────────────

  private i2cWrite(addr: number, data: Uint8Array, stop: boolean): number {
    const h = this.i2c;
    if (!h) return 2;
    h.start();
    if (!h.connect(addr, true)) {
      h.stop();
      return 2;
    }
    for (const b of data)
      if (!h.write(b)) {
        h.stop();
        return 3;
      }
    if (stop) h.stop();
    return 0;
  }

  private i2cRead(addr: number, out: Uint8Array, stop: boolean): number {
    const h = this.i2c;
    if (!h) return 0;
    h.start();
    if (!h.connect(addr, false)) {
      h.stop();
      return 0;
    }
    for (let i = 0; i < out.length; i++) out[i] = h.read(i < out.length - 1);
    if (stop) h.stop();
    return out.length;
  }

  // ── McuRunner ────────────────────────────────────────────────────────────

  pinMode(pin: McuPin): PinMode {
    return this.modeAt(pin.bit);
  }
  outputVolts(pin: McuPin): number {
    return this.dacVolts.get(pin.bit) ?? 0;
  }
  setInput(pin: McuPin, high: boolean) {
    this.bytes[IN_LEVEL + pin.bit] = high ? 1 : 0;
  }
  setAnalog(channel: number, volts: number) {
    this.analog[channel & (PINS - 1)] = Math.round(volts * 1000);
  }
  onPinChange(listener: () => void) {
    this.listeners.push(listener);
  }
  setI2C(handler: I2CHandler | null) {
    this.i2c = handler;
  }
  setSPI(handler: ((byte: number) => number) | null) {
    this.spi = handler;
  }
  setCamera(handler: CameraHandler | null) {
    this.camera = handler;
  }
  setDisplay(handler: DisplayHandler | null) {
    this.display = handler;
  }
  setBle(handler: BleHandler | null) {
    this.ble = handler;
  }
  setI2S(handler: I2SHandler | null) {
    this.i2s = handler;
  }
  schedule(delay: number, fn: () => void) {
    const t = this.now + Math.max(delay, 1e-9);
    let i = this.timers.length;
    while (i > 0 && this.timers[i - 1].t > t) i--;
    this.timers.splice(i, 0, { t, fn });
  }
}
