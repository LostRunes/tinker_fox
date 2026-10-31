// More ICs on the existing analogue elements: fixed/negative/adjustable regulators and LDOs,
// JFET and precision op-amps, open-collector comparators, the ULN2803 Darlington array and
// optocouplers (PC817, 4N35/MCT2E, MOC3021, TLP250).
import type { ComponentDef, ElecContext, PinDef } from './types';
import { BJT, Mosfet, OpAmp, type OpAmpModel, Regulator } from '../sim/devices';
import { Diode, type Element, Resistor, type Stamper, pnjlim } from '../sim/solver';
import { Dip, To220, To92, dipPins, dipSize, to220Pins, to92Pins } from './packages';

const VT = 0.025852;

function dip(type: string, name: string, description: string, names: string[], label: string, electrical: ComponentDef['electrical']): ComponentDef {
  const pins: PinDef[] = dipPins(names);
  return { type, name, category: 'ICs', description, ...dipSize(names.length), pins, electrical, Render: () => <Dip pins={names.length} label={label} /> };
}

// ── Regulators ──────────────────────────────────────────────────────────────
/** Negative regulator: holds OUT at REF − vref, sinking current into the (more negative) input. */
class NegRegulator implements Element {
  nonlinear = true;
  constructor(
    readonly vin: number,
    readonly ref: number,
    readonly out: number,
    readonly vref: number,
    readonly dropout: number,
    readonly quiescent = 0.003,
  ) {}
  stamp(s: Stamper) {
    const g = 20;
    const vi = s.v(this.vin);
    const vr = s.v(this.ref);
    const vo = s.v(this.out);
    const regulating = vi + this.dropout < vr - this.vref;
    const target = regulating ? vr - this.vref : vi + this.dropout;
    // Current drawn out of OUT into the regulator (and on to IN).
    let i = g * (vo - target);
    let J = regulating ? [0, -g, g] : [-g, 0, g];
    if (i < 0) {
      i = 0;
      J = [0, 0, 0];
    }
    s.device(
      [this.vin, this.ref, this.out],
      [-i, 0, i],
      [J.map((x) => -x), [0, 0, 0], J],
      [vi, vr, vo],
    );
    if (this.quiescent > 0 && vr - vi > 0.5) s.current(this.vin, this.ref, this.quiescent);
    s.conductance(this.out, this.ref, 1e-6);
  }
}

type Pkg = 'to220' | 'to92';
function reg(o: { type: string; name: string; order: [string, string, string]; vref: number; dropout: number; pkg?: Pkg; negative?: boolean; adj?: boolean; note?: string }): ComponentDef {
  const labels = o.order.map((p) => ({ IN: 'Input', OUT: 'Output', GND: 'Ground', ADJ: 'Adjust' })[p]!) as [string, string, string];
  const pkg = o.pkg ?? 'to220';
  const sign = o.negative ? '−' : '';
  return {
    type: o.type,
    name: o.name,
    category: 'Power',
    description:
      (o.adj ? `Adjustable ${o.negative ? 'negative ' : ''}regulator: Vout = ${sign}${o.vref} V × (1 + R2/R1)` : `${sign}${o.vref} V ${o.negative ? 'negative ' : ''}regulator, ~${o.dropout} V dropout`) +
      `, pins ${o.order.join('-')}${pkg === 'to92' ? ' (flat side facing you)' : ''}.` +
      (o.note ? ` ${o.note}` : ''),
    width: 40,
    height: pkg === 'to92' ? 40 : 70,
    pins: pkg === 'to92' ? to92Pins(o.order, labels) : to220Pins(o.order, labels),
    electrical(ctx) {
      const ref = ctx.node(o.adj ? 'ADJ' : 'GND');
      const q = o.adj ? 0 : 0.004;
      if (o.negative) ctx.add(new NegRegulator(ctx.node('IN'), ref, ctx.node('OUT'), o.vref, o.dropout, q));
      else ctx.add(new Regulator(ctx.node('IN'), ref, ctx.node('OUT'), o.vref, o.dropout, q));
    },
    Render: () => (pkg === 'to92' ? <To92 label={o.name.split(' ')[0]} pins={o.order} /> : <To220 label={o.name.split(' ')[0]} pins={o.order} />),
  };
}

