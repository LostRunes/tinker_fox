// Current/voltage sensing and the MAX30102 pulse oximeter.
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { Resistor, type Stamper, at } from '../../sim/solver';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

function Board({ w, h, color, title, sub, pins }: { w: number; h: number; color: string; title: string; sub?: string; pins: string[] }) {
  return (
    <g>
      <rect x={0} y={0} width={w} height={h - 8} rx={3} fill={color} />
      <text x={w / 2} y={11} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>{title}</text>
      {sub && <text x={w / 2} y={19} fontSize={4} fill="#ffffffcc" textAnchor="middle" fontFamily={FONT}>{sub}</text>}
      {pins.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} ${h - 8} V${h}`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={h - 11} fontSize={3.2} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  );
}

/** I²C device with 16-bit registers (pointer byte, then MSB-first data). */
class Reg16Device extends PinDevice implements I2CTarget {
  protected pointer = 0;
  private written: number[] = [];
  private readHigh = true;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(nodes, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cStart() {
    this.written = [];
    this.readHigh = true;
  }
  i2cWrite(b: number) {
    this.written.push(b);
    if (this.written.length === 1) this.pointer = b;
    else if (this.written.length === 3) this.write16(this.pointer, (this.written[1] << 8) | this.written[2]);
    return true;
  }
  i2cRead() {
    const v = this.read16(this.pointer) & 0xffff;
    const out = this.readHigh ? v >> 8 : v & 0xff;
    this.readHigh = !this.readHigh;
    return out;
  }
  protected write16(_reg: number, _v: number) {}
  protected read16(_reg: number) {
    return 0;
  }
}

// ── INA219 ──────────────────────────────────────────────────────────────────
class INA219 extends Reg16Device {
  private config = 0x399f;
  private cal = 0;
  private vShunt = 0;
  private vBus = 0;
  update(v: Float64Array) {
    this.vShunt = at(v, this.nodes['VIN+']) - at(v, this.nodes['VIN-']);
    this.vBus = at(v, this.nodes['VIN-']) - at(v, this.gnd);
    return super.update(v);
  }
  protected write16(reg: number, v: number) {
    if (reg === 0) this.config = v & 0x7fff;
    if (reg === 5) this.cal = v & 0xfffe;
  }
  protected read16(reg: number) {
    const shunt = Math.max(-32768, Math.min(32767, Math.round(this.vShunt / 10e-6)));
    const bus = Math.max(0, Math.min(8191, Math.round(this.vBus / 4e-3)));
    const current = Math.max(-32768, Math.min(32767, Math.round((shunt * this.cal) / 4096)));
    if (reg === 0) return this.config;
    if (reg === 1) return shunt & 0xffff;
    if (reg === 2) return (bus << 3) | 0x2;
    if (reg === 3) return Math.round((Math.abs(current) * bus) / 5000) & 0xffff;
    if (reg === 4) return current & 0xffff;
    if (reg === 5) return this.cal;
    return 0;
  }
}

const INA_PINS = ['VCC', 'GND', 'SCL', 'SDA', 'VIN+', 'VIN-'];
export const ina219: ComponentDef = {
  type: 'ina219',
  name: 'INA219 current / power monitor',
  category: 'Sensors',
  description: 'High-side current sensor (0.1 Ω shunt between VIN+ and VIN−) with bus voltage, on I²C 0x40. Works with Adafruit_INA219.',
  width: 70,
  height: 50,
  pins: INA_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: { address: { type: 'select', label: 'I²C address', default: '64', options: [option('64', '0x40'), option('65', '0x41'), option('68', '0x44'), option('69', '0x45')] } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, INA_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    ctx.add(new Resistor(n['VIN+'], n['VIN-'], 0.1));
    ctx.add(new INA219(n, n.VCC, n.GND, parseInt(part.props.address, 10)));
  },
  Render: () => <Board w={70} h={50} color="#5e35b1" title="INA219" sub="0.1 Ω shunt" pins={INA_PINS} />,
};

// ── ACS712 Hall current sensor ──────────────────────────────────────────────
class ACS712Output {
  constructor(readonly n: Record<string, number>, readonly sens: number, readonly rs: number) {}
  stamp(s: Stamper) {
    const { n } = this;
    const g = 1 / 100;
    const k = this.sens / this.rs;
    const vo = s.v(n.OUT);
    const vg = s.v(n.GND);
    const vc = s.v(n.VCC);
    const vp = s.v(n['IP+']);
    const vm = s.v(n['IP-']);
    // OUT = VCC/2 + sensitivity × I, I = (IP+ − IP−) / R_shunt
    const i = g * (vo - vg - 0.5 * (vc - vg) - k * (vp - vm));
    const row = [g, -g + 0.5 * g, -0.5 * g, -g * k, g * k];
    s.device([n.OUT, n.GND, n.VCC, n['IP+'], n['IP-']], [i, -i, 0, 0, 0], [row, row.map((x) => -x), [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], [vo, vg, vc, vp, vm]);
  }
}

const ACS_PINS = ['VCC', 'OUT', 'GND'];
function acs712(amps: 5 | 20 | 30): ComponentDef {
  const sens = { 5: 0.185, 20: 0.1, 30: 0.066 }[amps];
  return {
    type: `acs712-${amps}a`,
    name: `ACS712 current sensor (${amps} A)`,
    category: 'Sensors',
    description: `Hall-effect current sensor: OUT = VCC/2 + ${sens * 1000} mV/A for current flowing IP+ → IP−. Read with analogRead().`,
    width: 80,
    height: 50,
    pins: [...ACS_PINS.map((id, i) => ({ id, x: 30 + i * 10, y: 50 })), { id: 'IP+', x: 0, y: 10, label: 'Current in (IP+)' }, { id: 'IP-', x: 0, y: 30, label: 'Current out (IP−)' }],
    electrical(ctx) {
      const n = nodesOf(ctx, [...ACS_PINS, 'IP+', 'IP-']);
      const rs = 0.0012;
      ctx.add(new Resistor(n['IP+'], n['IP-'], rs));
      ctx.add(new Resistor(n.VCC, n.GND, 500));
      ctx.add(new ACS712Output(n, sens, rs));
    },
    Render: () => (
      <g>
        <rect x={0} y={0} width={80} height={42} rx={3} fill="#c62828" />
        <rect x={0} y={4} width={14} height={32} fill="#1565c0" />
        <text x={16} y={13} fontSize={3.4} fill="#fff">IP+</text>
        <text x={16} y={33} fontSize={3.4} fill="#fff">IP−</text>
        <rect x={34} y={10} width={16} height={14} fill="#111" />
        <text x={56} y={20} fontSize={4.5} fill="#fff" fontFamily={FONT} fontWeight={800}>ACS712</text>
        <text x={56} y={27} fontSize={3.6} fill="#fff">{amps}A</text>
        {ACS_PINS.map((p, i) => (
          <g key={p}>
            <path d={`M${30 + i * 10} 42 V50`} stroke={LEG} strokeWidth={1.4} />
            <text x={30 + i * 10} y={39} fontSize={3.2} fill="#fff" textAnchor="middle">{p}</text>
          </g>
        ))}
      </g>
    ),
  };
}

// ── 0–25 V voltage sensor module ────────────────────────────────────────────
export const voltageSensor: ComponentDef = {
  type: 'voltage-sensor-25v',
  name: 'Voltage sensor module (0–25 V)',
  category: 'Sensors',
  description: '30 kΩ / 7.5 kΩ divider: S = input / 5. Measure up to 25 V with a 5 V ADC.',
  width: 70,
  height: 50,
  pins: [
    { id: 'VCC', x: 0, y: 10, label: 'Measured voltage +' },
    { id: 'GND', x: 0, y: 30, label: 'Measured voltage −' },
    { id: 'S', x: 40, y: 50, label: 'Signal (÷5)' },
    { id: '+', x: 50, y: 50, label: 'Not connected' },
    { id: '-', x: 60, y: 50, label: 'Ground' },
  ],
  internal: [['GND', '-']],
  electrical(ctx) {
    ctx.add(new Resistor(ctx.node('VCC'), ctx.node('S'), 30000));
    ctx.add(new Resistor(ctx.node('S'), ctx.node('GND'), 7500));
  },
  Render: () => (
    <g>
      <rect x={0} y={0} width={70} height={42} rx={3} fill="#c62828" />
      <rect x={0} y={4} width={14} height={32} fill="#1565c0" />
      <text x={40} y={16} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>0–25V</text>
      {['S', '+', '−'].map((p, i) => (
        <g key={p}>
          <path d={`M${40 + i * 10} 42 V50`} stroke={LEG} strokeWidth={1.4} />
          <text x={40 + i * 10} y={39} fontSize={3.4} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  ),
};

// ── MAX30102 pulse oximeter ─────────────────────────────────────────────────
const SAMPLE_RATES = [50, 100, 200, 400, 800, 1000, 1600, 3200];

class MAX30102 extends PinDevice implements I2CTarget {
  private regs = new Uint8Array(256);
  private ptr = 0;
  private first = true;
  private t0 = 0;
  private consumed = 0;
  private byteInSample = 0;
  private sample: number[] = [];

  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly bpm: number, readonly finger: boolean, readonly spo2: number) {
    super(nodes, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    this.regs[0xff] = 0x15;
    this.regs[0xfe] = 0x03;
  }
  addresses() {
    return [0x57];
  }
  private activeLeds() {
    const mode = this.regs[0x09] & 0x07;
    return mode === 0x02 ? 1 : mode === 0x07 ? 3 : 2;
  }
  private rate() {
    const sr = SAMPLE_RATES[(this.regs[0x0a] >> 2) & 7];
    const avg = 1 << ((this.regs[0x08] >> 5) & 7);
    return sr / Math.min(avg, 32);
  }
  private produced() {
    return Math.floor((this.host.now() - this.t0) * this.rate());
  }
  private resetFifo() {
    this.t0 = this.host?.now() ?? 0;
    this.consumed = 0;
    this.byteInSample = 0;
  }
  /** Synthetic photoplethysmogram: systolic peak plus dicrotic wave. */
  private ppg(k: number): number[] {
    if (!this.finger) return [300, 200, 0];
    const t = k / this.rate();
    const x = (t * this.bpm) / 60 % 1;
    const pulse = Math.exp(-(((x - 0.15) / 0.07) ** 2)) + 0.4 * Math.exp(-(((x - 0.42) / 0.1) ** 2));
    // Lower SpO2 → relatively more red absorption (ratio R ≈ (110 − SpO2) / 25).
    const ratio = Math.max(0.3, (110 - this.spo2) / 25);
    const ir = 110000 - 1500 * pulse;
    const red = 85000 - 1500 * pulse * ratio * (85000 / 110000);
    return [Math.round(red), Math.round(ir), 0];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.ptr = b;
      this.first = false;
      return true;
    }
    this.regs[this.ptr] = b;
    if (this.ptr === 0x09 && b & 0x40) {
      this.regs.fill(0, 0, 0xfe);
      this.resetFifo();
    }
    if (this.ptr === 0x04 || this.ptr === 0x06) this.resetFifo();
    if (this.ptr === 0x21 && b & 1) {
      this.regs[0x1f] = 31;
      this.regs[0x20] = 4; // 31.25 °C (skin)
      this.regs[0x21] = 0;
      this.regs[0x01] |= 0x02;
    }
    this.ptr = (this.ptr + 1) & 0xff;
    return true;
  }
  i2cRead() {
    const r = this.ptr;
    if (r === 0x07) return this.fifoByte(); // FIFO_DATA does not auto-increment
    this.ptr = (r + 1) & 0xff;
    const produced = this.produced();
    if (produced - this.consumed > 32) this.consumed = produced - 32;
    if (r === 0x04) return produced & 0x1f;
    if (r === 0x06) return this.consumed & 0x1f;
    if (r === 0x05) return 0;
    if (r === 0x00) return produced > this.consumed ? 0x40 : 0;
    return this.regs[r];
  }
  private fifoByte() {
    const per = this.activeLeds() * 3;
    if (this.byteInSample === 0) {
      const vals = this.ppg(this.consumed);
      this.sample = vals.slice(0, this.activeLeds()).flatMap((v) => [(v >> 16) & 0x03, (v >> 8) & 0xff, v & 0xff]);
    }
    const b = this.sample[this.byteInSample++];
    if (this.byteInSample === per) {
      this.byteInSample = 0;
      this.consumed++;
    }
    return b;
  }
}

const MAX_PINS = ['VIN', 'SCL', 'SDA', 'INT', 'IRD', 'RD', 'GND'];
export const max30102: ComponentDef = {
  type: 'max30102',
  name: 'MAX30102 pulse oximeter & heart rate',
  category: 'Sensors',
  description: 'Red + IR optical sensor on I²C (0x57) producing a realistic pulse waveform for the set heart rate and SpO₂. Works with the SparkFun MAX3010x library.',
  width: 70,
  height: 60,
  pins: MAX_PINS.map((id, i) => ({ id, x: i * 10, y: 60 })),
  props: {
    finger: { type: 'boolean', label: 'Finger on sensor', default: true },
    bpm: { type: 'range', label: 'Heart rate', default: 72, min: 30, max: 200, step: 1, unit: 'bpm' },
    spo2: { type: 'range', label: 'SpO₂', default: 98, min: 70, max: 100, step: 1, unit: '%' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, MAX_PINS);
    ctx.add(new Resistor(n.VIN, n.GND, 5000));
    ctx.add(new MAX30102(n, n.VIN, n.GND, part.props.bpm, !!part.props.finger, part.props.spo2));
  },
  Render: ({ part }) => (
    <g>
      <rect x={-6} y={0} width={72} height={52} rx={4} fill="#5e35b1" />
      <rect x={20} y={12} width={20} height={14} rx={2} fill="#111" />
      <circle cx={25} cy={19} r={2.5} fill={part.props.finger ? '#ff3b2f' : '#4a1512'} />
      <circle cx={35} cy={19} r={2.5} fill="#222" />
      <text x={30} y={36} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>MAX30102</text>
      <text x={30} y={43} fontSize={3.6} fill="#ffffffcc" textAnchor="middle">{part.props.bpm} bpm</text>
      {MAX_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${i * 10} 52 V60`} stroke={LEG} strokeWidth={1.4} />
          <text x={i * 10} y={50} fontSize={3} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  ),
};

export const SENSORS3: ComponentDef[] = [ina219, acs712(5), acs712(20), acs712(30), voltageSensor, max30102];
