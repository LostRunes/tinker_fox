// Batch 9: AM2301, microphone modules, GY-US42 / MaxBotix / URM09 / underwater ultrasonics,
// GP2Y1010 dust, Elechouse VR3 voice module, SN75176, VN920, LM3914, ADC0804, ADC0808/0809,
// LF398, UM66 / UM3561 tone ICs, TBA810, timer / ESP-01S / 433 MHz relay modules and motor shields
// (Adafruit v1 74HC595 + L293D, v2 PCA9685 + TB6612, NodeMCU L293D, MC33886).
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { OpAmp, Ratiometric, Regulator } from '../../sim/devices';
import { type Element, Resistor, type Stamper, at } from '../../sim/solver';
import { Dip, To92, dipPins, dipSize, to92Pins } from '../packages';
import { LEG } from '../common';
import { Board, FONT, headerPins, nodesOf } from './sensors';
import { dht22 } from './sensors';
import { waveModule } from './sensors4';
import { clamp, range } from './sensors-i2c';
import { UartDevice } from './uart';
import { AnalogOutDevice } from './io-chips';
import { MAX485 } from './sensors-wave8';
import { Proto1Decoder, listeners } from './rf433';
import { relayModule } from './actuators';
import { HBridge, type HalfBridge } from './actuators2';
import { bridge } from './actuators3';
import { PCA9685 } from './bus-devices';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