const REGULATORS = [
  ...[6, 9, 15, 24].map((v) => reg({ type: `78${String(v).padStart(2, '0')}`, name: `LM78${String(v).padStart(2, '0')} ${v}V regulator`, order: ['IN', 'GND', 'OUT'], vref: v, dropout: 2 })),
  ...[5, 6, 9, 12, 15].map((v) => reg({ type: `79${String(v).padStart(2, '0')}`, name: `LM79${String(v).padStart(2, '0')} −${v}V regulator`, order: ['GND', 'IN', 'OUT'], vref: v, dropout: 1.5, negative: true, note: 'Feed IN from a negative supply; OUT is negative w.r.t. GND.' })),
  ...[5, 9, 12, 15].map((v) => reg({ type: `78l${String(v).padStart(2, '0')}`, name: `78L${String(v).padStart(2, '0')} ${v}V regulator (100 mA)`, order: ['OUT', 'GND', 'IN'], vref: v, dropout: 1.7, pkg: 'to92' })),
  reg({ type: 'lm337', name: 'LM337 negative adjustable regulator', order: ['ADJ', 'IN', 'OUT'], vref: 1.25, dropout: 1.5, negative: true, adj: true, note: 'R1 (≈120 Ω) between OUT and ADJ, R2 from ADJ to ground.' }),
  reg({ type: 'lm350', name: 'LM350 3 A adjustable regulator', order: ['ADJ', 'OUT', 'IN'], vref: 1.25, dropout: 1.5, adj: true }),
  reg({ type: 'mcp1700-3.3', name: 'MCP1700 / HT7333 3.3V LDO', order: ['GND', 'IN', 'OUT'], vref: 3.3, dropout: 0.18, pkg: 'to92', note: 'Low quiescent current (≈ 2 µA) for battery projects.' }),
];

// ── Op-amps ─────────────────────────────────────────────────────────────────
const TL08X: OpAmpModel = { headroomHigh: 1.5, headroomLow: 1.5, slew: 13e6, gbw: 3e6 };
const OP07: OpAmpModel = { headroomHigh: 1, headroomLow: 1, gain: 3e5, slew: 0.3e6, gbw: 0.6e6 };

const OPAMPS = [
  dip('tl081', 'TL081 JFET op-amp', 'Single JFET-input op-amp (very high input impedance), split supply: V+ pin 7, V− pin 4.', ['NULL1', 'IN-', 'IN+', 'V-', 'NULL2', 'OUT', 'V+', 'NC'], 'TL081', (ctx) =>
    ctx.add(new OpAmp(ctx.node('IN+'), ctx.node('IN-'), ctx.node('OUT'), ctx.node('V+'), ctx.node('V-'), TL08X)),
  ),
  dip('tl082', 'TL082 dual JFET op-amp', 'Two JFET op-amps (LM358 pinout): V+ pin 8, V− pin 4. Not rail-to-rail: keep inputs 1.5 V inside the supplies.', ['OUT1', 'IN1-', 'IN1+', 'V-', 'IN2+', 'IN2-', 'OUT2', 'V+'], 'TL082', (ctx) => {
    for (const i of [1, 2]) ctx.add(new OpAmp(ctx.node(`IN${i}+`), ctx.node(`IN${i}-`), ctx.node(`OUT${i}`), ctx.node('V+'), ctx.node('V-'), TL08X));
  }),
  dip('tl084', 'TL084 quad JFET op-amp', 'Four JFET op-amps (LM324 pinout): V+ pin 4, V− pin 11.', ['OUT1', 'IN1-', 'IN1+', 'V+', 'IN2+', 'IN2-', 'OUT2', 'OUT3', 'IN3-', 'IN3+', 'V-', 'IN4+', 'IN4-', 'OUT4'], 'TL084', (ctx) => {
    for (const i of [1, 2, 3, 4]) ctx.add(new OpAmp(ctx.node(`IN${i}+`), ctx.node(`IN${i}-`), ctx.node(`OUT${i}`), ctx.node('V+'), ctx.node('V-'), TL08X));
  }),
  dip('op07', 'OP07 precision op-amp', 'Ultra-low offset op-amp (741 pinout, split supply): V+ pin 7, V− pin 4.', ['NULL1', 'IN-', 'IN+', 'V-', 'NC', 'OUT', 'V+', 'NULL2'], 'OP07', (ctx) =>
    ctx.add(new OpAmp(ctx.node('IN+'), ctx.node('IN-'), ctx.node('OUT'), ctx.node('V+'), ctx.node('V-'), OP07)),
  ),
];

