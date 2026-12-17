// Batch 15: LM565 PLL, TCA785 phase control, MC1496 balanced modulator, AD7705 ADC; power (active
// balancer, PWM solar charge controller, Waveshare solar power manager, Qi wireless pair, DIY bench
// supply kit); instruments (tachometer, sound level meter, water-quality pen); and DIY kits (555 + 4017
// chaser, Peltier cooler, mini Tesla coil).
import type { ComponentDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Regulator } from '../../sim/devices';
import { Capacitor, Diode, type Element, Resistor, type StepInfo, type Stamper, at } from '../../sim/solver';
import { useReadings } from '../../sim/traces';
import { Glow, LEG } from '../common';
import { FONT, nodesOf } from './sensors';
import { dipPart, simpleDef } from './batch9';
import { Charger } from './modules4';
import { Timer555 } from '../../sim/devices';
import { cd4017 } from '../logic-ics';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const range = (label: string, def: number, min: number, max: number, step: number, unit: string) => ({ type: 'range' as const, label, default: def, min, max, step, unit });

/** Current `i` injected into `out` (drawn from `ref`), linearised over `ctrl` nodes. */
function stampCurrent(s: Stamper, out: number, ref: number, ctrl: number[], i: number, di: number[]) {
  const nodes = [out, ref, ...ctrl];
  const v0 = nodes.map((n) => s.v(n));
  const row = [0, 0, ...di];
  s.device(nodes, [-i, i, ...ctrl.map(() => 0)], [row.map((x) => -x), row, ...ctrl.map(() => nodes.map(() => 0))], v0);
}

// ── LM565 phase-locked loop ────────────────────────────────────────────────
class Lm565 implements Element {
  dynamic = true;
  nonlinear = true;
  maxDt = 1e-6;
  private lastCross = -1;
  private fin = 0;
  private finSeen = -1;
  constructor(readonly n: N, readonly st: { charging: boolean; locked: boolean; ratio: number }) {}
  stamp(s: Stamper) {
    const n = this.n;
    const vn = n['V-'];
    const vs = s.v(n['V+']) - s.v(vn);
    s.conductance(n['V+'], vn, 1 / 1500);
    // Timing: pin 8 sits 0.1·Vs below V+, so R1 sets the current that ramps C1 over Vs/6: f0 ≈ 0.3 / (R1·C1).
    // When locked the current is scaled so the VCO runs at the input frequency.
    s.source(n['V+'], n.R1, 0.1 * Math.max(0, vs), 20);
    const k = this.st.ratio / 20;
    const sign = this.st.charging ? 1 : -1;
    // i = k·(0.1·Vs − (V+ − V8)): the current R1 carries into pin 8.
    const x = 0.1 * vs - (s.v(n['V+']) - s.v(n.R1));
    stampCurrent(s, n.C1, vn, [n['V+'], n.R1], sign * k * x, [sign * k * -0.9, sign * k]);
    // VCO output (pin 4): high while C1 charges. Reference (pin 6) at mid-supply; demodulated output (pin 7) through 3.6 kΩ.
    s.source(n.VCO, vn, this.st.charging ? 0.9 * vs : 0.1 * vs, 300);
    s.source(n.REF, vn, 0.5 * vs, 3600);
    const lockRange = 8 / Math.max(1, vs);
    const dev = this.st.locked ? clamp(this.st.ratio - 1, -lockRange, lockRange) / lockRange : 0;
    s.source(n.DEMOD, vn, 0.5 * vs - dev, 3600);
    s.conductance(n['IN+'], n['IN-'], 1 / 10_000);
  }
  accept(v: Float64Array, info: StepInfo) {
    const n = this.n;
    const vn = at(v, n['V-']);
    const vs = at(v, n['V+']) - vn;
    const vc = at(v, n.C1) - vn;
    const hi = 0.5 * vs + vs / 12;
    const lo = 0.5 * vs - vs / 12;
    if (this.st.charging && vc >= hi) this.st.charging = false;
    else if (!this.st.charging && vc <= lo) this.st.charging = true;
    // Input frequency from rising zero crossings of IN+ − IN−.
    const x = at(v, n['IN+']) - at(v, n['IN-']);
    if (this.prev <= 0 && x > 0.01) {
      if (this.lastCross >= 0) {
        this.fin = 1 / (info.t - this.lastCross);
        this.finSeen = info.t;
      }
      this.lastCross = info.t;
    }
    if (x <= 0) this.prev = x;
    else if (x > 0.01) this.prev = x;
    // Free-running frequency from the timing current: f0 = I / (2·C·ΔV) is unknown here, so lock is judged
    // on the ratio of the input to the free-running period measured while unlocked.
    if (!this.st.charging && this.wasCharging) {
      if (this.cycleStart >= 0 && !this.st.locked) this.f0 = 1 / (info.t - this.cycleStart);
      this.cycleStart = info.t;
    }
    this.wasCharging = this.st.charging;
    const present = this.finSeen >= 0 && info.t - this.finSeen < 3 / Math.max(this.fin, 1);
    const lockRange = 8 / Math.max(1, vs);
    if (present && this.f0 > 0 && Math.abs(this.fin / this.f0 - 1) < lockRange) {
      this.st.locked = true;
      this.st.ratio = this.fin / this.f0;
    } else {
      this.st.locked = false;
      this.st.ratio = 1;
    }
  }
  private prev = 0;
  private f0 = 0;
  private cycleStart = -1;
  private wasCharging = true;
}
const LM565_PINS = ['V-', 'IN+', 'IN-', 'VCO', 'PD', 'REF', 'DEMOD', 'R1', 'C1', 'V+', 'NC1', 'NC2', 'NC3', 'NC4'];
const lm565 = dipPart(
  'lm565',
  'LM565 / NE565 phase-locked loop',
  'PLL for FM demodulation and tone decoding: R1 (pin 8 to V+) and C1 (pin 9 to V−) set the free-running VCO frequency f0 ≈ 0.3 / (R1·C1), square wave on pin 4 (tie to the phase-detector input, pin 5). An input on IN+/IN− within the lock range (±8·f0 / Vsupply) pulls the VCO to its frequency, and the demodulated output (pin 7, 3.6 kΩ, around the pin-6 reference) moves by ±1 V across the lock range.',
  LM565_PINS,
  'LM565',
  (ctx) => {
    const n = nodesOf(ctx, LM565_PINS);
    const st = ctx.state('pll', () => ({ charging: true, locked: false, ratio: 1 }));
    ctx.add(new Lm565(n, st));
    ctx.add(new Resistor(n.PD, n.VCO, 1e6));
    ctx.probe('locked', () => (st.locked ? 1 : 0));
  },
);

