// Batch 12b: test instruments (non-contact voltage pen, insulation tester, LCR meter, LCR-T4
// component tester), the AC SCR dimmer and a Hall-sensored BLDC hub motor with its controller.
import type { ComponentDef } from '../types';
import { PinDevice } from '../../sim/device';
import { Regulator } from '../../sim/devices';
import { type Element, GMIN, Resistor, type StepInfo, type Stamper, at } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';
import { FONT, nodesOf } from './sensors';
import { Panel } from './modules4';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const range = (label: string, def: number, min: number, max: number, step: number, unit: string) => ({ type: 'range' as const, label, default: def, min, max, step, unit });

/** Engineering notation: 4.7k, 100n … */
export function eng(x: number, unit: string) {
  if (!Number.isFinite(x)) return `—${unit}`;
  const prefixes: [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  const a = Math.abs(x);
  const [scale, p] = prefixes.find(([s]) => a >= s) ?? prefixes[prefixes.length - 1];
  return `${(x / scale).toPrecision(3)} ${p}${unit}`;
}

function Lcd({ id, x, y, w, h }: { id: string; x: number; y: number; w: number; h: number }) {
  const view = useViews((s) => s.views.get(id)) as { lines?: string[] } | undefined;
  const lines = view?.lines ?? ['', ''];
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={2} fill="#b5c99a" stroke="#556b2f" />
      {lines.slice(0, 3).map((l, i) => (
        <text key={i} x={x + 4} y={y + 9 + i * 8} fontSize={6.5} fontFamily="monospace" fill="#1b2a10">
          {l}
        </text>
      ))}
    </g>
  );
}

// ── Non-contact AC voltage tester ──────────────────────────────────────────
class NcvPen implements Element {
  private lo = Infinity;
  private hi = -Infinity;
  private start = 0;
  constructor(readonly tip: number, readonly threshold: number, readonly st: { alert: number }) {}
  stamp(s: Stamper) {
    s.conductance(this.tip, -1, 1e-12);
  }
  accept(v: Float64Array, info: StepInfo) {
    const x = at(v, this.tip);
    this.lo = Math.min(this.lo, x);
    this.hi = Math.max(this.hi, x);
    // A changing field: the peak-to-peak swing (to earth) over the last 40 ms.
    if (info.t - this.start >= 0.04) {
      this.st.alert = this.hi - this.lo > 2 * this.threshold ? 1 : 0;
      this.lo = Infinity;
      this.hi = -Infinity;
      this.start = info.t;
    }
  }
}
const ncvPen: ComponentDef = {
  type: 'ncv-pen',
  name: 'Non-contact AC voltage tester pen',
  category: 'Instruments',
  description: 'Hold the tip near a conductor (wire the TIP pin to it — nothing flows): it beeps and lights red when the conductor carries AC above the threshold with respect to earth (≈ 48 V, or 12 V in high-sensitivity mode). DC and the neutral stay silent.',
  width: 100,
  height: 24,
  pins: [{ id: 'TIP', x: 0, y: 12 }],
  props: { sensitivity: { type: 'select', label: 'Sensitivity', default: '48', options: [option('48', 'Normal (48–1000 V AC)'), option('12', 'High (12–1000 V AC)')] } },
  electrical(ctx, part) {
    const st = ctx.state('ncv', () => ({ alert: 0 }));
    ctx.add(new NcvPen(ctx.node('TIP'), Number(part.props.sensitivity), st));
    ctx.probe('alert', () => st.alert);
  },
  Render: ({ state }) => (
    <g>
      <path d="M0 12 L14 6 H92 a6 6 0 0 1 0 12 H14 Z" fill="#fbc02d" stroke="#795548" />
      <rect x={14} y={6} width={14} height={12} fill={(state.alert ?? 0) > 0.5 ? '#ff1744' : '#ffcdd2'} />
      <text x={60} y={15} fontSize={6} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        NCV
      </text>
    </g>
  ),
};

