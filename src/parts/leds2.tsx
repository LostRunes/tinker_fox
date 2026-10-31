// Lighting beyond the plain LED: traffic-light and 8-LED boards, a KY-008 laser, a filament torch
// bulb that warms up, 1 W / 3 W power LEDs, a 12 V single-colour strip and a self-flashing RGB LED.
import type { ComponentDef } from './types';
import { Diode, type Element, Resistor, type StepInfo, type Stamper, at } from '../sim/solver';
import { formatSI } from '../lib/units';
import { Glow, LEG, Warning } from './common';
import { Board, nodesOf } from './modules/sensors';

const option = (value: string, label = value) => ({ value, label });
const level = (amps: number, full = 0.02) => Math.min(1, Math.sqrt(Math.max(0, amps) / full));

// ── Traffic-light module ────────────────────────────────────────────────────
const TL = [
  ['R', '#ff3b2f', '#4a1512', 1.9],
  ['Y', '#ffd23f', '#3d3410', 2.0],
  ['G', '#3dff6a', '#123a1c', 2.1],
] as const;
export const trafficLight: ComponentDef = {
  type: 'traffic-light',
  name: 'Traffic-light LED module',
  category: 'Displays',
  description: 'Red, yellow and green LEDs with built-in 220 Ω resistors and a common GND: drive R, Y, G straight from GPIO pins (HIGH = on).',
  width: 50,
  height: 90,
  pins: ['R', 'Y', 'G', 'GND'].map((id, i) => ({ id, x: 10 + i * 10, y: 90, label: id })),
  electrical(ctx) {
    const n = nodesOf(ctx, ['R', 'Y', 'G', 'GND']);
    for (const [pin, , , vf] of TL) {
      const mid = ctx.internal();
      ctx.add(new Resistor(n[pin], mid, 220));
      const d = new Diode(mid, n.GND, { vf });
      ctx.add(d);
      ctx.probe(pin, (v) => d.current(v));
    }
  },
  Render: ({ state }) => (
    <g>
      <rect x={9} y={2} width={32} height={78} rx={5} fill="#1b1b1b" />
      {TL.map(([pin, on, off], i) => {
        const l = level(state[pin] ?? 0, 0.012);
        return (
          <g key={pin}>
            {l > 0.02 && <Glow cx={25} cy={16 + i * 24} r={18} color={on} intensity={l} />}
            <circle cx={25} cy={16 + i * 24} r={9} fill={l > 0.02 ? on : off} opacity={l > 0.02 ? 0.4 + 0.6 * l : 1} />
          </g>
        );
      })}
      {[10, 20, 30, 40].map((x) => (
        <path key={x} d={`M${x} 80 V90`} stroke={LEG} strokeWidth={1.4} />
      ))}
    </g>
  ),
};

// ── 8-LED board ─────────────────────────────────────────────────────────────
const D8 = Array.from({ length: 8 }, (_, i) => `D${i + 1}`);
export const ledBoard8: ComponentDef = {
  type: 'led-board-8',
  name: '8-LED display board',
  category: 'Displays',
  description: 'Row of eight 3 mm LEDs with 1 kΩ resistors and a common VCC: a pin driven LOW lights its LED (the 51/AVR trainer convention).',
  width: 100,
  height: 50,
  pins: ['VCC', ...D8].map((id, i) => ({ id, x: 10 + i * 10, y: 50, label: id })),
  props: { color: { type: 'select', label: 'Colour', default: 'red', options: ['red', 'green', 'yellow', 'blue', 'white'].map((c) => option(c)) } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', ...D8]);
    const vf = ({ red: 1.9, green: 2.1, yellow: 2.0, blue: 3.0, white: 3.0 } as Record<string, number>)[part.props.color] ?? 1.9;
    D8.forEach((pin) => {
      const mid = ctx.internal();
      const d = new Diode(n.VCC, mid, { vf });
      ctx.add(d);
      ctx.add(new Resistor(mid, n[pin], 1000));
      ctx.probe(pin, (v) => d.current(v));
    });
  },
  Render: ({ part, state }) => {
    const on = ({ red: '#ff3b2f', green: '#3dff6a', yellow: '#ffe14a', blue: '#4aa8ff', white: '#ffffff' } as Record<string, string>)[part.props.color] ?? '#ff3b2f';
    return (
      <g>
        <Board w={100} h={40} color="#1d6b2f" label="8 LED" pins={['VCC', ...D8]} y={50} />
        {D8.map((pin, i) => {
          const l = level(state[pin] ?? 0, 0.003);
          return (
            <g key={pin}>
              {l > 0.05 && <Glow cx={20 + i * 10} cy={20} r={7} color={on} intensity={l} />}
              <circle cx={20 + i * 10} cy={20} r={3.2} fill={l > 0.05 ? on : '#444'} opacity={l > 0.05 ? 0.4 + 0.6 * l : 1} />
            </g>
          );
        })}
      </g>
    );
  },
};