// ── TCA785 phase-control IC ────────────────────────────────────────────────
class Tca785 implements Element {
  dynamic = true;
  nonlinear = true;
  maxDt = 5e-6;
  constructor(readonly n: N, readonly st: { reset: boolean; half: number; zc: number; period: number; fired: boolean; pulseEnd: number; angle: number }) {}
  stamp(s: Stamper) {
    const n = this.n;
    const st = this.st;
    s.conductance(n.VS, n.GND, 1 / 3000);
    s.source(n.VREF, n.GND, 3.1, 10);
    // R9 to GND sets the ramp current (1.1 × 3.1 V / R9) charging C10; the ramp is reset at each zero crossing.
    s.source(n.R9, n.GND, 3.1, 50);
    const k = 1.1 / 50;
    stampCurrent(s, n.C10, n.GND, [n.R9, n.GND], k * (3.1 - (s.v(n.R9) - s.v(n.GND))), [-k, k]);
    if (st.reset) s.conductance(n.C10, n.GND, 1 / 20);
    const on = st.pulseEnd > s.t;
    const q1 = on && st.half > 0;
    const q2 = on && st.half < 0;
    s.conductance(n.Q1, q1 ? n.VS : n.GND, 1 / 50);
    s.conductance(n.Q2, q2 ? n.VS : n.GND, 1 / 50);
    s.conductance(n.VSYNC, n.GND, 1 / 200_000);
  }
  accept(v: Float64Array, info: StepInfo) {
    const n = this.n;
    const st = this.st;
    const g = at(v, n.GND);
    const sync = at(v, n.VSYNC) - g;
    const half = sync > 0.03 ? 1 : sync < -0.03 ? -1 : st.half;
    if (half !== st.half && half !== 0) {
      if (st.zc >= 0) st.period = info.t - st.zc;
      st.zc = info.t;
      st.half = half;
      st.reset = true;
      st.fired = false;
    }
    const ramp = at(v, n.C10) - g;
    if (st.reset && ramp < 0.05) st.reset = false;
    // INH (pin 6) is pulled up internally; holding it low blocks the pulses.
    const inhibit = at(v, n.INH) - g < 1.5;
    if (!st.reset && !st.fired && !inhibit && ramp >= at(v, n.V11) - g) {
      st.fired = true;
      st.pulseEnd = info.t + 30e-6;
      if (st.period > 0) st.angle = ((info.t - st.zc) / st.period) * 180;
    }
  }
}
const TCA_PINS = ['GND', 'Q2N', 'QU', 'Q1N', 'VSYNC', 'INH', 'QZ', 'VREF', 'R9', 'C10', 'V11', 'C12', 'L', 'Q1', 'Q2', 'VS'];
const tca785 = dipPart(
  'tca785',
  'TCA785 phase-control IC',
  'Thyristor / triac firing controller: VSYNC (pin 5, through a resistor from the mains) marks the zero crossings, R9 (pin 9 to GND) and C10 (pin 10) make the ramp (slope 1.1 × 3.1 V / (R9·C10)), and when the ramp passes the control voltage V11 (pin 11) a 30 µs pulse leaves Q1 (pin 14, positive half-cycle) or Q2 (pin 15, negative half). Firing angle ∝ V11. INH (pin 6) low inhibits.',
  TCA_PINS,
  'TCA785',
  (ctx) => {
    const n = nodesOf(ctx, TCA_PINS);
    const st = ctx.state('tca', () => ({ reset: true, half: 0, zc: -1, period: 0, fired: false, pulseEnd: -1, angle: 0 }));
    ctx.add(new Tca785(n, st));
    ctx.add(new Resistor(n.INH, n.VS, 100_000));
    ctx.probe('angle', () => st.angle);
  },
);

// ── MC1496 balanced modulator ──────────────────────────────────────────────
/** Gilbert cell: the signal pair (pins 1/4, degenerated by Re across 2–3) is switched by the carrier (8/10). */
class Mc1496 implements Element {
  nonlinear = true;
  constructor(readonly n: N) {}
  stamp(s: Stamper) {
    const n = this.n;
    const vm = n['V-'];
    const g = 20; // emitter-follower output conductance
    const gb = 1 / 500;
    const ids = [n.SIG1, n.SIG2, n.GAIN1, n.GAIN2, n.BIAS, n.OUT1, n.OUT2, n.CAR1, n.CAR2, vm];
    const v = ids.map((x) => s.v(x));
    const [v1, v4, v2, v3, v5, , , v8, v10, v14] = v;
    // Bias: pin 5 sits 0.75 V above V−; its current sets each half's tail current.
    const i5 = Math.max(0, gb * (v5 - v14 - 0.75));
    const di5 = v5 - v14 - 0.75 > 0 ? gb : 0;
    // Emitter currents of the signal pair (followers driving pins 2/3).
    const il = Math.max(0, g * (v1 - 0.7 - v2));
    const ir = Math.max(0, g * (v4 - 0.7 - v3));
    const dl = v1 - 0.7 - v2 > 0 ? g : 0;
    const dr = v4 - 0.7 - v3 > 0 ? g : 0;
    const th = Math.tanh((v8 - v10) / (2 * 0.026));
    const dth = (1 - th * th) / (2 * 0.026);
    const sw1 = (1 + th) / 2;
    const sw2 = (1 - th) / 2;
    // Currents flowing from each node into the device.
    const I = new Array(10).fill(0);
    const J = ids.map(() => new Array(10).fill(0));
    const add = (k: number, i: number, d: number[]) => {
      I[k] += i;
      d.forEach((x, j) => (J[k][j] += x));
    };
    const z = () => new Array(10).fill(0);
    // pin 2 gets il out of the device, sinks i5 back into it; same for pin 3 with ir.
    const dIl = z();
    dIl[0] = dl;
    dIl[2] = -dl;
    const dIr = z();
    dIr[1] = dr;
    dIr[3] = -dr;
    const dI5 = z();
    dI5[4] = di5;
    dI5[9] = -di5;
    add(2, -il, dIl.map((x) => -x));
    add(3, -ir, dIr.map((x) => -x));
    add(2, i5, dI5);
    add(3, i5, dI5);
    add(4, i5, dI5);
    add(9, -3 * i5, dI5.map((x) => -3 * x));
    // Collector currents drawn from the outputs (cross-coupled upper quad).
    const i6 = il * sw1 + ir * sw2;
    const i12 = il * sw2 + ir * sw1;
    const d6 = z();
    const d12 = z();
    for (let j = 0; j < 10; j++) {
      d6[j] = dIl[j] * sw1 + dIr[j] * sw2;
      d12[j] = dIl[j] * sw2 + dIr[j] * sw1;
    }
    d6[7] += (il - ir) * dth / 2;
    d6[8] -= (il - ir) * dth / 2;
    d12[7] -= (il - ir) * dth / 2;
    d12[8] += (il - ir) * dth / 2;
    add(5, i6, d6);
    add(6, i12, d12);
    // The emitter followers are fed by those collector currents: what leaves at 2/3 entered at 6/12.
    s.device(ids, I, J, v);
    for (const c of [n.CAR1, n.CAR2, n.SIG1, n.SIG2]) s.conductance(c, vm, 1 / 200_000);
  }
}
const MC1496_PINS = ['SIG1', 'GAIN1', 'GAIN2', 'SIG2', 'BIAS', 'OUT1', 'NC1', 'CAR1', 'NC2', 'CAR2', 'NC3', 'OUT2', 'NC4', 'V-'];
const mc1496 = dipPart(
  'mc1496',
  'MC1496 balanced modulator / demodulator',
  'Gilbert-cell multiplier for AM, DSB-SC and synchronous detection: the signal input (pins 1/4) is converted to a current by Re between pins 2 and 3, the carrier (pins 8/10, > 60 mV to switch fully) steers it between the outputs (pins 6/12, collectors — use load resistors to V+). R5 from V+ to pin 5 sets the bias current (≈ (V+ − 0.75 V) / (R5 + 500 Ω)). Output ≈ ±2·RL·Vsig/Re × sign(carrier).',
  MC1496_PINS,
  'MC1496',
  (ctx) => {
    ctx.add(new Mc1496(nodesOf(ctx, MC1496_PINS)));
  },
);

