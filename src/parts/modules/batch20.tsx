// Batch 20: P10 single-colour LED panel (32×16, HUB12, 1/4 scan) — driven by DMD / DMD2 over hardware SPI
// (SPIDMD) or bit-banged (SoftDMD) — and the 4-in-1 water-quality probe (pH, temperature, EC, TDS; TTL Modbus).
import type { ComponentDef, PinDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { FONT, nodesOf } from './sensors';
import { UartDevice } from './uart';
import { modbusCrc } from './instruments2';
import { simpleDef } from './batch9';
import { range } from './sensors-i2c';
import { Regs } from './sensors-i2c3';

type N = Record<string, number>;

// ── P10 HUB12 panel ────────────────────────────────────────────────────────
const W = 32;
const H = 16;
const BITS = W * H / 4;
const HUB12_PINS = ['nOE', 'A', 'B', 'CLK', 'SCLK', 'R', 'GND'];
/** Row offsets of the four interleaved bytes in each 32-bit group of the stream, first sent first. */
const ROW_OFFSETS = [12, 8, 4, 0];

class P10 extends PinDevice implements SPITarget {
  /** The last 128 bits shifted in, oldest first. */
  private readonly shift = new Uint8Array(BITS);
  private head = 0;
  private readonly latched = new Uint8Array(BITS);
  private readonly onTime = new Float32Array(W * H);
  private litSince = -1;
  private row = 0;
  private last = 0;
  readonly brightness = new Uint8Array(W * H);
  version = 0;
  constructor(n: N) {
    super(n, n.VCC, n.GND, { inputs: HUB12_PINS.filter((p) => p !== 'GND'), vmin: 3.5 });
    this.spi = this;
    this.bus = { spi: { mosi: n.R, sck: n.CLK } };
  }
  private push(bit: number) {
    this.shift[this.head] = bit;
    this.head = (this.head + 1) % BITS;
  }
  // No chip select: every byte on the bus shifts through the panel.
  spiSelected() {
    return this.powered;
  }
  spiTransfer(byte: number) {
    for (let i = 7; i >= 0; i--) this.push((byte >> i) & 1);
    return 0xff;
  }
  /** Adds the time the selected rows have been lit (nOE high) to their pixels; a 0 bit is a lit LED. */
  private accumulate() {
    if (this.litSince < 0) return;
    const t = this.host.now();
    const dt = t - this.litSince;
    this.litSince = t;
    for (let k = 0; k < BITS; k++) {
      if (this.latched[k]) continue;
      const byte = k >> 3;
      const y = this.row + ROW_OFFSETS[byte & 3];
      const x = (byte >> 2) * 8 + (k & 7);
      this.onTime[y * W + x] += dt;
    }
  }
  private select() {
    this.accumulate();
    this.row = (this.level('A') ? 1 : 0) | (this.level('B') ? 2 : 0);
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'CLK' && high) this.push(this.level('R') ? 1 : 0);
    else if (pin === 'SCLK' && high) {
      this.accumulate();
      for (let k = 0; k < BITS; k++) this.latched[k] = this.shift[(this.head + k) % BITS];
    } else if (pin === 'nOE') {
      this.accumulate();
      this.litSince = high ? this.host.now() : -1;
    } else if (pin === 'A' || pin === 'B') this.select();
  }
  protected onPower(on: boolean) {
    if (!on) {
      this.litSince = -1;
      this.latched.fill(1);
    }
  }
  /** Brightness per LED since the last view: lit time relative to a full quarter share (1/4 scan). */
  snapshot() {
    this.accumulate();
    const t = this.host?.now() ?? 0;
    const span = Math.max(1e-6, t - this.last);
    this.last = t;
    for (let i = 0; i < W * H; i++) this.brightness[i] = Math.min(255, Math.round((this.onTime[i] / (span / 4)) * 255));
    this.onTime.fill(0);
    return { version: ++this.version, levels: this.brightness.slice() };
  }
}