// ── KY-008 laser module ─────────────────────────────────────────────────────
export const laserModule: ComponentDef = {
  type: 'laser-ky008',
  name: 'Laser diode module (KY-008, 650 nm)',
  category: 'Displays',
  description: '5 mW red laser: S (signal, 5 V on) through an on-board resistor, − to GND. The middle pin is not connected. Never look into the beam.',
  width: 70,
  height: 50,
  pins: ['S', 'NC', '-'].map((id, i) => ({ id, x: 10 + i * 10, y: 50, label: id === 'NC' ? 'Not connected' : id })),
  props: { pattern: { type: 'select', label: 'Lens', default: 'dot', options: [option('dot', 'Dot'), option('cross', 'Cross'), option('line', 'Line')] } },
  electrical(ctx) {
    const n = nodesOf(ctx, ['S', '-']);
    const mid = ctx.internal();
    ctx.add(new Resistor(n.S, mid, 82));
    const d = new Diode(mid, n['-'], { vf: 2.2, iRef: 0.02 });
    ctx.add(d);
    ctx.probe('current', (v) => d.current(v));
  },
  Render: ({ part, state }) => {
    const on = (state.current ?? 0) > 0.008;
    const tip = 68;
    return (
      <g>
        <Board w={40} h={40} color="#222" label="KY-008" pins={['S', 'NC', '-']} y={50} />
        <rect x={38} y={14} width={14} height={12} rx={2} fill="#c9a74a" />
        {on && (
          <g>
            <path d={`M52 20 H${tip}`} stroke="#ff2020" strokeWidth={1.2} opacity={0.7} />
            <Glow cx={tip} cy={20} r={6} color="#ff2020" intensity={1} />
            {part.props.pattern === 'cross' && <path d={`M${tip - 4} 20 h8 M${tip} 16 v8`} stroke="#ff4040" strokeWidth={1} />}
            {part.props.pattern === 'line' && <path d={`M${tip} 12 v16`} stroke="#ff4040" strokeWidth={1} />}
          </g>
        )}
      </g>
    );
  },
};

// ── Filament torch bulb ─────────────────────────────────────────────────────
/** Tungsten filament: resistance climbs ~10× from cold as it heats (thermal time constant τ). */
class Filament implements Element {
  dynamic = true;
  maxDt = 0.005;
  /** 0 = cold, 1 = rated temperature. */
  theta: number;
  constructor(
    readonly a: number,
    readonly b: number,
    readonly rHot: number,
    readonly watts: number,
    readonly memory: { theta: number },
  ) {
    this.theta = memory.theta;
  }
  ohms() {
    return this.rHot * (0.1 + 0.9 * this.theta);
  }
  stamp(s: Stamper) {
    s.conductance(this.a, this.b, 1 / this.ohms());
  }
  accept(v: Float64Array, info: StepInfo) {
    const vd = at(v, this.a) - at(v, this.b);
    const p = (vd * vd) / this.ohms();
    // Steady state: θ = (P / P_rated)^0.6 makes the fixed point land on θ = 1 at rated power.
    const target = Math.min(1.6, Math.pow(Math.max(0, p) / this.watts, 0.6));
    this.theta += (target - this.theta) * (1 - Math.exp(-info.dt / 0.06));
    this.memory.theta = this.theta;
  }
  current(v: Float64Array) {
    return (at(v, this.a) - at(v, this.b)) / this.ohms();
  }
}