export function simpleDef(o: { type: string; name: string; description: string; pins: string[]; props?: ComponentDef['props']; color: string; category?: string; summary: (p: Record<string, any>) => string; build: (ctx: ElecContext, n: N, p: Record<string, any>) => void }): ComponentDef {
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

export function dipPart(type: string, name: string, description: string, names: string[], label: string, electrical: ComponentDef['electrical'], props?: ComponentDef['props']): ComponentDef {
  return { type, name, category: 'ICs', description, ...dipSize(names.length), pins: dipPins(names), props, electrical, Render: () => <Dip pins={names.length} label={label} /> };
}

// ── Simple clones ───────────────────────────────────────────────────────────
const am2301: ComponentDef = { ...dht22, type: 'am2301', name: 'AM2301 / AM2120 encased RH/T probe', description: 'Wired DHT21-class probe (same single-wire format as the DHT22). Works with the DHT library as DHT21/DHT22.' };

const MICS = [
  waveModule({
    type: 'max9813h',
    name: 'MAX9813H microphone amplifier (CJMCU-9813)',
    description: 'Electret mic with a fixed-gain (20 dB) amplifier: OUT is the audio around VCC/2 (a 440 Hz tone whose loudness you set).',
    quantity: { label: 'Loudness', unit: 'dB', min: 30, max: 110, default: 70 },
    wave: (t, db) => 0.5 + 0.45 * Math.min(1, Math.pow(10, (db - 104) / 20) * 10) * Math.sin(2 * Math.PI * 440 * t),
    maxDt: 1 / 20000,
    color: '#1d5aa8',
  }),
  waveModule({
    type: 'mcp6022-mic',
    name: 'MCP6022 silicon MEMS microphone module',
    description: 'MEMS mic with a rail-to-rail MCP6022 amplifier: OUT is the audio around VCC/2 (a 440 Hz tone whose loudness you set).',
    quantity: { label: 'Loudness', unit: 'dB', min: 30, max: 110, default: 70 },
    wave: (t, db) => 0.5 + 0.48 * Math.min(1, Math.pow(10, (db - 100) / 20) * 10) * Math.sin(2 * Math.PI * 440 * t),
    maxDt: 1 / 20000,
    color: '#6a1b9a',
  }),
];

// ── GY-US42 (I²C) ───────────────────────────────────────────────────────────
class GYUS42 extends PinDevice implements I2CTarget {
  private result = 0;
  private readyAt = 0;
  private pos = 0;
  constructor(n: N, vcc: number, gnd: number, readonly cm: number) {
    super(n, vcc, gnd, { vmin: 3 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    // Busy while ranging: the module stops answering for ~70 ms.
    return this.host && this.host.now() < this.readyAt ? [] : [0x70];
  }
  i2cStart(_a: number, write: boolean) {
    if (!write) this.pos = 0;
  }
  i2cWrite(b: number) {
    if (b === 0x51) {
      this.result = clamp(Math.round(this.cm), 0, 720);
      this.readyAt = this.host.now() + 0.07;
    }
    return true;
  }
  i2cRead() {
    return [this.result >> 8, this.result & 0xff][this.pos++] ?? 0;
  }
}

// ── MaxBotix HRLV / HRXL (analog, pulse width, inverted serial) ─────────────
class MaxBotix extends UartDevice {
  constructor(n: N, vcc: number, gnd: number, readonly mm: number) {
    super(n, vcc, gnd, 'RX', 'TX', 9600, { outputs: ['PW'], vmin: 2.5 });
  }
  /** The serial output is RS-232 format at TTL levels, inverted. */
  drive(pin: string, value: boolean | 'z') {
    super.drive(pin, pin === 'TX' && value !== 'z' ? !value : value);
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.drive('TX', true);
    this.drive('PW', false);
    this.flush();
    this.after(0.05, () => this.cycle());
  }
  private cycle() {
    if (!this.powered) return;
    const mm = clamp(Math.round(this.mm), 300, 5000);
    this.drive('PW', true);
    this.flush();
    this.after(mm * 1e-6, () => {
      this.drive('PW', false);
      this.flush();
      // The serial reading follows the pulse.
      this.send(`R${String(mm).padStart(4, '0')}\r`);
    });
    this.after(0.1, () => this.cycle());
  }
}

// ── DFRobot A02-style UART ultrasonic ───────────────────────────────────────
class UartRanger extends UartDevice {
  constructor(n: N, vcc: number, gnd: number, readonly mm: number) {
    super(n, vcc, gnd, 'RX', 'TX', 9600, { vmin: 3 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.1, () => this.frame());
  }
  private frame() {
    if (!this.powered) return;
    const mm = clamp(Math.round(this.mm), 0, 0xffff);
    const f = [0xff, mm >> 8, mm & 0xff];
    this.send([...f, f.reduce((a, b) => a + b, 0) & 0xff]);
    this.after(0.1, () => this.frame());
  }
}

// ── Sharp GP2Y1010AU0F dust sensor ──────────────────────────────────────────
class GP2Y1010 extends AnalogOutDevice {
  constructor(n: N, vcc: number, gnd: number, readonly mgm3: number) {
    super(n, vcc, gnd, { inputs: ['LED'], vmin: 4.5 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'LED') return;
    // The IR LED is on while its pin is LOW; Vo ≈ 0.6 V + 5 V per mg/m³ only during the pulse.
    const v = level ? 0.05 : Math.min(3.8, 0.6 + 5 * this.mgm3);
    this.setOut('VO', v / 5, this.vcc, 200);
    this.flush();
  }
  protected onPower(on: boolean) {
    if (on) {
      this.setOut('VO', 0.01, this.vcc, 200);
      this.flush();
    }
  }
}

// ── Elechouse Voice Recognition Module V3 ───────────────────────────────────
class VR3 extends UartDevice {
  private buf: number[] = [];
  private loaded: number[] = [];
  constructor(n: N, vcc: number, gnd: number, readonly st: { heard: number }, readonly spoken: number, readonly record: number) {
    super(n, vcc, gnd, 'RXD', 'TXD', 9600, { vmin: 4.5 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (!on || this.spoken <= this.st.heard) return;
    const times = this.spoken - this.st.heard;
    this.st.heard = this.spoken;
    for (let i = 0; i < times; i++) this.after(0.4 + i * 0.4, () => this.frame([0x0d, 0x00, 0xff, this.record, 0x00, 0x00]));
  }
  private frame(body: number[]) {
    this.send([0xaa, body.length + 1, ...body, 0x0a]);
  }
  protected onByte(b: number) {
    if (!this.buf.length && b !== 0xaa) return;
    this.buf.push(b);
    if (this.buf.length < 2 || this.buf.length < this.buf[1] + 2) return;
    const [, , cmd, ...rest] = this.buf;
    const data = rest.slice(0, -1);
    this.buf = [];
    if (cmd === 0x31) {
      this.loaded = [];
      this.after(0.01, () => this.frame([0x31, 0x00]));
    } else if (cmd === 0x30) {
      this.loaded.push(...data);
      this.after(0.01, () => this.frame([0x30, data.length, ...data.flatMap((r) => [r, 0x00])]));
    } else if (cmd === 0x01) this.after(0.01, () => this.frame([0x01, ...Array(11).fill(0)]));
  }
}

// ── VN920 high-side switch ──────────────────────────────────────────────────
class VN920 extends PinDevice {
  constructor(n: N, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['IN'], outputs: ['STAT'], openDrain: ['STAT'], vmin: 5, thresholds: [1.25, 3.25] });
  }
  protected onEdge() {
    this.markChanged();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (this.powered && this.level('IN')) s.conductance(this.nodes.VCC, this.nodes.OUT, 1 / 0.016);
  }
  protected stateKey() {
    return this.level('IN') ? 'on' : 'off';
  }
}

// ── LM3914 dot/bar display driver ───────────────────────────────────────────
/** Ten LED current sinks driven by comparing SIG with the RLO–RHI divider (bar or dot). */
class LM3914Core implements Element {
  nonlinear = true;
  constructor(
    readonly sig: number,
    readonly lo: number,
    readonly hi: number,
    readonly mode: number,
    readonly vplus: number,
    readonly vminus: number,
    readonly leds: number[],
    readonly amps = 0.01,
  ) {}
  stamp(s: Stamper) {
    const v = s.v(this.sig);
    const vlo = s.v(this.lo);
    const vhi = s.v(this.hi);
    const bar = s.v(this.mode) > s.v(this.vplus) - 0.5;
    const lit = this.leds.map((_, i) => v > vlo + ((i + 1) / 10) * (vhi - vlo) - (vhi - vlo) / 20);
    const top = lit.lastIndexOf(true);
    this.leds.forEach((node, i) => {
      const on = bar ? lit[i] : i === top;
      if (!on) {
        s.conductance(node, this.vminus, 1e-9);
        return;
      }
      // Regulated sink into V−: ~10 mA once the output has more than ~0.2 V across it.
      const vn = s.v(this.vminus);
      const vo = s.v(node) - vn;
      const th = Math.tanh(Math.max(0, vo) / 0.2);
      const g = vo > 0 ? (this.amps * (1 - th * th)) / 0.2 + 1e-9 : 1e-9;
      const sink = this.amps * th + 1e-9 * vo;
      s.device([node, this.vminus], [sink, -sink], [[g, -g], [-g, g]], [s.v(node), vn]);
    });
  }
}

const LM3914_PINS = ['LED1', 'V-', 'V+', 'RLO', 'SIG', 'RHI', 'REFOUT', 'REFADJ', 'MODE', 'LED10', 'LED9', 'LED8', 'LED7', 'LED6', 'LED5', 'LED4', 'LED3', 'LED2'];
const lm3914 = dipPart(
  'lm3914',
  'LM3914 dot/bar display driver',
  'Ten comparators against a divider from RLO to RHI drive ten LED sinks (~10 mA each): MODE to V+ gives a bar, open/low a moving dot. REF OUT sits 1.25 V above REF ADJ — tie RHI to REF OUT and RLO to ground for a 0–1.25 V scale.',
  LM3914_PINS,
  'LM3914',
  (ctx) => {
    const n = nodesOf(ctx, LM3914_PINS);
    ctx.add(new Resistor(n['V+'], n['V-'], 5000));
    ctx.add(new Regulator(n['V+'], n.REFADJ, n.REFOUT, 1.25, 1.5));
    ctx.add(new Resistor(n.RHI, n.RLO, 10_000));
    ctx.add(new Resistor(n.MODE, n['V-'], 200_000));
    ctx.add(new LM3914Core(n.SIG, n.RLO, n.RHI, n.MODE, n['V+'], n['V-'], Array.from({ length: 10 }, (_, i) => n[`LED${i + 1}`])));
  },
);

// ── ADC0804 ─────────────────────────────────────────────────────────────────
const DB = Array.from({ length: 8 }, (_, i) => `DB${i}`);
class ADC0804 extends PinDevice {
  private vin = 0;
  private vref2 = 0;
  private result = 0;
  constructor(n: N, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['CS', 'RD', 'WR'], outputs: [...DB, 'INTR'], vmin: 4.5 });
  }
  update(v: Float64Array) {
    this.vin = at(v, this.nodes['VIN+']) - at(v, this.nodes['VIN-']);
    this.vref2 = at(v, this.nodes['VREF/2']) - at(v, this.nodes.AGND);
    return super.update(v);
  }
  protected onPower(on: boolean) {
    if (on) {
      this.drive('INTR', true);
      this.flush();
    }
  }
  protected onEdge(pin: string, level: boolean) {
    const cs = !this.level('CS');
    if (pin === 'WR' && level && cs) {
      // Conversion starts when WR rises; INTR falls ~100 µs later.
      this.drive('INTR', true);
      this.flush();
      const span = this.vref2 > 0.1 ? 2 * this.vref2 : this.supply;
      const code = clamp(Math.round((this.vin / span) * 255), 0, 255);
      this.after(100e-6, () => {
        this.result = code;
        this.drive('INTR', false);
        this.flush();
      });
    }
    if (pin === 'RD' || pin === 'CS') {
      const reading = cs && !this.level('RD');
      DB.forEach((p, i) => this.drive(p, reading ? ((this.result >> i) & 1) === 1 : 'z'));
      if (reading) this.drive('INTR', true);
      this.flush();
    }
  }
}
const ADC0804_PINS = ['CS', 'RD', 'WR', 'CLKIN', 'INTR', 'VIN+', 'VIN-', 'AGND', 'VREF/2', 'DGND', 'DB7', 'DB6', 'DB5', 'DB4', 'DB3', 'DB2', 'DB1', 'DB0', 'CLKR', 'VCC'];
const adc0804 = dipPart(
  'adc0804',
  'ADC0804 8-bit ADC',
  'Single-channel parallel ADC (DIP-20): with CS low, a WR pulse starts a conversion, INTR goes low when done (~100 µs), and RD low puts the result on DB0–DB7. Span is 2 × VREF/2 (VCC when VREF/2 is open). The clock RC is internal here.',
  ADC0804_PINS,
  'ADC0804',
  (ctx) => {
    const n = nodesOf(ctx, ADC0804_PINS);
    ctx.add(new Resistor(n.VCC, n.DGND, 5000));
    ctx.add(new Resistor(n.AGND, n.DGND, 0.01));
    ctx.add(new ADC0804(n, n.VCC, n.DGND));
  },
);

// ── ADC0808 / ADC0809 ───────────────────────────────────────────────────────
const D8 = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];
class ADC0808 extends PinDevice {
  private addr = 0;
  private result = 0;
  private readonly volts = new Array(8).fill(0);
  private vref = [5, 0];
  constructor(n: N, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['ALE', 'START', 'OE', 'ADDA', 'ADDB', 'ADDC'], outputs: [...D8, 'EOC'], vmin: 4.5 });
  }
  update(v: Float64Array) {
    for (let i = 0; i < 8; i++) this.volts[i] = at(v, this.nodes[`IN${i}`]);
    this.vref = [at(v, this.nodes['VREF+']), at(v, this.nodes['VREF-'])];
    return super.update(v);
  }
  protected onPower(on: boolean) {
    if (on) {
      this.drive('EOC', true);
      this.flush();
    }
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'ALE' && level) this.addr = (this.level('ADDA') ? 1 : 0) | (this.level('ADDB') ? 2 : 0) | (this.level('ADDC') ? 4 : 0);
    else if (pin === 'START' && !level) {
      // Conversion runs after START falls: EOC low for ~100 µs (8 clocks × 8 bits at 640 kHz).
      this.drive('EOC', false);
      this.flush();
      const [hi, lo] = this.vref;
      const code = clamp(Math.round(((this.volts[this.addr] - lo) / Math.max(0.1, hi - lo)) * 255), 0, 255);
      this.after(100e-6, () => {
        this.result = code;
        this.drive('EOC', true);
        this.out();
      });
    } else if (pin === 'OE') this.out();
  }
  private out() {
    const oe = this.level('OE');
    D8.forEach((p, i) => this.drive(p, oe ? ((this.result >> i) & 1) === 1 : 'z'));
    this.flush();
  }
}
const ADC0808_PINS = ['IN3', 'IN4', 'IN5', 'IN6', 'IN7', 'START', 'EOC', 'D3', 'OE', 'CLOCK', 'VCC', 'VREF+', 'GND', 'D1', 'D2', 'VREF-', 'D0', 'D4', 'D5', 'D6', 'D7', 'ALE', 'ADDC', 'ADDB', 'ADDA', 'IN0', 'IN1', 'IN2'];
const adc0808 = dipPart(
  'adc0808',
  'ADC0808 / ADC0809 8-channel ADC',
  '8-bit, 8-input parallel ADC (DIP-28; the ADC0809 module is the same chip): set ADD A–C and pulse ALE to pick a channel, pulse START, wait for EOC to go high, then OE high puts the result on D0–D7 (D7 = 2⁻¹ MSB). The CLOCK input is assumed running.',
  ADC0808_PINS,
  'ADC0808',
  (ctx) => {
    const n = nodesOf(ctx, ADC0808_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    ctx.add(new ADC0808(n, n.VCC, n.GND));
  },
);

// ── LF398 sample-and-hold ───────────────────────────────────────────────────
class LF398 extends PinDevice {
  private held = 0;
  private vin = 0;
  constructor(n: N, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['LOGIC'], vmin: 8, thresholds: [1.2, 1.6] });
  }
  update(v: Float64Array) {
    this.vin = at(v, this.nodes.IN) - at(v, this.gnd);
    return super.update(v);
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'LOGIC' && !level) {
      this.held = this.vin;
      this.markChanged();
    } else if (pin === 'LOGIC') this.markChanged();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    const out = this.nodes.OUT;
    const g = 1 / 1;
    if (this.level('LOGIC')) {
      // Sample: OUT follows IN.
      const vo = s.v(out);
      const vi = s.v(this.nodes.IN);
      const i = g * (vo - vi);
      s.device([out, this.nodes.IN], [i, 0], [[g, -g], [0, 0]], [vo, vi]);
    } else s.source(out, this.gnd, this.held, 1);
  }
  protected stateKey() {
    return this.level('LOGIC') ? 'S' : `H${this.held.toFixed(4)}`;
  }
}
const LF398_PINS = ['V+', 'OFFSET', 'IN', 'V-', 'CH', 'OUT', 'REF', 'LOGIC'];
const lf398 = dipPart(
  'lf398',
  'LF398 sample-and-hold amplifier',
  'While LOGIC is high (above REF + 1.4 V) OUT follows IN; when LOGIC falls, OUT holds the last value (the hold capacitor on CH is treated as ideal). ±5–18 V supply.',
  LF398_PINS,
  'LF398',
  (ctx) => {
    const n = nodesOf(ctx, LF398_PINS);
    ctx.add(new Resistor(n['V+'], n['V-'], 5000));
    ctx.add(new LF398(n, n['V+'], n.REF));
  },
);

