// More discrete semiconductors: small-signal and power BJTs, a Darlington, MOSFETs, diodes,
// a bridge rectifier and a phototransistor, on the existing BJT / MOSFET / diode models.
import type { ComponentDef } from './types';
import { BJT, type BjtModel, Mosfet, type MosfetModel, ParasiticCapacitor } from '../sim/devices';
import { Diode, type DiodeModel, type Element, Resistor, type Stamper } from '../sim/solver';
import { Axial, To220, To92, to220Pins, to92Pins } from './packages';
import { LEG } from './common';

const BJT_LABELS = { C: 'Collector', B: 'Base', E: 'Emitter' } as const;
const FONT = "'Nunito', sans-serif";

/** TO-3 metal power can in the TO-220 footprint (pins at x = 10, 20, 30 on y = 70). */
function To3({ label, pins }: { label: string; pins: [string, string, string] }) {
  return (
    <g>
      {[10, 30].map((x) => (
        <path key={x} d={`M${x} 42 V70`} stroke={LEG} strokeWidth={2} />
      ))}
      <path d="M20 50 V70" stroke={LEG} strokeWidth={2} />
      <path d="M20 0 C31 0 38 14 38 26 C38 38 31 52 20 52 C9 52 2 38 2 26 C2 14 9 0 20 0 Z" fill="#c4c8cc" stroke="#8a8f96" />
      <circle cx={20} cy={6} r={2.6} fill="#fff" stroke="#8a8f96" />
      <circle cx={20} cy={46} r={2.6} fill="#fff" stroke="#8a8f96" />
      <circle cx={20} cy={26} r={14} fill="#d7dbdf" stroke="#8a8f96" />
      <circle cx={20} cy={26} r={11} fill="#e6e9ec" stroke="#b4b9bf" strokeWidth={0.6} />
      <text x={20} y={25} fontSize={5} fill="#333" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {label}
      </text>
      <text x={20} y={32} fontSize={4} fill="#555" textAnchor="middle" fontFamily={FONT}>
        {pins.join(' ')}
      </text>
    </g>
  );
}

