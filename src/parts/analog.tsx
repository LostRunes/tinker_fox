import type { ComponentDef, PinDef } from './types';
import { Capacitor, Diode, type DiodeModel, Inductor, Resistor, at } from '../sim/solver';
import { BJT, type BjtModel, Mosfet, type MosfetModel, OpAmp, ParasiticCapacitor, type OpAmpModel, Regulator, Timer555 } from '../sim/devices';
import { formatSI } from '../lib/units';
import { LEG, Warning } from './common';
import { Axial, Dip, To220, To92, dipPins, dipSize, to220Pins, to92Pins } from './packages';

const FONT = 'ui-monospace, Consolas, monospace';
const volts = (a: number, b: number) => (v: Float64Array) => at(v, a) - at(v, b);

// ── Capacitors & inductor ───────────────────────────────────────────────────
export const ceramicCap: ComponentDef = {
  type: 'capacitor',
  name: 'Ceramic capacitor',
  pinLabels: false,
  category: 'Passive',
  description: 'Non-polarised capacitor',
  width: 30,
  height: 30,
  pins: [
    { id: '1', x: 10, y: 30 },
    { id: '2', x: 20, y: 30 },
  ],
  props: { capacitance: { type: 'number', label: 'Capacitance', default: 100e-9, unit: 'F', min: 1e-15 } },
  electrical(ctx, part) {
    const a = ctx.node('1');
    const b = ctx.node('2');
    ctx.add(new Capacitor(a, b, part.props.capacitance, ctx.state('c', () => ({ v: 0 }))));
  },
  Render: ({ part }) => (
    <g>
      <path d="M10 20 V30 M20 20 V30" stroke={LEG} strokeWidth={1.6} />
      <ellipse cx={15} cy={12} rx={11} ry={10} fill="#d9822b" stroke="#a65d16" />
      <text x={15} y={14.5} fontSize={6} fill="#4a2a08" textAnchor="middle" fontFamily={FONT}>
        {formatSI(part.props.capacitance)}
      </text>
    </g>
  ),
};

export const electrolyticCap: ComponentDef = {
  type: 'electrolytic',
  name: 'Electrolytic capacitor',
  category: 'Passive',
  description: 'Polarised capacitor. The striped leg is negative.',
  width: 30,
  height: 40,
  pins: [
    { id: '-', x: 10, y: 40, label: '− (stripe)' },
    { id: '+', x: 20, y: 40, label: '+' },
  ],
  props: {
    capacitance: { type: 'number', label: 'Capacitance', default: 100e-6, unit: 'F', min: 1e-12 },
    rating: { type: 'number', label: 'Voltage rating', default: 25, unit: 'V', min: 1 },
  },
  electrical(ctx, part) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    ctx.add(new Capacitor(p, m, part.props.capacitance, ctx.state('c', () => ({ v: 0 }))));
    ctx.probe('v', volts(p, m));
  },
  Render: ({ part, state }) => {
    const v = state.v ?? 0;
    const bad = v < -1 || v > part.props.rating;
    return (
      <g>
        <path d="M10 30 V40 M20 30 V40" stroke={LEG} strokeWidth={1.6} />
        <rect x={3} y={2} width={24} height={29} rx={4} fill="#1f3f8f" stroke="#122656" />
        <rect x={4} y={3} width={6} height={27} fill="#b7c6e6" opacity={0.85} />
        <text x={7} y={12} fontSize={7} fill="#1f3f8f" textAnchor="middle" fontWeight="bold">−</text>
        <text x={7} y={24} fontSize={7} fill="#1f3f8f" textAnchor="middle" fontWeight="bold">−</text>
        <text x={18.5} y={15} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {formatSI(part.props.capacitance)}
        </text>
        <text x={18.5} y={22} fontSize={4.5} fill="#cfd8ee" textAnchor="middle" fontFamily={FONT}>
          {part.props.rating}V
        </text>
        {bad && <Warning x={28} y={2} text={v < 0 ? `Reverse polarity (${v.toFixed(1)} V)` : `Over-voltage: ${v.toFixed(1)} V`} />}
      </g>
    );
  },
};