// ── AD7705 16-bit sigma-delta ADC ──────────────────────────────────────────
const AD_RATES: Record<number, number[]> = { 1: [50, 60, 250, 500], 0: [20, 25, 100, 200] };
class Ad7705 extends PinDevice implements SPITarget {
  private comm = 0;
  private pending: { reg: number; bytes: number; read: boolean; data: number[] } | null = null;
  private ones = 0;
  private setup = [0x01, 0x01];
  private clock = 0x05;
  private data = 0;
  private token = 0;
  private v: Float64Array | null = null;
  constructor(n: N) {
    super(n, n.VDD, n.GND, { inputs: ['CS', 'RESET'], outputs: ['DRDY'], vmin: 2.7 });
    this.spi = this;
    this.bus = { spi: { mosi: n.DIN, sck: n.SCLK, miso: n.DOUT } };
  }
  update(v: Float64Array) {
    this.v = v;
    return super.update(v);
  }
  protected onPower(on: boolean) {
    if (on) this.reset();
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'RESET' && !high) this.reset();
  }
  private reset() {
    this.comm = 0;
    this.pending = null;
    this.setup = [0x01, 0x01];
    this.clock = 0x05;
    this.drive('DRDY', true);
    this.convert();
  }
  private rate() {
    return AD_RATES[(this.clock >> 2) & 1][this.clock & 3];
  }
  private convert() {
    const tok = ++this.token;
    const ch = this.comm & 1;
    // Self-calibration (MD = 01) takes extra conversion periods.
    const md = (this.setup[ch] >> 6) & 3;
    const delay = (md === 1 ? 3 : 1) / this.rate();
    this.after(delay, () => {
      if (tok !== this.token || !this.powered) return;
      this.sample(ch);
      this.drive('DRDY', false);
      this.flush();
      this.after(1 / this.rate(), () => tok === this.token && this.convert());
    });
  }
  private sample(ch: number) {
    const v = this.v;
    if (!v) return;
    const nodes = this.nodes;
    const [p, m] = ch === 0 ? [nodes['AIN1+'], nodes['AIN1-']] : [nodes['AIN2+'], nodes['AIN2-']];
    const vin = at(v, p) - at(v, m);
    const vref = Math.max(0.1, at(v, nodes['REF+']) - at(v, nodes['REF-']));
    const s = this.setup[ch];
    const gain = 1 << ((s >> 3) & 7);
    const unipolar = (s & 0x04) !== 0;
    const x = (vin * gain) / vref;
    this.data = unipolar ? clamp(Math.round(x * 65536), 0, 65535) : clamp(Math.round(32768 + x * 32768), 0, 65535);
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer(b: number) {
    if (b === 0xff && !this.pending) {
      if (++this.ones >= 4) this.reset();
      return 0xff;
    }
    this.ones = 0;
    if (!this.pending) {
      this.comm = b;
      const reg = (b >> 4) & 7;
      const read = (b & 0x08) !== 0;
      const bytes = reg === 3 || reg >= 6 ? (reg >= 6 ? 3 : 2) : reg === 0 ? 0 : 1;
      if (bytes) this.pending = { reg, bytes, read, data: [] };
      return 0xff;
    }
    const p = this.pending;
    let out = 0;
    if (p.read) {
      const value = p.reg === 3 ? this.data : p.reg === 1 ? this.setup[this.comm & 1] : p.reg === 2 ? this.clock : 0;
      out = (value >> (8 * (p.bytes - 1 - p.data.length))) & 0xff;
      p.data.push(out);
      if (p.reg === 3 && p.data.length === p.bytes) {
        this.drive('DRDY', true);
        this.flush();
      }
    } else p.data.push(b);
    if (p.data.length >= p.bytes) {
      if (!p.read) {
        if (p.reg === 1) {
          this.setup[this.comm & 1] = p.data[0];
          this.convert();
        } else if (p.reg === 2) {
          this.clock = p.data[0];
          this.convert();
        }
      }
      this.pending = null;
    }
    return out;
  }
}
const AD7705_PINS = ['SCLK', 'MCLKIN', 'MCLKOUT', 'CS', 'RESET', 'AIN2+', 'AIN1+', 'AIN1-', 'REF+', 'REF-', 'AIN2-', 'DRDY', 'DOUT', 'DIN', 'VDD', 'GND'];
const ad7705 = dipPart(
  'ad7705',
  'AD7705 16-bit 2-channel ΣΔ ADC',
  'Two differential channels with a 1–128× PGA, unipolar or bipolar, 20–500 samples/s, on SPI (mode 3) through the communication register: write 0x20 then the clock byte, 0x10 | ch then the setup byte (0x40 = self-calibrate, gain 1, bipolar), wait for DRDY low, then send 0x38 | ch and read two bytes. Code = 32768 + 32768·Vin·gain/Vref (bipolar). Four 0xFF bytes reset the interface.',
  AD7705_PINS,
  'AD7705',
  (ctx) => {
    const n = nodesOf(ctx, AD7705_PINS);
    ctx.add(new Resistor(n.VDD, n.GND, 5000));
    ctx.add(new Resistor(n.RESET, n.VDD, 100_000));
    ctx.add(new Ad7705(n));
  },
);