/** Small metal can (TO-18 / TO-39) with its index tab, in the TO-92 footprint (pins on y = 40). */
function MetalCan({ label, pins }: { label: string; pins: [string, string, string] }) {
  return (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 26 V40`} stroke={LEG} strokeWidth={1.6} />
      ))}
      <path d="M7 24 L3 28 L5.5 30.5 L10 26.5 Z" fill="#b4b9bf" stroke="#8a8f96" strokeWidth={0.6} />
      <circle cx={20} cy={15} r={14} fill="#c4c8cc" stroke="#8a8f96" />
      <circle cx={20} cy={15} r={11.5} fill="#e0e3e6" stroke="#b4b9bf" strokeWidth={0.6} />
      <text x={20} y={15} fontSize={5} fill="#333" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {label}
      </text>
      <text x={20} y={22} fontSize={4} fill="#555" textAnchor="middle" fontFamily={FONT}>
        {pins.join(' ')}
      </text>
    </g>
  );
}

function bjt(type: string, name: string, desc: string, pnp: boolean, pkg: 'to92' | 'to220' | 'can' | 'to3', order: [string, string, string], model: BjtModel): ComponentDef {
  const labels = order.map((p) => BJT_LABELS[p as keyof typeof BJT_LABELS]) as [string, string, string];
  const small = pkg === 'to92' || pkg === 'can';
  return {
    type,
    name,
    category: 'Semiconductors',
    description: `${desc} ${pnp ? 'PNP' : 'NPN'}, pins ${order.join('-')}${pkg === 'to92' ? ' (flat side facing you)' : ''}.`,
    width: 40,
    height: small ? 40 : 70,
    pins: small ? to92Pins(order, labels) : to220Pins(order, labels),
    electrical(ctx) {
      const q = new BJT(ctx.node('C'), ctx.node('B'), ctx.node('E'), pnp, model);
      ctx.add(q);
      ctx.probe('ic', (v) => q.collectorCurrent(v));
    },
    Render: () => {
      const label = name.split(' ')[0];
      if (pkg === 'can') return <MetalCan label={label} pins={order} />;
      if (pkg === 'to3') return <To3 label={label} pins={order} />;
      return pkg === 'to92' ? <To92 label={label} pins={order} /> : <To220 label={label} pins={order} />;
    },
  };
}

const BJTS = [
  bjt('2n3904', '2N3904 NPN transistor', 'General-purpose 200 mA', false, 'to92', ['E', 'B', 'C'], { bf: 200, is: 6.7e-15 }),
  bjt('2n3906', '2N3906 PNP transistor', 'General-purpose 200 mA', true, 'to92', ['E', 'B', 'C'], { bf: 180, is: 1.4e-15 }),
  bjt('bc337', 'BC337 NPN transistor', '800 mA switching', false, 'to92', ['C', 'B', 'E'], { bf: 250, is: 4e-14 }),
  bjt('bc107', 'BC107 / BC108 NPN transistor', 'Classic metal-can lab transistor (100 mA)', false, 'can', ['C', 'B', 'E'], { bf: 250, is: 1e-14 }),
  bjt('bc182', 'BC182 NPN transistor', 'General-purpose 200 mA', false, 'to92', ['C', 'B', 'E'], { bf: 200, is: 1e-14 }),
  bjt('bf495', 'BF495 NPN RF transistor', 'Medium-frequency amplifier (30 mA)', false, 'to92', ['C', 'B', 'E'], { bf: 100, is: 5e-15 }),
  bjt('sl100', 'SL100 NPN transistor', 'Medium-power 500 mA (lab staple)', false, 'to92', ['E', 'B', 'C'], { bf: 150, is: 2e-14 }),
  bjt('sk100', 'SK100 PNP transistor', 'Medium-power 500 mA, complement of SL100', true, 'to92', ['E', 'B', 'C'], { bf: 150, is: 2e-14 }),
  bjt('bd139', 'BD139 NPN transistor', '1.5 A medium power (TO-126)', false, 'to220', ['E', 'C', 'B'], { bf: 100, is: 1e-13 }),
  bjt('bd140', 'BD140 PNP transistor', '1.5 A medium power (TO-126)', true, 'to220', ['E', 'C', 'B'], { bf: 100, is: 1e-13 }),
  bjt('tip41c', 'TIP41C NPN power transistor', '6 A power', false, 'to220', ['B', 'C', 'E'], { bf: 50, is: 5e-13 }),
  bjt('tip42c', 'TIP42C PNP power transistor', '6 A power', true, 'to220', ['B', 'C', 'E'], { bf: 50, is: 5e-13 }),
  bjt('tip32c', 'TIP32C PNP power transistor', '3 A power', true, 'to220', ['B', 'C', 'E'], { bf: 50, is: 3e-13 }),
  bjt('mje3055', 'MJE3055T NPN power transistor', '10 A power', false, 'to220', ['B', 'C', 'E'], { bf: 50, is: 1e-12 }),
  bjt('mje2955', 'MJE2955T PNP power transistor', '10 A power', true, 'to220', ['B', 'C', 'E'], { bf: 50, is: 1e-12 }),
  bjt('mje340', 'MJE340 NPN high-voltage transistor', '300 V, 500 mA', false, 'to220', ['E', 'C', 'B'], { bf: 60, is: 1e-13 }),
  bjt('mje350', 'MJE350 PNP high-voltage transistor', '300 V, 500 mA', true, 'to220', ['E', 'C', 'B'], { bf: 60, is: 1e-13 }),
  bjt('2n3055', '2N3055 NPN power transistor (TO-3)', '15 A power, the classic TO-3 can', false, 'to3', ['B', 'C', 'E'], { bf: 40, is: 2e-12 }),
  bjt('2n3773', '2N3773 NPN power transistor (TO-3)', '16 A, 140 V', false, 'to3', ['B', 'C', 'E'], { bf: 30, is: 2e-12 }),
  bjt('bd115', 'BD115 NPN high-voltage transistor', '180 V video amplifier', false, 'can', ['E', 'B', 'C'], { bf: 60, is: 5e-15 }),
];

/** TIP122: NPN Darlington, like the TIP120 but rated 100 V. */
const tip122: ComponentDef = {
  type: 'tip122',
  name: 'TIP122 Darlington',
  category: 'Semiconductors',
  description: 'NPN Darlington power transistor (5 A, 100 V), pins B-C-E. Base-emitter drop ≈ 1.4 V; gain ≈ 1000.',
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
  Render: () => <To220 label="TIP122" pins={['B', 'C', 'E']} />,
};

function mosfet(type: string, name: string, desc: string, pkg: 'to92' | 'to220', order: [string, string, string], model: MosfetModel): ComponentDef {
  const labels = order.map((p) => ({ G: 'Gate', D: 'Drain', S: 'Source' })[p]!) as [string, string, string];
  return {
    type,
    name,
    category: 'Semiconductors',
    description: `${desc} N-channel MOSFET, Vth ≈ ${model.vth} V, pins ${order.join('-')}.`,
    width: 40,
    height: pkg === 'to92' ? 40 : 70,
    pins: pkg === 'to92' ? to92Pins(order, labels) : to220Pins(order, labels),
    electrical(ctx) {
      const d = ctx.node('D');
      const g = ctx.node('G');
      const s = ctx.node('S');
      ctx.add(new Mosfet(d, g, s, false, model));
      // The gate: its input capacitance, and a large resistor that keeps a floating gate defined.
      ctx.add(new ParasiticCapacitor(g, s, model.ciss ?? (pkg === 'to92' ? 50e-12 : 1.5e-9), ctx.state('cgs', () => ({ v: 0 }))));
      ctx.add(new Resistor(g, s, 1e9));
    },
    Render: () => (pkg === 'to92' ? <To92 label={name.split(' ')[0]} pins={order} /> : <To220 label={name.split(' ')[0]} pins={order} />),
  };
}

const MOSFETS = [
  mosfet('bs170', 'BS170 N-MOSFET', '500 mA small-signal', 'to92', ['D', 'G', 'S'], { vth: 2.1, k: 0.2, ciss: 24e-12 }),
  mosfet('irf520', 'IRF520 N-MOSFET', '9 A, 100 V (also IRF510/IRF530)', 'to220', ['G', 'D', 'S'], { vth: 3.5, k: 1.6, ciss: 360e-12 }),
  mosfet('irf740', 'IRF740 N-MOSFET', '10 A, 400 V high-voltage', 'to220', ['G', 'D', 'S'], { vth: 3, k: 2, ciss: 1.4e-9 }),
  mosfet('irf840', 'IRF840 N-MOSFET', '8 A, 500 V high-voltage', 'to220', ['G', 'D', 'S'], { vth: 3, k: 1.5, ciss: 1.3e-9 }),
  mosfet('stp55nf06', 'STP55NF06 N-MOSFET', '50 A, 60 V', 'to220', ['G', 'D', 'S'], { vth: 3, k: 10, ciss: 1.3e-9 }),
];

function diode(type: string, name: string, desc: string, model: DiodeModel, body: string, band: string): ComponentDef {
  return {
    type,
    name,
    category: 'Semiconductors',
    description: desc,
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

const DIODES = [
  diode('1n5822', '1N5822 Schottky diode', '3 A Schottky rectifier, ~0.45 V drop.', { vf: 0.42, iRef: 0.5, n: 1.4 }, '#222', '#ccc'),
  diode('bat85', 'BAT85 small-signal Schottky', '200 mA Schottky, ~0.3 V drop at low current.', { vf: 0.3, iRef: 0.01, n: 1.3 }, '#c33b2a', '#222'),
  diode('10a10', '10A10 rectifier diode', '10 A, 1000 V rectifier.', { vf: 0.8, iRef: 1, n: 1.9 }, '#222', '#ccc'),
  diode('1n34a', 'Germanium diode (1N34A / 1N60 / OA79)', 'Germanium point-contact diode, ~0.3 V drop: crystal radio detectors.', { vf: 0.28, iRef: 0.001, n: 1.2 }, '#c9a74a', '#222'),
];

const bridge: ComponentDef = {
  type: 'bridge-rectifier',
  name: 'Bridge rectifier (W10 / KBPC)',
  category: 'Semiconductors',
  description: 'Four diodes in one package: AC in on the two ~ pins, DC out on + and −.',
  width: 50,
  height: 50,
  pins: [
    { id: '+', x: 10, y: 50, label: '+ (DC out)' },
    { id: 'AC1', x: 20, y: 50, label: '~ AC' },
    { id: 'AC2', x: 30, y: 50, label: '~ AC' },
    { id: '-', x: 40, y: 50, label: '− (DC out)' },
  ],
  electrical(ctx) {
    const [p, a, b, m] = ['+', 'AC1', 'AC2', '-'].map((id) => ctx.node(id));
    const model: DiodeModel = { vf: 0.75, iRef: 0.5, n: 1.9 };
    ctx.add(new Diode(a, p, model));
    ctx.add(new Diode(b, p, model));
    ctx.add(new Diode(m, a, model));
    ctx.add(new Diode(m, b, model));
  },
  Render: () => (
    <g>
      <rect x={4} y={4} width={42} height={38} rx={2} fill="#2b2b2b" />
      <text x={25} y={18} fontSize={6} fill="#ddd" textAnchor="middle">
        + ~ ~ −
      </text>
      <text x={25} y={32} fontSize={5} fill="#aaa" textAnchor="middle">
        W10
      </text>
      {[10, 20, 30, 40].map((x) => (
        <path key={x} d={`M${x} 42 V50`} stroke="#a7adb3" strokeWidth={1.4} />
      ))}
    </g>
  ),
};

/** A fixed current drawn out of `from` and injected into `to`. */
class CurrentFlow implements Element {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly amps: number,
  ) {}
  stamp(s: Stamper) {
    s.current(this.to, this.from, this.amps);
  }
}

/** L14F1: photo-Darlington; light drives base current. */
const l14f1: ComponentDef = {
  type: 'l14f1',
  name: 'L14F1 phototransistor (Darlington)',
  category: 'Semiconductors',
  description: 'Light-sensitive Darlington: collector current rises steeply with light (≈ 1 mA at 100 lux). Pins C-E; use with a pull-up resistor.',
  width: 40,
  height: 40,
  pins: [
    { id: 'E', x: 10, y: 40, label: 'Emitter' },
    { id: 'C', x: 30, y: 40, label: 'Collector' },
  ],
  props: { lux: { type: 'range', label: 'Light', default: 100, min: 0, max: 2000, step: 1, unit: 'lx' } },
  electrical(ctx, part) {
    const c = ctx.node('C');
    const e = ctx.node('E');
    const b = ctx.internal();
    const mid = ctx.internal();
    ctx.add(new BJT(c, b, mid, false, { bf: 100 }));
    ctx.add(new BJT(c, mid, e, false, { bf: 100, is: 1e-13 }));
    ctx.add(new Resistor(mid, e, 100e3));
    // Photocurrent into the base: ~0.1 nA per lux.
    ctx.add(new CurrentFlow(c, b, (part.props.lux as number) * 1e-10));
    ctx.add(new Resistor(b, e, 1e9));
  },
  Render: () => (
    <g>
      <path d="M10 40 V26 M30 40 V26" stroke="#a7adb3" strokeWidth={1.4} />
      <path d="M8 26 V14 a12 12 0 0 1 24 0 V26 z" fill="#d0d4d8" stroke="#888" />
      <circle cx={20} cy={14} r={5} fill="#ffffffaa" stroke="#999" />
      <text x={20} y={33} fontSize={5} textAnchor="middle">
        L14F1
      </text>
    </g>
  ),
};

export const SEMIS_2: ComponentDef[] = [...BJTS, tip122, ...MOSFETS, ...DIODES, bridge, l14f1];
