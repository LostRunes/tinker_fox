// More power modules: bucks, boosts and buck-boosts on the behavioural DC-DC model, a ±12 V
// rail generator, an isolated 5 V converter, the MB102 breadboard supply, USB-C PD trigger and
// power-bank boards.
import type { ComponentDef } from '../types';
import { DCDC, Regulator } from '../../sim/devices';
import { type Element, Resistor, type Stamper, VoltageSource, at } from '../../sim/solver';
import { LEG } from '../common';
import { converter } from './power';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });

const CONVERTERS = [
  converter({ type: 'xl7015', name: 'XL7015 wide-input buck (5–80 V)', mode: 'buck', range: [1.25, 20], def: 12, vinMin: 5, amps: 0.8, color: '#1f4fa0' }),
  converter({ type: 'mini-360', name: 'Mini-360 (MP2307) buck', mode: 'buck', range: [0.8, 17], def: 5, vinMin: 4.75, amps: 1.8, color: '#2e7d32' }),
  converter({ type: 'buck-3v3-fixed', name: 'Fixed 3.3 V buck (KIS3R33S)', mode: 'buck', range: [3.3, 3.3], def: 3.3, vinMin: 4.5, amps: 3, color: '#1b5e20', fixed: true }),
  converter({ type: 'buck-5v-fixed', name: 'Fixed 5 V buck (HW-318 / XY-3606)', mode: 'buck', range: [5, 5], def: 5, vinMin: 6.5, amps: 5, color: '#263238', fixed: true }),
  converter({ type: 'buck-12v-fixed', name: 'Fixed 12 V buck (8–55 V in)', mode: 'buck', range: [12, 12], def: 12, vinMin: 13.5, amps: 5, color: '#263238', fixed: true }),
  converter({ type: 'szbk07', name: 'SZBK07 20 A CC/CV buck', mode: 'buck', range: [1.2, 36], def: 12, vinMin: 6.5, amps: 20, color: '#37474f' }),
  converter({ type: 'qc3-buck', name: 'QC3.0 USB fast-charge buck (6–32 V in)', mode: 'buck', range: [5, 5], def: 5, vinMin: 6, amps: 3, color: '#212121', fixed: true }),
  converter({ type: 'lm2577', name: 'LM2577 / LM2587 boost', mode: 'boost', range: [4, 35], def: 12, vinMin: 3.5, amps: 3, color: '#1565c0' }),
  converter({ type: 'sx1308', name: 'SX1308 mini boost', mode: 'boost', range: [2, 28], def: 9, vinMin: 2, amps: 2, color: '#1565c0' }),
  converter({ type: 'xh-m411', name: 'XH-M411 digital boost (with display)', mode: 'boost', range: [3, 35], def: 12, vinMin: 3, amps: 5, color: '#0d47a1' }),
  converter({ type: 'tps61088', name: 'TPS61088 Li-ion boost (to 5–12 V)', mode: 'boost', range: [4.5, 12.6], def: 9, vinMin: 2.7, amps: 10, color: '#4a148c' }),
  converter({ type: 'usb-boost-5v', name: 'Mini USB boost 0.9–5 V → 5 V', mode: 'boost', range: [5, 5], def: 5, vinMin: 0.9, amps: 0.6, color: '#212121', fixed: true }),
  converter({ type: 'powerbank-boost', name: 'Power-bank module (18650 → 5 V USB)', mode: 'boost', range: [5, 5], def: 5, vinMin: 2.9, amps: 2.1, color: '#1b5e20', fixed: true }),
  converter({ type: 'boost-1500w', name: 'High-power boost (1500 W CC/CV)', mode: 'boost', range: [12, 90], def: 48, vinMin: 10, amps: 30, color: '#37474f' }),
  converter({ type: 'zk-dp2', name: 'Auto buck-boost (ZK-DP2 / XL6009 SEPIC)', mode: 'buck-boost', range: [0.5, 30], def: 12, vinMin: 5, amps: 3, color: '#1565c0' }),
];