export const inductor: ComponentDef = {
  type: 'inductor',
  name: 'Inductor',
  pinLabels: false,
  category: 'Passive',
  width: 60,
  height: 20,
  pins: [
    { id: '1', x: 10, y: 10 },
    { id: '2', x: 50, y: 10 },
  ],
  props: { inductance: { type: 'number', label: 'Inductance', default: 1e-3, unit: 'H', min: 1e-9 } },
  electrical(ctx, part) {
    ctx.add(new Inductor(ctx.node('1'), ctx.node('2'), part.props.inductance, ctx.state('l', () => ({ i: 0 }))));
  },
  Render: ({ part }) => (
    <Axial fill="#3f8f4f">
      {[22, 27, 32, 37].map((x) => (
        <rect key={x} x={x} y={5.3} width={2} height={9.4} fill="#c9a43a" opacity={0.7} />
      ))}
      <title>{formatSI(part.props.inductance, 'H')}</title>
    </Axial>
  ),
};

// ── Diodes ──────────────────────────────────────────────────────────────────
function diode(type: string, name: string, description: string, model: DiodeModel, body: string, band: string): ComponentDef {
  return {
    type,
    name,
    category: 'Semiconductors',
    description,
    width: 60,
    height: 20,
    pins: [
      { id: 'A', x: 10, y: 10, label: 'Anode' },
      { id: 'K', x: 50, y: 10, label: 'Cathode (band)' },
    ],
    electrical(ctx) {
      const d = new Diode(ctx.node('A'), ctx.node('K'), model);
      ctx.add(d);
      ctx.probe('current', (v) => d.current(v));
    },
    Render: () => (
      <Axial fill={body}>
        <rect x={37} y={5.3} width={3} height={9.4} fill={band} />
      </Axial>
    ),
  };
}

export const diode1n4007 = diode('1n4007', '1N4007 rectifier diode', '1 A, 1000 V general-purpose rectifier', { vf: 0.72, iRef: 0.01, n: 1.9 }, '#222', '#ccc');
export const diode1n4148 = diode('1n4148', '1N4148 signal diode', 'Fast small-signal diode', { vf: 0.65, iRef: 0.005, n: 1.9 }, '#c33b2a', '#222');
export const diode1n5819 = diode('1n5819', '1N5819 Schottky diode', 'Low forward-drop Schottky (1 A)', { vf: 0.35, iRef: 0.1, n: 1.5 }, '#222', '#ccc');

export const zener: ComponentDef = {
  type: 'zener',
  name: 'Zener diode',
  category: 'Semiconductors',
  description: 'Conducts in reverse at the Zener voltage',
  width: 60,
  height: 20,
  pins: [
    { id: 'A', x: 10, y: 10, label: 'Anode' },
    { id: 'K', x: 50, y: 10, label: 'Cathode (band)' },
  ],
  props: { vz: { type: 'number', label: 'Zener voltage', default: 5.1, unit: 'V', min: 1, max: 200 } },
  electrical(ctx, part) {
    const a = ctx.node('A');
    const k = ctx.node('K');
    ctx.add(new Diode(a, k, { vf: 0.7, iRef: 0.01, n: 1.9 }));
    // Reverse breakdown modelled as a sharp diode pointing the other way.
    ctx.add(new Diode(k, a, { vf: part.props.vz, iRef: 0.02, n: 1 }));
  },
  Render: ({ part }) => (
    <Axial fill="#d97b6c">
      <rect x={37} y={5.3} width={3} height={9.4} fill="#222" />
      <title>{`${part.props.vz} V Zener`}</title>
    </Axial>
  ),
};

// ── Transistors ─────────────────────────────────────────────────────────────
function bjt(type: string, name: string, pnp: boolean, order: [string, string, string], model: BjtModel): ComponentDef {
  const labels = order.map((p) => ({ C: 'Collector', B: 'Base', E: 'Emitter' })[p]!) as [string, string, string];
  return {
    type,
    name,
    category: 'Semiconductors',
    description: `${pnp ? 'PNP' : 'NPN'} transistor, pins ${order.join('-')} (flat side facing you)`,
    width: 40,
    height: 40,
    pins: to92Pins(order, labels),
    electrical(ctx) {
      const q = new BJT(ctx.node('C'), ctx.node('B'), ctx.node('E'), pnp, model);
      ctx.add(q);
      ctx.probe('ic', (v) => q.collectorCurrent(v));
    },
    Render: () => <To92 label={name.split(' ')[0]} pins={order} />,
  };
}