// ── Active cell balancer ───────────────────────────────────────────────────
class Balancer implements Element {
  nonlinear = true;
  constructor(readonly taps: number[], readonly st: { amps: number[] }) {}
  stamp(s: Stamper) {
    const G = 6;
    const imax = 1.2;
    const t = this.taps;
    for (let k = 1; k < t.length - 1; k++) {
      const [a, b, c] = [t[k - 1], t[k], t[k + 1]];
      const va = s.v(a);
      const vb = s.v(b);
      const vc = s.v(c);
      const lower = vb - va;
      const upper = vc - vb;
      if (lower < 2.5 || upper < 2.5) {
        this.st.amps[k - 1] = 0;
        continue;
      }
      // Positive i moves charge from the lower cell to the upper one through the switched capacitor.
      const th = Math.tanh((G * (lower - upper)) / imax);
      const i = imax * th;
      const d = [-G, 2 * G, -G].map((x) => x * (1 - th * th));
      this.st.amps[k - 1] = i;
      // Into the device: i from b twice, out to a and to c.
      s.device([a, b, c], [-i, 2 * i, -i], [d.map((x) => -x), d.map((x) => 2 * x), d.map((x) => -x)], [va, vb, vc]);
    }
  }
}
const balancer = simpleDef({
  type: 'active-balancer',
  name: 'Active cell balancer (3S–6S, capacitive)',
  category: 'Power',
  description: 'Switched-capacitor equaliser for series Li-ion / LiFePO4 packs: each pair of neighbouring cells exchanges charge in proportion to their voltage difference (≈ 6 A per volt, up to 1.2 A), so the pack converges to equal cell voltages instead of burning the excess. Wire B0 to the pack −, B1…B6 to each cell\'s + (leave unused taps on the last cell).',
  pins: ['B0', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6'],
  color: '#2e7d32',
  props: { cells: { type: 'select', label: 'Cells', default: '4', options: ['3', '4', '5', '6'].map((c) => option(c, `${c}S`)) } },
  summary: (p) => `${p.cells}S balancer`,
  build: (ctx, n, p) => {
    const cells = Number(p.cells);
    const taps = Array.from({ length: cells + 1 }, (_, i) => n[`B${i}`]);
    const st = ctx.state('bal', () => ({ amps: [0, 0, 0, 0, 0] }));
    ctx.add(new Balancer(taps, st));
    for (let i = 0; i < cells - 1; i++) ctx.probe(`i${i + 1}`, () => st.amps[i]);
  },
});

// ── PWM solar charge controller ────────────────────────────────────────────
/**
 * PWM charge switch between the blocking diode and BAT+: on while the battery is below the bulk / float
 * voltage, off once it reaches it (0.2 V hysteresis) — the on/off pulses of a PWM controller, averaged.
 */
class ChargeSwitch extends PinDevice {
  on = true;
  amps = 0;
  constructor(n: N, readonly vset: () => number) {
    super(n, n['BAT+'], n.GND, { vmin: 1 });
  }
  protected stateKey() {
    return this.on ? 'C' : '';
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    this.amps = this.on ? Math.max(0, (at(v, this.nodes.X) - at(v, this.vcc)) / 0.05) : 0;
    const vb = this.supply;
    const next = this.on ? vb < this.vset() : vb < this.vset() - 0.2;
    if (next === this.on) return changed;
    this.on = next;
    this.markChanged();
    return true;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (this.on) s.conductance(this.nodes.X, this.vcc, 1 / 0.05);
  }
}
class LoadSwitch extends PinDevice {
  on = true;
  constructor(n: N, readonly sys: { volts: number }) {
    super(n, n['BAT+'], n.GND, { vmin: 1 });
  }
  protected stateKey() {
    return this.on ? 'L' : '';
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    const vb = this.supply;
    if (this.sys.volts === 0) this.sys.volts = vb > 18 ? 24 : 12;
    const k = this.sys.volts / 12;
    // Low-voltage disconnect at 10.7 V, reconnect at 12.6 V (per 12 V).
    const next = this.on ? vb > 10.7 * k : vb > 12.6 * k;
    if (next === this.on) return changed;
    this.on = next;
    this.markChanged();
    return true;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (this.on) s.conductance(this.vcc, this.nodes['LOAD+'], 1 / 0.02);
  }
}
const SOLAR_PINS = ['PV+', 'PV-', 'BAT+', 'BAT-', 'LOAD+', 'LOAD-', 'USB+', 'USB-'];
const solarController: ComponentDef = {
  type: 'solar-charge-controller',
  name: 'Solar charge controller (10–60 A PWM, with USB)',
  category: 'Power',
  description: 'PWM controller for 12/24 V lead-acid or lithium banks (common negative): charges from PV+ at the bulk voltage (14.4 V per 12 V) until the battery reaches it, then holds it there; switches LOAD off below 10.7 V and back on above 12.6 V; 5 V 2 A USB from the battery. Detects 12 or 24 V from the battery at power-up.',
  width: 110,
  height: 70,
  pins: SOLAR_PINS.map((id, i) => ({ id, x: 10 + i * 12.5, y: 70 })),
  props: {
    amps: { type: 'select', label: 'Rating', default: '20', options: ['10', '20', '30', '60'].map((a) => option(a, `${a} A`)) },
    bulk: range('Bulk / float voltage (per 12 V)', 14.4, 13.6, 14.8, 0.1, 'V'),
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, SOLAR_PINS);
    for (const neg of ['PV-', 'LOAD-', 'USB-']) ctx.add(new Resistor(n[neg], n['BAT-'], 0.005));
    const sys = ctx.state('sys', () => ({ volts: 0 }));
    const x = ctx.internal();
    ctx.add(new Diode(n['PV+'], x, { vf: 0.4, iRef: 1, n: 1.2 }));
    const charge = new ChargeSwitch({ ...n, X: x, GND: n['BAT-'] }, () => part.props.bulk * (sys.volts === 24 ? 2 : 1));
    ctx.add(charge);
    const load = new LoadSwitch({ ...n, GND: n['BAT-'] }, sys);
    ctx.add(load);
    ctx.add(new Regulator(n['BAT+'], n['BAT-'], n['USB+'], 5, 1, 0.01));
    ctx.add(new Resistor(n['BAT+'], n['BAT-'], 20_000));
    ctx.probe('charging', (v) => (charge.on ? Math.max(0, (at(v, x) - at(v, n['BAT+'])) / 0.05) : 0));
    ctx.probe('load', () => (load.on ? 1 : 0));
  },
  Render: ({ state }) => (
    <g>
      <rect x={0} y={0} width={110} height={62} rx={4} fill="#1565c0" stroke="#0d3c7a" />
      <rect x={10} y={8} width={60} height={22} rx={2} fill="#b5c99a" />
      <text x={40} y={23} fontSize={8} textAnchor="middle" fontFamily="monospace" fill="#1b2a10">
        {`${(state.charging ?? 0).toFixed(1)} A`}
      </text>
      {[['☀', '#ffd54f', (state.charging ?? 0) > 0.05], ['⚡', '#7dff6a', (state.load ?? 0) > 0.5]].map(([icon, color, on], i) => (
        <text key={i} x={84 + i * 12} y={22} fontSize={9} textAnchor="middle" fill={on ? (color as string) : '#555'}>
          {icon as string}
        </text>
      ))}
      {/* Screw-terminal block along the bottom edge. */}
      <rect x={3} y={58} width={104} height={9} rx={1} fill="#2e7d32" stroke="#1b5e20" strokeWidth={0.6} />
      {SOLAR_PINS.map((p, i) => (
        <g key={p}>
          <text x={10 + i * 12.5} y={54} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {p}
          </text>
          <circle cx={10 + i * 12.5} cy={62.5} r={2.8} fill="#bdbdbd" stroke="#757575" strokeWidth={0.5} />
          <path d={`M${8.2 + i * 12.5} 62.5 H${11.8 + i * 12.5}`} stroke="#616161" strokeWidth={0.7} />
          <path d={`M${10 + i * 12.5} 67 V70`} stroke={LEG} strokeWidth={1.4} />
        </g>
      ))}
    </g>
  ),
};

