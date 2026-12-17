// Passive and discrete wave 2: battery types, supercapacitor, trimmer/precision/slide pots, bare
// NTC, resistor network, film and trimmer capacitors, crystal, mains transformer, fuse, DIAC,
// SCR/TRIAC/UJT/PUT thyristors, JFET, IGBT, speaker, piezo disc, electret mic, siren, solar panel
// and AC-DC / wall-adapter supplies.
import { useRef } from 'react';
import type { ComponentDef, PartRenderProps, PinDef } from './types';
import { DCDC, Mosfet } from '../sim/devices';
import { Capacitor, Diode, type Element, Inductor, Resistor, type StepInfo, type Stamper, VoltageSource, at } from '../sim/solver';
import { formatSI } from '../lib/units';
import { LEG, Warning } from './common';
import { Axial, To220, To92, to220Pins, to92Pins } from './packages';
import { CoinCell, potentiometer } from './basic';
import { ceramicCap } from './analog';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const volts = (a: number, b: number) => (v: Float64Array) => at(v, a) - at(v, b);
const twoPin = (a = '+', b = '-', w = 50, y = 0): PinDef[] => [
  { id: b, x: 10, y, label: b === '-' ? '−' : b },
  { id: a, x: w - 10, y, label: a },
];

// ── Batteries ───────────────────────────────────────────────────────────────
function cell(type: string, name: string, description: string, v: number, r: number, color: string, label = `${v}V`, coin = false): ComponentDef {
  return {
    type,
    name,
    category: 'Power',
    description: `${description} (${v} V, ${r} Ω internal resistance).`,
    width: 50,
    height: 80,
    pins: twoPin(),
    electrical(ctx) {
      ctx.add(new VoltageSource(ctx.node('+'), ctx.node('-'), v, r));
    },
    Render: () => (coin ? <CoinCell label={name.split(' ')[0]} volts={v} /> : (
      <g>
        <rect x={6} y={0} width={8} height={8} rx={1} fill="#9aa" />
        <rect x={36} y={0} width={8} height={8} rx={1} fill="#9aa" />
        <rect x={2} y={8} width={46} height={72} rx={4} fill={color} stroke="#0005" />
        <text x={25} y={50} fontSize={label.length > 5 ? 9 : 12} fill="#fff" textAnchor="middle" fontWeight="bold" fontFamily="sans-serif">
          {label}
        </text>
        <text x={25} y={64} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {name.split(' (')[0]}
        </text>
        <text x={10} y={22} fontSize={10} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          −
        </text>
        <text x={40} y={22} fontSize={10} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          +
        </text>
      </g>
    )),
  };
}

const BATTERIES = [
  cell('battery-aaa', 'AAA cell', 'Alkaline AAA', 1.5, 0.25, '#2e7d32'),
  ...[3, 4, 6, 8].map((n) => cell(`battery-${n}aa`, `${n}× AA battery pack`, `${n} AA cells in series`, 1.5 * n, 0.15 * n, '#212121')),
  ...[2, 3, 4].map((n) => cell(`battery-18650-${n}s`, `18650 pack ${n}S (with BMS)`, `${n} Li-ion cells in series`, +(3.7 * n).toFixed(1), 0.1 * n, '#6a1b9a')),
  cell('battery-14500', '14500 Li-ion cell (AA size)', 'AA-sized Li-ion', 3.7, 0.15, '#1565c0'),
  cell('battery-21700', '21700 Li-ion cell', 'High-capacity Li-ion', 3.7, 0.03, '#00838f'),
  cell('battery-lifepo4', 'LiFePO4 cell (18650 / 26650 / 32700)', 'Lithium iron phosphate', 3.2, 0.03, '#2e7d32'),
  cell('battery-lipo-1s', 'LiPo pouch cell 1S', 'Flat lithium-polymer cell (350–1000 mAh)', 3.7, 0.08, '#c62828'),
  cell('battery-cr1220', 'CR1220 coin cell', 'Small lithium coin cell (RTC backup)', 3, 40, '#8d969e', undefined, true),
  cell('battery-cr2016', 'CR2016 coin cell', 'Thin lithium coin cell', 3, 20, '#8d969e', undefined, true),
  cell('battery-cr2025', 'CR2025 coin cell', 'Lithium coin cell', 3, 15, '#8d969e', undefined, true),
  cell('battery-lr44', 'LR44 button cell', 'Alkaline button cell (also LR41)', 1.5, 8, '#b0bec5', undefined, true),
  cell('battery-a23', 'A23 12 V battery', 'Small 12 V alkaline (remote controls)', 12, 30, '#37474f'),
];

export const supercap: ComponentDef = {
  type: 'supercapacitor',
  name: 'Supercapacitor (5.5 V)',
  category: 'Passive',
  description: 'Coin-style double-layer capacitor (0.1–1 F, 5.5 V max) with ≈ 30 Ω ESR: RTC backup or tiny energy store. Do not exceed 5.5 V.',
  width: 40,
  height: 40,
  pins: [
    { id: '-', x: 10, y: 40, label: '−' },
    { id: '+', x: 30, y: 40, label: '+' },
  ],
  props: { capacitance: { type: 'select', label: 'Capacitance', default: '1', options: ['0.1', '0.22', '0.47', '1'].map((c) => option(c, `${c} F`)) } },
  electrical(ctx, part) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    const mid = ctx.internal();
    ctx.add(new Resistor(p, mid, 30));
    ctx.add(new Capacitor(mid, m, Number(part.props.capacitance), ctx.state('c', () => ({ v: 0 }))));
    ctx.probe('v', volts(p, m));
  },
  Render: ({ part, state }) => (
    <g>
      <path d="M10 30 V40 M30 30 V40" stroke={LEG} strokeWidth={1.6} />
      <circle cx={20} cy={16} r={15} fill="#cfd8dc" stroke="#78909c" />
      <text x={20} y={15} fontSize={5.5} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {part.props.capacitance}F
      </text>
      <text x={20} y={22} fontSize={4.5} textAnchor="middle" fontFamily={FONT}>
        5.5V
      </text>
      {(state.v ?? 0) > 5.6 && <Warning x={34} y={0} text={`Over-voltage: ${(state.v ?? 0).toFixed(1)} V (max 5.5 V)`} />}
    </g>
  ),
};

