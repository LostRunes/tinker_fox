// Data-conversion, I/O-expansion, memory and RTC chips, shaped by their usual libraries:
// ADS1015, PCF8591, MCP3008, MCP4725, MCP4921, ADS1118, MCP23017, PCF8574/PCF8575, X9C10x,
// CD74HC4067, AT24C256, W25Q64, DS1302 and PCF8563.
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { Resistor, type Stamper, at } from '../../sim/solver';
import { Dip, dipPins, dipSize } from '../packages';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const bcd = (v: number) => ((Math.floor(v / 10) << 4) | v % 10) & 0xff;
const unbcd = (b: number) => (b >> 4) * 10 + (b & 0x0f);

function Module({ w, h, color, title, sub, pins }: { w: number; h: number; color: string; title: string; sub?: string; pins: string[] }) {
  return (
    <g>
      <rect x={0} y={0} width={w} height={h - 8} rx={3} fill={color} />
      {pins.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} ${h - 8} V${h}`} stroke="#a7adb3" strokeWidth={1.4} />
          <text x={10 + i * 10} y={h - 11} fontSize={3.2} fill="#fff" textAnchor="middle">
            {p}
          </text>
        </g>
      ))}
      <text x={w / 2} y={14} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {title}
      </text>
      {sub && (
        <text x={w / 2} y={22} fontSize={4.5} fill="#ffffffcc" textAnchor="middle" fontFamily={FONT}>
          {sub}
        </text>
      )}
    </g>
  );
}

function moduleDef(o: { type: string; name: string; description: string; pins: string[]; color: string; sub?: string; category?: string; props?: ComponentDef['props']; build: (ctx: ElecContext, n: Record<string, number>, p: Record<string, any>) => void }): ComponentDef {
  const w = Math.max(60, o.pins.length * 10 + 10);
  return {
    type: o.type,
    name: o.name,
    category: o.category ?? 'Modules',
    description: o.description,
    width: w,
    height: 50,
    pins: o.pins.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
    props: o.props,
    electrical(ctx, part) {
      const n = nodesOf(ctx, o.pins);
      o.build(ctx, n, part.props);
    },
    Render: () => <Module w={w} h={50} color={o.color} title={o.name.split(' (')[0].split(' ')[0]} sub={o.sub} pins={o.pins} />,
  };
}

/** A pin device that also drives analog outputs (DAC pins) as fractions of a reference. */
export abstract class AnalogOutDevice extends PinDevice {
  /** pin → [fraction of (ref − gnd), reference node, output resistance]. */
  protected readonly aouts = new Map<string, [number, number, number]>();
  protected setOut(pin: string, fraction: number, ref: number, rout = 1) {
    const prev = this.aouts.get(pin);
    if (prev && prev[0] === fraction && prev[1] === ref) return;
    this.aouts.set(pin, [fraction, ref, rout]);
    this.markChanged();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    for (const [pin, [f, ref, rout]] of this.aouts) {
      // Ratiometric source: V(pin) − V(gnd) = f · (V(ref) − V(gnd)).
      const out = this.nodes[pin];
      const g = 1 / rout;
      const v = [s.v(out), s.v(this.gnd), s.v(ref)];
      const i = g * (v[0] - v[1] - f * (v[2] - v[1]));
      const row = [g, -g + g * f, -g * f];
      s.device([out, this.gnd, ref], [i, -i, 0], [row, row.map((x) => -x), [0, 0, 0]], v);
    }
  }
  protected stateKey() {
    return [...this.aouts.values()].map(([f]) => f.toFixed(5)).join(',');
  }
}

// ── ADS1015 ─────────────────────────────────────────────────────────────────
const FSR = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256];
const PAIRS: [number, number | null][] = [[0, 1], [0, 3], [1, 3], [2, 3], [0, null], [1, null], [2, null], [3, null]];

class ADS1015 extends PinDevice implements I2CTarget {
  private pointer = 0;
  private config = 0x8583;
  private thresholds = [0x8000, 0x7fff];
  private written: number[] = [];
  private pos = 0;
  private readonly volts = [0, 0, 0, 0];
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(n, vcc, gnd, { vmin: 2 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  update(v: Float64Array) {
    const g = at(v, this.gnd);
    for (let i = 0; i < 4; i++) this.volts[i] = at(v, this.nodes[`A${i}`]) - g;
    return super.update(v);
  }
  addresses() {
    return [this.address];
  }
  i2cStart() {
    this.written = [];
    this.pos = 0;
  }
  i2cWrite(b: number) {
    this.written.push(b);
    if (this.written.length === 1) this.pointer = b & 3;
    else if (this.written.length === 3) {
      const w = (this.written[1] << 8) | this.written[2];
      if (this.pointer === 1) this.config = w;
      else if (this.pointer >= 2) this.thresholds[this.pointer - 2] = w;
    }
    return true;
  }
  private register() {
    if (this.pointer === 1) return this.config | 0x8000; // conversion always complete
    if (this.pointer >= 2) return this.thresholds[this.pointer - 2];
    const [p, q] = PAIRS[(this.config >> 12) & 7];
    const volts = this.volts[p] - (q === null ? 0 : this.volts[q]);
    const counts = clamp(Math.round((volts / FSR[(this.config >> 9) & 7]) * 2048), -2048, 2047);
    return (counts << 4) & 0xffff;
  }
  i2cRead() {
    const w = this.register();
    return this.pos++ % 2 === 0 ? w >> 8 : w & 0xff;
  }
}

// ── PCF8591 ─────────────────────────────────────────────────────────────────
class PCF8591 extends AnalogOutDevice implements I2CTarget {
  private control = 0;
  private latched = 0x80;
  private first = true;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(n, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [this.address];
  }
  private volts(pin: string, v: Float64Array) {
    return at(v, this.nodes[pin]) - at(v, this.nodes.AGND);
  }
  private sample: number[] = [0, 0, 0, 0];
  private vref = 5;
  update(v: Float64Array) {
    this.sample = ['AIN0', 'AIN1', 'AIN2', 'AIN3'].map((p) => this.volts(p, v));
    this.vref = this.volts('VREF', v);
    return super.update(v);
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.control = b;
    } else {
      this.setOut('AOUT', b / 256, this.nodes.VREF);
      this.flush();
    }
    if (!(this.control & 0x40)) this.aouts.delete('AOUT');
    return true;
  }
  private convert() {
    const ch = this.control & 3;
    const mode = (this.control >> 4) & 3;
    const vr = Math.max(0.1, this.vref);
    const se = (x: number) => clamp(Math.round((255 * x) / vr), 0, 255);
    const diff = (x: number) => clamp(Math.round((255 * x) / vr), -128, 127) & 0xff;
    const s = this.sample;
    if (mode === 0) return se(s[ch]);
    if (mode === 1) return diff(s[Math.min(ch, 2)] - s[3]);
    if (mode === 2) return ch < 2 ? se(s[ch]) : diff(ch === 2 ? s[2] - s[3] : s[2] - s[3]);
    return diff(ch === 0 ? s[0] - s[1] : s[2] - s[3]);
  }
  i2cRead() {
    // Each byte returns the previous conversion, then samples the selected channel.
    const out = this.latched;
    this.latched = this.convert();
    if (this.control & 0x04) this.control = (this.control & ~3) | ((this.control + 1) & 3);
    return out;
  }
}

// ── MCP3008 (hardware or bit-banged SPI) ────────────────────────────────────
class MCP3008 extends PinDevice implements SPITarget {
  private readonly volts = new Array(8).fill(0);
  private vref = 5;
  private byteIdx = 0;
  private result = 0;
  // Bit-level state.
  private started = false;
  private cfgBits = 0;
  private cfg = 0;
  private falls = -1;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['CS', 'CLK', 'DIN'], outputs: ['DOUT'], vmin: 2.7 });
    this.spi = this;
    this.bus = { spi: { mosi: n.DIN, sck: n.CLK, miso: n.DOUT } };
  }
  update(v: Float64Array) {
    const g = at(v, this.nodes.AGND);
    for (let i = 0; i < 8; i++) this.volts[i] = at(v, this.nodes[`CH${i}`]) - g;
    this.vref = Math.max(0.1, at(v, this.nodes.VREF) - g);
    return super.update(v);
  }
  private convert(cfg: number) {
    const sgl = (cfg >> 3) & 1;
    const ch = cfg & 7;
    const pair = ch ^ 1;
    const vin = sgl ? this.volts[ch] : this.volts[ch] - this.volts[pair];
    return clamp(Math.round((1023 * vin) / this.vref), 0, 1023);
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer(b: number) {
    const i = this.byteIdx++;
    if (i === 1) {
      this.result = this.convert(b >> 4);
      return (this.result >> 8) & 0x03;
    }
    if (i === 2) return this.result & 0xff;
    return 0;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CS') {
      this.byteIdx = 0;
      this.started = false;
      this.cfgBits = 0;
      this.cfg = 0;
      this.falls = -1;
      if (level) {
        this.drive('DOUT', 'z');
        this.flush();
      }
      return;
    }
    if (pin !== 'CLK' || this.level('CS')) return;
    if (level) {
      const bit = this.level('DIN') ? 1 : 0;
      if (!this.started) this.started = bit === 1;
      else if (this.cfgBits < 4) {
        this.cfg = (this.cfg << 1) | bit;
        if (++this.cfgBits === 4) {
          this.result = this.convert(this.cfg);
          this.falls = 0;
        }
      }
      return;
    }
    if (this.falls < 0) return;
    // After the D0 clock: one idle falling edge, then the null bit, then B9…B0.
    this.falls++;
    if (this.falls === 2) this.drive('DOUT', false);
    else if (this.falls >= 3 && this.falls <= 12) this.drive('DOUT', !!((this.result >> (12 - this.falls)) & 1));
    this.flush();
  }
}

// ── MCP4725 ─────────────────────────────────────────────────────────────────
class MCP4725 extends AnalogOutDevice implements I2CTarget {
  private bytes: number[] = [];
  private pos = 0;
  private code: number;
  private eeprom: number;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number, readonly st: { eeprom: number }) {
    super(n, vcc, gnd, { vmin: 2.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.eeprom = st.eeprom;
    this.code = st.eeprom;
    this.setOut('VOUT', this.code / 4096, vcc);
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.bytes = [];
    else this.pos = 0;
  }
  i2cWrite(b: number) {
    this.bytes.push(b);
    const [c0, c1, c2] = this.bytes;
    if (this.bytes.length === 2 && (c0 & 0xc0) === 0) this.set(((c0 & 0x0f) << 8) | c1);
    else if (this.bytes.length === 3 && (c0 & 0xc0) === 0x40) {
      this.set((c1 << 4) | (c2 >> 4));
      if ((c0 & 0xe0) === 0x60) this.st.eeprom = this.eeprom = this.code;
    }
    return true;
  }
  private set(code: number) {
    this.code = code & 0xfff;
    this.setOut('VOUT', this.code / 4096, this.vcc);
    this.flush();
  }
  i2cRead() {
    const out = [0xc0, this.code >> 4, (this.code & 0xf) << 4, this.eeprom >> 8, this.eeprom & 0xff];
    return out[this.pos++] ?? 0xff;
  }
}

// ── MCP4921 (SPI DAC) ───────────────────────────────────────────────────────
class MCP4921 extends AnalogOutDevice implements SPITarget {
  private word = 0;
  private count = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['CS', 'LDAC'], vmin: 2.7 });
    this.spi = this;
    this.bus = { spi: { mosi: n.SDI, sck: n.SCK } };
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer(b: number) {
    this.word = ((this.word << 8) | b) & 0xffff;
    this.count++;
    return 0;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'CS') return;
    if (!level) {
      this.count = 0;
      return;
    }
    if (this.count < 2 || this.word & 0x8000) return;
    const w = this.word;
    const gain = w & 0x2000 ? 1 : 2;
    if (!(w & 0x1000)) this.aouts.delete('VOUT');
    else this.setOut('VOUT', clamp(((w & 0xfff) / 4096) * gain, 0, 1), this.nodes.VREF, 1);
    this.markChanged();
    this.flush();
  }
}

// ── ADS1118 (SPI ADC + temperature) ─────────────────────────────────────────
const ADS1118_FSR = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256];
class ADS1118 extends PinDevice implements SPITarget {
  private readonly volts = [0, 0, 0, 0];
  private idx = 0;
  private cfg = 0x058b;
  private data = 0;
  private inHi = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly temp: number) {
    super(n, vcc, gnd, { inputs: ['CS'], vmin: 2 });
    this.spi = this;
    this.bus = { spi: { mosi: n.DIN, sck: n.SCLK, miso: n.DOUT } };
  }
  update(v: Float64Array) {
    const g = at(v, this.gnd);
    for (let i = 0; i < 4; i++) this.volts[i] = at(v, this.nodes[`AIN${i}`]) - g;
    return super.update(v);
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CS' && !level) this.idx = 0;
  }
  private convert(cfg: number) {
    if (cfg & 0x10) return (clamp(Math.round(this.temp / 0.03125), -8192, 8191) << 2) & 0xffff;
    const [p, q] = PAIRS[(cfg >> 12) & 7];
    const volts = this.volts[p] - (q === null ? 0 : this.volts[q]);
    return clamp(Math.round((volts / ADS1118_FSR[(cfg >> 9) & 7]) * 32768), -32768, 32767) & 0xffff;
  }
  spiTransfer(b: number) {
    const i = this.idx++;
    if (i === 0) {
      this.inHi = b;
      return this.data >> 8;
    }
    if (i === 1) {
      const out = this.data & 0xff;
      const cfg = (this.inHi << 8) | b;
      if (cfg & 0x02 || true) {
        this.cfg = cfg;
        // The conversion started by this frame is ready by the next one.
        this.data = this.convert(cfg);
      }
      return out;
    }
    return i === 2 ? this.cfg >> 8 : this.cfg & 0xff;
  }
}

// ── MCP23017 ────────────────────────────────────────────────────────────────
const GP = [...Array.from({ length: 8 }, (_, i) => `GPA${i}`), ...Array.from({ length: 8 }, (_, i) => `GPB${i}`)];
export class MCP23017 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(0x16);
  private ptr = 0;
  private first = true;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(n, vcc, gnd, { inputs: GP, outputs: GP, vmin: 1.8, rout: 25 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.regs[0x00] = 0xff;
    this.regs[0x01] = 0xff;
  }
  addresses() {
    return [this.address];
  }
  private bit(reg: number, i: number) {
    return (this.regs[reg + (i >> 3)] >> (i & 7)) & 1;
  }
  private apply() {
    GP.forEach((pin, i) => this.drive(pin, this.bit(0x00, i) ? 'z' : !!this.bit(0x14, i)));
    this.markChanged();
    this.flush();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    GP.forEach((pin, i) => {
      if (this.bit(0x00, i) && this.bit(0x0c, i)) s.conductance(this.nodes[pin], this.vcc, 1 / 100_000);
    });
  }
  protected stateKey() {
    return `${this.regs[0x0c]},${this.regs[0x0d]}`;
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b % 0x16;
      return true;
    }
    let r = this.ptr;
    if (r === 0x12 || r === 0x13) r += 2; // GPIO writes go to OLAT
    if (r === 0x0b) r = 0x0a;
    if (r !== 0x0e && r !== 0x0f && r !== 0x10 && r !== 0x11) this.regs[r] = b;
    if (r === 0x0a) this.regs[0x0b] = b;
    if (r <= 0x01 || r === 0x0c || r === 0x0d || r === 0x14 || r === 0x15) this.apply();
    this.ptr = (this.ptr + 1) % 0x16;
    return true;
  }
  i2cRead() {
    const r = this.ptr;
    this.ptr = (this.ptr + 1) % 0x16;
    if (r === 0x12 || r === 0x13) {
      const port = r - 0x12;
      let v = 0;
      for (let k = 0; k < 8; k++) {
        const i = port * 8 + k;
        const level = this.bit(0x00, i) ? (this.level(GP[i]) ? 1 : 0) : this.bit(0x14, i);
        v |= level << k;
      }
      return v ^ this.regs[0x02 + port];
    }
    return this.regs[r];
  }
}

// ── PCF8574 / PCF8575 (quasi-bidirectional) ─────────────────────────────────
class PCF857x extends PinDevice implements I2CTarget {
  private latch: number;
  private pos = 0;
  private wpos = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number, readonly pins: string[]) {
    super(n, vcc, gnd, { inputs: pins, outputs: [...pins, 'INT'], openDrain: ['INT'], vmin: 2.5, rout: 25 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.latch = (1 << pins.length) - 1;
  }
  addresses() {
    return [this.address];
  }
  private apply() {
    this.pins.forEach((p, i) => this.drive(p, (this.latch >> i) & 1 ? 'z' : false));
    this.drive('INT', 'z');
    this.flush();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    // Latched 1s are weak (~100 µA) pull-ups.
    this.pins.forEach((p, i) => {
      if ((this.latch >> i) & 1) s.conductance(this.nodes[p], this.vcc, 1 / 50_000);
    });
  }
  protected stateKey() {
    return this.latch.toString(16);
  }
  protected onEdge(pin: string) {
    if (pin === 'INT') return;
    this.drive('INT', false);
    this.flush();
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.wpos = 0;
    else this.pos = 0;
  }
  i2cWrite(b: number) {
    const bytes = this.pins.length / 8;
    const k = this.wpos++ % bytes;
    this.latch = (this.latch & ~(0xff << (k * 8))) | (b << (k * 8));
    if (k === bytes - 1) this.apply();
    return true;
  }
  i2cRead() {
    const k = this.pos++ % (this.pins.length / 8);
    let v = 0;
    for (let i = 0; i < 8; i++) {
      const idx = k * 8 + i;
      const level = (this.latch >> idx) & 1 ? this.level(this.pins[idx]) : false;
      v |= (level ? 1 : 0) << i;
    }
    this.drive('INT', 'z');
    this.flush();
    return v;
  }
}

// ── X9C10x digital potentiometer ────────────────────────────────────────────
class X9C extends PinDevice {
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly ohms: number, readonly st: { pos: number; stored: number }) {
    super(n, vcc, gnd, { inputs: ['INC', 'UD', 'CS'], vmin: 2.7 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'INC' && !level && !this.level('CS')) {
      this.st.pos = clamp(this.st.pos + (this.level('UD') ? 1 : -1), 0, 99);
      this.markChanged();
      this.flush();
    } else if (pin === 'CS' && level && this.level('INC')) this.st.stored = this.st.pos;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    const r = this.ohms;
    s.conductance(n.VH, n.VW, 1 / Math.max(40, (r * (99 - this.st.pos)) / 99 + 40));
    s.conductance(n.VW, n.VL, 1 / Math.max(40, (r * this.st.pos) / 99 + 40));
  }
  protected stateKey() {
    return String(this.st.pos);
  }
}

// ── CD74HC4067 analog multiplexer ───────────────────────────────────────────
const C16 = Array.from({ length: 16 }, (_, i) => `C${i}`);
class Mux16 extends PinDevice {
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['S0', 'S1', 'S2', 'S3', 'EN'], vmin: 2 });
  }
  private channel() {
    return ['S0', 'S1', 'S2', 'S3'].reduce((c, p, i) => c | ((this.level(p) ? 1 : 0) << i), 0);
  }
  protected onEdge() {
    this.markChanged();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (this.powered && !this.level('EN')) s.conductance(this.nodes.SIG, this.nodes[C16[this.channel()]], 1 / 70);
  }
  protected stateKey() {
    return this.level('EN') ? 'off' : String(this.channel());
  }
}

// ── AT24C256 EEPROM ─────────────────────────────────────────────────────────
class AT24C256 extends PinDevice implements I2CTarget {
  private ptr = 0;
  private bytes: number[] = [];
  private busyUntil = -1;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number, readonly mem: Uint8Array) {
    super(n, vcc, gnd, { vmin: 1.8 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    // NACKs its address while an internal write cycle (3 ms) is running.
    return this.host && this.host.now() < this.busyUntil ? [] : [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.bytes = [];
  }
  i2cWrite(b: number) {
    this.bytes.push(b);
    if (this.bytes.length === 2) this.ptr = ((this.bytes[0] << 8) | b) & 0x7fff;
    else if (this.bytes.length > 2) {
      // Data wraps inside the 64-byte page.
      const page = this.ptr & ~63;
      const addr = page | ((this.ptr + this.bytes.length - 3) & 63);
      this.mem[addr] = b;
    }
    return true;
  }
  i2cStop() {
    if (this.bytes.length > 2) {
      this.ptr = (this.ptr & ~63) | ((this.ptr + this.bytes.length - 2) & 63);
      this.busyUntil = this.host.now() + 0.003;
    }
    this.bytes = [];
  }
  i2cRead() {
    const v = this.mem[this.ptr];
    this.ptr = (this.ptr + 1) & 0x7fff;
    return v;
  }
}

// ── W25Q64 SPI flash ────────────────────────────────────────────────────────
class W25Q64 extends PinDevice implements SPITarget {
  private cmd: number[] = [];
  private wel = false;
  private busyUntil = 0;
  private addr = 0;
  private sleeping = false;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly sectors: Map<number, Uint8Array>) {
    super(n, vcc, gnd, { inputs: ['CS'], vmin: 2.7 });
    this.spi = this;
    this.bus = { spi: { mosi: n.DI, sck: n.CLK, miso: n.DO } };
  }
  private busy() {
    return this.host.now() < this.busyUntil;
  }
  private sector(a: number, create = false) {
    const k = (a >> 12) & 0x7ff;
    let s = this.sectors.get(k);
    if (!s && create) {
      s = new Uint8Array(4096).fill(0xff);
      this.sectors.set(k, s);
    }
    return s;
  }
  private read(a: number) {
    return this.sector(a)?.[a & 0xfff] ?? 0xff;
  }
  private program(a: number, b: number) {
    const s = this.sector(a, true)!;
    s[a & 0xfff] &= b;
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'CS') return;
    if (!level) {
      this.cmd = [];
      return;
    }
    // Commands that act when CS rises.
    const c = this.cmd[0];
    const a = ((this.cmd[1] << 16) | (this.cmd[2] << 8) | this.cmd[3]) & 0x7fffff;
    if (c === 0x06) this.wel = !this.busy();
    else if (c === 0x04) this.wel = false;
    else if (this.wel && !this.busy() && c === 0x02 && this.cmd.length > 4) {
      this.wel = false;
      this.busyUntil = this.host.now() + 0.0007;
    } else if (this.wel && !this.busy() && (c === 0x20 || c === 0x52 || c === 0xd8) && this.cmd.length >= 4) {
      const size = c === 0x20 ? 4096 : c === 0x52 ? 32768 : 65536;
      const base = a & ~(size - 1);
      for (let x = base; x < base + size; x += 4096) this.sectors.delete((x >> 12) & 0x7ff);
      this.wel = false;
      this.busyUntil = this.host.now() + (c === 0x20 ? 0.03 : 0.12);
    } else if (this.wel && !this.busy() && (c === 0x60 || c === 0xc7)) {
      this.sectors.clear();
      this.wel = false;
      this.busyUntil = this.host.now() + 0.2;
    } else if (c === 0xb9) this.sleeping = true;
    else if (c === 0xab) this.sleeping = false;
  }
  spiTransfer(b: number) {
    const i = this.cmd.length;
    this.cmd.push(b);
    const c = this.cmd[0];
    if (this.sleeping && c !== 0xab) return 0xff;
    if (i === 0) return 0xff;
    switch (c) {
      case 0x05:
        return (this.busy() ? 1 : 0) | (this.wel ? 2 : 0);
      case 0x35:
        return 0;
      case 0x9f:
        return [0xef, 0x40, 0x17][i - 1] ?? 0;
      case 0x90:
        return i >= 4 ? [0xef, 0x16][(i - 4) % 2] : 0;
      case 0xab:
        return i >= 4 ? 0x16 : 0;
      case 0x03:
      case 0x0b: {
        const header = c === 0x0b ? 5 : 4;
        if (i === 3) this.addr = ((this.cmd[1] << 16) | (this.cmd[2] << 8) | b) & 0x7fffff;
        if (i < header) return 0;
        const v = this.read(this.addr);
        this.addr = (this.addr + 1) & 0x7fffff;
        return v;
      }
      case 0x02: {
        if (i === 3) this.addr = ((this.cmd[1] << 16) | (this.cmd[2] << 8) | b) & 0x7fffff;
        if (i >= 4 && this.wel && !this.busy()) {
          this.program(this.addr, b);
          this.addr = (this.addr & ~0xff) | ((this.addr + 1) & 0xff); // wraps within the page
        }
        return 0;
      }
      default:
        return 0;
    }
  }
}

// ── RTC clock shared by DS1302 / PCF8563 ────────────────────────────────────
/** Seconds since 2000-01-01 at a reference simulation time, optionally halted. */
class RtcClock {
  constructor(readonly st: { base: number; at: number; running: boolean }) {}
  seconds(now: number) {
    return this.st.base + (this.st.running ? Math.floor(now - this.st.at) : 0);
  }
  date(now: number) {
    return new Date(Date.UTC(2000, 0, 1) + this.seconds(now) * 1000);
  }
  set(d: Date, now: number) {
    this.st.base = Math.round((d.getTime() - Date.UTC(2000, 0, 1)) / 1000);
    this.st.at = now;
  }
  run(on: boolean, now: number) {
    if (on === this.st.running) return;
    this.st.base = this.seconds(now);
    this.st.at = now;
    this.st.running = on;
  }
}

// ── DS1302 (3-wire) ─────────────────────────────────────────────────────────
class DS1302 extends PinDevice {
  private readonly clock: RtcClock;
  private phase: 'idle' | 'cmd' | 'read' | 'write' = 'idle';
  private cmd = 0;
  private bits = 0;
  private cur = 0;
  private out: number[] = [];
  private outBit = 0;
  private incoming: number[] = [];
  private wp = false;
  constructor(n: Record<string, number>, vcc: number, gnd: number, st: { base: number; at: number; running: boolean }, readonly ram: Uint8Array) {
    super(n, vcc, gnd, { inputs: ['CE', 'SCLK', 'IO'], outputs: ['IO'], vmin: 2 });
    this.clock = new RtcClock(st);
  }
  private clockBytes() {
    const d = this.clock.date(this.host.now());
    const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    return [
      bcd(d.getUTCSeconds()) | (this.clock.st.running ? 0 : 0x80),
      bcd(d.getUTCMinutes()),
      bcd(d.getUTCHours()),
      bcd(d.getUTCDate()),
      bcd(d.getUTCMonth() + 1),
      dow,
      bcd(d.getUTCFullYear() - 2000),
      this.wp ? 0x80 : 0,
    ];
  }
  private writeClock(reg: number, v: number) {
    if (reg === 7) {
      this.wp = (v & 0x80) !== 0;
      return;
    }
    if (this.wp) return;
    const b = this.clockBytes();
    b[reg] = v;
    const year = 2000 + unbcd(b[6]);
    const date = new Date(Date.UTC(year, clamp(unbcd(b[4] & 0x1f), 1, 12) - 1, clamp(unbcd(b[3] & 0x3f), 1, 31), unbcd(b[2] & 0x3f), unbcd(b[1] & 0x7f), unbcd(b[0] & 0x7f)));
    const now = this.host.now();
    this.clock.set(date, now);
    if (reg === 0) this.clock.st.running = !(v & 0x80);
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CE') {
      if (level) {
        this.phase = 'cmd';
        this.bits = 0;
        this.cmd = 0;
      } else {
        if (this.phase === 'write' && this.cmd === 0xbe && this.incoming.length >= 8 && !this.wp) {
          // Clock burst: all 8 registers at once.
          this.incoming.slice(0, 8).forEach((v, r) => this.writeClock(r, v));
        }
        this.phase = 'idle';
        this.drive('IO', 'z');
        this.flush();
      }
      return;
    }
    if (pin !== 'SCLK' || this.phase === 'idle') return;
    if (level) {
      if (this.phase === 'cmd') {
        this.cmd |= (this.level('IO') ? 1 : 0) << this.bits;
        if (++this.bits === 8) this.decode();
      } else if (this.phase === 'write') {
        this.cur |= (this.level('IO') ? 1 : 0) << this.bits;
        if (++this.bits === 8) {
          this.store(this.cur);
          this.bits = 0;
          this.cur = 0;
        }
      }
      return;
    }
    if (this.phase === 'read') {
      const byte = this.out[Math.floor(this.outBit / 8)] ?? 0;
      this.drive('IO', !!((byte >> (this.outBit % 8)) & 1));
      this.outBit++;
      this.flush();
    }
  }
  private decode() {
    const c = this.cmd;
    const read = c & 1;
    const ramSel = (c >> 6) & 1;
    const addr = (c >> 1) & 0x1f;
    this.bits = 0;
    this.cur = 0;
    this.incoming = [];
    if (!(c & 0x80)) {
      this.phase = 'idle';
      return;
    }
    if (!read) {
      this.phase = 'write';
      return;
    }
    this.phase = 'read';
    this.outBit = 0;
    if (ramSel) this.out = addr === 31 ? Array.from(this.ram) : [this.ram[addr] ?? 0];
    else {
      const all = [...this.clockBytes(), 0];
      this.out = addr === 31 ? all : [all[addr] ?? 0];
    }
  }
  private store(v: number) {
    const c = this.cmd;
    const ramSel = (c >> 6) & 1;
    const addr = (c >> 1) & 0x1f;
    const k = this.incoming.length;
    this.incoming.push(v);
    if (ramSel) {
      if (this.wp) return;
      const a = addr === 31 ? k : addr;
      if (a < 31) this.ram[a] = v;
    } else if (addr !== 31 && k === 0) this.writeClock(addr, v);
  }
}

// ── PCF8563 ─────────────────────────────────────────────────────────────────
class PCF8563 extends PinDevice implements I2CTarget {
  private readonly clock: RtcClock;
  private readonly regs = new Uint8Array(16);
  private ptr = 0;
  private first = true;
  private snapshot: number[] = [];
  private vl = true;
  constructor(n: Record<string, number>, vcc: number, gnd: number, st: { base: number; at: number; running: boolean; vl: boolean }) {
    super(n, vcc, gnd, { vmin: 1.8 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.clock = new RtcClock(st);
    this.vl = st.vl;
    this.regs.set([0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0x80, 0x80, 0x80, 0x80, 0x80, 0x03, 0]);
  }
  addresses() {
    return [0x51];
  }
  private time() {
    const d = this.clock.date(this.host.now());
    return [bcd(d.getUTCSeconds()) | (this.vl ? 0x80 : 0), bcd(d.getUTCMinutes()), bcd(d.getUTCHours()), bcd(d.getUTCDate()), d.getUTCDay(), bcd(d.getUTCMonth() + 1), bcd(d.getUTCFullYear() - 2000)];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
    else this.snapshot = this.time();
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b & 0x0f;
      this.snapshot = this.time();
      return true;
    }
    const r = this.ptr;
    if (r >= 2 && r <= 8) {
      const t = this.time();
      t[r - 2] = b;
      if (r === 2) {
        this.vl = (b & 0x80) !== 0;
        (this.clock.st as { vl?: boolean }).vl = this.vl;
      }
      const d = new Date(Date.UTC(2000 + unbcd(t[6]), clamp(unbcd(t[5] & 0x1f), 1, 12) - 1, clamp(unbcd(t[3] & 0x3f), 1, 31), unbcd(t[2] & 0x3f), unbcd(t[1] & 0x7f), unbcd(t[0] & 0x7f)));
      this.clock.set(d, this.host.now());
    } else {
      this.regs[r] = b;
      if (r === 0) this.clock.run(!(b & 0x20), this.host.now());
    }
    this.ptr = (this.ptr + 1) & 0x0f;
    return true;
  }
  i2cRead() {
    const r = this.ptr;
    this.ptr = (this.ptr + 1) & 0x0f;
    if (r >= 2 && r <= 8) return this.snapshot[r - 2];
    return this.regs[r];
  }
}

// ── Part definitions ────────────────────────────────────────────────────────
const addrOptions = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => option(String(from + i), `0x${(from + i).toString(16).toUpperCase()}`));
const addressProp = (from: number, to: number, def = from) => ({ address: { type: 'select' as const, label: 'I²C address', default: String(def), options: addrOptions(from, to) } });

export const IO_CHIPS: ComponentDef[] = [
  moduleDef({
    type: 'ads1015',
    name: 'ADS1015 12-bit ADC (4-channel)',
    description: '12-bit, 3300 SPS I²C ADC with a programmable gain amplifier (0x48–0x4B). Works with Adafruit_ADS1X15 (Adafruit_ADS1015: readADC_SingleEnded, computeVolts).',
    pins: ['VDD', 'GND', 'SCL', 'SDA', 'ADDR', 'ALRT', 'A0', 'A1', 'A2', 'A3'],
    color: '#1f4fa0',
    sub: '12-bit ADC',
    props: addressProp(0x48, 0x4b),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VDD, n.GND, 20_000));
      ctx.add(new ADS1015(n, n.VDD, n.GND, parseInt(p.address, 10)));
    },
  }),
  moduleDef({
    type: 'pcf8591',
    name: 'PCF8591 ADC/DAC module',
    description: '8-bit, 4-input ADC plus one DAC output on I²C (0x48–0x4F). Works with the PCF8591 library (read(ch), enableDAC(), write(v)) or plain Wire. Wire VREF/AGND (the module jumpers tie them to VCC/GND).',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'AIN0', 'AIN1', 'AIN2', 'AIN3', 'AOUT', 'VREF', 'AGND'],
    color: '#1d5aa8',
    sub: 'ADC + DAC',
    props: addressProp(0x48, 0x4f),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      ctx.add(new PCF8591(n, n.VCC, n.GND, parseInt(p.address, 10)));
    },
  }),
  {
    type: 'mcp3008',
    name: 'MCP3008 10-bit 8-channel ADC',
    category: 'ICs',
    description: 'SPI ADC (DIP-16). Works with Adafruit_MCP3008 on hardware SPI (begin(cs)) or bit-banged (begin(sck, mosi, miso, cs)). VREF sets full scale.',
    ...dipSize(16),
    pins: dipPins(['CH0', 'CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'DGND', 'CS', 'DIN', 'DOUT', 'CLK', 'AGND', 'VREF', 'VDD']),
    internal: [['DGND', 'AGND']],
    electrical(ctx) {
      const n = nodesOf(ctx, ['CH0', 'CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'DGND', 'CS', 'DIN', 'DOUT', 'CLK', 'AGND', 'VREF', 'VDD']);
      ctx.add(new Resistor(n.VDD, n.DGND, 20_000));
      ctx.add(new MCP3008(n, n.VDD, n.DGND));
    },
    Render: () => <Dip pins={16} label="MCP3008" />,
  },
  moduleDef({
    type: 'mcp4725',
    name: 'MCP4725 12-bit DAC',
    description: 'Single-channel I²C DAC (0x60–0x67, boards default 0x62): VOUT = VCC × code / 4096, with EEPROM power-up value. Works with Adafruit_MCP4725 (setVoltage).',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'VOUT', 'A0'],
    color: '#c62828',
    sub: '12-bit DAC',
    props: addressProp(0x60, 0x67, 0x62),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      ctx.add(new MCP4725(n, n.VCC, n.GND, parseInt(p.address, 10), ctx.state('eeprom', () => ({ eeprom: 0 }))));
    },
  }),
  {
    type: 'mcp4921',
    name: 'MCP4921 12-bit SPI DAC',
    category: 'ICs',
    description: 'SPI DAC (DIP-8): 16-bit frames (0x3000 | value), output latched when CS rises; VOUT = VREF × value / 4096. Works with MCP_DAC (MCP4921) or plain SPI.',
    ...dipSize(8),
    pins: dipPins(['VDD', 'CS', 'SCK', 'SDI', 'LDAC', 'VREF', 'AVSS', 'VOUT']),
    electrical(ctx) {
      const n = nodesOf(ctx, ['VDD', 'CS', 'SCK', 'SDI', 'LDAC', 'VREF', 'AVSS', 'VOUT']);
      ctx.add(new Resistor(n.VDD, n.AVSS, 20_000));
      ctx.add(new MCP4921(n, n.VDD, n.AVSS));
    },
    Render: () => <Dip pins={8} label="MCP4921" />,
  },
  moduleDef({
    type: 'ads1118',
    name: 'ADS1118 16-bit SPI ADC + temperature',
    description: '16-bit SPI ADC with PGA and an on-chip temperature sensor (thermocouple cold junction). SPI mode 1. Works with the ADS1118 library (getMilliVolts, getTemperature).',
    pins: ['VDD', 'GND', 'SCLK', 'DIN', 'DOUT', 'CS', 'AIN0', 'AIN1', 'AIN2', 'AIN3'],
    color: '#1f4fa0',
    sub: '16-bit ADC',
    props: { temperature: { type: 'range', label: 'Die temperature', default: 25, min: -40, max: 125, step: 0.5, unit: '°C' } },
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VDD, n.GND, 20_000));
      ctx.add(new ADS1118(n, n.VDD, n.GND, p.temperature));
    },
  }),
  {
    type: 'mcp23017',
    name: 'MCP23017 16-bit I/O expander',
    category: 'ICs',
    description: '16 GPIOs over I²C (0x20–0x27 via A0–A2) with pull-ups. Works with Adafruit_MCP23X17 (pinMode, digitalWrite, digitalRead, readGPIOAB).',
    ...dipSize(28),
    pins: dipPins(['GPB0', 'GPB1', 'GPB2', 'GPB3', 'GPB4', 'GPB5', 'GPB6', 'GPB7', 'VDD', 'VSS', 'NC1', 'SCL', 'SDA', 'NC2', 'A0', 'A1', 'A2', 'RESET', 'INTB', 'INTA', 'GPA0', 'GPA1', 'GPA2', 'GPA3', 'GPA4', 'GPA5', 'GPA6', 'GPA7']),
    props: addressProp(0x20, 0x27),
    electrical(ctx, part) {
      const n = nodesOf(ctx, [...GP, 'VDD', 'VSS', 'SCL', 'SDA']);
      ctx.add(new Resistor(n.VDD, n.VSS, 20_000));
      ctx.add(new MCP23017(n, n.VDD, n.VSS, parseInt(part.props.address, 10)));
    },
    Render: () => <Dip pins={28} label="MCP23017" />,
  },
  moduleDef({
    type: 'pcf8574',
    name: 'PCF8574 8-bit I/O expander',
    description: 'Quasi-bidirectional I²C port (0x20–0x27; PCF8574A 0x38–0x3F): writing 1 makes a pin a weak-high input, 0 drives it low. INT goes low when an input changes. Works with the PCF8574 library.',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT', 'P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'],
    color: '#1d5aa8',
    props: { address: { type: 'select', label: 'I²C address', default: String(0x20), options: [...addrOptions(0x20, 0x27), ...addrOptions(0x38, 0x3f)] } },
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      ctx.add(new PCF857x(n, n.VCC, n.GND, parseInt(p.address, 10), ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']));
    },
  }),
  moduleDef({
    type: 'pcf8575',
    name: 'PCF8575 16-bit I/O expander',
    description: '16 quasi-bidirectional pins over I²C (0x20–0x27), low byte first. Works with the PCF8575 library.',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT', ...Array.from({ length: 8 }, (_, i) => `P0${i}`), ...Array.from({ length: 8 }, (_, i) => `P1${i}`)],
    color: '#1d5aa8',
    props: addressProp(0x20, 0x27),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      ctx.add(new PCF857x(n, n.VCC, n.GND, parseInt(p.address, 10), [...Array.from({ length: 8 }, (_, i) => `P0${i}`), ...Array.from({ length: 8 }, (_, i) => `P1${i}`)]));
    },
  }),
  moduleDef({
    type: 'x9c103',
    name: 'X9C103S / X9C104S digital potentiometer',
    description: '100-tap digital pot: each INC falling edge with CS low moves the wiper (U/D high = towards VH); CS rising with INC high stores the position. Works with X9C10X.',
    pins: ['VCC', 'GND', 'INC', 'UD', 'CS', 'VH', 'VW', 'VL'],
    color: '#2e7d32',
    sub: 'digital pot',
    props: { ohms: { type: 'select', label: 'Value', default: '10000', options: [option('10000', '10 kΩ (X9C103)'), option('100000', '100 kΩ (X9C104)')] } },
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      const st = ctx.state('wiper', () => ({ pos: 0, stored: 0 }));
      ctx.add(new X9C(n, n.VCC, n.GND, Number(p.ohms), st));
      ctx.probe('position', () => st.pos);
    },
  }),
  moduleDef({
    type: 'cd74hc4067',
    name: 'CD74HC4067 16-channel analog multiplexer',
    description: 'S0–S3 select which of C0–C15 connects to SIG (≈ 70 Ω switch) while EN is low. Works with the CD74HC4067 library or plain digitalWrite; read SIG with analogRead.',
    pins: ['VCC', 'GND', 'EN', 'S0', 'S1', 'S2', 'S3', 'SIG', ...C16],
    color: '#c62828',
    build: (ctx, n) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      ctx.add(new Mux16(n, n.VCC, n.GND));
    },
  }),
  moduleDef({
    type: 'at24c256',
    name: 'AT24C256 I²C EEPROM (32 KB)',
    description: '32 KB EEPROM (0x50–0x57): 2-byte addresses, 64-byte pages, ~3 ms write cycle during which it NACKs. Works with I2C_EEPROM or plain Wire. Contents last for the whole simulation session.',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'WP'],
    color: '#1d5aa8',
    sub: '32 KB',
    props: addressProp(0x50, 0x57),
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      const st = ctx.state('mem', () => ({ mem: new Uint8Array(32768).fill(0xff) }));
      ctx.add(new AT24C256(n, n.VCC, n.GND, parseInt(p.address, 10), st.mem));
    },
  }),
  moduleDef({
    type: 'w25q64',
    name: 'W25Q64 SPI flash (8 MB)',
    description: '64 Mbit NOR flash (JEDEC EF 40 17): write-enable, 256-byte page program, 4/32/64 KB and chip erase, busy flag. Works with SPIMemory (SPIFlash) and SerialFlash.',
    pins: ['VCC', 'GND', 'CS', 'DO', 'DI', 'CLK'],
    color: '#212121',
    sub: '8 MB flash',
    build: (ctx, n) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      const st = ctx.state('flash', () => ({ sectors: new Map<number, Uint8Array>() }));
      ctx.add(new W25Q64(n, n.VCC, n.GND, st.sectors));
    },
  }),
  moduleDef({
    type: 'ds1302',
    name: 'DS1302 RTC module',
    description: '3-wire real-time clock (CE/RST, SCLK, IO) with 31 bytes of RAM, write-protect and clock-halt bits. Starts halted until set. Works with Rtc by Makuna (RtcDS1302 + ThreeWire).',
    pins: ['VCC', 'GND', 'CLK', 'DAT', 'RST'],
    color: '#1d5aa8',
    sub: 'RTC',
    build: (ctx, n) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      const st = ctx.state('rtc', () => ({ base: 0, at: 0, running: false }));
      const ram = ctx.state('ram', () => ({ ram: new Uint8Array(31) })).ram;
      ctx.add(new DS1302({ ...n, CE: n.RST, SCLK: n.CLK, IO: n.DAT }, n.VCC, n.GND, st, ram));
    },
  }),
  moduleDef({
    type: 'pcf8563',
    name: 'PCF8563 RTC module',
    description: 'Low-power I²C real-time clock (0x51) with the VL "time not valid" flag set until the time is written. Works with RTClib (RTC_PCF8563).',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT', 'CLKOUT'],
    color: '#1d5aa8',
    sub: 'RTC',
    build: (ctx, n) => {
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      ctx.add(new PCF8563(n, n.VCC, n.GND, ctx.state('rtc', () => ({ base: 0, at: 0, running: true, vl: true }))));
    },
  }),
];