// ── Insulation resistance tester ───────────────────────────────────────────
class Megger implements Element {
  constructor(readonly l: number, readonly e: number, readonly volts: number, readonly on: boolean) {}
  stamp(s: Stamper) {
    if (this.on) s.source(this.l, this.e, this.volts, 100_000);
    else s.conductance(this.l, this.e, 1e-12);
    // Cancel the solver's node leak on L so it doesn't sit across the insulation under test (E still anchors the pair).
    s.conductance(this.l, -1, -GMIN);
  }
}
const megger: ComponentDef = {
  type: 'insulation-tester',
  name: 'Insulation tester (megger)',
  category: 'Instruments',
  description: 'Applies 250 / 500 / 1000 V DC between L and E (through 100 kΩ, ≈ 1–5 mA short-circuit) while TEST is held and shows the insulation resistance up to 2 GΩ. Test only de-energised circuits — the test voltage is dangerous too.',
  width: 110,
  height: 80,
  pins: [{ id: 'L', x: 30, y: 80 }, { id: 'E', x: 80, y: 80 }],
  props: {
    volts: { type: 'select', label: 'Test voltage', default: '500', options: ['250', '500', '1000'].map((v) => option(v, `${v} V`)) },
    test: { type: 'boolean', label: 'TEST held', default: true },
  },
  electrical(ctx, part) {
    const l = ctx.node('L');
    const e = ctx.node('E');
    const V = Number(part.props.volts);
    ctx.add(new Megger(l, e, V, !!part.props.test));
    const ohms = (v: Float64Array) => {
      const vd = at(v, l) - at(v, e);
      const i = (V - vd) / 100_000;
      return i > 0 ? vd / i : Infinity;
    };
    ctx.probe('mohm', (v) => (part.props.test ? Math.min(2000, ohms(v) / 1e6) : 0));
    ctx.probe('v', (v) => at(v, l) - at(v, e));
  },
  Render: ({ part, state }) => {
    const m = state.mohm ?? 0;
    const text = !part.props.test ? '---' : m >= 1999 ? '>2.00 GΩ' : m >= 1 ? `${m.toPrecision(3)} MΩ` : `${(m * 1000).toPrecision(3)} kΩ`;
    return (
      <g>
        <rect x={0} y={0} width={110} height={72} rx={8} fill="#f57c00" stroke="#8d4a00" />
        <rect x={10} y={8} width={90} height={24} rx={2} fill="#b5c99a" />
        <text x={55} y={24} fontSize={9} textAnchor="middle" fontFamily="monospace" fill="#1b2a10">
          {text}
        </text>
        <text x={55} y={44} fontSize={6} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {part.props.volts} V {part.props.test ? '· TEST' : ''}
        </text>
        {[
          ['L', 30, '#d32f2f'],
          ['E', 80, '#212121'],
        ].map(([l, x, c]) => (
          <g key={l as string}>
            <path d={`M${x} 62 V80`} stroke={c as string} strokeWidth={2} />
            <circle cx={x as number} cy={60} r={4.5} fill="#212121" stroke={c as string} strokeWidth={1.2} />
            <circle cx={x as number} cy={60} r={1.8} fill="#9e9e9e" />
            <text x={(x as number) + 7} y={62} fontSize={6} fontFamily={FONT} fontWeight={800}>
              {l}
            </text>
          </g>
        ))}
      </g>
    );
  },
};

// ── LCR meter (AC impedance) ───────────────────────────────────────────────
/** Lock-in impedance measurement: a sine through Rs, the DUT voltage and current demodulated over whole cycles. */
class ImpedanceBridge implements Element {
  dynamic = true;
  maxDt: number;
  private acc = [0, 0, 0, 0];
  private t0 = -1;
  private cycles = 0;
  constructor(
    readonly a: number,
    readonly b: number,
    readonly hz: number,
    readonly st: { r: number; x: number; valid: boolean },
    readonly amp = 0.5,
    readonly rs = 100,
    readonly bias = 0,
  ) {
    this.maxDt = 1 / (hz * 100);
  }
  private src(t: number) {
    return this.bias + this.amp * Math.sin(2 * Math.PI * this.hz * t);
  }
  stamp(s: Stamper) {
    s.source(this.a, -1, this.src(s.t), this.rs);
    s.source(this.b, -1, this.bias, this.rs);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (info.dt <= 0) return;
    if (this.t0 < 0) this.t0 = info.t;
    const va = at(v, this.a);
    const vb = at(v, this.b);
    const vd = va - vb;
    const i = (this.src(info.t) - va) / this.rs;
    const w = 2 * Math.PI * this.hz * info.t;
    const [sn, cs] = [Math.sin(w), Math.cos(w)];
    // Skip the first two cycles (DC transients), then demodulate over ten.
    const cyc = Math.floor((info.t - this.t0) * this.hz);
    if (cyc < 2) return;
    this.acc[0] += vd * sn * info.dt;
    this.acc[1] += vd * cs * info.dt;
    this.acc[2] += i * sn * info.dt;
    this.acc[3] += i * cs * info.dt;
    if (cyc >= 12 + this.cycles) {
      const [vr, vi, ir, ii] = this.acc;
      const den = ir * ir + ii * ii;
      if (den > 0) {
        // Z = V / I with phasors V = vr + j·vi (sin reference), I = ir + j·ii.
        this.st.r = (vr * ir + vi * ii) / den;
        this.st.x = (vi * ir - vr * ii) / den;
        this.st.valid = true;
      } else {
        this.st.r = Infinity;
        this.st.x = 0;
        this.st.valid = false;
      }
      this.acc = [0, 0, 0, 0];
      this.cycles += 10;
    }
  }
}