// ── Potentiometer variants, NTC, resistor network ───────────────────────────
/** Vertical slide fader in the potentiometer footprint; drag the knob (or scroll) while simulating. */
function SlidePotRender({ part, running, setProp }: PartRenderProps) {
  const value: number = part.props.value;
  const drag = useRef<{ y: number; v: number } | null>(null);
  const top = 6;
  const travel = 30;
  const ky = top + (1 - value) * travel;
  return (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 44 V50`} stroke={LEG} strokeWidth={1.6} />
      ))}
      <rect x={4} y={0} width={32} height={45} rx={2} fill="#263238" stroke="#11181c" />
      <rect x={18.5} y={top - 1} width={3} height={travel + 2} rx={1.5} fill="#0b0f12" />
      {Array.from({ length: 6 }, (_, i) => top + (i * travel) / 5).map((y) => (
        <path key={y} d={`M8 ${y} H13 M27 ${y} H32`} stroke="#90a4ae" strokeWidth={0.6} />
      ))}
      <g
        {...(running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {})}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          (e.target as globalThis.Element).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const v = Math.max(0, Math.min(1, drag.current.v + (drag.current.y - e.clientY) / 60));
          setProp('value', Math.round(v * 1000) / 1000);
        }}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('value', Math.max(0, Math.min(1, Math.round((value - Math.sign(e.deltaY) * 0.02) * 100) / 100)));
        }}
      >
        <rect x={12} y={ky - 4} width={16} height={8} rx={1.5} fill="#d9d9d9" stroke="#888" />
        <path d={`M13 ${ky} H27`} stroke="#333" strokeWidth={1.2} />
      </g>
    </g>
  );
}

const POTS: ComponentDef[] = [
  { ...potentiometer, type: 'trimpot', name: 'Trimmer potentiometer (3296 / 3386P)', description: 'Board-mounted preset pot (multi-turn 3296 or single-turn 3386P). Drag to adjust while simulating.' },
  { ...potentiometer, type: 'pot-10turn', name: 'Precision 10-turn potentiometer (3590S)', description: 'Wire-wound 10-turn pot for fine control (e.g. bench supplies). Drag to adjust.' },
  { ...potentiometer, type: 'slide-pot', name: 'Slide potentiometer module (10 kΩ)', description: 'Linear fader: wire the ends to VCC/GND and read the wiper (W) with an analog pin.', Render: SlidePotRender },
];

export const ntc: ComponentDef = {
  type: 'ntc-thermistor',
  name: 'NTC thermistor (bare / 3950 probe)',
  category: 'Passive',
  description: 'β-model thermistor: R = R25 · e^(β(1/T − 1/298.15 K)), β = 3950. Use in a divider and the Steinhart–Hart / β formula in code.',
  width: 60,
  height: 20,
  pins: [
    { id: '1', x: 10, y: 10 },
    { id: '2', x: 50, y: 10 },
  ],
  props: {
    r25: { type: 'select', label: 'R at 25 °C', default: '10000', options: [option('1000', '1 kΩ'), option('10000', '10 kΩ'), option('100000', '100 kΩ')] },
    temperature: { type: 'range', label: 'Temperature', default: 25, min: -40, max: 150, step: 0.5, unit: '°C' },
  },
  electrical(ctx, part) {
    const t = part.props.temperature + 273.15;
    const r = Number(part.props.r25) * Math.exp(3950 * (1 / t - 1 / 298.15));
    ctx.add(new Resistor(ctx.node('1'), ctx.node('2'), r));
  },
  Render: ({ part }) => (
    <g>
      <path d="M10 10 H22 M38 10 H50" stroke={LEG} strokeWidth={1.4} />
      <ellipse cx={30} cy={10} rx={8} ry={6} fill="#1b1b1b" />
      <title>{`${part.props.temperature} °C`}</title>
    </g>
  ),
};

const SIP_PINS = ['COM', '1', '2', '3', '4', '5', '6', '7', '8'];
export const sipNetwork: ComponentDef = {
  type: 'resistor-network-sip9',
  name: 'Resistor network SIP-9 (A09)',
  category: 'Passive',
  description: 'Eight equal resistors from pins 1–8 to the common pin (marked with a dot): handy as pull-ups or LED resistors.',
  width: 100,
  height: 30,
  pins: SIP_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 30, label: id === 'COM' ? 'Common (dot)' : id })),
  props: { resistance: { type: 'number', label: 'Resistance', default: 10000, unit: 'Ω', min: 1 } },
  electrical(ctx, part) {
    const com = ctx.node('COM');
    for (let i = 1; i <= 8; i++) ctx.add(new Resistor(com, ctx.node(String(i)), part.props.resistance));
  },
  Render: ({ part }) => (
    <g>
      {SIP_PINS.map((p, i) => (
        <path key={p} d={`M${10 + i * 10} 20 V30`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={4} y={4} width={92} height={16} rx={3} fill="#e0c068" stroke="#a08030" />
      <circle cx={10} cy={12} r={1.6} fill="#333" />
      <text x={52} y={14.5} fontSize={6} textAnchor="middle" fontFamily={FONT}>
        A09-{formatSI(part.props.resistance)}
      </text>
    </g>
  ),
};

// ── Capacitors, crystal, transformer ────────────────────────────────────────
const CAPS: ComponentDef[] = [
  { ...ceramicCap, type: 'film-capacitor', name: 'Film capacitor (polyester / X2)', description: 'Non-polarised film capacitor; X2/Y types are rated for mains.' },
  { ...ceramicCap, type: 'trimmer-capacitor', name: 'Trimmer capacitor (5–120 pF)', description: 'Adjustable tuning capacitor: set the capacitance in the inspector.', props: { capacitance: { type: 'number', label: 'Capacitance', default: 30e-12, unit: 'F', min: 5e-12, max: 120e-12 } } },
];

export const crystal: ComponentDef = {
  type: 'crystal',
  name: 'Quartz crystal',
  category: 'Passive',
  description: 'Clock crystal for MCUs (32.768 kHz, 8–16 MHz). The simulated microcontrollers run from their own clock, so this part is for wiring practice only (it does not conduct DC).',
  width: 40,
  height: 30,
  pins: [
    { id: '1', x: 10, y: 30 },
    { id: '2', x: 30, y: 30 },
  ],
  props: { frequency: { type: 'select', label: 'Frequency', default: '16', options: [option('0.032768', '32.768 kHz'), option('8', '8 MHz'), option('11.0592', '11.0592 MHz'), option('12', '12 MHz'), option('16', '16 MHz')] } },
  electrical(ctx) {
    ctx.add(new Resistor(ctx.node('1'), ctx.node('2'), 1e10));
  },
  Render: ({ part }) => (
    <g>
      <path d="M10 22 V30 M30 22 V30" stroke={LEG} strokeWidth={1.4} />
      <rect x={4} y={6} width={32} height={16} rx={8} fill="#cfd8dc" stroke="#90a4ae" />
      <text x={20} y={16} fontSize={5} textAnchor="middle" fontFamily={FONT}>
        {Number(part.props.frequency) < 1 ? '32.768k' : `${part.props.frequency}M`}
      </text>
    </g>
  ),
};

/** Ideal transformer (V2 = n·V1, I1 = n·I2) with winding resistance and magnetising inductance. */
class Transformer implements Element {
  constructor(
    readonly p1: number,
    readonly p2: number,
    readonly s1: number,
    readonly s2: number,
    readonly n: number,
    readonly rs: number,
  ) {}
  stamp(s: Stamper) {
    // Secondary as a Norton source g·(n·Vp − Vs); the primary carries n times that current.
    const g = 1 / this.rs;
    const n = this.n;
    const nodes = [this.s1, this.s2, this.p1, this.p2];
    const v = nodes.map((x) => s.v(x));
    const i2 = g * (n * (v[2] - v[3]) - (v[0] - v[1]));
    // ∂i2/∂[Vs1, Vs2, Vp1, Vp2]; rows are the currents leaving each node into the device.
    const di2 = [-g, g, g * n, -g * n];
    s.device(
      nodes,
      [-i2, i2, n * i2, -n * i2],
      [di2.map((x) => -x), di2, di2.map((x) => x * n), di2.map((x) => -x * n)],
      v,
    );
  }
}

export const transformer: ComponentDef = {
  type: 'transformer',
  name: 'Mains step-down transformer',
  category: 'Power',
  description: 'Steps 230 V AC down to the secondary rating (centre-tapped: CT is the middle of the secondary). Feed the primary from an AC source (function generator, sine) and rectify the secondary. AC only: it blocks DC.',
  width: 80,
  height: 70,
  pins: [
    { id: 'P1', x: 0, y: 20, label: 'Primary' },
    { id: 'P2', x: 0, y: 50, label: 'Primary' },
    { id: 'S1', x: 80, y: 20, label: 'Secondary' },
    { id: 'CT', x: 80, y: 35, label: 'Centre tap' },
    { id: 'S2', x: 80, y: 50, label: 'Secondary' },
  ],
  props: {
    secondary: { type: 'select', label: 'Secondary (RMS)', default: '12', options: ['6', '9', '12', '15', '18'].map((v) => option(v, `${v}-0-${v} V`)) },
    primary: { type: 'select', label: 'Primary (RMS)', default: '230', options: [option('230', '230 V'), option('120', '120 V')] },
  },
  electrical(ctx, part) {
    const [p1, p2, s1, ct, s2] = ['P1', 'P2', 'S1', 'CT', 'S2'].map((p) => ctx.node(p));
    const half = Number(part.props.secondary) / Number(part.props.primary);
    // Two half-windings, each `half` of the primary voltage; magnetising inductance blocks DC.
    ctx.add(new Inductor(p1, p2, 5, ctx.state('lm', () => ({ i: 0 }))));
    ctx.add(new Transformer(p1, p2, s1, ct, half, 0.5));
    ctx.add(new Transformer(p1, p2, ct, s2, half, 0.5));
    // Winding-to-winding insulation leakage keeps a floating secondary solvable.
    ctx.add(new Resistor(ct, p2, 1e10));
  },
  Render: ({ part }) => (
    <g>
      <path d="M0 20 H14 M0 50 H14 M66 20 H80 M66 35 H80 M66 50 H80" stroke={LEG} strokeWidth={1.6} />
      <rect x={14} y={6} width={52} height={58} rx={3} fill="#5d4037" />
      <rect x={20} y={12} width={40} height={46} fill="#8d6e63" />
      <text x={40} y={34} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {part.props.primary}V
      </text>
      <text x={40} y={44} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
        {part.props.secondary}-0-{part.props.secondary}
      </text>
    </g>
  ),
};

// ── Fuse ────────────────────────────────────────────────────────────────────
class Fuse implements Element {
  dynamic = true;
  maxDt = 0.01;
  constructor(
    readonly a: number,
    readonly b: number,
    readonly rating: number,
    readonly st: { heat: number; blown: boolean },
  ) {}
  stamp(s: Stamper) {
    s.conductance(this.a, this.b, this.st.blown ? 1e-9 : 1 / 0.02);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (this.st.blown || !info.transient) return;
    const i = (at(v, this.a) - at(v, this.b)) / 0.02;
    // Element heating with a ~0.2 s time constant: blows when sustained current exceeds ~1.3× rating.
    this.st.heat += (((i / this.rating) ** 2 - this.st.heat) * info.dt) / 0.2;
    if (this.st.heat > 1.7) this.st.blown = true;
  }
}

export const fuse: ComponentDef = {
  type: 'fuse',
  name: 'Fuse (glass / blade)',
  category: 'Passive',
  description: 'Melts open when the current stays well above its rating (fast-blow: ~1.3× rated within a fraction of a second, instantly at large overloads). Restart the simulation to replace it.',
  width: 60,
  height: 20,
  pins: [
    { id: '1', x: 10, y: 10 },
    { id: '2', x: 50, y: 10 },
  ],
  props: { rating: { type: 'select', label: 'Rating', default: '1', options: ['0.5', '1', '2', '3', '5', '10', '15'].map((a) => option(a, `${a} A`)) } },
  electrical(ctx, part) {
    const st = ctx.state('fuse', () => ({ heat: 0, blown: false }));
    ctx.add(new Fuse(ctx.node('1'), ctx.node('2'), Number(part.props.rating), st));
    ctx.probe('blown', () => (st.blown ? 1 : 0));
  },
  Render: ({ part, state }) => (
    <g>
      <path d="M10 10 H16 M44 10 H50" stroke={LEG} strokeWidth={1.4} />
      <rect x={16} y={4} width={4} height={12} fill="#b0bec5" />
      <rect x={40} y={4} width={4} height={12} fill="#b0bec5" />
      <rect x={20} y={5} width={20} height={10} fill="#e3f2fd" stroke="#90a4ae" opacity={0.8} />
      {state.blown ? (
        <path d="M20 10 L27 8 M33 12 L40 10" stroke="#555" strokeWidth={0.8} />
      ) : (
        <path d="M20 10 H40" stroke="#777" strokeWidth={0.6} />
      )}
      <text x={30} y={22} fontSize={4} textAnchor="middle" fontFamily={FONT}>
        {state.blown ? 'BLOWN' : `${part.props.rating}A`}
      </text>
    </g>
  ),
};

// ── Thyristors ──────────────────────────────────────────────────────────────
/**
 * Latching thyristor: a trigger junction fires it, after which the main path conducts like a
 * diode (both ways for a TRIAC) until the current falls below the holding current.
 */
class Thyristor implements Element {
  dynamic = true;
  nonlinear = true;
  private readonly main: Diode[];
  private readonly trig: Diode[];
  constructor(
    readonly a: number,
    readonly k: number,
    trigger: Diode[],
    readonly igt: number,
    readonly ihold: number,
    readonly bidirectional: boolean,
    readonly st: { on: boolean },
  ) {
    this.trig = trigger;
    this.main = [new Diode(a, k, { vf: 1, iRef: 1, n: 2 }), ...(bidirectional ? [new Diode(k, a, { vf: 1, iRef: 1, n: 2 })] : [])];
  }
  stamp(s: Stamper) {
    for (const d of this.trig) d.stamp(s);
    if (this.st.on) for (const d of this.main) d.stamp(s);
    else s.conductance(this.a, this.k, 1e-9);
  }
  current(v: Float64Array) {
    return this.st.on ? this.main.reduce((sum, d, i) => sum + (i === 0 ? d.current(v) : -d.current(v)), 0) : 0;
  }
  accept(v: Float64Array) {
    const ig = Math.max(...this.trig.map((d) => d.current(v)));
    if (!this.st.on && ig > this.igt && (this.bidirectional || at(v, this.a) > at(v, this.k))) this.st.on = true;
    else if (this.st.on && Math.abs(this.current(v)) < this.ihold) this.st.on = false;
  }
}

function thyristor(o: { type: string; name: string; description: string; order: [string, string, string]; labels: Record<string, string>; pkg: 'to92' | 'to220'; kind: 'scr' | 'triac' | 'put'; igt: number; ihold: number }): ComponentDef {
  const labels = o.order.map((p) => o.labels[p]) as [string, string, string];
  return {
    type: o.type,
    name: o.name,
    category: 'Semiconductors',
    description: o.description,
    width: 40,
    height: o.pkg === 'to92' ? 40 : 70,
    pins: o.pkg === 'to92' ? to92Pins(o.order, labels) : to220Pins(o.order, labels),
    electrical(ctx) {
      const st = ctx.state('thyristor', () => ({ on: false }));
      if (o.kind === 'triac') {
        const [mt2, mt1, g] = ['MT2', 'MT1', 'G'].map((p) => ctx.node(p));
        const trig = [new Diode(g, mt1, { vf: 0.8, iRef: 0.01 }), new Diode(mt1, g, { vf: 0.8, iRef: 0.01 })];
        const t = new Thyristor(mt2, mt1, trig, o.igt, o.ihold, true, st);
        ctx.add(t);
        ctx.probe('current', (v) => t.current(v));
      } else {
        const [a, k, g] = ['A', 'K', 'G'].map((p) => ctx.node(p));
        // An SCR fires on gate→cathode current; a PUT fires when the anode rises above its gate.
        const trig = o.kind === 'put' ? [new Diode(a, g, { vf: 0.6, iRef: 1e-4 })] : [new Diode(g, k, { vf: 0.7, iRef: 0.001 })];
        const t = new Thyristor(a, k, trig, o.igt, o.ihold, false, st);
        ctx.add(t);
        ctx.probe('current', (v) => t.current(v));
      }
      ctx.probe('on', () => (st.on ? 1 : 0));
    },
    Render: () => (o.pkg === 'to92' ? <To92 label={o.name.split(' ')[0]} pins={o.order} /> : <To220 label={o.name.split(' ')[0]} pins={o.order} />),
  };
}

const THYRISTORS = [
  thyristor({ type: 'bt136', name: 'BT136 TRIAC', description: '4 A, 600 V TRIAC for AC switching: a gate pulse (either polarity, ≈ 5–35 mA) turns MT2–MT1 on until the current drops below ≈ 10 mA.', order: ['MT1', 'MT2', 'G'], labels: { MT1: 'MT1', MT2: 'MT2', G: 'Gate' }, pkg: 'to220', kind: 'triac', igt: 0.01, ihold: 0.01 }),
  thyristor({ type: 'bt169', name: 'BT169 SCR (sensitive gate)', description: '0.8 A SCR that fires from a tiny gate current (≈ 50 µA) and latches A→K until the current falls below ≈ 2 mA.', order: ['K', 'G', 'A'], labels: { K: 'Cathode', G: 'Gate', A: 'Anode' }, pkg: 'to92', kind: 'scr', igt: 5e-5, ihold: 0.002 }),
  thyristor({ type: 'tyn612', name: 'TYN612 SCR (12 A)', description: '12 A, 600 V SCR: ≈ 15 mA gate current latches A→K until the current falls below ≈ 30 mA.', order: ['K', 'A', 'G'], labels: { K: 'Cathode', G: 'Gate', A: 'Anode' }, pkg: 'to220', kind: 'scr', igt: 0.015, ihold: 0.03 }),
  thyristor({ type: '2n6027', name: '2N6027 PUT', description: 'Programmable unijunction: fires when the anode rises ~0.6 V above the gate (set by a divider) and stays on above ≈ 100 µA — the classic relaxation oscillator.', order: ['A', 'G', 'K'], labels: { A: 'Anode', G: 'Gate', K: 'Cathode' }, pkg: 'to92', kind: 'put', igt: 5e-6, ihold: 1e-4 }),
];

/** UJT: interbase resistance whose B1 half collapses as emitter current flows. */
class Ujt implements Element {
  dynamic = true;
  private rb1: number;
  private readonly d: Diode;
  constructor(
    readonly e: number,
    readonly b1: number,
    readonly b2: number,
    readonly mid: number,
    readonly rbb: number,
    readonly eta: number,
  ) {
    this.rb1 = rbb * eta;
    this.d = new Diode(e, mid, { vf: 0.6, iRef: 1e-4 });
  }
  stamp(s: Stamper) {
    this.d.stamp(s);
    s.conductance(this.b2, this.mid, 1 / (this.rbb * (1 - this.eta)));
    s.conductance(this.mid, this.b1, 1 / this.rb1);
  }
  accept(v: Float64Array) {
    const ie = Math.max(0, this.d.current(v));
    this.rb1 = (this.rbb * this.eta) / (1 + ie / 2e-4);
  }
}
export const ujt: ComponentDef = {
  type: '2n2646',
  name: '2N2646 UJT',
  category: 'Semiconductors',
  description: 'Unijunction transistor (η ≈ 0.65, RBB ≈ 7 kΩ): the emitter fires once it exceeds η·VBB + 0.6 V, discharging a timing capacitor through B1.',
  width: 40,
  height: 40,
  pins: to92Pins(['E', 'B2', 'B1'], ['Emitter', 'Base 2', 'Base 1']),
  electrical(ctx) {
    ctx.add(new Ujt(ctx.node('E'), ctx.node('B1'), ctx.node('B2'), ctx.internal(), 7000, 0.65));
  },
  Render: () => <To92 label="2N2646" pins={['E', 'B2', 'B1']} />,
};

export const diac: ComponentDef = {
  type: 'db3',
  name: 'DB3 DIAC',
  category: 'Semiconductors',
  description: 'Bidirectional trigger diode: blocks until about ±32 V, then conducts — used to fire TRIACs in dimmers.',
  width: 60,
  height: 20,
  pins: [
    { id: '1', x: 10, y: 10 },
    { id: '2', x: 50, y: 10 },
  ],
  electrical(ctx) {
    const a = ctx.node('1');
    const b = ctx.node('2');
    ctx.add(new Diode(a, b, { vf: 32, iRef: 0.01, n: 1 }));
    ctx.add(new Diode(b, a, { vf: 32, iRef: 0.01, n: 1 }));
  },
  Render: () => <Axial fill="#f0e6c8" />,
};

// ── JFET, IGBT ──────────────────────────────────────────────────────────────
export const jfet: ComponentDef = {
  type: 'jfet-n',
  name: 'N-channel JFET (BFW10 / BF245)',
  category: 'Semiconductors',
  description: 'Depletion-mode JFET: conducts with 0 V on the gate (IDSS), pinched off as the gate goes negative (≈ −2 to −4 V). Pins D-S-G.',
  width: 40,
  height: 40,
  pins: to92Pins(['D', 'S', 'G'], ['Drain', 'Source', 'Gate']),
  props: { model: { type: 'select', label: 'Model', default: 'bf245a', options: [option('bf245a', 'BF245A (IDSS ≈ 4 mA, Vp ≈ −1.8 V)'), option('bfw10', 'BFW10 (IDSS ≈ 12 mA, Vp ≈ −4 V)')] } },
  electrical(ctx, part) {
    const [idss, vp] = part.props.model === 'bfw10' ? [0.012, -4] : [0.004, -1.8];
    const d = ctx.node('D');
    const g = ctx.node('G');
    const s = ctx.node('S');
    ctx.add(new Mosfet(d, g, s, false, { vth: vp, k: (2 * idss) / (vp * vp), lambda: 0.005 }));
    // The gate junction conducts if forward-biased.
    ctx.add(new Diode(g, s, { vf: 0.6, iRef: 1e-4 }));
  },
  Render: ({ part }) => <To92 label={part.props.model === 'bfw10' ? 'BFW10' : 'BF245'} pins={['D', 'S', 'G']} />,
};

export const igbt: ComponentDef = {
  type: '15n120',
  name: '15N120 IGBT',
  category: 'Semiconductors',
  description: '1200 V, 15 A IGBT with built-in freewheel diode (induction heaters, inverters): ≈ 6 V gate threshold, ≈ 1.8 V saturation. Pins G-C-E.',
  width: 40,
  height: 70,
  pins: to220Pins(['G', 'C', 'E'], ['Gate', 'Collector', 'Emitter']),
  electrical(ctx) {
    const [g, c, e] = ['G', 'C', 'E'].map((p) => ctx.node(p));
    const mid = ctx.internal();
    ctx.add(new Diode(c, mid, { vf: 0.8, iRef: 1, n: 2 }));
    ctx.add(new Mosfet(mid, g, e, false, { vth: 5.5, k: 8 }));
    ctx.add(new Diode(e, c, { vf: 1.2, iRef: 5, n: 2 }));
    ctx.add(new Resistor(g, e, 1e8));
  },
  Render: () => <To220 label="15N120" pins={['G', 'C', 'E']} />,
};

// ── Transducers ─────────────────────────────────────────────────────────────
export const speaker: ComponentDef = {
  type: 'speaker',
  name: 'Speaker',
  category: 'Basic',
  description: 'Dynamic speaker (8 Ω 0.5 W or 4 Ω / 3.2 Ω). Drive it through an amplifier or a transistor with a series capacitor; tone() works for beeps.',
  width: 60,
  height: 60,
  pins: twoPin('+', '-', 60, 60),
  props: { impedance: { type: 'select', label: 'Impedance', default: '8', options: [option('8', '8 Ω'), option('4', '4 Ω'), option('3.2', '3.2 Ω')] } },
  electrical(ctx, part) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    ctx.add(new Resistor(p, m, Number(part.props.impedance)));
    // Audio swings around 0 V, so count crossings just above zero.
    ctx.probe('voltage', volts(p, m), { edges: 1e-4 });
    // Electrical power in the voice coil (time-averaged), for loudness.
    const ohms = Number(part.props.impedance);
    ctx.probe('power', (v) => (at(v, p) - at(v, m)) ** 2 / ohms);
  },
  Render: ({ state }) => {
    const sounding = (state.voltageFreq ?? 0) > 20;
    return (
      <g>
        <path d="M10 50 V60 M50 50 V60" stroke={LEG} strokeWidth={1.6} />
        <circle cx={30} cy={26} r={24} fill="#212121" />
        <circle cx={30} cy={26} r={17} fill="#424242" />
        <circle cx={30} cy={26} r={6} fill="#616161" />
        {sounding && <path d="M56 12 q8 14 0 28 M60 6 q12 20 0 40" stroke="#888" fill="none" />}
      </g>
    );
  },
};

export const piezoDisc: ComponentDef = {
  type: 'piezo-disc',
  name: 'Piezo element (disc)',
  category: 'Sensors',
  description: 'Bare piezo disc: generates a voltage when pressed or knocked (set the pressure), or clicks when driven. Read it with an analog pin and a 1 MΩ resistor in parallel.',
  width: 50,
  height: 50,
  pins: twoPin('+', '-', 50, 50),
  props: { pressure: { type: 'range', label: 'Pressure / knock', default: 0, min: 0, max: 10, step: 0.1, unit: '' } },
  electrical(ctx, part) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    ctx.add(new VoltageSource(p, m, 0.5 * part.props.pressure, 100_000));
    ctx.add(new Capacitor(p, m, 20e-9, ctx.state('c', () => ({ v: 0 }))));
  },
  Render: () => (
    <g>
      <path d="M10 40 V50 M40 40 V50" stroke={LEG} strokeWidth={1.4} />
      <circle cx={25} cy={22} r={20} fill="#c9a74a" stroke="#8d7330" />
      <circle cx={25} cy={22} r={13} fill="#eceff1" />
    </g>
  ),
};

/** Electret capsule: an internal JFET sinks a bias current modulated by sound pressure. */
class Electret implements Element {
  dynamic = true;
  nonlinear = true;
  maxDt = 5e-5;
  constructor(
    readonly out: number,
    readonly gnd: number,
    readonly level: number,
    readonly freq: number,
  ) {}
  stamp(s: Stamper) {
    const v = s.v(this.out) - s.v(this.gnd);
    const i0 = 0.25e-3 * (1 + 0.3 * this.level * Math.sin(2 * Math.PI * this.freq * s.t));
    const th = Math.tanh(Math.max(0, v) / 0.3);
    const i = i0 * th;
    const g = v > 0 ? (i0 * (1 - th * th)) / 0.3 : 0;
    s.device([this.out, this.gnd], [i, -i], [[g + 1e-9, -g - 1e-9], [-g - 1e-9, g + 1e-9]], [s.v(this.out), s.v(this.gnd)]);
  }
}

export const electretMic: ComponentDef = {
  type: 'electret-mic',
  name: 'Electret condenser microphone',
  category: 'Sensors',
  description: 'Two-pin capsule with a built-in JFET: bias the + pin from VCC through 2.2–10 kΩ; the audio appears as a few mV–tens of mV on that node (couple it with a capacitor into an amplifier).',
  width: 40,
  height: 40,
  pins: twoPin('+', '-', 40, 40),
  props: {
    level: { type: 'range', label: 'Sound level', default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
    frequency: { type: 'range', label: 'Tone frequency', default: 1000, min: 50, max: 5000, step: 10, unit: 'Hz' },
  },
  electrical(ctx, part) {
    ctx.add(new Electret(ctx.node('+'), ctx.node('-'), part.props.level, part.props.frequency));
  },
  Render: () => (
    <g>
      <path d="M10 30 V40 M30 30 V40" stroke={LEG} strokeWidth={1.4} />
      <circle cx={20} cy={16} r={14} fill="#37474f" />
      <circle cx={20} cy={16} r={10} fill="#263238" stroke="#555" strokeDasharray="1 1.5" />
    </g>
  ),
};

export const siren: ComponentDef = {
  type: 'siren-12v',
  name: '12 V siren / hooter',
  category: 'Actuators',
  description: 'Loud (110–120 dB) electronic siren drawing ≈ 300 mA at 12 V. Switch it with a relay or MOSFET.',
  width: 60,
  height: 50,
  pins: twoPin('+', '-', 60, 50),
  electrical(ctx) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    ctx.add(new Resistor(p, m, 40));
    ctx.probe('v', volts(p, m));
  },
  Render: ({ state, running }) => {
    const on = running && (state.v ?? 0) > 6;
    return (
      <g>
        <path d="M10 40 V50 M50 40 V50" stroke={LEG} strokeWidth={1.4} />
        <path d="M8 10 H30 L52 0 V40 L30 30 H8 Z" fill="#c62828" stroke="#7f0000" />
        {on && <path d="M56 8 q6 12 0 24" stroke="#c62828" fill="none" strokeWidth={1.5} />}
      </g>
    );
  },
};

// ── Sources: solar panel, AC-DC modules, wall adapters ──────────────────────
/** Photovoltaic panel: light-generated current in parallel with the cell-string diode. */
class PvSource implements Element {
  constructor(
    readonly p: number,
    readonly m: number,
    readonly isc: number,
  ) {}
  stamp(s: Stamper) {
    s.current(this.p, this.m, this.isc);
  }
}

export const solarPanel: ComponentDef = {
  type: 'solar-panel',
  name: 'Solar panel (small)',
  category: 'Power',
  description: 'Mini panel: short-circuit current ∝ light, open-circuit voltage near the rating. Charge a Li-ion through a TP4056 or a supercap through a diode.',
  width: 100,
  height: 70,
  pins: twoPin('+', '-', 100, 70),
  props: {
    rating: { type: 'select', label: 'Panel', default: '6v100', options: [option('4v60', '4 V 60 mA'), option('6v100', '6 V 100 mA'), option('6v180', '6 V 180 mA')] },
    light: { type: 'range', label: 'Sunlight', default: 100, min: 0, max: 100, step: 1, unit: '%' },
  },
  electrical(ctx, part) {
    const [voc, isc] = ({ '4v60': [4.8, 0.06], '6v100': [7, 0.1], '6v180': [7, 0.18] } as Record<string, [number, number]>)[part.props.rating] ?? [7, 0.1];
    const p = ctx.node('+');
    const m = ctx.node('-');
    const inner = ctx.internal();
    const i = (isc * part.props.light) / 100;
    ctx.add(new PvSource(inner, m, i));
    ctx.add(new Diode(inner, m, { vf: voc, iRef: isc, n: (voc / 0.6) * 1.3 }));
    ctx.add(new Resistor(inner, p, 1));
    ctx.probe('v', volts(p, m));
  },
  Render: ({ part }) => (
    <g>
      <path d="M10 60 V70 M90 60 V70" stroke={LEG} strokeWidth={1.4} />
      <rect x={2} y={2} width={96} height={58} rx={2} fill="#1a237e" stroke="#9e9e9e" strokeWidth={2} />
      {Array.from({ length: 12 }, (_, i) => (
        <rect key={i} x={6 + (i % 6) * 15.4} y={6 + Math.floor(i / 6) * 26} width={14} height={24} fill="#283593" stroke="#3949ab" opacity={0.5 + part.props.light / 200} />
      ))}
    </g>
  ),
};

function acdc(type: string, name: string, description: string, outputs: number[], def: number, color: string): ComponentDef {
  return {
    type,
    name,
    category: 'Power',
    description,
    width: 80,
    height: 50,
    pins: [
      { id: 'L', x: 0, y: 15, label: 'AC L' },
      { id: 'N', x: 0, y: 35, label: 'AC N' },
      { id: '+VO', x: 80, y: 15, label: 'DC +' },
      { id: '-VO', x: 80, y: 35, label: 'DC −' },
    ],
    props: outputs.length > 1 ? { vout: { type: 'select', label: 'Output', default: String(def), options: outputs.map((v) => option(String(v), `${v} V`)) } } : undefined,
    electrical(ctx, part) {
      const [l, n, vo, gnd] = ['L', 'N', '+VO', '-VO'].map((p) => ctx.node(p));
      // Bridge rectifier onto a bulk capacitor, then a flyback stage regulated to the output.
      const bus = ctx.internal();
      for (const [a, k] of [
        [l, bus],
        [n, bus],
        [gnd, l],
        [gnd, n],
      ])
        ctx.add(new Diode(a, k, { vf: 0.9, iRef: 0.5, n: 1.9 }));
      ctx.add(new Capacitor(bus, gnd, 22e-6, ctx.state('bulk', () => ({ v: 0 }))));
      ctx.add(new Resistor(bus, gnd, 200_000));
      ctx.add(new DCDC(bus, gnd, vo, outputs.length > 1 ? Number(part.props.vout) : def, 'buck', 0.8, 60));
      ctx.probe('vout', volts(vo, gnd));
    },
    Render: ({ part, state }) => (
      <g>
        <path d="M0 15 H6 M0 35 H6 M74 15 H80 M74 35 H80" stroke={LEG} strokeWidth={1.4} />
        <rect x={6} y={2} width={68} height={46} rx={3} fill={color} />
        <text x={40} y={22} fontSize={5.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {name.split(' (')[0]}
        </text>
        <text x={40} y={34} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {(state.vout ?? 0) > 0.5 ? `${(state.vout ?? 0).toFixed(1)} V` : `${part.props.vout ?? def} V out`}
        </text>
      </g>
    ),
  };
}

const AC_DC = [
  acdc('hlk-pm01', 'Hi-Link HLK-PM01 (AC→DC module)', 'Encapsulated 100–240 V AC to DC module (PM01 5 V, PM03 3.3 V, PM12/PM24, 2M–40M up to 40 W). Feed L/N from an AC source of ~230 V RMS.', [3.3, 5, 12, 24], 5, '#1b1b1b'),
  acdc('smps-enclosed', 'Enclosed SMPS (Mean Well LRS)', 'Screw-terminal 230 V AC switch-mode supply (5/12/24 V, up to hundreds of watts). Feed L/N from an AC source.', [5, 12, 24], 12, '#9e9e9e'),
];

function adapter(type: string, name: string, description: string, outputs: number[], def: number, adjustable: boolean): ComponentDef {
  return {
    type,
    name,
    category: 'Power',
    description,
    width: 70,
    height: 40,
    pins: [
      { id: '+', x: 70, y: 15, label: '+ (barrel centre)' },
      { id: '-', x: 70, y: 25, label: '− (sleeve)' },
    ],
    props: adjustable
      ? { volts: { type: 'range', label: 'Output', default: def, min: 1.5, max: 24, step: 0.1, unit: 'V' } }
      : { volts: { type: 'select', label: 'Output', default: String(def), options: outputs.map((v) => option(String(v), `${v} V`)) } },
    electrical(ctx, part) {
      ctx.add(new VoltageSource(ctx.node('+'), ctx.node('-'), Number(part.props.volts), 0.1));
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={4} width={40} height={32} rx={4} fill="#212121" />
        <path d="M40 20 H60" stroke="#111" strokeWidth={4} />
        <path d="M60 15 H70 M60 25 H70" stroke={LEG} strokeWidth={1.4} />
        <text x={20} y={23} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {Number(part.props.volts).toFixed(adjustable ? 1 : 0)} V
        </text>
      </g>
    ),
  };
}

const ADAPTERS = [
  adapter('wall-adapter', 'DC wall adapter (barrel jack)', 'Plug-in power supply: 5, 9, 12 or 24 V DC on a 5.5 × 2.1 mm barrel (centre positive).', [5, 9, 12, 24], 12, false),
  adapter('wall-adapter-adj', 'Adjustable DC wall adapter (1.5–24 V)', 'Plug-in supply with a voltage dial and display.', [], 9, true),
];

/** Stiff sine source (a mains socket is a fraction of an ohm, unlike a 50 Ω signal generator). */
class MainsSource implements Element {
  dynamic = true;
  maxDt: number;
  constructor(
    readonly l: number,
    readonly n: number,
    readonly rms: number,
    readonly hz: number,
  ) {
    this.maxDt = 1 / (hz * 200);
  }
  stamp(s: Stamper) {
    s.source(this.l, this.n, Math.SQRT2 * this.rms * Math.sin(2 * Math.PI * this.hz * s.t), 0.1);
  }
}

export const acMains: ComponentDef = {
  type: 'ac-mains',
  name: 'AC mains supply',
  category: 'Power',
  description: 'Mains socket as a sine source: 230 V 50 Hz or 120 V 60 Hz RMS between L and N. Use it for transformers, Hi-Link / SMPS modules and TRIAC dimmers — and be careful in real life.',
  width: 60,
  height: 50,
  pins: [
    { id: 'L', x: 20, y: 50, label: 'Live (L)' },
    { id: 'N', x: 40, y: 50, label: 'Neutral (N, earthed)', ground: true },
  ],
  props: { mains: { type: 'select', label: 'Supply', default: '230/50', options: [option('230/50', '230 V 50 Hz'), option('120/60', '120 V 60 Hz')] } },
  electrical(ctx, part) {
    const [rms, hz] = String(part.props.mains).split('/').map(Number);
    ctx.add(new MainsSource(ctx.node('L'), ctx.node('N'), rms, hz));
  },
  Render: ({ part }) => (
    <g>
      <path d="M20 40 V50 M40 40 V50" stroke={LEG} strokeWidth={1.6} />
      <rect x={2} y={2} width={56} height={38} rx={6} fill="#eceff1" stroke="#90a4ae" />
      <circle cx={22} cy={18} r={3} fill="#424242" />
      <circle cx={38} cy={18} r={3} fill="#424242" />
      <text x={30} y={34} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {String(part.props.mains).replace('/', ' V ')} Hz
      </text>
    </g>
  ),
};

export const PASSIVES_2: ComponentDef[] = [
  acMains,
  ...BATTERIES,
  supercap,
  ...POTS,
  ntc,
  sipNetwork,
  ...CAPS,
  crystal,
  transformer,
  fuse,
  ...THYRISTORS,
  ujt,
  diac,
  jfet,
  igbt,
  speaker,
  piezoDisc,
  electretMic,
  siren,
  solarPanel,
  ...AC_DC,
  ...ADAPTERS,
];