// ── Comparators (open collector) ────────────────────────────────────────────
/** A comparator stage: a saturating amplifier whose internal output gates an open-collector transistor. */
export function comparator(ctx: ElecContext, inP: number, inN: number, out: number, vcc: number, gnd: number) {
  const x = ctx.internal();
  // OUT sinks when IN− > IN+: the internal stage goes high in that case.
  ctx.add(new OpAmp(inN, inP, x, vcc, gnd, { headroomHigh: 1, headroomLow: 0.02, gain: 2e5 }));
  ctx.add(new Resistor(x, gnd, 100_000));
  ctx.add(new Mosfet(out, x, gnd, false, { vth: 0.8, k: 0.05, lambda: 0 }));
  ctx.add(new Resistor(out, gnd, 1e9));
}

const COMPARATORS = [
  dip('lm393', 'LM393 dual comparator', 'Two open-collector comparators (2–36 V single supply): OUT pulls low when IN− > IN+, otherwise floats — add a pull-up. VCC pin 8, GND pin 4.', ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC'], 'LM393', (ctx) => {
    for (const i of [1, 2]) comparator(ctx, ctx.node(`IN${i}+`), ctx.node(`IN${i}-`), ctx.node(`OUT${i}`), ctx.node('VCC'), ctx.node('GND'));
  }),
  dip('lm339', 'LM339 quad comparator', 'Four open-collector comparators: VCC pin 3, GND pin 12. Each OUT needs a pull-up.', ['OUT2', 'OUT1', 'VCC', 'IN1-', 'IN1+', 'IN2-', 'IN2+', 'IN3-', 'IN3+', 'IN4-', 'IN4+', 'GND', 'OUT4', 'OUT3'], 'LM339', (ctx) => {
    for (const i of [1, 2, 3, 4]) comparator(ctx, ctx.node(`IN${i}+`), ctx.node(`IN${i}-`), ctx.node(`OUT${i}`), ctx.node('VCC'), ctx.node('GND'));
  }),
  dip('lm311', 'LM311 comparator', 'Single fast comparator with an open-collector output (emitter on pin 1, usually grounded): OUT pulls low when IN− > IN+. V+ pin 8, V− pin 4.', ['GND', 'IN+', 'IN-', 'V-', 'BAL', 'STB', 'OUT', 'V+'], 'LM311', (ctx) =>
    comparator(ctx, ctx.node('IN+'), ctx.node('IN-'), ctx.node('OUT'), ctx.node('V+'), ctx.node('GND')),
  ),
];

// ── ULN2803 ─────────────────────────────────────────────────────────────────
const ULN_PINS = ['IN1', 'IN2', 'IN3', 'IN4', 'IN5', 'IN6', 'IN7', 'IN8', 'GND', 'COM', 'OUT8', 'OUT7', 'OUT6', 'OUT5', 'OUT4', 'OUT3', 'OUT2', 'OUT1'];
const uln2803 = dip('uln2803', 'ULN2803 Darlington array', 'Eight 500 mA Darlington low-side switches with 2.7 kΩ input resistors: a HIGH input pulls its OUT low. COM (pin 10) to the load supply clamps inductive kicks.', ULN_PINS, 'ULN2803A', (ctx) => {
  const gnd = ctx.node('GND');
  const com = ctx.node('COM');
  for (let i = 1; i <= 8; i++) {
    const out = ctx.node(`OUT${i}`);
    const b1 = ctx.internal();
    const b2 = ctx.internal();
    ctx.add(new Resistor(ctx.node(`IN${i}`), b1, 2700));
    ctx.add(new BJT(out, b1, b2, false, { bf: 100 }));
    ctx.add(new BJT(out, b2, gnd, false, { bf: 100, is: 1e-13 }));
    ctx.add(new Resistor(b1, gnd, 7200));
    ctx.add(new Resistor(b2, gnd, 3000));
    ctx.add(new Diode(out, com, { vf: 0.8, iRef: 0.1 }));
  }
});