export const bc547 = bjt('bc547', 'BC547 NPN transistor', false, ['C', 'B', 'E'], { bf: 290, is: 1.8e-14 });
export const bc557 = bjt('bc557', 'BC557 PNP transistor', true, ['C', 'B', 'E'], { bf: 250, is: 1.8e-14 });
export const pn2222 = bjt('2n2222', '2N2222 NPN transistor', false, ['E', 'B', 'C'], { bf: 200, is: 1e-14 });
export const n2907 = bjt('2n2907', '2N2907 PNP transistor', true, ['E', 'B', 'C'], { bf: 200, is: 1e-14 });

export const tip120: ComponentDef = {
  type: 'tip120',
  name: 'TIP120 Darlington',
  category: 'Semiconductors',
  description: 'NPN Darlington power transistor (5 A), pins B-C-E',
  width: 40,
  height: 70,
  pins: to220Pins(['B', 'C', 'E'], ['Base', 'Collector', 'Emitter']),
  electrical(ctx) {
    const c = ctx.node('C');
    const b = ctx.node('B');
    const e = ctx.node('E');
    const mid = ctx.internal();
    ctx.add(new BJT(c, b, mid, false, { bf: 100 }));
    ctx.add(new BJT(c, mid, e, false, { bf: 100, is: 1e-13 }));
    ctx.add(new Resistor(b, mid, 8000));
    ctx.add(new Resistor(mid, e, 120));
  },
  Render: () => <To220 label="TIP120" pins={['B', 'C', 'E']} />,
};

function mosfet(type: string, name: string, pmos: boolean, pkg: 'to92' | 'to220', order: [string, string, string], model: MosfetModel): ComponentDef {
  const labels = order.map((p) => ({ G: 'Gate', D: 'Drain', S: 'Source' })[p]!) as [string, string, string];
  return {
    type,
    name,
    category: 'Semiconductors',
    description: `${pmos ? 'P' : 'N'}-channel MOSFET, Vth ≈ ${model.vth} V, pins ${order.join('-')}`,
    width: 40,
    height: pkg === 'to92' ? 40 : 70,
    pins: pkg === 'to92' ? to92Pins(order, labels) : to220Pins(order, labels),
    electrical(ctx) {
      const d = ctx.node('D');
      const g = ctx.node('G');
      const s = ctx.node('S');
      ctx.add(new Mosfet(d, g, s, pmos, model));
      // The gate: its input capacitance, and a large resistor that keeps a floating gate defined.
      ctx.add(new ParasiticCapacitor(g, s, model.ciss ?? (pkg === 'to92' ? 50e-12 : 1.5e-9), ctx.state('cgs', () => ({ v: 0 }))));
      ctx.add(new Resistor(g, s, 1e9));
    },
    Render: () =>
      pkg === 'to92' ? <To92 label={name.split(' ')[0]} pins={order} /> : <To220 label={name.split(' ')[0]} pins={order} />,
  };
}

export const n2n7000 = mosfet('2n7000', '2N7000 N-MOSFET', false, 'to92', ['S', 'G', 'D'], { vth: 2.1, k: 0.12, ciss: 50e-12 });
export const irfz44n = mosfet('irfz44n', 'IRFZ44N N-MOSFET', false, 'to220', ['G', 'D', 'S'], { vth: 3, k: 8, ciss: 1.47e-9 });
export const irf540n = mosfet('irf540n', 'IRF540N N-MOSFET', false, 'to220', ['G', 'D', 'S'], { vth: 3, k: 3.2, ciss: 1.96e-9 });
export const irf9540n = mosfet('irf9540n', 'IRF9540N P-MOSFET', true, 'to220', ['G', 'D', 'S'], { vth: 3, k: 1.2, ciss: 1.3e-9 });

// ── Integrated circuits ─────────────────────────────────────────────────────
function dipDef(type: string, name: string, description: string, names: string[], label: string, electrical: ComponentDef['electrical']): ComponentDef {
  const pins: PinDef[] = dipPins(names);
  return {
    type,
    name,
    category: 'ICs',
    description,
    ...dipSize(names.length),
    pins,
    electrical,
    Render: () => <Dip pins={names.length} label={label} />,
  };
}

const LM358: OpAmpModel = { headroomHigh: 1.5, headroomLow: 0.02, slew: 0.3e6, gbw: 1e6 };
const LM741: OpAmpModel = { headroomHigh: 2, headroomLow: 2, slew: 0.5e6, gbw: 1e6 };