const P10_COLORS: Record<string, [number, number, number]> = { red: [255, 40, 30], green: [40, 255, 60], blue: [60, 120, 255], yellow: [255, 210, 40], white: [255, 255, 255] };
const CELL = 6;
const P10_W = W * CELL + 20;
const P10_H = H * CELL + 40;
function P10Screen({ id, color }: { id: string; color: string }) {
  const v = useViews((s) => s.views.get(id)) as { levels?: Uint8Array } | undefined;
  const [r, g, b] = P10_COLORS[color] ?? P10_COLORS.red;
  return (
    <g>
      {Array.from({ length: W * H }, (_, i) => {
        const k = (v?.levels?.[i] ?? 0) / 255;
        return <circle key={i} cx={10 + (i % W) * CELL + CELL / 2} cy={10 + Math.floor(i / W) * CELL + CELL / 2} r={CELL / 2 - 0.6} fill={k > 0.02 ? `rgb(${Math.round(30 + (r - 30) * k)},${Math.round(30 + (g - 30) * k)},${Math.round(30 + (b - 30) * k)})` : '#2a2a2a'} />;
      })}
    </g>
  );
}
const p10Pins: PinDef[] = [...HUB12_PINS.map((id, i) => ({ id, x: 10 + i * 12, y: P10_H, ground: id === 'GND' || undefined })), { id: 'VCC', x: P10_W - 10, y: P10_H }];
const p10: ComponentDef = {
  type: 'p10-hub12',
  name: 'P10 single-colour LED panel 32×16 (HUB12)',
  category: 'Displays',
  description:
    'The scrolling-signboard module: 512 LEDs in four interleaved quarter-scan groups. R carries the data (a 0 lights the LED) into the shift registers one bit per CLK rising edge, SCLK latches them, A/B select which quarter of the rows lights and nOE HIGH turns them on (PWM it for brightness). Works with DMD / DMD2 — hardware SPI (SPIDMD: R on MOSI, CLK on SCK) or SoftDMD. Power from 5 V.',
  width: P10_W,
  height: P10_H,
  pins: p10Pins,
  props: {
    color: { type: 'select', label: 'LED colour', default: 'red', options: Object.keys(P10_COLORS).map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) })) },
  },
  electrical(ctx) {
    const n = nodesOf(ctx, [...HUB12_PINS, 'VCC']);
    ctx.add(new Resistor(n.VCC, n.GND, 50));
    const dev = new P10(n);
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={P10_W} height={P10_H - 4} rx={2} fill="#111" />
      <P10Screen id={part.id} color={String(part.props.color ?? 'red')} />
      {p10Pins.map((p) => (
        <text key={p.id} x={p.x} y={P10_H - 10} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {p.id}
        </text>
      ))}
    </g>
  ),
};

// ── 4-in-1 water-quality probe (TTL Modbus RTU) ────────────────────────────
/** Modbus RTU slave (address 1, 9600 8N1): function 03/04 reads holding/input registers. */
class ModbusTtl extends UartDevice {
  private buf: number[] = [];
  constructor(n: N, readonly regs: Map<number, number>) {
    super(n, n.VCC, n.GND, 'RX', 'TX', 9600, { vmin: 3 });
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
    this.after(0.02, () => this.send([...resp, ...modbusCrc(resp)]));
  }
}
const ph4in1 = simpleDef({
  type: 'ph-4in1-ttl',
  name: '4-in-1 water quality probe (pH, temperature, EC, TDS; TTL)',
  description:
    'Probe with a TTL UART (Modbus RTU, address 1, 9600 8N1): read registers 0x0000 pH × 100, 0x0001 temperature × 10 (°C), 0x0002 conductivity (µS/cm) and 0x0003 TDS (ppm, EC × 0.5) with function 03 or 04 — ModbusMaster or a hand-made frame. Its RX/TX cross over to the board’s TX/RX; 3.3–5 V.',
  pins: ['VCC', 'GND', 'TX', 'RX'],
  color: '#00695c',
  props: {
    ph: range('pH', 7, 0, 14, 0.01, ''),
    temp: range('Water temperature', 25, 0, 60, 0.1, '°C'),
    ec: range('Conductivity', 500, 0, 5000, 1, 'µS/cm'),
  },
  summary: (p) => `pH ${p.ph} · ${p.temp} °C`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    const regs = new Map([
      [0, Math.round(p.ph * 100)],
      [1, Math.round(p.temp * 10)],
      [2, Math.round(p.ec)],
      [3, Math.round(p.ec * 0.5)],
    ]);
    ctx.add(new ModbusTtl(n, regs));
  },
});