// ── Waveshare solar power manager ──────────────────────────────────────────
/** Boost converter: OUT held at `volts` from the battery, input current = output power / (η · Vbat). */
class Boost implements Element {
  nonlinear = true;
  constructor(readonly bp: number, readonly bn: number, readonly out: number, readonly volts: number, readonly imax: number, readonly eff = 0.88) {}
  stamp(s: Stamper) {
    const G = 50;
    const vb = s.v(this.bp) - s.v(this.bn);
    const vo = s.v(this.out) - s.v(this.bn);
    if (vb < 3) return;
    // Over [BAT+, BAT−, OUT]: constant voltage, or constant current past the limit (piecewise linear, so
    // Newton settles like a bench supply).
    const cv = G * (this.volts - vo);
    const o = cv > this.imax ? { v: this.imax, d: [0, 0, 0] } : { v: cv, d: [0, G, -G] };
    const io = o.v;
    const k = this.volts / (this.eff * vb);
    const ii = io * k;
    // Output current into OUT (from the device), input current from BAT+ into the device.
    const nodes = [this.bp, this.bn, this.out];
    const v = [s.v(this.bp), s.v(this.bn), s.v(this.out)];
    const dIo = o.d;
    const dk = -k / vb;
    const dIi = [dIo[0] * k + io * dk, dIo[1] * k - io * dk, dIo[2] * k];
    s.device(nodes, [ii, io - ii, -io], [dIi, dIo.map((x, j) => x - dIi[j]), dIo.map((x) => -x)], v);
  }
}
const solarManager = simpleDef({
  type: 'waveshare-solar-manager',
  name: 'Waveshare solar power manager (6–24 V panel → Li-ion + 5 V)',
  category: 'Power',
  description: 'Li-ion charger with input-voltage regulation for small panels (6–24 V, charging stops below ≈ 5.8 V so a weak panel isn\'t collapsed), 4.2 V CC/CV at up to 0.9 A, and a 5 V / 1 A boost output from the cell. Connect an 18650 to BAT.',
  pins: ['SOLAR+', 'SOLAR-', 'BAT+', 'BAT-', '5V', 'GND'],
  color: '#1565c0',
  summary: () => 'Solar → Li-ion + 5V',
  build: (ctx, n) => {
    ctx.add(new Resistor(n['SOLAR-'], n.GND, 0.005));
    ctx.add(new Resistor(n['BAT-'], n.GND, 0.005));
    const ch = new Charger(n['SOLAR+'], n['SOLAR-'], n['BAT+'], n['BAT-'], 4.2, 0.9, 5.8);
    ctx.add(ch);
    ctx.add(new Boost(n['BAT+'], n['BAT-'], n['5V'], 5, 1));
    ctx.probe('charging', () => ch.charging);
  },
});