// ── UM66 melody / UM3561 siren ──────────────────────────────────────────────
/** Plays a looping list of [frequency Hz (0 = rest), seconds] as a square wave on OUT. */
class ToneSeq extends PinDevice {
  private level2 = false;
  private noteEnd = 0;
  private idx = 0;
  constructor(n: N, vcc: number, gnd: number, readonly seq: () => [number, number][], vmin: number) {
    super(n, vcc, gnd, { outputs: ['OUT'], vmin, rout: 300 });
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.idx = 0;
    this.noteEnd = this.host.now();
    this.tick();
  }
  private tick() {
    if (!this.powered) return;
    const now = this.host.now();
    const notes = this.seq();
    if (now >= this.noteEnd) {
      this.idx = (this.idx + 1) % notes.length;
      this.noteEnd = now + notes[this.idx][1];
    }
    const f = notes[this.idx][0];
    if (f <= 0) {
      this.drive('OUT', false);
      this.flush();
      this.after(Math.max(1e-4, this.noteEnd - now), () => this.tick());
      return;
    }
    this.level2 = !this.level2;
    this.drive('OUT', this.level2);
    this.flush();
    this.after(0.5 / f, () => this.tick());
  }
}

const JINGLE: [number, number][] = [
  [659, 0.2], [659, 0.2], [659, 0.4], [659, 0.2], [659, 0.2], [659, 0.4], [659, 0.2], [784, 0.2], [523, 0.3], [587, 0.1], [659, 0.6], [0, 0.4],
];
const um66: ComponentDef = {
  type: 'um66',
  name: 'UM66 melody generator',
  category: 'ICs',
  description: 'Musical-greeting-card chip in TO-92: power it from 1.5–3 V and OUT plays a looping tune as a square wave — drive a piezo or speaker through a transistor.',
  width: 40,
  height: 40,
  pins: to92Pins(['OUT', 'VDD', 'GND'], ['Output', 'VDD (+)', 'Ground']),
  electrical(ctx) {
    const n = nodesOf(ctx, ['OUT', 'VDD', 'GND']);
    ctx.add(new Resistor(n.VDD, n.GND, 20_000));
    ctx.add(new ToneSeq(n, n.VDD, n.GND, () => JINGLE, 1.3));
  },
  Render: () => <To92 label="UM66" pins={['OUT', 'VDD', 'GND']} />,
};