function readLcr(st: { r: number; x: number; valid: boolean }, hz: number, mode: string) {
  const w = 2 * Math.PI * hz;
  const { r, x } = st;
  if (!st.valid || !Number.isFinite(r)) return { kind: 'open', value: Infinity, esr: NaN };
  if (mode === 'R' || (mode === 'auto' && Math.abs(x) < 0.05 * Math.abs(r))) return { kind: 'R', value: r, esr: r };
  if (mode === 'C' || (mode === 'auto' && x < 0)) return { kind: 'C', value: -1 / (w * x), esr: r };
  return { kind: 'L', value: x / w, esr: r };
}

const lcrMeter: ComponentDef = {
  type: 'lcr-meter',
  name: 'LCR meter (MS6013 / MY6243 / MTQ-4070, SMD tweezers MS8910)',
  category: 'Instruments',
  description: 'Measures the part between + and − with a 0.5 V test sine through 100 Ω at 100 Hz, 1 kHz or 10 kHz: auto mode shows R, C or L from the phase of the impedance, plus ESR (series resistance). Measure parts out of circuit.',
  width: 110,
  height: 90,
  pins: [{ id: '+', x: 35, y: 90 }, { id: '-', x: 75, y: 90 }],
  props: {
    freq: { type: 'select', label: 'Test frequency', default: '1000', options: [option('100', '100 Hz'), option('1000', '1 kHz'), option('10000', '10 kHz')] },
    mode: { type: 'select', label: 'Mode', default: 'auto', options: [option('auto', 'Auto'), option('R', 'R'), option('C', 'C'), option('L', 'L')] },
  },
  electrical(ctx, part) {
    const hz = Number(part.props.freq);
    const st = ctx.state(`lcr${hz}`, () => ({ r: Infinity, x: 0, valid: false }));
    ctx.add(new ImpedanceBridge(ctx.node('+'), ctx.node('-'), hz, st));
    const read = () => readLcr(st, hz, part.props.mode);
    ctx.probe('R', () => (read().kind === 'R' ? read().value : NaN));
    ctx.probe('C', () => (read().kind === 'C' ? read().value : NaN));
    ctx.probe('L', () => (read().kind === 'L' ? read().value : NaN));
    ctx.probe('ESR', () => read().esr);
    let version = 0;
    ctx.view(() => {
      const m = read();
      const lines = m.kind === 'open' ? ['OL', ''] : [`${m.kind} ${eng(m.value, m.kind === 'R' ? 'Ω' : m.kind === 'C' ? 'F' : 'H')}`, m.kind === 'R' ? '' : `ESR ${eng(m.esr, 'Ω')}`];
      return { version: version++, lines };
    });
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={110} height={82} rx={8} fill="#263238" stroke="#000" />
      <Lcd id={part.id} x={8} y={8} w={94} h={26} />
      <text x={55} y={50} fontSize={6} textAnchor="middle" fill="#fff" fontFamily={FONT} fontWeight={800}>
        LCR · {Number(part.props.freq) >= 1000 ? `${Number(part.props.freq) / 1000} kHz` : `${part.props.freq} Hz`}
      </text>
      {[
        ['+', 35, '#d32f2f'],
        ['−', 75, '#212121'],
      ].map(([l, x, c]) => (
        <g key={l as string}>
          <path d={`M${x} 66 V90`} stroke={c as string} strokeWidth={2} />
          <circle cx={x as number} cy={64} r={4.5} fill="#111" stroke={c === '#212121' ? '#9e9e9e' : (c as string)} strokeWidth={1.2} />
          <circle cx={x as number} cy={64} r={1.8} fill="#9e9e9e" />
          <text x={(x as number) + 7} y={66} fontSize={6} fill={l === '+' ? '#ef5350' : '#fff'}>
            {l}
          </text>
        </g>
      ))}
    </g>
  ),
};