// ── Qi wireless power pair ─────────────────────────────────────────────────
const QI_TX = new Set<QiTx>();
class QiTx extends PinDevice {
  constructor(n: N) {
    super(n, n['5V'], n.GND, { vmin: 4.5 });
    QI_TX.add(this);
  }
  detach() {
    super.detach();
    QI_TX.delete(this);
  }
}
/** Receiver: 5 V regulated output while a powered transmitter is close; the transmitter supplies Pout / η. */
class QiRx implements Element {
  nonlinear = true;
  amps = 0;
  constructor(readonly out: number, readonly gnd: number, readonly close: boolean) {}
  stamp(s: Stamper) {
    const tx = [...QI_TX].find((t) => t.powered);
    if (!tx || !this.close) {
      this.amps = 0;
      s.conductance(this.out, this.gnd, 1e-7);
      return;
    }
    const G = 50;
    const tp = tx.vcc;
    const tn = tx.gnd;
    const vo = s.v(this.out) - s.v(this.gnd);
    const vin = Math.max(1, s.v(tp) - s.v(tn));
    // Over [OUT, GND, TX+, TX−]: 5 V, or 1 A past the limit.
    const cv = G * (5 - vo);
    const o = cv > 1 ? { v: 1, d: [0, 0, 0, 0] } : { v: cv, d: [-G, G, 0, 0] };
    const io = o.v;
    this.amps = io;
    const k = 5 / (0.7 * vin);
    const nodes = [this.out, this.gnd, tp, tn];
    const v = nodes.map((x) => s.v(x));
    const dIo = o.d;
    s.device(nodes, [-io, io, io * k, -io * k], [dIo.map((x) => -x), dIo, dIo.map((x) => x * k), dIo.map((x) => -x * k)], v);
  }
}
const qiTx = simpleDef({
  type: 'qi-transmitter',
  name: 'Qi wireless power transmitter (5 V)',
  category: 'Power',
  description: 'Inductive charging pad coil + driver, powered from 5 V. Any Qi receiver placed on it (distance under ≈ 8 mm) gets power; the pad draws the receiver\'s output power divided by ≈ 70 % efficiency.',
  pins: ['5V', 'GND'],
  color: '#212121',
  summary: () => 'Qi TX',
  build: (ctx, n) => {
    ctx.add(new Resistor(n['5V'], n.GND, 500));
    ctx.add(new QiTx(n));
  },
});
const qiRx = simpleDef({
  type: 'qi-receiver',
  name: 'Qi wireless power receiver (5 V 1 A)',
  category: 'Power',
  description: 'Receiver coil + rectifier/regulator: 5 V up to 1 A on its output while it sits over a powered Qi transmitter (coil distance under ≈ 8 mm). Move it away and the output drops.',
  pins: ['5V', 'GND'],
  color: '#212121',
  props: { distance: range('Distance to the transmitter coil', 3, 0, 30, 0.5, 'mm') },
  summary: (p) => `Qi RX · ${p.distance} mm`,
  build: (ctx, n, p) => {
    const rx = new QiRx(n['5V'], n.GND, p.distance <= 8);
    ctx.add(rx);
    ctx.probe('current', () => rx.amps);
  },
});

// ── DIY adjustable bench supply kit ────────────────────────────────────────
class SeriesRegulator implements Element {
  nonlinear = true;
  cc = false;
  constructor(readonly bus: number, readonly out: number, readonly gnd: number, readonly volts: number, readonly limit: number) {}
  stamp(s: Stamper) {
    const G = 50;
    const vb = s.v(this.bus) - s.v(this.gnd);
    const vo = s.v(this.out) - s.v(this.gnd);
    // Over [BUS, OUT, GND]: the set voltage or the 3 V headroom, whichever is lower; past the limit,
    // constant current. Piecewise linear (like a bench supply) so Newton settles.
    const useSet = this.volts < vb - 3;
    const cv = useSet ? G * (this.volts - vo) : G * (vb - 3 - vo);
    this.cc = cv > this.limit;
    const i = this.cc ? { v: this.limit, d: [0, 0, 0] } : { v: cv, d: useSet ? [0, -G, G] : [G, -G, 0] };
    const nodes = [this.bus, this.out, this.gnd];
    const v = nodes.map((x) => s.v(x));
    s.device(nodes, [i.v, -i.v, 0], [i.d, i.d.map((x) => -x), [0, 0, 0]], v);
    s.conductance(this.out, this.gnd, 1 / 5000);
  }
}
const psuKit = simpleDef({
  type: 'diy-psu-kit',
  name: 'DIY adjustable regulated PSU kit (0–30 V, 2 mA–3 A)',
  category: 'Power',
  description: 'The classic kit-built bench supply: 24 V AC (from a transformer) on AC1/AC2 is bridge-rectified onto a 3300 µF reservoir, and a series regulator delivers 0–30 V with a 2 mA–3 A current limit (constant current when the load asks for more). It needs ≈ 3 V of headroom above the output.',
  pins: ['AC1', 'AC2', 'OUT+', 'OUT-'],
  color: '#37474f',
  props: { volts: range('Voltage knob', 12, 0, 30, 0.1, 'V'), amps: range('Current-limit knob', 1, 0.002, 3, 0.001, 'A') },
  summary: (p) => `${Number(p.volts).toFixed(1)} V / ${Number(p.amps).toFixed(2)} A`,
  build: (ctx, n, p) => {
    const bus = ctx.internal();
    for (const [a, k] of [[n.AC1, bus], [n.AC2, bus], [n['OUT-'], n.AC1], [n['OUT-'], n.AC2]]) ctx.add(new Diode(a, k, { vf: 0.8, iRef: 1 }));
    ctx.add(new Capacitor(bus, n['OUT-'], 3300e-6, ctx.state('cap', () => ({ v: 0 }))));
    ctx.add(new Resistor(bus, n['OUT-'], 10_000));
    const reg = new SeriesRegulator(bus, n['OUT+'], n['OUT-'], p.volts, p.amps);
    ctx.add(reg);
    ctx.probe('cc', () => (reg.cc ? 1 : 0));
    ctx.probe('bus', (v) => at(v, bus) - at(v, n['OUT-']));
  },
});