const UM3561_PINS = ['SEL2', 'GND', 'OUT', 'NC', 'VDD', 'SEL1', 'OSC1', 'OSC2'];
const um3561 = dipPart(
  'um3561',
  'UM3561 siren generator',
  'Three-tone siren IC (DIP-8): SEL1/SEL2 pick police, fire engine, ambulance or machine-gun sound on OUT. The oscillator resistor is assumed (220 kΩ). 3 V.',
  UM3561_PINS,
  'UM3561',
  (ctx) => {
    const n = nodesOf(ctx, UM3561_PINS);
    ctx.add(new Resistor(n.VDD, n.GND, 20_000));
    let dev: ToneSeq | null = null;
    const seq = (): [number, number][] => {
      const s1 = dev?.level('SEL1') ?? false;
      const s2 = dev?.level('SEL2') ?? false;
      if (s1 && !s2) return [[800, 0.25], [500, 0.25]]; // fire engine
      if (!s1 && s2) return [[950, 0.4], [650, 0.4]]; // ambulance
      if (s1 && s2) return [[600, 0.03], [0, 0.03]]; // machine gun
      return Array.from({ length: 12 }, (_, i) => [600 + i * 60, 0.05] as [number, number]); // police wail
    };
    dev = new (class extends ToneSeq {
      constructor() {
        super(n, n.VDD, n.GND, seq, 2);
        Object.assign(this.opts, { inputs: ['SEL1', 'SEL2'] });
      }
    })();
    ctx.add(dev);
  },
);