// ── MMA9555L intelligent pedometer (I²C 0x4C, mailbox command interface) ───
/**
 * Freescale's MMA955xL platform: the host writes [app id, command | offset high, offset low, count, data…] to
 * mailbox 0, then reads back [app id, COCO/error, count, requested, data…]. Commands 0x10 read config,
 * 0x20 write config, 0x30 read status; the pedometer app (0x15) reports status, steps, distance, speed,
 * calories and sleep count as big-endian words, the AFE app (0x06) the acceleration (4096 per g).
 */
class Mma9555 extends Regs {
  private request: number[] = [];
  private readonly config = new Map<number, Uint8Array>([
    [0x15, new Uint8Array(32)],
    [0x06, new Uint8Array(16)],
  ]);
  constructor(
    n: N,
    readonly cadence: number,
    readonly start: number,
    readonly g: [number, number, number],
  ) {
    super(n, n.VCC, n.GND, 0x4c);
  }
  i2cStart(addr: number, write: boolean) {
    if (write) this.request = [];
    super.i2cStart(addr, write);
  }
  protected writeReg(r: number, v: number) {
    if (r < 0x20) this.request[r] = v;
  }
  private steps() {
    return Math.floor(this.start + (this.cadence / 60) * this.host.now());
  }
  private status(app: number) {
    const out = new Uint8Array(32);
    const put = (o: number, v: number) => {
      out[o] = (v >> 8) & 0xff;
      out[o + 1] = v & 0xff;
    };
    if (app === 0x15) {
      const steps = this.steps();
      // Activity in bits 15–13: 0 unknown/rest, 2 walking, 3 jogging.
      put(0x00, (this.cadence === 0 ? 0 : this.cadence < 140 ? 2 : 3) << 13);
      put(0x02, steps);
      put(0x04, Math.round(steps * 0.7));
      put(0x06, Math.round((this.cadence / 60) * 0.7 * 3600));
      put(0x08, Math.round(steps * 0.04));
      put(0x0a, 0);
    } else if (app === 0x06) this.g.forEach((v, i) => put(i * 2, Math.round(v * 4096) & 0xffff));
    return out;
  }
  protected beforeRead() {
    const q = this.request;
    if (q.length < 4) return;
    this.request = [];
    const [app, cmdHi, offLo, count] = q;
    const cmd = cmdHi & 0xf0;
    const off = ((cmdHi & 0x0f) << 8) | offLo;
    let data: number[] = [];
    if (cmd === 0x00) data = [0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02].slice(0, count);
    else if (cmd === 0x10) data = [...(this.config.get(app) ?? new Uint8Array(32)).slice(off, off + count)];
    else if (cmd === 0x20) {
      const cfg = this.config.get(app);
      cfg?.set(q.slice(4, 4 + count), off);
    } else if (cmd === 0x30) data = [...this.status(app).slice(off, off + count)];
    const known = this.config.has(app) || cmd === 0x00;
    this.regs.fill(0, 0, 0x20);
    this.regs.set([app, known ? 0x80 : 0x81, data.length, count, ...data], 0);
    this.ptr = 0;
  }
}
const mma9555 = simpleDef({
  type: 'mma9555l',
  name: 'MMA9555L intelligent pedometer accelerometer',
  description:
    'Freescale / NXP motion platform at I²C 0x4C with built-in step counting: write a mailbox command [app id, command, offset, count] and read back [app id, status (0x80 = done), count, requested, data…]. Pedometer app 0x15 (read status 0x30): status, steps, distance (m), speed (m/h), calories and sleep count as big-endian words; AFE app 0x06: X/Y/Z at 4096 per g. Set the walking cadence in the inspector.',
  pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT'],
  color: '#455a64',
  props: {
    cadence: range('Walking cadence', 110, 0, 200, 1, 'steps/min'),
    start: range('Steps already counted', 0, 0, 20000, 1, ''),
  },
  summary: (p) => `${p.cadence} steps/min`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 20_000));
    ctx.add(new Mma9555(n, p.cadence, p.start, [0, 0, 1]));
  },
});