/** Unregulated, isolated output: V(out+) − V(out−) = ratio · V(in), with output resistance. */
class Isolated implements Element {
  constructor(
    readonly inP: number,
    readonly inN: number,
    readonly outP: number,
    readonly outN: number,
    readonly ratio: number,
    readonly rout: number,
  ) {}
  stamp(s: Stamper) {
    const g = 1 / this.rout;
    const k = this.ratio;
    const v = [s.v(this.outP), s.v(this.outN), s.v(this.inP), s.v(this.inN)];
    const i = g * (v[0] - v[1] - k * (v[2] - v[3]));
    const row = [g, -g, -g * k, g * k];
    s.device([this.outP, this.outN, this.inP, this.inN], [i, -i, 0, 0], [row, row.map((x) => -x), [0, 0, 0, 0], [0, 0, 0, 0]], v);
  }
}

function TerminalBoard({ w, h, color, title, left, right }: { w: number; h: number; color: string; title: string; left: string[]; right: string[] }) {
  return (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={3} fill={color} />
      {left.map((p, i) => (
        <text key={p} x={4} y={11.5 + i * 10} fontSize={4} fill="#fff">
          {p}
        </text>
      ))}
      {right.map((p, i) => (
        <text key={p} x={w - 4} y={11.5 + i * 10} fontSize={4} fill="#fff" textAnchor="end">
          {p}
        </text>
      ))}
      <text x={w / 2} y={h - 6} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {title}
      </text>
    </g>
  );
}

export const dualRail: ComponentDef = {
  type: 'dual-rail-12v',
  name: '±12 V dual-rail converter',
  category: 'Power',
  description: 'Makes +12 V and −12 V around a common ground from a 2.8–5.5 V input: an op-amp supply. Each rail up to ~100 mA.',
  width: 80,
  height: 40,
  pins: [
    { id: 'VIN', x: 0, y: 10, label: 'Input +' },
    { id: 'GND', x: 0, y: 20, label: 'Ground (in and out)' },
    { id: '+12V', x: 80, y: 10 },
    { id: 'COM', x: 80, y: 20, label: 'Output common' },
    { id: '-12V', x: 80, y: 30 },
  ],
  internal: [['GND', 'COM']],
  electrical(ctx) {
    const [vin, gnd, pos, neg] = ['VIN', 'GND', '+12V', '-12V'].map((p) => ctx.node(p));
    ctx.add(new DCDC(vin, gnd, pos, 12, 'boost', 0.8, 2.8));
    // The inverting side: mirrored from the positive rail (its load is lumped into the input).
    ctx.add(new Isolated(pos, gnd, gnd, neg, 1, 0.5));
  },
  Render: () => <TerminalBoard w={80} h={40} color="#1565c0" title="±12 V" left={['VIN', 'GND']} right={['+12V', 'COM', '−12V']} />,
};

export const b0505s: ComponentDef = {
  type: 'b0505s',
  name: 'Isolated DC-DC B0505S-1W',
  category: 'Power',
  description: 'Unregulated 1 W isolated converter: output ≈ input (5 V → 5 V) with its own floating ground, up to 200 mA. Breaks ground loops (USB, RS-485, sensors).',
  width: 60,
  height: 40,
  pins: [
    { id: 'VIN', x: 0, y: 10, label: 'Input +' },
    { id: 'GND', x: 0, y: 20, label: 'Input −' },
    { id: '+VO', x: 60, y: 10, label: 'Isolated output +' },
    { id: '0V', x: 60, y: 20, label: 'Isolated output −' },
  ],
  electrical(ctx) {
    const [vin, gnd, vo, ov] = ['VIN', 'GND', '+VO', '0V'].map((p) => ctx.node(p));
    ctx.add(new Resistor(vin, gnd, 250));
    ctx.add(new Isolated(vin, gnd, vo, ov, 1, 3));
    // A real isolation barrier still leaks a little (picofarads, gigaohms); this keeps the
    // floating side solvable when nothing else references it.
    ctx.add(new Resistor(ov, gnd, 1e9));
  },
  Render: () => <TerminalBoard w={60} h={40} color="#212121" title="B0505S" left={['VIN', 'GND']} right={['+VO', '0V']} />,
};