// ── TBA810 power amplifier ──────────────────────────────────────────────────
const TBA_PINS = ['VS', 'BOOT', 'NC1', 'NC2', 'NC3', 'IN-', 'NC4', 'IN+', 'GND', 'NC5', 'GND2', 'OUT'];
const tba810 = dipPart(
  'tba810',
  'TBA810 / CTC810 audio power amplifier',
  'Classic 7 W audio power amp as a high-current op-amp: set the gain with a feedback network from OUT to IN− (e.g. 56 Ω / 1 kΩ ≈ ×20) and couple the speaker through a large capacitor. 4–20 V single supply.',
  TBA_PINS,
  'TBA810',
  (ctx) => {
    const n = nodesOf(ctx, TBA_PINS);
    ctx.add(new Resistor(n.GND, n.GND2, 0.01));
    ctx.add(new Resistor(n.VS, n.GND, 1000));
    ctx.add(new OpAmp(n['IN+'], n['IN-'], n.OUT, n.VS, n.GND, { headroomHigh: 1.5, headroomLow: 1, rout: 0.5 }));
  },
);

// ── SN75176 ─────────────────────────────────────────────────────────────────
const SN_PINS = ['RO', 'RE', 'DE', 'DI', 'GND', 'A', 'B', 'VCC'];
const sn75176 = dipPart(
  'sn75176',
  'SN75176 RS-485 transceiver',
  'The DIP-8 RS-485 transceiver used on MAX485 modules (same pinout): DE high drives A/B from DI, RE low enables RO. Add bias resistors (A to VCC, B to GND) on the bus.',
  SN_PINS,
  'SN75176',
  (ctx) => {
    const n = nodesOf(ctx, SN_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 2000));
    ctx.add(new MAX485(n, n.VCC, n.GND));
  },
);

// ── VN920 ───────────────────────────────────────────────────────────────────
const vn920 = simpleDef({
  type: 'vn920',
  name: 'VN920 high-side smart switch',
  description: 'High-side power switch (30 A, 16 mΩ): IN high connects VCC to OUT. STAT is an open-drain status output.',
  pins: ['VCC', 'IN', 'OUT', 'STAT', 'GND'],
  category: 'ICs',
  color: '#212121',
  summary: () => 'VN920',
  build: (ctx, n) => {
    ctx.add(new Resistor(n.VCC, n.GND, 50_000));
    ctx.add(new VN920(n, n.VCC, n.GND));
  },
});

// ── Relay modules ───────────────────────────────────────────────────────────
class DelayRelay extends PinDevice {
  private on = false;
  private gen = 0;
  constructor(n: N, vcc: number, gnd: number, readonly mode: string, readonly t1: number, readonly t2: number) {
    super(n, vcc, gnd, { inputs: ['TRIG'], vmin: 4.5, thresholds: [1, 2.5] });
  }
  private set(on: boolean) {
    this.on = on;
    this.markChanged();
    this.flush();
  }
  protected onPower(on: boolean) {
    if (on && this.mode === 'cycle') this.cycle(++this.gen);
  }
  private cycle(g: number) {
    if (!this.powered || g !== this.gen) return;
    this.set(true);
    this.after(this.t1, () => {
      if (g !== this.gen) return;
      this.set(false);
      this.after(this.t2, () => this.cycle(g));
    });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'TRIG' || !level || this.mode !== 'oneshot') return;
    const g = ++this.gen;
    this.set(true);
    this.after(this.t1, () => g === this.gen && this.set(false));
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    s.conductance(this.nodes.COM, this.on ? this.nodes.NO : this.nodes.NC, 1 / 0.03);
    if (this.on) s.conductance(this.nodes.VCC, this.nodes.GND, 1 / 300);
  }
  protected stateKey() {
    return this.on ? 'on' : 'off';
  }
}

const delayRelay = simpleDef({
  type: 'delay-relay',
  name: 'Delay / cycle timer relay module (XY-J02 class)',
  description: 'One-shot: a rising edge on TRIG switches the relay on for T1 seconds (NE555-monostable boards). Cycle: on for T1, off for T2, repeating from power-up. COM–NO while on, COM–NC while off.',
  pins: ['VCC', 'GND', 'TRIG', 'NO', 'COM', 'NC'],
  props: {
    mode: { type: 'select', label: 'Mode', default: 'oneshot', options: [option('oneshot', 'One-shot (trigger)'), option('cycle', 'Cycle (T1 on / T2 off)')] },
    t1: range('T1 (on time)', 1, 0.01, 999, 0.01, 's'),
    t2: range('T2 (off time)', 1, 0.01, 999, 0.01, 's'),
  },
  category: 'Actuators',
  color: '#1565c0',
  summary: (p) => (p.mode === 'cycle' ? `${p.t1}s / ${p.t2}s` : `${p.t1}s pulse`),
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 2000));
    ctx.add(new DelayRelay(n, n.VCC, n.GND, p.mode, p.t1, p.t2));
  },
});