// ── LCR-T4 component tester ────────────────────────────────────────────────
type Drive = 'H' | 'L' | 'Z' | 'B' | 'b';
/** Probe drivers of the tester: 5 V or 0 V through 680 Ω, 5 V (B) or 0 V (b) through 470 kΩ for base drive, or high-Z. */
class T4Probes implements Element {
  dynamic = true;
  maxDt = 2e-5;
  modes: Drive[] = ['Z', 'Z', 'Z'];
  ac: [number, number] | null = null;
  constructor(readonly p: number[]) {}
  stamp(s: Stamper) {
    this.p.forEach((node, k) => {
      if (this.ac && (k === this.ac[0] || k === this.ac[1])) {
        const v = k === this.ac[0] ? 2.5 + 0.5 * Math.sin(2 * Math.PI * 1000 * s.t) : 2.5;
        s.source(node, -1, v, 680);
        return;
      }
      const m = this.modes[k];
      if (m === 'H') s.source(node, -1, 5, 680);
      else if (m === 'L') s.source(node, -1, 0, 680);
      else if (m === 'B') s.source(node, -1, 5, 470_000);
      else if (m === 'b') s.source(node, -1, 0, 470_000);
      else s.conductance(node, -1, 1e-9);
    });
  }
}

const AC_SETTLE = 60e-3;
class T4Sequencer implements Element {
  private stepStart = -1;
  private idx = 0;
  private samples: number[][] = [];
  private mid: number[][] = [];
  private acAcc = [0, 0, 0, 0];
  constructor(
    readonly probes: T4Probes,
    readonly st: { lines: string[]; kind: string; value: number; version: number },
  ) {}
  stamp() {}
  private plan(): { modes: Drive[]; ac?: [number, number]; hold: number }[] {
    const pairs: [number, number][] = [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1]];
    const dc = pairs.map(([a, b]) => {
      const modes: Drive[] = ['Z', 'Z', 'Z'];
      modes[a] = 'H';
      modes[b] = 'L';
      return { modes, hold: 2e-3 };
    });
    // Gain tests for every collector/emitter choice: NPN (base pulled up, C high, E low), then PNP (mirrored).
    const gain = (base: Drive, c: Drive, e: Drive) =>
      pairs.map(([pc, pe]) => {
        const modes: Drive[] = [base, base, base];
        modes[pc] = c;
        modes[pe] = e;
        return { modes, hold: 2e-3 };
      });
    // AC step: settle at the 2.5 V bias (leftover charge from the DC tests decays), then demodulate ten cycles.
    return [...dc, ...gain('B', 'H', 'L'), ...gain('b', 'L', 'H'), { modes: ['Z', 'Z', 'Z'], ac: [0, 1], hold: AC_SETTLE + 10e-3 }];
  }
  accept(v: Float64Array, info: StepInfo) {
    const plan = this.plan();
    const step = plan[this.idx];
    if (this.stepStart < 0) {
      this.stepStart = info.t;
      this.apply(step);
      return;
    }
    if (step.ac) {
      const [a, b] = step.ac;
      const t = info.t - this.stepStart;
      if (t > AC_SETTLE && info.dt > 0) {
        const va = at(v, this.probes.p[a]);
        const vb = at(v, this.probes.p[b]);
        const src = 2.5 + 0.5 * Math.sin(2 * Math.PI * 1000 * info.t);
        const i = (src - va) / 680;
        const w = 2 * Math.PI * 1000 * info.t;
        this.acAcc[0] += (va - vb) * Math.sin(w) * info.dt;
        this.acAcc[1] += (va - vb) * Math.cos(w) * info.dt;
        this.acAcc[2] += i * Math.sin(w) * info.dt;
        this.acAcc[3] += i * Math.cos(w) * info.dt;
      }
    }
    if (!this.mid[this.idx] && info.t - this.stepStart >= step.hold / 2) this.mid[this.idx] = this.probes.p.map((n) => at(v, n));
    if (info.t - this.stepStart < step.hold) return;
    // Record this configuration's probe voltages.
    this.samples[this.idx] = this.probes.p.map((n) => at(v, n));
    this.idx++;
    if (this.idx >= plan.length) {
      this.analyse();
      this.idx = 0;
      this.samples = [];
      this.mid = [];
      this.acAcc = [0, 0, 0, 0];
    }
    this.stepStart = info.t;
    this.apply(plan[this.idx]);
  }
  private apply(step: { modes: Drive[]; ac?: [number, number] }) {
    this.probes.modes = step.modes;
    this.probes.ac = step.ac ?? null;
  }
  private analyse() {
    const pairs: [number, number][] = [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1]];
    const dc = pairs.map(([a, b], k) => {
      const s = this.samples[k];
      const m = this.mid[k] ?? s;
      const i = (5 - s[a]) / 680;
      // Current still changing between mid-step and the end: a capacitor charging, not a resistor.
      const settled = Math.abs((5 - m[a]) / 680 - i) <= 0.02 * Math.abs(i) + 1e-6;
      return { a, b, vd: s[a] - s[b], i, settled };
    });
    const conducts = (a: number, b: number) => dc.find((d) => d.a === a && d.b === b)!;
    const on = (a: number, b: number) => conducts(a, b).i > 50e-6;
    const isJunction = (a: number, b: number) => on(a, b) && !on(b, a) && conducts(a, b).vd > 0.15 && conducts(a, b).vd < 1.3;
    let lines: string[] = ['?', ''];
    let kind = 'none';
    let value = NaN;
    // Bipolar transistors: two junctions sharing the base.
    for (const base of [0, 1, 2]) {
      const [x, y] = [0, 1, 2].filter((k) => k !== base);
      const npn = isJunction(base, x) && isJunction(base, y);
      const pnp = isJunction(x, base) && isJunction(y, base);
      if (!npn && !pnp) continue;
      let best = { hfe: 0, c: x, e: y };
      for (const [c, e] of [[x, y], [y, x]]) {
        const k = pairs.findIndex(([pc, pe]) => pc === c && pe === e);
        const s = this.samples[(npn ? 6 : 12) + k];
        if (!s) continue;
        const ib = npn ? (5 - s[base]) / 470_000 : s[base] / 470_000;
        const ic = npn ? (5 - s[c]) / 680 : s[c] / 680;
        const hfe = ib > 0 ? ic / ib : 0;
        if (hfe > best.hfe) best = { hfe, c, e };
      }
      kind = npn ? 'NPN' : 'PNP';
      value = best.hfe;
      lines = [`${kind} B=${base + 1} C=${best.c + 1} E=${best.e + 1}`, `hFE=${Math.round(best.hfe)}`];
      this.publish(lines, kind, value);
      return;
    }
    const junctions = pairs.filter(([a, b]) => isJunction(a, b));
    if (junctions.length === 1) {
      const [a, b] = junctions[0];
      kind = 'diode';
      value = conducts(a, b).vd;
      lines = [`Diode ${a + 1}▶|${b + 1}`, `Vf=${(value * 1000).toFixed(0)} mV`];
      this.publish(lines, kind, value);
      return;
    }
    const res = [[0, 1], [0, 2], [1, 2]].find(([a, b]) => on(a, b) && on(b, a) && conducts(a, b).settled && conducts(b, a).settled);
    if (res) {
      const [a, b] = res;
      const d = conducts(a, b);
      kind = 'R';
      value = d.vd / d.i;
      lines = [`${a + 1}─▭─${b + 1}`, eng(value, 'Ω')];
      this.publish(lines, kind, value);
      return;
    }
    const [vr, vi, ir, ii] = this.acAcc;
    const den = ir * ir + ii * ii;
    if (den > 0) {
      const x = (vi * ir - vr * ii) / den;
      const r = (vr * ir + vi * ii) / den;
      const w = 2 * Math.PI * 1000;
      if (x < -1e-3 && Math.abs(x) > 0.1 * Math.abs(r)) {
        kind = 'C';
        value = -1 / (w * x);
        lines = ['1─┤├─2', eng(value, 'F')];
        this.publish(lines, kind, value);
        return;
      }
    }
    this.publish(['No, unknown or', 'damaged part'], 'none', NaN);
  }
  private publish(lines: string[], kind: string, value: number) {
    this.st.lines = lines;
    this.st.kind = kind;
    this.st.value = value;
    this.st.version++;
  }
}
const KINDS = ['none', 'R', 'C', 'diode', 'NPN', 'PNP'];
const lcrT4: ComponentDef = {
  type: 'lcr-t4',
  name: 'LCR-T4 component / transistor tester',
  category: 'Instruments',
  description: 'ATmega328 auto-identifier with three test clips: resistors (value), capacitors (value, between clips 1 and 2), diodes (direction, Vf) and NPN / PNP bipolar transistors (pin-out and hFE). It re-tests continuously; put one out-of-circuit part on the clips.',
  width: 110,
  height: 90,
  pins: [{ id: '1', x: 30, y: 90 }, { id: '2', x: 55, y: 90 }, { id: '3', x: 80, y: 90 }],
  electrical(ctx) {
    const p = ['1', '2', '3'].map((id) => ctx.node(id));
    const st = ctx.state('t4', () => ({ lines: ['Testing…', ''], kind: 'none', value: NaN, version: 0 }));
    const probes = new T4Probes(p);
    ctx.add(probes);
    ctx.add(new T4Sequencer(probes, st));
    ctx.probe('kind', () => KINDS.indexOf(st.kind));
    ctx.probe('value', () => st.value);
    ctx.view(() => ({ version: st.version, lines: st.lines }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={110} height={82} rx={4} fill="#1565c0" stroke="#0d3c7a" />
      <Lcd id={part.id} x={8} y={8} w={94} h={26} />
      <rect x={20} y={48} width={70} height={18} rx={2} fill="#212121" />
      {['1', '2', '3'].map((id, i) => (
        <g key={id}>
          <path d={`M${30 + i * 25} 62 V90`} stroke={LEG} strokeWidth={1.6} />
          <rect x={27 + i * 25} y={82} width={6} height={5} rx={1} fill={['#d32f2f', '#fbc02d', '#212121'][i]} />
          <text x={30 + i * 25} y={58} fontSize={7} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            {id}
          </text>
        </g>
      ))}
    </g>
  ),
};

// ── AC SCR (thyristor) dimmer ──────────────────────────────────────────────
/** Phase-angle control: the triac/SCR pair turns on α after each zero crossing and off at the next one. */
class PhaseControl implements Element {
  private sign = 0;
  private zc = -1;
  private half = 0.01;
  on = false;
  constructor(readonly l: number, readonly n: number, readonly out: number, readonly fire: number) {}
  stamp(s: Stamper) {
    s.conductance(this.l, this.out, this.on ? 1 / 0.05 : 1e-7);
  }
  accept(v: Float64Array, info: StepInfo) {
    const x = at(v, this.l) - at(v, this.n);
    const sign = x > 0 ? 1 : x < 0 ? -1 : 0;
    if (sign !== 0 && sign !== this.sign) {
      if (this.zc >= 0) this.half = clamp(info.t - this.zc, 0.004, 0.02);
      this.zc = info.t;
      this.sign = sign;
      this.on = false;
    }
    if (this.zc >= 0 && !this.on && info.t - this.zc >= this.fire * this.half && this.fire < 0.98) this.on = true;
  }
}
const scrDimmer: ComponentDef = {
  type: 'scr-dimmer',
  name: 'AC SCR voltage regulator / dimmer (2000–5000 W)',
  category: 'Power',
  description: 'Phase-angle controller for heaters, lamps and universal motors: the knob sets the firing angle (0 % = off, 100 % = full) and the load between L-OUT and N gets the chopped mains. Put it in the live wire; resistive loads behave as calculated, motors only roughly.',
  width: 80,
  height: 60,
  pins: [{ id: 'L-IN', x: 0, y: 15 }, { id: 'N', x: 0, y: 45 }, { id: 'L-OUT', x: 80, y: 15 }],
  props: { level: range('Knob', 50, 0, 100, 1, '%') },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['L-IN', 'N', 'L-OUT']);
    // Firing delay as a fraction of each half cycle (level 50 % fires at 90°).
    const fire = 1 - part.props.level / 100;
    ctx.add(new PhaseControl(n['L-IN'], n.N, n['L-OUT'], fire));
    ctx.add(new Resistor(n['L-IN'], n.N, 1e6));
    ctx.probe('angle', () => fire * 180);
  },
  Render: ({ part }) => (
    <g>
      <Panel w={80} h={60} color="#37474f" title="SCR 4000W" />
      {/* Labels at the pin rows (15 / 45), not Panel's 10-unit grid. */}
      <text x={4} y={16.3} fontSize={3.8} fill="#fff">
        L-IN
      </text>
      <text x={4} y={46.3} fontSize={3.8} fill="#fff">
        N
      </text>
      <text x={76} y={16.3} fontSize={3.8} fill="#fff" textAnchor="end">
        L-OUT
      </text>
      <circle cx={45} cy={38} r={10} fill="#212121" stroke="#9e9e9e" />
      <g transform={`rotate(${-135 + 2.7 * part.props.level} 45 38)`}>
        <rect x={44} y={29} width={2} height={7} fill="#fff" />
      </g>
    </g>
  ),
};