// ── Instruments that watch another part ────────────────────────────────────
function Watcher({ id, read, unit, digits }: { id: string; read: (s: Record<string, number> | undefined) => number | null; unit: string; digits: number }) {
  const states = useReadings((s) => s.states.get(id));
  const value = id ? read(states) : null;
  return (
    <text x={50} y={30} fontSize={10} textAnchor="middle" fontFamily="monospace" fill="#1b2a10">
      {value === null || !Number.isFinite(value) ? '----' : `${value.toFixed(digits)} ${unit}`}
    </text>
  );
}
const tachometer: ComponentDef = {
  type: 'tachometer',
  name: 'Laser / contact tachometer',
  category: 'Instruments',
  description: 'Handheld optical (reflective tape) or contact RPM meter. Type the id of the motor, fan or wheel it is aimed at (as shown in the inspector header, e.g. "m1"); it reads that part\'s speed while simulating.',
  width: 100,
  height: 60,
  pins: [],
  props: { target: { type: 'text', label: 'Aimed at part id', default: '', placeholder: 'e.g. m1' } },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={100} height={60} rx={8} fill="#f57c00" stroke="#8d4a00" />
      <rect x={8} y={14} width={84} height={24} rx={2} fill="#b5c99a" />
      <Watcher id={String(part.props.target ?? '')} read={(s) => (s && s.rpm !== undefined ? s.rpm : null)} unit="RPM" digits={0} />
      <text x={50} y={52} fontSize={6} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        TACH → {String(part.props.target || '?')}
      </text>
      <circle cx={94} cy={8} r={3} fill="#e53935" />
    </g>
  ),
};
const soundMeter: ComponentDef = {
  type: 'sound-level-meter',
  name: 'Sound level meter',
  category: 'Instruments',
  description: 'Handheld dB SPL meter pointed at a speaker or buzzer part (type its id): level ≈ sensitivity + 10·log10(electrical power) − 20·log10(distance), with the ambient room noise as the floor. A-weighting is not applied.',
  width: 100,
  height: 60,
  pins: [],
  props: {
    target: { type: 'text', label: 'Pointed at part id', default: '', placeholder: 'e.g. spk' },
    distance: range('Distance', 1, 0.1, 10, 0.1, 'm'),
    sensitivity: range('Speaker sensitivity (1 W / 1 m)', 87, 70, 100, 1, 'dB'),
    ambient: range('Room noise', 35, 20, 70, 1, 'dB'),
  },
  Render: ({ part }) => {
    const p = part.props;
    return (
      <g>
        <rect x={0} y={0} width={100} height={60} rx={8} fill="#424242" stroke="#000" />
        <rect x={8} y={14} width={84} height={24} rx={2} fill="#b5c99a" />
        <Watcher
          id={String(p.target ?? '')}
          read={(s) => {
            const w = s?.power;
            const spl = w && w > 0 ? p.sensitivity + 10 * Math.log10(w) - 20 * Math.log10(Math.max(0.05, p.distance)) : -Infinity;
            return 10 * Math.log10(Math.pow(10, spl / 10) + Math.pow(10, p.ambient / 10));
          }}
          unit="dB"
          digits={1}
        />
        <text x={50} y={52} fontSize={6} textAnchor="middle" fill="#fff" fontFamily={FONT} fontWeight={800}>
          SPL → {String(p.target || '?')}
        </text>
      </g>
    );
  },
};
const waterPen: ComponentDef = {
  type: 'water-quality-pen',
  name: 'Water-quality pen meter (pH / TDS / ORP)',
  category: 'Instruments',
  description: 'Handheld tester dipped in a liquid sample (set the sample in the inspector): shows pH (±0.1), TDS in ppm (±2 %) and ORP in mV, with automatic temperature compensation. Pick which reading the pen shows.',
  width: 40,
  height: 110,
  pins: [],
  props: {
    mode: { type: 'select', label: 'Pen', default: 'ph', options: [option('ph', 'pH'), option('tds', 'TDS'), option('orp', 'ORP')] },
    ph: range('Sample pH', 7.2, 0, 14, 0.01, ''),
    tds: range('Sample dissolved solids', 180, 0, 5000, 1, 'ppm'),
    orp: range('Sample ORP', 250, -1000, 1000, 1, 'mV'),
    temp: range('Sample temperature', 25, 0, 60, 0.5, '°C'),
  },
  Render: ({ part }) => {
    const p = part.props;
    const text = p.mode === 'ph' ? `pH ${Number(p.ph).toFixed(1)}` : p.mode === 'tds' ? `${Math.round(p.tds)} ppm` : `${Math.round(p.orp)} mV`;
    return (
      <g>
        <rect x={6} y={0} width={28} height={84} rx={6} fill="#eceff1" stroke="#90a4ae" />
        <rect x={9} y={10} width={22} height={30} rx={2} fill="#b5c99a" />
        <text x={20} y={22} fontSize={5} textAnchor="middle" fontFamily="monospace" fill="#1b2a10">
          {text.split(' ')[0]}
        </text>
        <text x={20} y={32} fontSize={5} textAnchor="middle" fontFamily="monospace" fill="#1b2a10">
          {text.split(' ').slice(1).join(' ') || ''}
        </text>
        <text x={20} y={50} fontSize={4} textAnchor="middle" fontFamily={FONT}>{`${p.temp} °C`}</text>
        <rect x={14} y={84} width={12} height={24} rx={2} fill="#78909c" />
      </g>
    );
  },
};