const RAIL_OPTIONS = [option('5', '5 V'), option('3.3', '3.3 V'), option('off', 'Off')];
export const mb102: ComponentDef = {
  type: 'mb102',
  name: 'MB102 breadboard power supply',
  category: 'Power',
  description: 'Plugs onto a breadboard: 6.5–12 V in (barrel or USB 5 V), two rails each jumpered to 5 V or 3.3 V (AMS1117 regulators, ~700 mA).',
  width: 80,
  height: 60,
  pins: [
    { id: 'VIN', x: 0, y: 20, label: 'DC input + (6.5–12 V)' },
    { id: 'GND', x: 0, y: 30, label: 'Ground' },
    { id: 'A+', x: 80, y: 10, label: 'Rail A +' },
    { id: 'A-', x: 80, y: 20, label: 'Rail A −' },
    { id: 'B+', x: 80, y: 40, label: 'Rail B +' },
    { id: 'B-', x: 80, y: 50, label: 'Rail B −' },
  ],
  internal: [['GND', 'A-', 'B-']],
  props: {
    railA: { type: 'select', label: 'Rail A', default: '5', options: RAIL_OPTIONS },
    railB: { type: 'select', label: 'Rail B', default: '3.3', options: RAIL_OPTIONS },
    on: { type: 'boolean', label: 'Power switch', default: true },
  },
  electrical(ctx, part) {
    const vin = ctx.node('VIN');
    const gnd = ctx.node('GND');
    if (!part.props.on) return;
    // The 5 V regulator feeds the 3.3 V one, as on the board.
    const five = ctx.internal();
    ctx.add(new Regulator(vin, gnd, five, 5, 1.1));
    for (const [rail, prop] of [['A+', 'railA'], ['B+', 'railB']] as const) {
      const sel = part.props[prop];
      if (sel === 'off') continue;
      if (sel === '5') ctx.add(new Resistor(five, ctx.node(rail), 0.02));
      else ctx.add(new Regulator(five, gnd, ctx.node(rail), 3.3, 1.1));
    }
    ctx.probe('vin', (v) => at(v, vin) - at(v, gnd));
  },
  Render: ({ part, state, running }) => (
    <g>
      <TerminalBoard w={80} h={60} color="#1b5e20" title="MB102" left={['', 'VIN', 'GND']} right={['A+', 'A−', '', 'B+', 'B−']} />
      <circle cx={30} cy={14} r={3} fill={running && part.props.on && (state.vin ?? 0) > 6 ? '#5dff6a' : '#1d4a26'} />
      <text x={42} y={30} fontSize={4.5} fill="#fff" fontFamily={FONT}>
        A {part.props.railA}
      </text>
      <text x={42} y={40} fontSize={4.5} fill="#fff" fontFamily={FONT}>
        B {part.props.railB}
      </text>
    </g>
  ),
};

export const pdTrigger: ComponentDef = {
  type: 'usb-pd-trigger',
  name: 'USB-C PD trigger board',
  category: 'Power',
  description: 'Asks a USB-C PD charger for a fixed voltage (5/9/12/15/20 V) and outputs it — the charger is included here as the source, up to 3 A.',
  width: 60,
  height: 40,
  pins: [
    { id: 'VOUT', x: 60, y: 10, label: 'Output +' },
    { id: 'GND', x: 60, y: 20, label: 'Output −' },
  ],
  props: { volts: { type: 'select', label: 'Requested voltage', default: '12', options: ['5', '9', '12', '15', '20'].map((v) => option(v, `${v} V`)) } },
  electrical(ctx, part) {
    ctx.add(new VoltageSource(ctx.node('VOUT'), ctx.node('GND'), Number(part.props.volts), 0.05));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={4} width={60} height={32} rx={3} fill="#212121" />
      <rect x={0} y={12} width={10} height={16} rx={3} fill="#9e9e9e" />
      <text x={34} y={22} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        PD {part.props.volts} V
      </text>
      <path d="M56 10 H60 M56 20 H60" stroke={LEG} strokeWidth={1.4} />
    </g>
  ),
};

export const POWER_2: ComponentDef[] = [...CONVERTERS, dualRail, b0505s, mb102, pdTrigger];