// ── HDPM01 barometer (HP03S) + compass (MMC2120) ───────────────────────────
/** HP03S calibration from its datasheet example: C1…C7, then A, B, C, D. */
const HP03 = { C: [29908, 3724, 312, 441, 9191, 3990, 2500], A: 1, B: 4, Cc: 4, D: 9 };
/** The raw D1 (pressure) and D2 (temperature) that the HP03 formulas turn into `hpa` and `tempC`. */
function hp03Raw(hpa: number, tempC: number) {
  const [C1, C2, C3, C4, C5, C6, C7] = HP03.C;
  const corr = (x: number) => x - ((((x / 128) * x) / 128) * (x >= 0 ? HP03.A : HP03.B)) / 2 ** HP03.Cc;
  const dUT = (tempC * 10 - 250) / (C6 / 65536 - 1 / 2 ** HP03.D);
  // Invert the second-order correction numerically.
  let x = dUT;
  for (let i = 0; i < 30; i++) x -= (corr(x) - dUT) / (1 - (2 * x * (x >= 0 ? HP03.A : HP03.B)) / 16384 / 2 ** HP03.Cc);
  const D2 = Math.round(x + C5);
  const du = corr(D2 - C5);
  const OFF = (C2 + ((C4 - 1024) * du) / 16384) * 4;
  const SENS = C1 + (C3 * du) / 1024;
  const X = ((hpa * 10 - C7) * 32) / 10;
  const D1 = Math.round(((X + OFF) * 16384) / SENS + 7168);
  return { D1, D2 };
}
class Hp03Eeprom extends Regs {
  constructor(n: N) {
    super(n, n.VDD, n.GND, 0x50);
    HP03.C.forEach((c, i) => {
      this.regs[0x10 + i * 2] = c >> 8;
      this.regs[0x11 + i * 2] = c & 0xff;
    });
    this.regs.set([HP03.A, HP03.B, HP03.Cc, HP03.D], 0x1e);
  }
}
class Hp03Adc extends Regs {
  constructor(
    n: N,
    readonly raw: { D1: number; D2: number },
  ) {
    super(n, n.VDD, n.GND, 0x77);
    this.opts.inputs = ['XCLR'];
  }
  addresses() {
    // The ADC only answers while XCLR is high.
    return this.level('XCLR') ? [0x77] : [];
  }
  protected writeReg(r: number, v: number) {
    if (r !== 0xff) return;
    const d = v === 0xf0 ? this.raw.D1 : v === 0xe8 ? this.raw.D2 : 0;
    this.regs[0xfd] = d >> 8;
    this.regs[0xfe] = d & 0xff;
  }
}
class Mmc2120 extends Regs {
  constructor(
    n: N,
    readonly heading: number,
  ) {
    super(n, n.VDD, n.GND, 0x30);
  }
  protected writeReg(r: number, v: number) {
    if (r !== 0 || !(v & 0x01)) return;
    // 12-bit X/Y around 2048 at 512 counts per gauss, 0.5 G horizontal field.
    const rad = (this.heading * Math.PI) / 180;
    const x = Math.round(2048 + 256 * Math.cos(rad));
    const y = Math.round(2048 - 256 * Math.sin(rad));
    this.regs.set([0x00, x >> 8, x & 0xff, y >> 8, y & 0xff], 0);
  }
}
const hdpm01 = simpleDef({
  type: 'hdpm01',
  name: 'HDPM01 barometer + compass module (HopeRF)',
  description:
    'HP03S pressure sensor and an MMC2120 2-axis compass on one I²C bus. Barometer: calibration words C1–C7 and A–D in the EEPROM at 0x50 (from register 0x10), the ADC at 0x77 answers while XCLR is high — write 0xFF,0xF0 (pressure D1) or 0xFF,0xE8 (temperature D2), then read two bytes from 0xFD and apply the HP03 formulas. Compass at 0x30: write 0x00,0x01 to measure, read [status, X, Y] (12-bit, 2048 = 0 G). MCLK (32.768 kHz) is assumed.',
  pins: ['VDD', 'GND', 'SCL', 'SDA', 'XCLR', 'MCLK'],
  color: '#1565c0',
  props: {
    pressure: range('Pressure', 1005, 300, 1100, 0.1, 'hPa'),
    temperature: range('Temperature', 23.5, -20, 60, 0.1, '°C'),
    heading: range('Heading', 90, 0, 359, 1, '°'),
  },
  summary: (p) => `${p.pressure} hPa · ${p.heading}°`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VDD, n.GND, 20_000));
    ctx.add(new Hp03Eeprom(n));
    ctx.add(new Hp03Adc(n, hp03Raw(p.pressure, p.temperature)));
    ctx.add(new Mmc2120(n, p.heading));
  },
});

export const BATCH_20: ComponentDef[] = [p10, ph4in1, mma9555, hdpm01];