// ── DIY kits ───────────────────────────────────────────────────────────────
const chaserKit: ComponentDef = {
  type: 'ne555-cd4017-chaser',
  name: 'NE555 + CD4017 LED chaser DIY kit',
  category: 'Trainer kits',
  description: 'The running-light kit: an NE555 astable (1 kΩ + speed pot + 10 kΩ, 10 µF) clocks a CD4017 decade counter that lights its ten LEDs in turn. Power it from 5–12 V; the knob sets the speed.',
  width: 140,
  height: 70,
  pins: [{ id: 'V+', x: 0, y: 25 }, { id: 'GND', x: 0, y: 45, ground: true }],
  props: { speed: range('Speed pot', 50, 0, 100, 1, '%') },
  electrical(ctx, part) {
    const vcc = ctx.node('V+');
    const gnd = ctx.node('GND');
    // 555 astable: R1 = 1 kΩ, R2 = 10 kΩ + pot (100 kΩ → 0), C = 10 µF.
    const dis = ctx.internal();
    const thr = ctx.internal();
    const out = ctx.internal();
    ctx.add(new Resistor(vcc, dis, 1000));
    ctx.add(new Resistor(dis, thr, 10_000 + 100_000 * (1 - part.props.speed / 100)));
    ctx.add(new Capacitor(thr, gnd, 10e-6, ctx.state('c', () => ({ v: 0 }))));
    ctx.add(new Timer555({ gnd, trig: thr, out, reset: vcc, ctrl: ctx.internal(), thr, dis, vcc }, ctx.internal(), ctx.state('ff', () => ({ q: false }))));
    // The counter's pins are internal nodes of the kit.
    const inner = new Map<string, number>([['VDD', vcc], ['VSS', gnd], ['CLK', out], ['RESET', gnd], ['CLK INH', gnd]]);
    const node = (id: string) => {
      if (!inner.has(id)) inner.set(id, ctx.internal());
      return inner.get(id)!;
    };
    const sub = new Proxy(ctx, { get: (t, k) => (k === 'node' ? node : typeof t[k as keyof typeof t] === 'function' ? (t[k as keyof typeof t] as (...a: unknown[]) => unknown).bind(t) : t[k as keyof typeof t]) });
    cd4017.electrical!(sub, { ...part, props: {} });
    for (let i = 0; i < 10; i++) {
      const mid = ctx.internal();
      ctx.add(new Resistor(node(`Q${i}`), mid, 470));
      const d = new Diode(mid, gnd, { vf: 1.9 });
      ctx.add(d);
      ctx.probe(`led${i}`, (v) => d.current(v));
    }
  },
  Render: ({ state }) => (
    <g>
      <rect x={0} y={0} width={140} height={70} rx={4} fill="#1b5e20" stroke="#0d3311" />
      {Array.from({ length: 10 }, (_, i) => {
        const on = Math.min(1, (state[`led${i}`] ?? 0) / 0.004);
        return (
          <g key={i}>
            {on > 0.05 && <Glow cx={20 + i * 12} cy={22} r={7} color="#ff3b2f" intensity={on} />}
            <circle cx={20 + i * 12} cy={22} r={4} fill={on > 0.05 ? '#ff3b2f' : '#5d1e1e'} />
          </g>
        );
      })}
      <rect x={20} y={40} width={22} height={14} fill="#212121" />
      <rect x={60} y={40} width={34} height={14} fill="#212121" />
      <text x={31} y={49} fontSize={4} fill="#ccc" textAnchor="middle">NE555</text>
      <text x={77} y={49} fontSize={4} fill="#ccc" textAnchor="middle">CD4017</text>
      <circle cx={118} cy={48} r={7} fill="#1565c0" />
    </g>
  ),
};

/** Peltier kit thermal model: cold-plate temperature follows the pumped heat with a time constant. */
class PeltierKit implements Element {
  dynamic = true;
  maxDt = 0.05;
  constructor(readonly p: number, readonly m: number, readonly st: { tc: number; amps: number }, readonly ambient: number) {}
  stamp(s: Stamper) {
    s.conductance(this.p, this.m, 1 / 2.15);
  }
  accept(v: Float64Array, info: StepInfo) {
    const vin = Math.max(0, at(v, this.p) - at(v, this.m));
    this.st.amps = vin / 2.15 + (vin > 9 ? 0.18 : 0);
    // Steady state ≈ ambient − 1.6 K per volt (fan-cooled heatsink), reached with a 40 s time constant.
    const target = this.ambient - 1.6 * vin;
    if (info.dt > 0) this.st.tc += ((target - this.st.tc) * info.dt) / 40;
  }
}
const peltierKit = simpleDef({
  type: 'peltier-cooling-kit',
  name: 'Thermoelectric (Peltier) cooling DIY kit',
  category: 'Actuators',
  description: 'TEC1-12706 with an aluminium heatsink, cold plate and 12 V fan: ≈ 5.6 A + 0.18 A for the fan at 12 V. The cold plate settles ≈ 1.6 K below ambient per volt (≈ 19 K at 12 V) with a 40 s time constant.',
  pins: ['+12V', 'GND'],
  color: '#455a64',
  props: { ambient: range('Ambient temperature', 30, 0, 45, 0.5, '°C') },
  summary: (p) => `Peltier kit · ${p.ambient} °C room`,
  build: (ctx, n, p) => {
    const st = ctx.state('thermal', () => ({ tc: p.ambient, amps: 0 }));
    ctx.add(new PeltierKit(n['+12V'], n.GND, st, p.ambient));
    ctx.add(new Resistor(n['+12V'], n.GND, 66));
    ctx.probe('cold', () => st.tc);
  },
});

const teslaKit: ComponentDef = {
  type: 'mini-tesla-coil',
  name: 'Mini Tesla coil kit (9–12 V)',
  category: 'Power',
  description: 'Slayer-exciter demo kit: a single transistor drives the primary and the secondary throws a small plasma arc and lights a nearby fluorescent tube wirelessly. Draws ≈ 1–2 A from 9–12 V (needs ≥ 8 V to oscillate). Keep it away from electronics.',
  width: 70,
  height: 90,
  pins: [{ id: '+', x: 0, y: 70 }, { id: '-', x: 0, y: 80, ground: true }],
  electrical(ctx) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    ctx.add(new Resistor(p, m, 7));
    ctx.probe('arc', (v) => (at(v, p) - at(v, m) >= 8 ? 1 : 0));
  },
  Render: ({ state }) => (
    <g>
      <path d="M0 70 H10" stroke="#d32f2f" strokeWidth={1.6} />
      <path d="M0 80 H10" stroke="#212121" strokeWidth={1.6} />
      <rect x={6} y={60} width={58} height={28} rx={3} fill="#1b5e20" />
      <rect x={7} y={67} width={6} height={16} rx={1} fill="#2e7d32" stroke="#0d3b12" strokeWidth={0.5} />
      <text x={15} y={71.3} fontSize={3.8} fill="#fff" fontFamily={FONT} fontWeight={800}>
        +
      </text>
      <text x={15} y={81.3} fontSize={3.8} fill="#fff" fontFamily={FONT} fontWeight={800}>
        −
      </text>
      <rect x={24} y={14} width={22} height={46} rx={3} fill="#c58b3e" stroke="#7b5320" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} x1={24} x2={46} y1={18 + i * 3.4} y2={18 + i * 3.4} stroke="#8d5a24" strokeWidth={0.8} />
      ))}
      <circle cx={35} cy={10} r={5} fill="#bdbdbd" />
      {(state.arc ?? 0) > 0.5 && (
        <>
          <Glow cx={35} cy={6} r={12} color="#ce93d8" intensity={1} />
          <path d="M35 6 L30 0 M35 6 L41 1 M35 6 L37 -2" stroke="#f3e5f5" strokeWidth={1.2} />
        </>
      )}
    </g>
  ),
};

export const BATCH_15: ComponentDef[] = [lm565, tca785, mc1496, ad7705, balancer, solarController, solarManager, qiTx, qiRx, psuKit, tachometer, soundMeter, waterPen, chaserKit, peltierKit, teslaKit];
