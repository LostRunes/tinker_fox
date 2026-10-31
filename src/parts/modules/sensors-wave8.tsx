// Wave 8, following the libraries' own traffic: APDS-9960 (proximity/colour/gesture), R307
// fingerprint (Adafruit_Fingerprint), AGS10 TVOC, TTP229 16-key touch pad, Ai-Thinker VC-02
// voice module, MAX485 RS-485 transceiver with Modbus soil sensors (NPK / 7-in-1) and the
// SX1278 LoRa radio (sandeepmistry LoRa) with module-to-module delivery.
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { Resistor, at } from '../../sim/solver';
import { Board, FONT, headerPins, nodesOf } from './sensors';
import { clamp, crc8, i2cSensor, range } from './sensors-i2c';
import { UartDevice } from './uart';
import { modbusCrc } from './instruments2';
import { LEG } from '../common';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

function simpleDef(o: { type: string; name: string; description: string; pins: string[]; props?: ComponentDef['props']; color: string; category?: string; summary: (p: Record<string, any>) => string; build: (ctx: ElecContext, n: N, p: Record<string, any>) => void }): ComponentDef {
  const width = Math.max(60, o.pins.length * 10 + 20);
  return {
    type: o.type,
    name: o.name,
    category: o.category ?? 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(o.pins, 10, 50),
    props: o.props,
    electrical(ctx, part) {
      o.build(ctx, nodesOf(ctx, o.pins), part.props);
    },
    Render: ({ part }) => (
      <g>
        <Board w={width} h={40} color={o.color} label={o.name.split(' (')[0]} pins={o.pins} y={50} />
        {o.pins.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} 40 V50`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <text x={width / 2} y={26} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {o.summary(part.props)}
        </text>
      </g>
    ),
  };
}

// ── APDS-9960 ───────────────────────────────────────────────────────────────
type Dataset = [number, number, number, number];
const GESTURE_FRAMES: Record<string, [Dataset, Dataset]> = {
  up: [[120, 40, 60, 60], [40, 120, 60, 60]],
  down: [[40, 120, 60, 60], [120, 40, 60, 60]],
  left: [[60, 60, 120, 40], [60, 60, 40, 120]],
  right: [[60, 60, 40, 120], [60, 60, 120, 40]],
};

export class APDS9960 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(256);
  private ptr = 0;
  private first = true;
  private fifo: Dataset[] = [];
  private fifoBytes = 0;
  private enabledAt = -1;
  private lastGesture = -10;
  constructor(n: N, vcc: number, gnd: number, readonly m: { prox: number; rgbc: [number, number, number, number]; gesture: string }) {
    super(n, vcc, gnd, { outputs: ['INT'], openDrain: ['INT'], vmin: 2.4 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.regs[0x92] = 0xab;
  }
  addresses() {
    return [0x39];
  }
  private refresh() {
    const r = this.regs;
    const now = this.host.now();
    const en = r[0x80];
    if ((en & 0x03) === 0x03 && this.enabledAt < 0) this.enabledAt = now;
    if ((en & 0x03) !== 0x03) this.enabledAt = -1;
    const max = Math.min(65535, 1025 * (256 - r[0x81]));
    const [rr, gg, bb, cc] = this.m.rgbc.map((x) => clamp(Math.round((x / 4100) * max), 0, 65535));
    [cc, rr, gg, bb].forEach((v, i) => ((r[0x94 + i * 2] = v & 0xff), (r[0x95 + i * 2] = v >> 8)));
    r[0x9c] = clamp(Math.round(this.m.prox), 0, 255);
    const avalid = this.enabledAt >= 0 && now - this.enabledAt > 0.011 ? 1 : 0;
    r[0x93] = avalid | (en & 0x05 ? 0x02 : 0);
    // Gesture engine: queue one swipe (8 + 8 datasets) when enabled, again once a second.
    const gestureOn = (en & 0x41) === 0x41;
    if (gestureOn && this.m.gesture !== 'none' && this.fifo.length === 0 && now - this.lastGesture > 1) {
      const [a, b] = GESTURE_FRAMES[this.m.gesture];
      this.fifo = [...Array(8).fill(a), ...Array(8).fill(b)];
      this.lastGesture = now;
    }
    r[0xae] = Math.min(32, this.fifo.length);
    r[0xaf] = this.fifo.length ? 0x01 : 0x00;
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
    else {
      this.refresh();
      this.fifoBytes = 0;
    }
  }
  i2cStop() {
    if (this.fifoBytes % 4 && this.fifo.length) this.fifo.shift();
    this.fifoBytes = 0;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
      return true;
    }
    this.regs[this.ptr] = b;
    this.ptr = (this.ptr + 1) & 0xff;
    return true;
  }
  i2cRead() {
    const r = this.ptr;
    if (r >= 0xfc) {
      const d = this.fifo[0] ?? [0, 0, 0, 0];
      const v = d[this.fifoBytes % 4];
      if (++this.fifoBytes % 4 === 0) this.fifo.shift();
      return v;
    }
    this.ptr = (this.ptr + 1) & 0xff;
    return this.regs[r];
  }
}

// ── R307 / AS608 fingerprint sensor ─────────────────────────────────────────
class Fingerprint extends UartDevice {
  private buf: number[] = [];
  private image = false;
  constructor(n: N, vcc: number, gnd: number, readonly finger: number, readonly count: number) {
    super(n, vcc, gnd, 'RX', 'TX', 57600);
  }
  private reply(data: number[]) {
    const len = data.length + 2;
    const body = [0x07, len >> 8, len & 0xff, ...data];
    const sum = body.reduce((a, b) => a + b, 0) & 0xffff;
    this.after(0.01, () => this.send([0xef, 0x01, 0xff, 0xff, 0xff, 0xff, ...body, sum >> 8, sum & 0xff]));
  }
  protected onByte(b: number) {
    this.buf.push(b);
    const f = this.buf;
    if (f[0] !== 0xef) {
      this.buf = [];
      return;
    }
    if (f.length < 9) return;
    const len = (f[7] << 8) | f[8];
    if (f.length < 9 + len) return;
    const payload = f.slice(9, 9 + len - 2);
    this.buf = [];
    const cmd = payload[0];
    const present = this.finger >= 0;
    switch (cmd) {
      case 0x13:
        return this.reply([0x00]);
      case 0x0f:
        return this.reply([0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0xe8, 0x00, 0x03, 0xff, 0xff, 0xff, 0xff, 0x00, 0x02, 0x00, 0x06]);
      case 0x01:
        this.image = present;
        return this.reply([present ? 0x00 : 0x02]);
      case 0x02:
        return this.reply([this.image ? 0x00 : 0x07]);
      case 0x1b:
      case 0x04:
        return this.reply(this.image && this.finger > 0 ? [0x00, this.finger >> 8, this.finger & 0xff, 0x00, 0x64] : [0x09, 0, 0, 0, 0]);
      case 0x1d:
        return this.reply([0x00, this.count >> 8, this.count & 0xff]);
      default:
        return this.reply([0x00]);
    }
  }
}

// ── AGS10 TVOC ──────────────────────────────────────────────────────────────
class AGS10 extends PinDevice implements I2CTarget {
  private ptr = 0;
  private out: number[] = [];
  private pos = 0;
  constructor(n: N, vcc: number, gnd: number, readonly ppb: number, readonly preheat: number) {
    super(n, vcc, gnd, { vmin: 3 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [0x1a];
  }
  i2cStart(_a: number, write: boolean) {
    if (!write) {
      this.pos = 0;
      const busy = this.host.now() < this.preheat ? 1 : 0;
      const v = clamp(Math.round(this.ppb), 0, 0xffffff);
      const data = this.ptr === 0x11 ? [0, 0, 0, 0x0b] : this.ptr === 0x20 ? [0, 0, 0x27, 0x10] : [busy, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
      this.out = [...data, crc8(data)];
    }
  }
  i2cWrite(b: number) {
    this.ptr = b;
    return true;
  }
  i2cRead() {
    return this.out[this.pos++] ?? 0xff;
  }
}

// ── TTP229 16-key touch pad (2-wire) ────────────────────────────────────────
class TTP229 extends PinDevice {
  private index = 0;
  private lastFall = -1;
  constructor(n: N, vcc: number, gnd: number, readonly keys: number) {
    super(n, vcc, gnd, { inputs: ['SCL'], outputs: ['SDO'], vmin: 2.4, rout: 200 });
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.drive('SDO', true);
    this.flush();
    if (this.keys) this.dataValid();
  }
  /** The DV pulse: SDO dips low ~93 µs every 10 ms while a key is touched. */
  private dataValid() {
    if (!this.powered) return;
    if (this.index === 0) {
      this.drive('SDO', false);
      this.flush();
      this.after(93e-6, () => {
        if (this.index === 0) {
          this.drive('SDO', true);
          this.flush();
        }
      });
    }
    this.after(0.01, () => this.dataValid());
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'SCL' || level) return;
    const now = this.host.now();
    if (this.lastFall < 0 || now - this.lastFall > 0.002) this.index = 0;
    this.lastFall = now;
    // Key bits come out active-low, key 1 first, one per falling clock.
    const bit = this.index < 16 ? ((this.keys >> this.index) & 1) === 1 : false;
    this.index++;
    this.drive('SDO', !bit);
    this.flush();
    if (this.index >= 16)
      this.after(0.002, () => {
        this.index = 0;
        this.drive('SDO', true);
        this.flush();
      });
  }
}

// ── Ai-Thinker VC-02 voice module ───────────────────────────────────────────
const VC02_COMMANDS: [string, string, number][] = [
  ['wake', 'Wake word ("hello pudding")', 0x00],
  ['exit', 'Exit', 0x01],
  ['light-on', 'Turn on the light', 0x27],
  ['light-off', 'Turn off the light', 0x28],
  ['ac-on', 'Turn on the air conditioner', 0x02],
  ['ac-off', 'Turn off the air conditioner', 0x03],
];
class VC02 extends UartDevice {
  constructor(n: N, vcc: number, gnd: number, readonly st: { heard: number }, readonly spoken: number, readonly id: number) {
    super(n, vcc, gnd, 'RX', 'TX', 115200);
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (!on || this.spoken <= this.st.heard) return;
    const times = this.spoken - this.st.heard;
    this.st.heard = this.spoken;
    for (let i = 0; i < times; i++) this.after(0.1 + i * 0.3, () => this.send([0x5a, this.id, 0x00, 0x00, (0x5a + this.id) & 0xff]));
  }
}

// ── MAX485 transceiver ──────────────────────────────────────────────────────
export class MAX485 extends PinDevice {
  constructor(n: N, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['DI', 'DE', 'RE'], outputs: ['A', 'B', 'RO'], vmin: 4, rout: 20, pullUps: { A: 20_000 } });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    if (!this.powered) return changed;
    const de = this.level('DE');
    this.drive('A', de ? this.level('DI') : 'z');
    this.drive('B', de ? !this.level('DI') : 'z');
    // The receiver outputs A > B (fail-safe biased high when the bus idles) while RE is low.
    const diff = at(v, this.nodes.A) - at(v, this.nodes.B);
    this.drive('RO', this.level('RE') ? 'z' : diff > 0.2);
    return this.signature() !== this.lastSig ? ((this.lastSig = this.signature()), true) : changed;
  }
  private lastSig = '';
}

// ── RS-485 Modbus soil sensors ──────────────────────────────────────────────
/** Modbus RTU slave on the RS-485 pair, seen single-ended on A (B is held low by the transceiver's bias). */
class SoilProbe extends UartDevice {
  private buf: number[] = [];
  constructor(n: N, vcc: number, gnd: number, readonly regs: Map<number, number>, readonly latency: number) {
    super(n, vcc, gnd, 'A', 'A', 9600, { vmin: 4.5 });
  }
  protected onPower(on: boolean) {
    // Released bus: don't hold A; transmit only when replying.
    if (on) {
      this.drive('A', 'z');
      this.flush();
    }
  }
  protected send(data: string | number[]) {
    super.send(data);
    const bytes = typeof data === 'string' ? data.length : data.length;
    this.after(bytes * 10 * this.bit + this.bit, () => {
      this.drive('A', 'z');
      this.flush();
    });
  }
  protected onByte(b: number) {
    this.buf.push(b);
    if (this.buf.length > 8) this.buf.shift();
    if (this.buf.length < 8) return;
    const f = this.buf;
    const [lo, hi] = modbusCrc(f.slice(0, 6));
    if (f[0] !== 0x01 || (f[1] !== 0x03 && f[1] !== 0x04) || f[6] !== lo || f[7] !== hi) return;
    this.buf = [];
    const start = (f[2] << 8) | f[3];
    const count = Math.min(32, (f[4] << 8) | f[5]);
    const data: number[] = [];
    for (let i = 0; i < count; i++) {
      const v = (this.regs.get(start + i) ?? 0) & 0xffff;
      data.push(v >> 8, v & 0xff);
    }
    const resp = [0x01, f[1], data.length, ...data];
    this.after(this.latency, () => this.send([...resp, ...modbusCrc(resp)]));
  }
}

// ── LoRa air: SX127x and SX126x radios hear each other when their settings match ──
/** Radio settings that must match for a packet to be received. */
export interface LoraParams {
  hz: number;
  sf: number;
  bwKHz: number;
  /** One-byte sync word (the SX126x two-byte form folded back: 0x1424 → 0x12). */
  sync: number;
}
interface LoraRadio {
  receive(from: LoraParams, payload: number[]): void;
}
const LORA_AIR = new Set<LoraRadio>();
const sameAir = (a: LoraParams, b: LoraParams) => Math.abs(a.hz - b.hz) < 5000 && a.sf === b.sf && Math.abs(a.bwKHz - b.bwKHz) < 0.5 && a.sync === b.sync;

// ── SX1278 LoRa (Ra-02) ─────────────────────────────────────────────────────
const SX127X_BW = [7.8, 10.4, 15.6, 20.8, 31.25, 41.7, 62.5, 125, 250, 500];

export class SX1278 extends PinDevice implements SPITarget, LoraRadio {
  readonly regs = new Uint8Array(128);
  private readonly fifo = new Uint8Array(256);
  private addr = -1;
  private write = false;
  constructor(n: N, vcc: number, gnd: number, readonly rssi: number) {
    super(n, vcc, gnd, { inputs: ['NSS', 'RST'], outputs: ['DIO0'], vmin: 2.4 });
    this.spi = this;
    this.bus = { spi: { mosi: n.MOSI, sck: n.SCK, miso: n.MISO } };
    this.reset();
  }
  private reset() {
    this.regs.fill(0);
    this.regs.set([0x00, 0x09, 0x1a, 0x0b, 0x00, 0x52, 0x6c, 0x80, 0x00, 0x4f, 0x09, 0x2b, 0x20], 0x00);
    this.regs[0x1d] = 0x72;
    this.regs[0x1e] = 0x70;
    this.regs[0x39] = 0x12;
    this.regs[0x42] = 0x12;
  }
  protected onPower(on: boolean) {
    if (on) LORA_AIR.add(this);
    else LORA_AIR.delete(this);
  }
  detach() {
    LORA_AIR.delete(this);
    super.detach();
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'RST' && !level) this.reset();
    if (pin === 'NSS' && !level) this.addr = -1;
  }
  spiSelected() {
    return this.powered && !this.level('NSS');
  }
  private dio0() {
    const map = this.regs[0x40] >> 6;
    const irq = this.regs[0x12];
    const high = (map === 0 && irq & 0x40) || (map === 1 && irq & 0x08);
    this.drive('DIO0', !!high);
    this.flush();
  }
  private params(): LoraParams {
    const r = this.regs;
    return { hz: ((r[0x06] << 16) | (r[0x07] << 8) | r[0x08]) * (32e6 / 2 ** 19), sf: r[0x1e] >> 4, bwKHz: SX127X_BW[r[0x1d] >> 4] ?? 125, sync: r[0x39] };
  }
  /** A packet on the air: accepted when listening with the same frequency, SF, bandwidth and sync word. */
  receive(from: LoraParams, payload: number[]) {
    const r = this.regs;
    const mode = r[0x01] & 0x07;
    if (mode !== 5 && mode !== 6) return;
    const own = this.params();
    if (!sameAir(own, from)) return;
    const base = r[0x0f];
    payload.forEach((b, i) => (this.fifo[(base + i) & 0xff] = b));
    r[0x10] = base;
    r[0x13] = payload.length;
    r[0x12] |= 0x50; // RxDone + ValidHeader
    const hf = own.hz >= 525e6;
    r[0x1a] = clamp(Math.round(this.rssi + (hf ? 157 : 164)), 0, 255);
    r[0x19] = 40; // +10 dB SNR
    if (mode === 6) r[0x01] = (r[0x01] & ~0x07) | 1;
    this.dio0();
  }
  private transmit() {
    const r = this.regs;
    const len = r[0x22];
    const payload = Array.from({ length: len }, (_, i) => this.fifo[(r[0x0e] + i) & 0xff]);
    const p = this.params();
    for (const other of LORA_AIR) if (other !== this) other.receive(p, payload);
    // TxDone immediately; the chip drops back to standby by itself.
    r[0x12] |= 0x08;
    r[0x01] = (r[0x01] & ~0x07) | 1;
    this.dio0();
  }
  spiTransfer(b: number) {
    if (this.addr < 0) {
      this.write = (b & 0x80) !== 0;
      this.addr = b & 0x7f;
      return 0;
    }
    const a = this.addr;
    const r = this.regs;
    if (a === 0x00) {
      const p = r[0x0d];
      r[0x0d] = (p + 1) & 0xff;
      if (this.write) {
        this.fifo[p] = b;
        return 0;
      }
      return this.fifo[p];
    }
    if (!this.write) return r[a];
    if (a === 0x12) {
      r[0x12] &= ~b; // write 1 to clear
      this.dio0();
      return 0;
    }
    if (a === 0x42) return 0;
    r[a] = b;
    if (a === 0x01 && (b & 0x07) === 3) this.transmit();
    return 0;
  }
}

// ── SX1262 LoRa (command interface, as RadioLib's SX1262 drives it) ────────
const SX126X_BW: Record<number, number> = { 0x00: 7.8, 0x08: 10.4, 0x01: 15.6, 0x09: 20.8, 0x02: 31.25, 0x0a: 41.7, 0x03: 62.5, 0x04: 125, 0x05: 250, 0x06: 500 };
/** Bytes before the status slot for each read command (opcode included); data follows the status byte. */
const SX126X_READS: Record<number, number> = { 0x1d: 3, 0x1e: 2, 0x12: 1, 0x13: 1, 0x14: 1, 0x15: 1, 0x17: 1, 0x11: 1, 0x10: 1, 0xc0: 1 };
const MODE = { sleep: 0, stbyRc: 2, stbyXosc: 3, fs: 4, rx: 5, tx: 6 };

export class SX1262 extends PinDevice implements SPITarget, LoraRadio {
  /** Register space (0x0000–0x0FFF); only the version string and sync word mean anything here. */
  readonly regs = new Uint8Array(0x1000);
  private readonly buffer = new Uint8Array(256);
  private cmd: number[] = [];
  private mode = MODE.stbyRc;
  private irq = 0;
  private dio1Mask = 0;
  private freqWord = 0;
  private sf = 7;
  private bw = 0x04;
  private payloadLen = 0xff;
  private txBase = 0;
  private rxBase = 0;
  private rxLen = 0;
  private rxStart = 0;
  private rxContinuous = false;
  private packetType = 1;
  constructor(n: N, vcc: number, gnd: number, readonly rssi: number) {
    super(n, vcc, gnd, { inputs: ['NSS', 'RST'], outputs: ['DIO1', 'BUSY'], vmin: 1.8 });
    this.spi = this;
    this.bus = { spi: { mosi: n.MOSI, sck: n.SCK, miso: n.MISO } };
    this.reset();
  }
  private reset() {
    this.regs.fill(0);
    const ver = 'SX1261 V2D 2D02';
    for (let i = 0; i < ver.length; i++) this.regs[0x0320 + i] = ver.charCodeAt(i);
    this.regs[0x0740] = 0x14;
    this.regs[0x0741] = 0x24;
    this.mode = MODE.stbyRc;
    this.irq = 0;
    this.dio1Mask = 0;
  }
  protected onPower(on: boolean) {
    if (on) {
      LORA_AIR.add(this);
      this.drive('BUSY', false);
      this.dio1();
    } else LORA_AIR.delete(this);
  }
  detach() {
    LORA_AIR.delete(this);
    super.detach();
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'RST' && !level) this.reset();
    if (pin === 'NSS') {
      if (!level) {
        this.cmd = [];
        if (this.mode === MODE.sleep) this.mode = MODE.stbyRc; // NSS low wakes it
      } else if (this.cmd.length) this.execute(this.cmd);
    }
  }
  spiSelected() {
    return this.powered && !this.level('NSS');
  }
  private status() {
    return (this.mode << 4) | (1 << 1);
  }
  private dio1() {
    this.drive('DIO1', (this.irq & this.dio1Mask) !== 0);
    this.flush();
  }
  private params(): LoraParams {
    return { hz: (this.freqWord * 32e6) / 2 ** 25, sf: this.sf, bwKHz: SX126X_BW[this.bw] ?? 125, sync: (this.regs[0x0740] & 0xf0) | (this.regs[0x0741] >> 4) };
  }
  /** Data returned by a read command: `i` counts bytes after the status slot. */
  private readData(c: number[], i: number) {
    const rssi = clamp(Math.round(-this.rssi * 2), 0, 255);
    switch (c[0]) {
      case 0x1d:
        return this.regs[(((c[1] << 8) | c[2]) + i) & 0xfff];
      case 0x1e:
        return this.buffer[(c[1] + i) & 0xff];
      case 0x12:
        return i === 0 ? this.irq >> 8 : this.irq & 0xff;
      case 0x13:
        return i === 0 ? this.rxLen : this.rxStart;
      case 0x14:
        // RssiPkt (−dBm × 2), SnrPkt (dB × 4), SignalRssiPkt.
        return [rssi, 40, rssi][i] ?? 0;
      case 0x15:
        return rssi;
      case 0x11:
        return this.packetType;
      default:
        return 0;
    }
  }
  spiTransfer(b: number) {
    const c = this.cmd;
    c.push(b);
    const head = SX126X_READS[c[0]];
    const index = c.length - 1;
    // Reads answer with data after their status slot; every other byte returns the status.
    if (head !== undefined && index > head) return this.readData(c, index - head - 1);
    return this.status();
  }
  private execute(c: number[]) {
    const u16 = (i: number) => (c[i] << 8) | c[i + 1];
    switch (c[0]) {
      case 0x80: // SetStandby
        this.mode = c[1] ? MODE.stbyXosc : MODE.stbyRc;
        break;
      case 0x84: // SetSleep
        this.mode = MODE.sleep;
        break;
      case 0xc1: // SetFs
        this.mode = MODE.fs;
        break;
      case 0x0d: {
        // WriteRegister
        const a = u16(1);
        for (let i = 3; i < c.length; i++) this.regs[(a + i - 3) & 0xfff] = c[i];
        break;
      }
      case 0x0e: // WriteBuffer
        for (let i = 2; i < c.length; i++) this.buffer[(c[1] + i - 2) & 0xff] = c[i];
        break;
      case 0x08: // SetDioIrqParams: IRQ mask, DIO1 mask, DIO2, DIO3
        this.dio1Mask = u16(1) & u16(3);
        this.dio1();
        break;
      case 0x02: // ClearIrqStatus
        this.irq &= ~u16(1);
        this.dio1();
        break;
      case 0x86: // SetRfFrequency
        this.freqWord = ((c[1] << 24) | (c[2] << 16) | (c[3] << 8) | c[4]) >>> 0;
        break;
      case 0x8a: // SetPacketType
        this.packetType = c[1];
        break;
      case 0x8b: // SetModulationParams (LoRa): SF, BW, CR, LDRO
        this.sf = c[1];
        this.bw = c[2];
        break;
      case 0x8c: // SetPacketParams (LoRa): preamble ×2, header type, payload length, CRC, invert IQ
        this.payloadLen = c[4];
        break;
      case 0x8f: // SetBufferBaseAddress
        this.txBase = c[1];
        this.rxBase = c[2];
        break;
      case 0x83: // SetTx
        this.transmit();
        break;
      case 0x82: // SetRx: a timeout of 0xFFFFFF keeps listening after a packet.
        this.rxContinuous = ((c[1] << 16) | (c[2] << 8) | c[3]) === 0xffffff;
        this.mode = MODE.rx;
        break;
    }
  }
  private transmit() {
    const payload = Array.from({ length: this.payloadLen }, (_, i) => this.buffer[(this.txBase + i) & 0xff]);
    const p = this.params();
    for (const other of LORA_AIR) if (other !== this) other.receive(p, payload);
    // TxDone immediately; the chip falls back to standby.
    this.irq |= 0x0001;
    this.mode = MODE.stbyRc;
    this.dio1();
  }
  receive(from: LoraParams, payload: number[]) {
    if (this.mode !== MODE.rx || !sameAir(this.params(), from)) return;
    payload.forEach((b, i) => (this.buffer[(this.rxBase + i) & 0xff] = b));
    this.rxLen = payload.length;
    this.rxStart = this.rxBase;
    this.irq |= 0x0002 | 0x0004 | 0x0010; // RxDone, PreambleDetected, HeaderValid
    if (!this.rxContinuous) this.mode = MODE.stbyRc;
    this.dio1();
  }
}

// ── Part definitions ────────────────────────────────────────────────────────
export const SENSORS_WAVE8: ComponentDef[] = [
  i2cSensor({
    type: 'apds9960',
    name: 'APDS-9960 gesture / colour / proximity (GY-9960)',
    description: 'Swipe gestures, RGBC colour and proximity on I²C (0x39). Works with Adafruit_APDS9960 (readProximity, getColorData, readGesture). Pick a gesture to perform it once a second.',
    props: {
      proximity: range('Proximity', 40, 0, 255, 1, ''),
      red: range('Red', 1200, 0, 4100, 1, ''),
      green: range('Green', 800, 0, 4100, 1, ''),
      blue: range('Blue', 500, 0, 4100, 1, ''),
      gesture: { type: 'select', label: 'Gesture', default: 'none', options: [option('none', 'None'), option('up', 'Swipe up'), option('down', 'Swipe down'), option('left', 'Swipe left'), option('right', 'Swipe right')] },
    },
    addresses: [[0x39, '0x39']],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT'],
    color: '#5e35b1',
    make: (n, _a, p) => new APDS9960(n, n.VCC, n.GND, { prox: p.proximity, rgbc: [p.red, p.green, p.blue, p.red + p.green + p.blue], gesture: p.gesture }),
    summary: (p) => (p.gesture === 'none' ? `prox ${p.proximity}` : `swipe ${p.gesture}`),
  }),
  simpleDef({
    type: 'r307-fingerprint',
    name: 'Optical fingerprint sensor (R307 / AS608)',
    description: 'UART fingerprint module (57600 baud) with its own template database. Works with Adafruit_Fingerprint (verifyPassword, getImage, image2Tz, fingerFastSearch). Choose which enrolled finger is on the glass.',
    pins: ['VCC', 'GND', 'TX', 'RX'],
    props: {
      finger: { type: 'select', label: 'On the sensor', default: 'none', options: [option('none', 'No finger'), option('0', 'Unknown finger'), ...[1, 2, 3, 4, 5].map((i) => option(String(i), `Enrolled finger #${i}`))] },
      templates: range('Templates stored', 5, 0, 1000, 1, ''),
    },
    color: '#263238',
    summary: (p) => (p.finger === 'none' ? 'no finger' : p.finger === '0' ? 'unknown' : `finger #${p.finger}`),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 100));
      ctx.add(new Fingerprint(n, n.VCC, n.GND, p.finger === 'none' ? -1 : Number(p.finger), Math.round(p.templates)));
    },
  }),
  i2cSensor({
    type: 'ags10',
    name: 'AGS10 TVOC sensor',
    description: 'MEMS TVOC sensor on I²C (0x1A, ≤ 15 kHz): status + 24-bit ppb + CRC-8. Works with MKE_S17_AGS10 (readTVOC). Set a preheat time to see the busy status the real part shows for ~2 minutes.',
    props: { tvoc: range('TVOC', 180, 0, 99999, 1, 'ppb'), preheat: range('Preheat (busy) time', 0, 0, 120, 1, 's') },
    addresses: [[0x1a, '0x1A']],
    color: '#2e7d32',
    make: (n, _a, p) => new AGS10(n, n.VCC, n.GND, p.tvoc, p.preheat),
    summary: (p) => `${p.tvoc} ppb`,
  }),
  simpleDef({
    type: 'ttp229',
    name: 'TTP229 16-key capacitive keypad (2-wire)',
    description: 'Touch keypad read with two pins: clock SCL and read 16 bits from SDO, key 1 first, active LOW (16-key mode, TP2 jumpered). SDO also gives a short low "data valid" pulse while a key is touched.',
    pins: ['VCC', 'GND', 'SCL', 'SDO'],
    props: { keys: { type: 'number', label: 'Touched keys (bit 0 = key 1)', default: 0, min: 0, max: 65535 } },
    category: 'Input',
    color: '#c62828',
    summary: (p) => {
      const k = Number(p.keys) | 0;
      const list = Array.from({ length: 16 }, (_, i) => ((k >> i) & 1 ? i + 1 : 0)).filter(Boolean);
      return list.length ? `keys ${list.join(',')}` : 'no touch';
    },
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      ctx.add(new TTP229(n, n.VCC, n.GND, Number(p.keys) | 0));
    },
  }),
  simpleDef({
    type: 'vc-02',
    name: 'Ai-Thinker VC-02 offline voice module',
    description: 'Offline speech recognition: each recognised phrase is sent as 5A <id> 00 00 <sum> at 115200 baud (factory firmware ids). Choose the phrase and raise "Times spoken" to say it.',
    pins: ['VCC', 'GND', 'TX', 'RX'],
    props: {
      phrase: { type: 'select', label: 'Phrase', default: 'light-on', options: VC02_COMMANDS.map(([v, l]) => option(v, l)) },
      spoken: range('Times spoken', 0, 0, 100, 1, ''),
    },
    color: '#1565c0',
    summary: (p) => String(p.phrase),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 200));
      const st = ctx.state('vc02', () => ({ heard: 0 }));
      const id = VC02_COMMANDS.find(([v]) => v === p.phrase)?.[2] ?? 0x27;
      ctx.add(new VC02(n, n.VCC, n.GND, st, Math.round(p.spoken), id));
    },
  }),
  simpleDef({
    type: 'max485',
    name: 'MAX485 TTL ↔ RS-485 module',
    description: 'Half-duplex RS-485 transceiver: DE high drives the A/B pair from DI; with RE low, RO outputs the bus (A > B). Tie DE and RE together to switch direction (Modbus, ModbusMaster pre/postTransmission). The bus is biased idle-high.',
    pins: ['RO', 'RE', 'DE', 'DI', 'VCC', 'B', 'A', 'GND'],
    category: 'Communication',
    color: '#1d5aa8',
    summary: () => 'RS-485',
    build: (ctx, n) => {
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      ctx.add(new Resistor(n.B, n.GND, 20_000));
      ctx.add(new MAX485(n, n.VCC, n.GND));
    },
  }),
  ...(
    [
      ['soil-npk', 'Soil NPK sensor (RS-485 Modbus)', 'npk'],
      ['soil-7in1', '7-in-1 soil sensor (RS-485 Modbus)', '7in1'],
    ] as const
  ).map(([type, name, kind]) =>
    simpleDef({
      type,
      name,
      description:
        kind === 'npk'
          ? 'Nitrogen/phosphorus/potassium probe: Modbus RTU slave 1 at 9600 baud, registers 0x1E/0x1F/0x20 (mg/kg). Connect A/B to a MAX485 module.'
          : 'Moisture, temperature, EC, pH and N/P/K probe: Modbus RTU slave 1 at 9600 baud. Register layout selectable (JXCT: 0x06 pH×100, 0x12 moisture×10, 0x13 temp×10, 0x15 EC, 0x1E–0x20 NPK; or 0–6 = moisture, temp, EC, pH×10, N, P, K).',
      pins: ['VCC', 'GND', 'A', 'B'],
      props: {
        n: range('Nitrogen', 42, 0, 1999, 1, 'mg/kg'),
        p: range('Phosphorus', 28, 0, 1999, 1, 'mg/kg'),
        k: range('Potassium', 48, 0, 1999, 1, 'mg/kg'),
        ...(kind === '7in1'
          ? {
              moisture: range('Moisture', 35.5, 0, 100, 0.1, '%'),
              temperature: range('Temperature', 24.3, -40, 80, 0.1, '°C'),
              ec: range('Conductivity', 650, 0, 20000, 1, 'µS/cm'),
              ph: range('pH', 6.8, 3, 9, 0.1, ''),
              layout: { type: 'select', label: 'Register map', default: 'jxct', options: [option('jxct', 'JXCT (0x06 / 0x12 / 0x1E…)'), option('cwt', 'Registers 0–6')] },
            }
          : {}),
        latency: { type: 'select', label: 'Reply latency', default: '0.001', options: [option('0.001', 'Fast (1 ms)'), option('0.02', 'Realistic (20 ms)')] },
      },
      color: '#455a64',
      summary: (p) => `N${p.n} P${p.p} K${p.k}`,
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 500));
        const regs = new Map<number, number>([
          [0x1e, p.n],
          [0x1f, p.p],
          [0x20, p.k],
        ]);
        if (kind === '7in1') {
          const t = Math.round(p.temperature * 10) & 0xffff;
          if (p.layout === 'cwt') [Math.round(p.moisture * 10), t, Math.round(p.ec), Math.round(p.ph * 10), p.n, p.p, p.k].forEach((v, i) => regs.set(i, v));
          else {
            regs.set(0x06, Math.round(p.ph * 100));
            regs.set(0x12, Math.round(p.moisture * 10));
            regs.set(0x13, t);
            regs.set(0x15, Math.round(p.ec));
          }
        }
        ctx.add(new SoilProbe(n, n.VCC, n.GND, regs, Number(p.latency)));
      },
    }),
  ),
  simpleDef({
    type: 'lora-sx1278',
    name: 'LoRa SX1278 module (Ai-Thinker Ra-02)',
    description: '433 MHz LoRa transceiver on SPI. Works with the LoRa library (begin, beginPacket/print/endPacket, parsePacket, packetRssi): every other module on the same frequency, spreading factor, bandwidth and sync word that is listening receives the packet. 3.3 V.',
    pins: ['3V3', 'GND', 'NSS', 'MOSI', 'MISO', 'SCK', 'RST', 'DIO0'],
    props: { rssi: range('Received signal', -60, -137, -20, 1, 'dBm') },
    category: 'Communication',
    color: '#212121',
    summary: () => 'LoRa 433',
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n['3V3'], n.GND, 300));
      ctx.add(new SX1278(n, n['3V3'], n.GND, p.rssi));
    },
  }),
];