export const torchBulb: ComponentDef = {
  type: 'torch-bulb',
  name: 'Miniature filament bulb',
  category: 'Displays',
  description: 'Incandescent torch bulb (2.5 V 0.3 A or 3.8 V 0.3 A). The cold filament has about 1/10 of its hot resistance, so it draws a surge and glows up over ~0.1 s.',
  width: 40,
  height: 60,
  pins: [
    { id: '1', x: 10, y: 60 },
    { id: '2', x: 30, y: 60 },
  ],
  props: { rating: { type: 'select', label: 'Rating', default: '3.8', options: [option('2.5', '2.5 V 0.3 A'), option('3.8', '3.8 V 0.3 A')] } },
  electrical(ctx, part) {
    const volts = Number(part.props.rating);
    const st = ctx.state('filament', () => ({ theta: 0 }));
    const f = new Filament(ctx.node('1'), ctx.node('2'), volts / 0.3, volts * 0.3, st);
    ctx.add(f);
    ctx.probe('glow', () => f.theta);
    ctx.probe('current', (v) => f.current(v));
  },
  Render: ({ state }) => {
    const g = Math.max(0, Math.min(1.3, state.glow ?? 0));
    const light = Math.pow(Math.min(1, g), 3);
    return (
      <g>
        <path d="M10 60 V46 M30 60 V46" stroke={LEG} strokeWidth={1.4} />
        <rect x={10} y={38} width={20} height={10} fill="#b0b5ba" stroke="#777" />
        {light > 0.02 && <Glow cx={20} cy={20} r={30} color="#ffd27a" intensity={light} />}
        <circle cx={20} cy={20} r={15} fill={light > 0.02 ? '#fff3c4' : '#eef2f5'} opacity={0.75} stroke="#999" />
        <path d="M15 34 L16 22 Q20 16 24 22 L25 34" stroke={g > 0.15 ? `rgb(255, ${Math.round(120 + 120 * Math.min(1, g))}, 60)` : '#666'} strokeWidth={1} fill="none" />
      </g>
    );
  },
};

// ── 1 W / 3 W power LED ─────────────────────────────────────────────────────
const POWER_COLORS: Record<string, { fill: string; vf: number }> = {
  white: { fill: '#ffffff', vf: 3.2 },
  warm: { fill: '#ffe2a8', vf: 3.2 },
  red: { fill: '#ff3b2f', vf: 2.3 },
  green: { fill: '#3dff6a', vf: 3.3 },
  blue: { fill: '#4aa8ff', vf: 3.3 },
};
export const powerLed: ComponentDef = {
  type: 'power-led',
  name: 'High-power LED (1 W / 3 W star)',
  category: 'Displays',
  description: 'Power LED on an aluminium star: 1 W runs at 350 mA, 3 W at 700 mA. Needs a constant-current driver or a power resistor and a heatsink.',
  width: 50,
  height: 50,
  pins: [
    { id: 'A', x: 10, y: 50, label: 'Anode (+)' },
    { id: 'C', x: 40, y: 50, label: 'Cathode (−)' },
  ],
  props: {
    watts: { type: 'select', label: 'Power', default: '1', options: [option('1', '1 W (350 mA)'), option('3', '3 W (700 mA)')] },
    color: { type: 'select', label: 'Colour', default: 'white', options: Object.keys(POWER_COLORS).map((c) => option(c, c === 'warm' ? 'Warm white' : c[0].toUpperCase() + c.slice(1))) },
  },
  electrical(ctx, part) {
    const rated = part.props.watts === '3' ? 0.7 : 0.35;
    const d = new Diode(ctx.node('A'), ctx.node('C'), { vf: POWER_COLORS[part.props.color]?.vf ?? 3.2, iRef: rated, n: 2.5 });
    ctx.add(d);
    ctx.probe('current', (v) => d.current(v));
  },
  Render: ({ part, state }) => {
    const rated = part.props.watts === '3' ? 0.7 : 0.35;
    const c = POWER_COLORS[part.props.color] ?? POWER_COLORS.white;
    const l = level(state.current ?? 0, rated);
    const peak = state.currentMax ?? 0;
    return (
      <g>
        <path d="M10 50 V40 M40 50 V40" stroke={LEG} strokeWidth={1.4} />
        <path d="M25 2 L46 14 V36 L25 48 L4 36 V14 Z" fill="#c0c5ca" stroke="#888" />
        {l > 0.02 && <Glow cx={25} cy={25} r={40} color={c.fill} intensity={l} />}
        <circle cx={25} cy={25} r={9} fill={l > 0.02 ? c.fill : '#f2e7b8'} opacity={0.9} stroke="#aaa" />
        {peak > rated * 1.3 && <Warning x={46} y={2} text={`Overcurrent: ${formatSI(peak, 'A')} (rated ${formatSI(rated, 'A')}).`} />}
      </g>
    );
  },
};