// ── BLDC hub motor + Hall-sensored controller ──────────────────────────────
type Rotor = { w: number; theta: number; i: number };
const HALL_SEQ = [0b101, 0b100, 0b110, 0b010, 0b011, 0b001];
/** Hub motor as its commutated DC equivalent between U and W (V unused), with wheel inertia and road load. */
class HubMotor implements Element {
  dynamic = true;
  maxDt = 1e-3;
  constructor(
    readonly u: number,
    readonly v: number,
    readonly wPin: number,
    readonly rotor: Rotor,
    readonly ke: number,
    readonly r: number,
    readonly inertia: number,
    readonly load: (w: number) => number,
  ) {}
  stamp(s: Stamper) {
    s.source(this.u, this.wPin, this.ke * this.rotor.w, this.r);
    s.conductance(this.v, this.wPin, 1e-9);
  }
  accept(v: Float64Array, info: StepInfo) {
    const st = this.rotor;
    st.i = (at(v, this.u) - at(v, this.wPin) - this.ke * st.w) / this.r;
    if (info.dt <= 0) return;
    const torque = this.ke * st.i - this.load(st.w);
    st.w = Math.max(0, st.w + (info.dt * torque) / this.inertia);
    st.theta += st.w * info.dt;
  }
}
class HallSensors extends PinDevice {
  private last = '';
  constructor(n: N, readonly rotor: Rotor, readonly polePairs: number) {
    super(n, n['5V'], n.GND, { outputs: ['HA', 'HB', 'HC'], openDrain: ['HA', 'HB', 'HC'], vmin: 3.5, rout: 50 });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    if (this.powered) {
      const elec = (this.rotor.theta * this.polePairs) % (2 * Math.PI);
      const code = HALL_SEQ[Math.floor(elec / (Math.PI / 3)) % 6];
      this.drive('HA', code & 4 ? 'z' : false);
      this.drive('HB', code & 2 ? 'z' : false);
      this.drive('HC', code & 1 ? 'z' : false);
    }
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
}
const HUB_PINS = ['U', 'V', 'W', 'HA', 'HB', 'HC', '5V', 'GND'];
const hubMotor: ComponentDef = {
  type: 'bldc-hub-motor',
  name: 'BLDC hub motor kit (24/36/48 V, 350–1000 W)',
  category: 'Actuators',
  description: 'E-bike conversion hub motor with Hall sensors (23 pole pairs). Wire U/V/W and HA/HB/HC/5V/GND to a Hall-sensored BLDC controller. Electrically it is modelled as its commutated DC equivalent between U and W (back-EMF ∝ speed); the wheel, bike and rider give it inertia, and the road a load.',
  width: 110,
  height: 110,
  pins: HUB_PINS.map((id, i) => ({ id, x: 10 + i * 12.5, y: 110 })),
  props: {
    voltage: { type: 'select', label: 'Rated voltage', default: '36', options: ['24', '36', '48'].map((v) => option(v, `${v} V`)) },
    load: { type: 'select', label: 'Road', default: 'flat', options: [option('free', 'Wheel off the ground'), option('flat', 'Flat road, 100 kg'), option('hill', '5 % hill, 100 kg')] },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, HUB_PINS);
    const vr = Number(part.props.voltage);
    // ≈ 280 rpm no-load at the rated voltage on a 26" wheel.
    const ke = vr / ((280 * 2 * Math.PI) / 60);
    const rotor = ctx.state('rotor', () => ({ w: 0, theta: 0, i: 0 }));
    const free = part.props.load === 'free';
    const radius = 0.33;
    const mass = free ? 3 : 100;
    const slope = part.props.load === 'hill' ? 0.05 : 0;
    // Bearing drag with the wheel up; on the road, rolling resistance, the hill and air drag (½ρCdA ≈ 0.4).
    const load = (w: number) => (w <= 0 ? 0 : free ? 0.3 : mass * 9.81 * (0.012 + slope) * radius + 0.4 * (w * radius) ** 2 * radius);
    ctx.add(new HubMotor(n.U, n.V, n.W, rotor, ke, 0.25, mass * radius * radius + 0.2, load));
    ctx.add(new HallSensors(n, rotor, 23));
    ctx.add(new Resistor(n['5V'], n.GND, 2000));
    ctx.probe('rpm', () => (rotor.w * 60) / (2 * Math.PI));
    ctx.probe('kmh', () => rotor.w * radius * 3.6);
    ctx.probe('current', () => rotor.i);
  },
  Render: ({ state }) => {
    const angle = ((state.rpm ?? 0) * 6) % 360;
    return (
      <g>
        <circle cx={55} cy={50} r={46} fill="#212121" stroke="#000" strokeWidth={3} />
        <circle cx={55} cy={50} r={20} fill="#9e9e9e" stroke="#616161" />
        <g transform={`rotate(${angle} 55 50)`}>
          {Array.from({ length: 12 }, (_, i) => (
            <line key={i} x1={55} y1={50} x2={55 + 44 * Math.cos((i * Math.PI) / 6)} y2={50 + 44 * Math.sin((i * Math.PI) / 6)} stroke="#bdbdbd" strokeWidth={0.6} />
          ))}
        </g>
        <text x={55} y={53} fontSize={6} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {Math.round(state.kmh ?? 0)} km/h
        </text>
        {/* Axle cable down to the phase + Hall connector. */}
        <path d="M55 70 V99" stroke="#616161" strokeWidth={3} />
        <rect x={3} y={99} width={104} height={7} rx={1.5} fill="#37474f" stroke="#111" strokeWidth={0.5} />
        {HUB_PINS.map((p, i) => (
          <g key={p}>
            <path d={`M${10 + i * 12.5} 106 V110`} stroke={LEG} strokeWidth={1.4} />
            <text x={10 + i * 12.5} y={104} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={700}>
              {p}
            </text>
          </g>
        ))}
      </g>
    );
  },
};