export const lm358 = dipDef(
  'lm358',
  'LM358 dual op-amp',
  'Two op-amps, single-supply (3–32 V). Pin 8 V+, pin 4 GND/V−.',
  ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC'],
  'LM358',
  (ctx) => {
    const vcc = ctx.node('VCC');
    const gnd = ctx.node('GND');
    ctx.add(new OpAmp(ctx.node('IN1+'), ctx.node('IN1-'), ctx.node('OUT1'), vcc, gnd, LM358));
    ctx.add(new OpAmp(ctx.node('IN2+'), ctx.node('IN2-'), ctx.node('OUT2'), vcc, gnd, LM358));
  },
);

export const lm324 = dipDef(
  'lm324',
  'LM324 quad op-amp',
  'Four op-amps, single-supply. Pin 4 V+, pin 11 GND.',
  ['OUT1', 'IN1-', 'IN1+', 'VCC', 'IN2+', 'IN2-', 'OUT2', 'OUT3', 'IN3-', 'IN3+', 'GND', 'IN4+', 'IN4-', 'OUT4'],
  'LM324',
  (ctx) => {
    const vcc = ctx.node('VCC');
    const gnd = ctx.node('GND');
    for (const i of [1, 2, 3, 4]) ctx.add(new OpAmp(ctx.node(`IN${i}+`), ctx.node(`IN${i}-`), ctx.node(`OUT${i}`), vcc, gnd, LM358));
  },
);

export const lm741 = dipDef(
  'lm741',
  'LM741 op-amp',
  'Classic op-amp; needs split supply (V+ pin 7, V− pin 4).',
  ['NULL1', 'IN-', 'IN+', 'V-', 'NULL2', 'OUT', 'V+', 'NC'],
  'LM741',
  (ctx) => ctx.add(new OpAmp(ctx.node('IN+'), ctx.node('IN-'), ctx.node('OUT'), ctx.node('V+'), ctx.node('V-'), LM741)),
);

export const ne555 = dipDef(
  'ne555',
  'NE555 timer',
  'Timer IC for astable/monostable circuits. Pin 8 VCC, pin 1 GND.',
  ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THR', 'DIS', 'VCC'],
  'NE555',
  (ctx) => {
    const pins = {
      gnd: ctx.node('GND'),
      trig: ctx.node('TRIG'),
      out: ctx.node('OUT'),
      reset: ctx.node('RESET'),
      ctrl: ctx.node('CTRL'),
      thr: ctx.node('THR'),
      dis: ctx.node('DIS'),
      vcc: ctx.node('VCC'),
    };
    ctx.add(new Timer555(pins, ctx.internal(), ctx.state('ff', () => ({ q: false }))));
  },
);

// ── Voltage regulators ──────────────────────────────────────────────────────
function regulator(type: string, name: string, order: [string, string, string], vref: number, dropout: number, adj = false): ComponentDef {
  const labels = order.map((p) => ({ IN: 'Input', OUT: 'Output', GND: 'Ground', ADJ: 'Adjust' })[p]!) as [string, string, string];
  return {
    type,
    name,
    category: 'Power',
    description: adj
      ? `Adjustable regulator: Vout = ${vref} V × (1 + R2/R1), pins ${order.join('-')}`
      : `${vref} V regulator, ~${dropout} V dropout, pins ${order.join('-')}`,
    width: 40,
    height: 70,
    pins: to220Pins(order, labels),
    electrical(ctx) {
      const ref = ctx.node(adj ? 'ADJ' : 'GND');
      ctx.add(new Regulator(ctx.node('IN'), ref, ctx.node('OUT'), vref, dropout, adj ? 0 : 0.005));
    },
    Render: () => <To220 label={name.split(' ')[0]} pins={order} />,
  };
}

export const reg7805 = regulator('7805', 'LM7805 5V regulator', ['IN', 'GND', 'OUT'], 5, 2);
export const reg7812 = regulator('7812', 'LM7812 12V regulator', ['IN', 'GND', 'OUT'], 12, 2);
export const lm317 = regulator('lm317', 'LM317 adjustable regulator', ['ADJ', 'OUT', 'IN'], 1.25, 1.5, true);
export const ams1117 = regulator('ams1117-3.3', 'AMS1117 3.3V regulator', ['GND', 'OUT', 'IN'], 3.3, 1.1);