// ── 12 V LED strip ──────────────────────────────────────────────────────────
const STRIP_COLORS: Record<string, string> = { white: '#ffffff', warm: '#ffe2a8', red: '#ff3b2f', green: '#3dff6a', blue: '#4aa8ff', yellow: '#ffe14a' };
export const ledStrip12v: ComponentDef = {
  type: 'led-strip-12v',
  name: 'LED strip 12 V (single colour)',
  category: 'Displays',
  description: '2835/5050 strip cut in 3-LED segments (each 3 LEDs + 150 Ω, about 20 mA at 12 V). Dim it with PWM through a logic-level MOSFET on the − side.',
  width: 200,
  height: 30,
  pins: [
    { id: '+', x: 0, y: 10, label: '+12 V' },
    { id: '-', x: 0, y: 20, label: '−' },
  ],
  props: {
    segments: { type: 'range', label: 'Segments (3 LEDs each)', default: 10, min: 1, max: 100, step: 1, unit: '' },
    color: { type: 'select', label: 'Colour', default: 'white', options: Object.keys(STRIP_COLORS).map((c) => option(c, c === 'warm' ? 'Warm white' : c[0].toUpperCase() + c.slice(1))) },
  },
  electrical(ctx, part) {
    const segs = Math.max(1, Math.round(part.props.segments));
    const mid = ctx.internal();
    // All segments in parallel: three LEDs (≈ 8.7 V at 20 mA) + 150 Ω each.
    const d = new Diode(ctx.node('+'), mid, { vf: 8.7, iRef: 0.02 * segs, n: 3 * 1.9 });
    ctx.add(d);
    ctx.add(new Resistor(mid, ctx.node('-'), 150 / segs));
    ctx.probe('current', (v) => d.current(v));
  },
  Render: ({ part, state }) => {
    const segs = Math.max(1, Math.round(part.props.segments));
    const l = level((state.current ?? 0) / segs, 0.02);
    const c = STRIP_COLORS[part.props.color] ?? '#ffffff';
    return (
      <g>
        <rect x={0} y={5} width={200} height={20} rx={2} fill="#f2f2f2" stroke="#bbb" />
        {l > 0.02 && <rect x={0} y={0} width={200} height={30} rx={8} fill={c} opacity={0.25 * l} />}
        {Array.from({ length: 18 }, (_, i) => (
          <rect key={i} x={10 + i * 10.5} y={10} width={6} height={10} rx={1} fill={l > 0.02 ? c : '#f6eccf'} stroke="#ccc" opacity={l > 0.02 ? 0.5 + 0.5 * l : 1} />
        ))}
      </g>
    );
  },
};

// ── Self-flashing RGB LED ───────────────────────────────────────────────────
export const flashingRgbLed: ComponentDef = {
  type: 'flashing-rgb-led',
  name: 'Auto-flashing RGB LED (2-pin)',
  category: 'Displays',
  description: 'RGB LED with a built-in controller that cycles colours by itself. Just power it (≈ 3 V, 20 mA) through a resistor; long leg is +.',
  width: 30,
  height: 50,
  pins: [
    { id: 'C', x: 10, y: 50, label: 'Cathode (−)' },
    { id: 'A', x: 20, y: 50, label: 'Anode (+)' },
  ],
  props: { speed: { type: 'select', label: 'Pattern', default: 'slow', options: [option('slow', 'Slow fade'), option('fast', 'Fast flash')] } },
  electrical(ctx) {
    const d = new Diode(ctx.node('A'), ctx.node('C'), { vf: 3.0 });
    ctx.add(d);
    ctx.probe('current', (v) => d.current(v));
  },
  Render: ({ part, state }) => {
    const l = level(state.current ?? 0);
    const dur = part.props.speed === 'fast' ? '1.4s' : '6s';
    return (
      <g>
        <path d="M10 34 V50 M20 34 V40 L22 43 V50" stroke={LEG} strokeWidth={1.6} fill="none" />
        <path d="M5 32 V16 A10 10 0 0 1 25 16 V32 Z" fill="#e6e9ec" opacity={0.9} stroke="#0003">
          {l > 0.02 && <animate attributeName="fill" values="#ff3030;#ffd030;#30ff50;#30d0ff;#4050ff;#ff40ff;#ff3030" dur={dur} repeatCount="indefinite" calcMode={part.props.speed === 'fast' ? 'discrete' : 'linear'} />}
        </path>
        <path d="M3 30 h24 v4 h-24 z" fill="#d8dde2" />
      </g>
    );
  },
};

export const LEDS_2: ComponentDef[] = [trafficLight, ledBoard8, laserModule, torchBulb, powerLed, ledStrip12v, flashingRgbLed];