const esp01Relay: ComponentDef = {
  ...relayModule,
  type: 'esp01-relay',
  name: 'ESP-01S Wi-Fi relay module',
  description: 'Relay carrier for an ESP-01/ESP-01S: wire its IN to the module’s GPIO0 (LOW energises the relay on most versions — choose the trigger level). Power with 5 V. COM–NO when energised.',
};

/** 433 MHz receiver with relays: decodes PT2262-style fob codes and switches K1–K4. */
class RfRelayBoard extends PinDevice {
  private readonly decoder: Proto1Decoder;
  private lastCode = -1;
  private lastAt = -1;
  constructor(n: N, vcc: number, gnd: number, readonly freq: string, readonly latching: boolean, readonly st: { on: boolean[] }) {
    super(n, vcc, gnd, { vmin: 4 });
    this.decoder = new Proto1Decoder(24, (c) => this.code(c));
  }
  air(level: boolean) {
    if (this.powered) this.decoder.edge(level, this.host.now());
  }
  protected onPower(on: boolean) {
    if (on) listeners(this.freq).add(this);
    else listeners(this.freq).delete(this);
  }
  detach() {
    listeners(this.freq).delete(this);
    super.detach();
  }
  private code(code: number) {
    if ((code & ~0xf) !== 0xa5a5a0) return;
    const now = this.host.now();
    const fresh = code !== this.lastCode || now - this.lastAt > 0.2;
    this.lastCode = code;
    this.lastAt = now;
    const bits = [0, 1, 2, 3].map((i) => ((code >> i) & 1) === 1);
    if (this.latching) {
      if (fresh) bits.forEach((b, i) => b && (this.st.on[i] = !this.st.on[i]));
    } else {
      bits.forEach((b, i) => (this.st.on[i] = b));
      const at0 = now;
      this.after(0.15, () => {
        if (this.lastAt === at0) {
          this.st.on.fill(false);
          this.markChanged();
          this.flush();
        }
      });
    }
    this.markChanged();
    this.flush();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    this.st.on.forEach((on, i) => {
      if (on) s.conductance(this.nodes[`COM${i + 1}`], this.nodes[`NO${i + 1}`], 1 / 0.03);
    });
  }
  protected stateKey() {
    return this.st.on.map((b) => (b ? 1 : 0)).join('');
  }
}