// ── Optocouplers ────────────────────────────────────────────────────────────
/** LED + phototransistor: I(C→E) = CTR · I(LED) while V(CE) is above saturation. */
export class Opto implements Element {
  nonlinear = true;
  private readonly is: number;
  private readonly nvt = 1.8 * VT;
  private vd = 0;
  private vce = 0;
  constructor(
    readonly a: number,
    readonly k: number,
    readonly c: number,
    readonly e: number,
    readonly ctr: number,
    /** False for a second output sharing an LED that another Opto already stamps. */
    readonly led = true,
  ) {
    this.is = 0.01 / Math.exp(1.2 / this.nvt);
  }
  stamp(s: Stamper) {
    let vd = s.v(this.a) - s.v(this.k);
    const limited = pnjlim(vd, this.vd, this.nvt, 0.9);
    if (limited !== vd) s.limited = true;
    vd = limited;
    this.vd = vd;
    const ex = Math.exp(Math.min(vd / this.nvt, 60));
    const id = this.is * (ex - 1);
    const gd = (this.is * ex) / this.nvt + 1e-12;
    const ld = this.led ? 1 : 0;
    // Limit V(CE) steps: the saturated output has almost no slope, so unlimited Newton steps
    // swing the collector wildly instead of settling into saturation.
    let vce = s.v(this.c) - s.v(this.e);
    const step = Math.max(0.3, Math.abs(this.vce));
    if (Math.abs(vce - this.vce) > step) {
      vce = this.vce + Math.sign(vce - this.vce) * step;
      s.limited = true;
    }
    this.vce = vce;
    // Symmetric in V(CE) (a reverse-biased phototransistor conducts weakly the other way),
    // which keeps the Jacobian non-zero when Newton overshoots below 0 V.
    const th = Math.tanh(vce / 0.15) * (vce < 0 ? 0.05 : 1);
    const dth = ((1 - Math.tanh(vce / 0.15) ** 2) / 0.15) * (vce < 0 ? 0.05 : 1);
    const io = this.ctr * id * th;
    const ga = this.ctr * gd * th;
    // In saturation the tangent is nearly flat and Newton overshoots back and forth across 0 V; the secant
    // (never shallower for this curve) settles it.
    const gc = Math.max(this.ctr * id * dth, Math.abs(vce) > 1e-6 ? io / vce : 0) + 1e-12;
    const vk = s.v(this.k);
    s.device(
      [this.a, this.k, this.c, this.e],
      [id * ld, -id * ld, io, -io],
      [
        [gd * ld, -gd * ld, 0, 0],
        [-gd * ld, gd * ld, 0, 0],
        [ga, -ga, gc, -gc],
        [-ga, ga, -gc, gc],
      ],
      [vk + vd, vk, s.v(this.e) + vce, s.v(this.e)],
    );
  }
}

const OPTOS = [
  dip('pc817', 'PC817 optocoupler', 'LED on pins 1 (A) / 2 (K), phototransistor collector pin 4, emitter pin 3. CTR ≈ 100 %: LED current (via a resistor) lets the same current flow C→E.', ['A', 'K', 'E', 'C'], 'PC817', (ctx) =>
    ctx.add(new Opto(ctx.node('A'), ctx.node('K'), ctx.node('C'), ctx.node('E'), 1)),
  ),
  dip('4n35', 'MCT2E / 4N35 optocoupler', '6-pin phototransistor opto: LED pins 1–2, emitter 4, collector 5, base 6 (usually left open). CTR ≈ 50 %.', ['A', 'K', 'NC', 'E', 'C', 'B'], '4N35', (ctx) =>
    ctx.add(new Opto(ctx.node('A'), ctx.node('K'), ctx.node('C'), ctx.node('E'), 0.5)),
  ),
  dip('moc3021', 'MOC3021 / MOC3011 TRIAC-driver opto', 'LED pins 1–2 switches a small TRIAC between pins 4 and 6, used to fire a power TRIAC. Modelled as a bidirectional switch while the LED carries ≥ 10 mA (latching not modelled).', ['A', 'K', 'NC', 'MT2', 'NC2', 'MT1'], 'MOC3021', (ctx) => {
    const a = ctx.node('A');
    const k = ctx.node('K');
    // Two antiparallel high-gain outputs share one LED.
    ctx.add(new Opto(a, k, ctx.node('MT2'), ctx.node('MT1'), 30));
    ctx.add(new Opto(a, k, ctx.node('MT1'), ctx.node('MT2'), 30, false));
  }),
  dip('tlp250', 'TLP250 gate-driver optocoupler', 'Isolated MOSFET/IGBT gate driver: LED on pins 2 (A) / 3 (K); VO (pins 6/7) swings to VCC (pin 8) while the LED is on and to VEE (pin 5) when off. 10–35 V output side.', ['NC', 'A', 'K', 'NC2', 'VEE', 'VO', 'VO2', 'VCC'], 'TLP250', (ctx) => {
    const vo = ctx.node('VO');
    ctx.add(new Resistor(vo, ctx.node('VO2'), 0.01));
    ctx.add(new Opto(ctx.node('A'), ctx.node('K'), ctx.node('VCC'), vo, 200));
    ctx.add(new Resistor(vo, ctx.node('VEE'), 2000));
  }),
];

export const ICS_2: ComponentDef[] = [...REGULATORS, ...OPAMPS, ...COMPARATORS, uln2803, ...OPTOS];