/** Averaged inverter: U−W gets duty × battery while the Hall pattern is valid. */
class BldcStage implements Element {
  nonlinear = true;
  constructor(readonly n: N, readonly st: { duty: number }) {}
  stamp(s: Stamper) {
    const { 'BAT+': vp, 'BAT-': vn, U: mp, W: mn } = this.n;
    const G = 50;
    const d = this.st.duty;
    const nodes = [vp, vn, mp, mn];
    const v = nodes.map((x) => s.v(x));
    let i = G * (d * (v[0] - v[1]) - (v[2] - v[3]));
    let row = [G * d, -G * d, -G, G];
    if (i < 0 || d === 0) {
      i = 0;
      row = [0, 0, 0, 0];
    }
    s.device(nodes, [d * i, -d * i, -i, i], [row.map((x) => d * x), row.map((x) => -d * x), row.map((x) => -x), row], v);
    s.conductance(mp, mn, 1e-6);
  }
}
class BldcLogic extends PinDevice {
  private last = '';
  constructor(n: N, readonly st: { duty: number }) {
    super(n, n['5V'], n.GND, { inputs: ['HA', 'HB', 'HC', 'BRAKE'], vmin: 4, thresholds: [1, 2.5], pullUps: { HA: 4700, HB: 4700, HC: 4700, BRAKE: 10_000 } });
  }
  protected stateKey() {
    return this.st.duty.toFixed(2);
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    const code = (this.level('HA') ? 4 : 0) | (this.level('HB') ? 2 : 0) | (this.level('HC') ? 1 : 0);
    const thr = at(v, this.nodes.THR) - at(v, this.gnd);
    // 0.8–4.2 V throttle; Hall 000/111 (missing or broken sensors) or a pulled brake cut the drive.
    const duty = this.powered && code !== 0 && code !== 7 && this.level('BRAKE') ? clamp((thr - 0.8) / 3.4, 0, 1) : 0;
    this.st.duty = Math.round(duty * 100) / 100;
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
}
const CTRL_LEFT = ['BAT+', 'BAT-', '5V', 'THR', 'GND', 'BRAKE'];
const CTRL_RIGHT = ['U', 'V', 'W', 'HA', 'HB', 'HC'];
const bldcController: ComponentDef = {
  type: 'bldc-controller-500w',
  name: 'BLDC motor controller 12–36 V 500 W (Hall-sensored)',
  category: 'Actuators',
  description: 'E-bike / scooter controller: a hall throttle (0.8–4.2 V on THR, fed from its 5 V) sets the duty, BRAKE pulled to GND (e-brake lever) cuts the drive, and it only commutates with a valid Hall pattern (unplugged sensors read 111 → no drive). Phases are simulated as their commutated average between U and W.',
  width: 100,
  height: 80,
  pins: [...CTRL_LEFT.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...CTRL_RIGHT.map((id, i) => ({ id, x: 100, y: 10 + i * 10 }))],
  electrical(ctx) {
    const n = nodesOf(ctx, [...CTRL_LEFT, ...CTRL_RIGHT]);
    ctx.add(new Resistor(n['BAT+'], n['BAT-'], 5000));
    ctx.add(new Resistor(n.GND, n['BAT-'], 0.01));
    ctx.add(new Regulator(n['BAT+'], n['BAT-'], n['5V'], 5, 1.5));
    ctx.add(new Resistor(n.THR, n.GND, 100_000));
    const st = ctx.state('duty', () => ({ duty: 0 }));
    ctx.add(new BldcLogic(n, st));
    ctx.add(new BldcStage(n, st));
    ctx.probe('duty', () => st.duty);
  },
  Render: () => <Panel w={100} h={80} color="#263238" title="BLDC 500W" left={CTRL_LEFT} right={CTRL_RIGHT} />,
};

export const BATCH_12B: ComponentDef[] = [ncvPen, megger, lcrMeter, lcrT4, scrDimmer, hubMotor, bldcController];