const rfRelay = simpleDef({
  type: 'rf-relay-4ch',
  name: '433 MHz RF remote relay module (4-channel)',
  description: 'Receiver + four relays for the 4-button key fob: momentary (relay on while the button is held) or latching (toggles each press). COMx–NOx close when relay x is on.',
  pins: ['VCC', 'GND', 'COM1', 'NO1', 'COM2', 'NO2', 'COM3', 'NO3', 'COM4', 'NO4'],
  props: {
    freq: { type: 'select', label: 'Frequency', default: '433', options: [option('433', '433.92 MHz'), option('315', '315 MHz')] },
    mode: { type: 'select', label: 'Mode', default: 'momentary', options: [option('momentary', 'Momentary'), option('latching', 'Latching')] },
  },
  category: 'Actuators',
  color: '#1565c0',
  summary: (p) => `${p.freq} MHz ${p.mode}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 1000));
    const st = ctx.state('relays', () => ({ on: [false, false, false, false] }));
    ctx.add(new RfRelayBoard(n, n.VCC, n.GND, p.freq, p.mode === 'latching', st));
  },
});

// ── Adafruit Motor Shield v1 (AFMotor) ──────────────────────────────────────
/** 74HC595 latch for directions + L293D half-bridges enabled by the PWM pins. */
class AfMotorShield extends PinDevice {
  private shift = 0;
  private latch = 0;
  // AFMotor latch bits per motor [A, B] and its PWM (enable) pin.
  private static readonly MOTORS: [number, number, string][] = [
    [2, 3, 'D11'],
    [1, 4, 'D3'],
    [5, 7, 'D6'],
    [0, 6, 'D5'],
  ];
  constructor(n: N, vcc: number, gnd: number, readonly motorV: number) {
    super(n, vcc, gnd, {
      inputs: ['D4', 'D7', 'D8', 'D12', 'D11', 'D3', 'D6', 'D5'],
      outputs: ['M1A', 'M1B', 'M2A', 'M2B', 'M3A', 'M3B', 'M4A', 'M4B'],
      vmin: 4,
      rout: 1.2,
      driveRail: motorV,
    });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'D4' && level) this.shift = ((this.shift << 1) | (this.level('D8') ? 1 : 0)) & 0xff;
    if (pin === 'D12' && level) this.latch = this.shift;
    this.apply();
  }
  private apply() {
    const enabled = !this.level('D7'); // 595 output enable (active low)
    AfMotorShield.MOTORS.forEach(([a, b, pwm], i) => {
      const on = enabled && this.level(pwm);
      const k = i + 1;
      this.drive(`M${k}A`, on ? ((this.latch >> a) & 1) === 1 : 'z');
      this.drive(`M${k}B`, on ? ((this.latch >> b) & 1) === 1 : 'z');
    });
    this.flush();
  }
}

const AF_PINS = ['D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D11', 'D12', '5V', 'GND', 'EXT+', 'M1A', 'M1B', 'M2A', 'M2B', 'M3A', 'M3B', 'M4A', 'M4B'];
const afMotorShield: ComponentDef = {
  type: 'motor-shield-v1',
  name: 'L293D Motor Shield (Adafruit Motor Shield v1)',
  category: 'Actuators',
  description:
    'Four DC motors (two L293D) with directions set through a 74HC595 (latch D12, clock D4, data D8, enable D7) and speed from PWM on D11/D3/D6/D5. Works with AFMotor (AF_DCMotor). Motor supply on EXT+ (shares GND). Wire D-pins to the same Arduino pins.',
  width: 200,
  height: 60,
  pins: headerPins(AF_PINS, 10, 60),
  electrical(ctx) {
    const n = nodesOf(ctx, AF_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 2000));
    ctx.add(new Resistor(n['EXT+'], n.GND, 20_000));
    ctx.add(new AfMotorShield(n, n['5V'], n.GND, n['EXT+']));
  },
  Render: () => (
    <g>
      <Board w={200} h={50} color="#1b5e20" label="MOTOR SHIELD v1 (L293D ×2 + 74HC595)" pins={AF_PINS} y={60} />
    </g>
  ),
};

// ── Motor Shield v2 / DC & Stepper HAT (PCA9685 + TB6612) ───────────────────
// Adafruit_MotorShield channel map: [PWM, IN1, IN2] per motor.
const V2_MOTORS: [number, number, number][] = [
  [8, 10, 9],
  [13, 11, 12],
  [2, 4, 3],
  [7, 5, 6],
];
const V2_PINS = ['5V', 'GND', 'SDA', 'SCL', 'VM', 'M1A', 'M1B', 'M2A', 'M2B', 'M3A', 'M3B', 'M4A', 'M4B'];
const motorShieldV2: ComponentDef = {
  type: 'motor-shield-v2',
  name: 'Motor Shield v2 / DC & Stepper HAT (PCA9685 + TB6612)',
  category: 'Actuators',
  description:
    'I²C motor driver (PCA9685 at 0x60 running two TB6612s): four DC motors or two steppers from 5–12 V on VM. Works with Adafruit_MotorShield (getMotor, setSpeed, run). Also the Pi "DC & Stepper Motor HAT" and TB6612+PCA9685 boards.',
  width: 150,
  height: 60,
  pins: headerPins(V2_PINS, 10, 60),
  electrical(ctx) {
    const n = nodesOf(ctx, V2_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 2000));
    ctx.add(new Resistor(n.VM, n.GND, 20_000));
    const pwm = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`PWM${i}`, ctx.internal()]));
    ctx.add(new PCA9685({ ...pwm, VCC: n['5V'], GND: n.GND, SDA: n.SDA, SCL: n.SCL }, n['5V'], n.GND, 0x60));
    const halves: HalfBridge[] = V2_MOTORS.flatMap(([p, a, b], i) => {
      const half = (out: string, mine: number): HalfBridge => ({
        out,
        logic: (l) => {
          const i1 = l(`PWM${a}`);
          const i2 = l(`PWM${b}`);
          if (i1 && i2) return false;
          if (!i1 && !i2) return 'z';
          if (!l(`PWM${p}`)) return false;
          return l(`PWM${mine}`);
        },
      });
      return [half(`M${i + 1}A`, a), half(`M${i + 1}B`, b)];
    });
    ctx.add(new HBridge({ ...n, ...pwm }, n['5V'], n.GND, n.VM, Object.keys(pwm), halves, 0.5));
  },
  Render: () => <Board w={150} h={50} color="#212121" label="MOTOR SHIELD v2 (PCA9685 + TB6612)" pins={V2_PINS} y={60} />,
};

// ── NodeMCU L293D motor shield ──────────────────────────────────────────────
const nodeMcuMotor = bridge({
  type: 'nodemcu-motor-shield',
  name: 'NodeMCU L293D motor shield',
  description: 'NodeMCU baseboard with an L293D: D1 (GPIO5) = speed A, D3 (GPIO0) = direction A, D2 (GPIO4) = speed B, D4 (GPIO2) = direction B. Motor supply on VM. Wire D1–D4 to the NodeMCU pins.',
  inputs: ['D1', 'D2', 'D3', 'D4'],
  power: ['VM', 'GND'],
  outputs: ['A+', 'A-', 'B+', 'B-'],
  logic: 'VM',
  gnd: 'GND',
  motor: 'VM',
  halves: [
    { out: 'A+', logic: (l) => (l('D1') ? l('D3') : 'z') },
    { out: 'A-', logic: (l) => (l('D1') ? !l('D3') : 'z') },
    { out: 'B+', logic: (l) => (l('D2') ? l('D4') : 'z') },
    { out: 'B-', logic: (l) => (l('D2') ? !l('D4') : 'z') },
  ],
  rout: 1.2,
  color: '#1f3a5a',
});

const mc33886 = bridge({
  type: 'mc33886',
  name: 'MC33886 5 A H-bridge',
  description: 'Automotive H-bridge (5–28 V): OUT1/OUT2 follow IN1/IN2 while D1 is low and D2 high (either disables). PWM one input for speed.',
  inputs: ['IN1', 'IN2', 'D1', 'D2'],
  power: ['VM', 'GND'],
  outputs: ['OUT1', 'OUT2'],
  logic: 'VM',
  gnd: 'GND',
  motor: 'VM',
  halves: [
    { out: 'OUT1', logic: (l) => (!l('D1') && l('D2') ? l('IN1') : 'z') },
    { out: 'OUT2', logic: (l) => (!l('D1') && l('D2') ? l('IN2') : 'z') },
  ],
  rout: 0.12,
  color: '#1565c0',
});

// ── Part definitions ────────────────────────────────────────────────────────
const SENSORS: ComponentDef[] = [
  simpleDef({
    type: 'gy-us42',
    name: 'GY-US42 ultrasonic ranger (I²C)',
    description: 'Long-range (20–720 cm) ultrasonic module on I²C (0x70, SRF02-style): write 0x51 to range, wait ~70 ms (it NACKs while busy), then read 2 bytes = distance in cm.',
    pins: ['VCC', 'GND', 'SDA', 'SCL'],
    props: { distance: range('Distance', 150, 20, 720, 1, 'cm') },
    color: '#1d5aa8',
    summary: (p) => `${p.distance} cm`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 300));
      ctx.add(new GYUS42(n, n.VCC, n.GND, p.distance));
    },
  }),
  ...(
    [
      ['maxbotix-hrlv', 'MaxBotix HRLV-EZ ultrasonic (MB1013 / MB1043)', 300, 5000],
      ['maxbotix-hrxl', 'MaxBotix HRXL-MaxSonar-WR (MB7360 / MB7366)', 300, 5000],
    ] as const
  ).map(([type, name, min, max]) =>
    simpleDef({
      type,
      name,
      description: '1 mm resolution ranger with three outputs at 10 Hz: AN = VCC/5120 per mm, PW = 1 µs per mm pulses, TX = "R1234\\r" at 9600 baud, inverted (SoftwareSerial(rx, tx, true)).',
      pins: ['GND', 'VCC', 'TX', 'RX', 'AN', 'PW'],
      props: { distance: range('Distance', 1500, min, max, 1, 'mm') },
      color: '#212121',
      summary: (p) => `${p.distance} mm`,
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 2000));
        ctx.add(new Ratiometric(n.AN, n.GND, n.VCC, clamp(p.distance / 5120, 0, 1), 200));
        ctx.add(new MaxBotix(n, n.VCC, n.GND, p.distance));
      },
    }),
  ),
  simpleDef({
    type: 'urm09-analog',
    name: 'DFRobot URM09 analog ultrasonic',
    description: '2–500 cm ranger with an analog output: distance (cm) = VOUT / VCC × 520.',
    pins: ['VCC', 'GND', 'OUT'],
    props: { distance: range('Distance', 120, 2, 500, 1, 'cm') },
    color: '#1d5aa8',
    summary: (p) => `${p.distance} cm`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      ctx.add(new Ratiometric(n.OUT, n.GND, n.VCC, clamp(p.distance / 520, 0, 1), 200));
    },
  }),
  simpleDef({
    type: 'a02-underwater',
    name: 'DFRobot waterproof / underwater ultrasonic (UART)',
    description: 'IP68 ranger streaming 4-byte frames at 9600 baud every 100 ms: FF, distance mm (high, low), checksum (sum of the first three bytes).',
    pins: ['VCC', 'GND', 'RX', 'TX'],
    props: { distance: range('Distance', 850, 30, 6000, 1, 'mm') },
    color: '#212121',
    summary: (p) => `${p.distance} mm`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 300));
      ctx.add(new UartRanger(n, n.VCC, n.GND, p.distance));
    },
  }),
  simpleDef({
    type: 'gp2y1010',
    name: 'Sharp GP2Y1010AU0F dust sensor',
    description: 'Optical PM sensor: pull LED low for 0.32 ms, sample VO 0.28 ms in (≈ 0.6 V + 5 V per mg/m³), then release. 5 V (the 150 Ω / 220 µF LED filter is on board here).',
    pins: ['V-LED', 'LED-GND', 'LED', 'S-GND', 'VO', 'VCC'],
    props: { dust: range('Dust density', 0.15, 0, 0.6, 0.005, 'mg/m³') },
    color: '#455a64',
    summary: (p) => `${p.dust} mg/m³`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n['S-GND'], 1000));
      ctx.add(new Resistor(n['LED-GND'], n['S-GND'], 0.01));
      ctx.add(new GP2Y1010({ ...n, VO: n.VO, LED: n.LED }, n.VCC, n['S-GND'], p.dust));
    },
  }),
  simpleDef({
    type: 'voice-v3',
    name: 'Elechouse Voice Recognition Module V3',
    description: 'Trainable speaker-dependent recogniser (80 commands, 7 active) on UART at 9600 baud: frames AA LEN CMD … 0A. Handles clear (31), load (30) and check (01); raise "Times spoken" to have it report the chosen record as recognised (0D frame).',
    pins: ['5V', 'GND', 'TXD', 'RXD'],
    props: { record: range('Recognised record', 0, 0, 79, 1, ''), spoken: range('Times spoken', 0, 0, 100, 1, '') },
    color: '#1565c0',
    summary: (p) => `record ${p.record}`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n['5V'], n.GND, 200));
      const st = ctx.state('vr3', () => ({ heard: 0 }));
      ctx.add(new VR3({ ...n, VCC: n['5V'] }, n['5V'], n.GND, st, Math.round(p.spoken), Math.round(p.record)));
    },
  }),
];

export const BATCH_9: ComponentDef[] = [
  am2301,
  ...MICS,
  ...SENSORS,
  sn75176,
  vn920,
  lm3914,
  adc0804,
  adc0808,
  lf398,
  um66,
  um3561,
  tba810,
  delayRelay,
  esp01Relay,
  rfRelay,
  afMotorShield,
  motorShieldV2,
  nodeMcuMotor,
  mc33886,
];
