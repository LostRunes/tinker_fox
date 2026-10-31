// Sensor wave 3: multi-channel modules (touch pads, line arrays, flame array, tilt), sensors that
// output pulse trains (flow meter, slot speed sensor, dust sensor), the KY-040 rotary encoder,
// the MT8870 DTMF decoder and a float switch.
import type { ComponentDef, PropSpec } from '../types';
import { PinDevice } from '../../sim/device';
import { Ratiometric } from '../../sim/devices';
import { Resistor } from '../../sim/solver';
import { LEG } from '../common';
import { Board, FONT, headerPins, interactive, nodesOf } from './sensors';

// ── Multi-channel digital modules ───────────────────────────────────────────
function multiChannel(o: {
  type: string;
  name: string;
  description: string;
  outputs: string[];
  /** Per-channel prop label. */
  channelLabel: string;
  activeLow?: boolean;
  color: string;
  /** Extra analogue output per channel (flame array): fraction of VCC when active / idle. */
  analog?: [active: number, idle: number];
}): ComponentDef {
  const pins = ['VCC', 'GND', ...o.outputs];
  const width = Math.max(60, pins.length * 10 + 20);
  const props: Record<string, PropSpec> = {};
  o.outputs.forEach((out, i) => (props[`ch${i}`] = { type: 'boolean', label: `${o.channelLabel} ${out}`, default: false }));
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(pins, 10, 50),
    props,
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 3000));
      o.outputs.forEach((out, i) => {
        const on = !!part.props[`ch${i}`];
        const level = o.analog ? (on ? o.analog[0] : o.analog[1]) : on !== !!o.activeLow ? 1 : 0;
        ctx.add(new Ratiometric(n[out], n.GND, n.VCC, level, 100));
      });
    },
    Render: ({ part, running, setProp }) => (
      <g>
        <Board w={width} h={40} color={o.color} label={o.name.split(' (')[0]} pins={pins} y={50} />
        {o.outputs.map((out, i) => {
          const x = 30 + i * 10;
          const on = !!part.props[`ch${i}`];
          return (
            <g
              key={out}
              {...interactive(running)}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                setProp(`ch${i}`, !on);
              }}
            >
              <rect x={x - 4} y={14} width={8} height={12} rx={2} fill={on ? '#ffd54f' : '#ffffff33'} stroke="#0003" />
            </g>
          );
        })}
      </g>
    ),
  };
}

const range = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

const MULTI = [
  multiChannel({ type: 'ttp224', name: 'TTP224 4-channel touch module', description: 'Four capacitive touch pads; each output goes HIGH while its pad is touched (click a pad while simulating).', outputs: range(4, 'OUT'), channelLabel: 'Touch', color: '#c62828' }),
  multiChannel({ type: 'ttp226', name: 'TTP226 8-channel touch module', description: 'Eight capacitive touch pads; each output goes HIGH while touched.', outputs: range(8, 'OUT'), channelLabel: 'Touch', color: '#c62828' }),
  multiChannel({ type: 'line-array-3', name: 'IR line sensor array (3-channel)', description: 'Three TCRT5000 sensors for line following: each output goes LOW over a white (reflective) surface, HIGH over the black line.', outputs: ['L', 'C', 'R'], channelLabel: 'Over the line', color: '#1d5aa8' }),
  multiChannel({ type: 'line-array-5', name: 'IR line sensor array (5-channel)', description: 'Five reflective sensors: each output is HIGH over the black line, LOW over white.', outputs: range(5, 'S'), channelLabel: 'Over the line', color: '#1d5aa8' }),
  multiChannel({ type: 'line-array-8', name: 'IR line sensor array (8-channel, RLS-08)', description: 'Eight reflective sensors: each output is HIGH over the black line.', outputs: range(8, 'D'), channelLabel: 'Over the line', color: '#212121' }),
  multiChannel({ type: 'maker-line', name: 'Cytron Maker Line (5 digital outputs)', description: 'Five-sensor line array with auto-calibration: D1–D5 go HIGH over the line.', outputs: range(5, 'D'), channelLabel: 'Over the line', color: '#e65100' }),
  multiChannel({ type: 'flame-5ch', name: '5-channel flame sensor', description: 'Five IR flame detectors fanned over 120°: each output goes LOW when it sees a flame.', outputs: range(5, 'D'), channelLabel: 'Flame seen by', activeLow: true, color: '#1d5aa8' }),
];

// ── RPI-1031 4-direction tilt sensor ────────────────────────────────────────
const TILT_CODES: Record<string, [number, number]> = { level: [1, 1], left: [0, 1], right: [1, 0], forward: [0, 0] };
const rpi1031: ComponentDef = {
  type: 'rpi-1031',
  name: 'RPI-1031 4-direction tilt sensor',
  description: 'A rolling ball reports the tilt direction on two outputs: S1/S2 = 1/1 level, 0/1 left, 1/0 right, 0/0 forward.',
  category: 'Sensors',
  width: 60,
  height: 50,
  pins: headerPins(['VCC', 'GND', 'S1', 'S2'], 10, 50),
  props: {
    direction: {
      type: 'select',
      label: 'Tilt',
      default: 'level',
      options: Object.keys(TILT_CODES).map((v) => ({ value: v, label: v })),
    },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', 'GND', 'S1', 'S2']);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    const [a, b] = TILT_CODES[part.props.direction as string] ?? [1, 1];
    ctx.add(new Ratiometric(n.S1, n.GND, n.VCC, a, 100));
    ctx.add(new Ratiometric(n.S2, n.GND, n.VCC, b, 100));
  },
  Render: ({ part }) => (
    <g>
      <Board w={60} h={40} color="#1d5aa8" label="RPI-1031" pins={['VCC', 'GND', 'S1', 'S2']} y={50} />
      <text x={30} y={26} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {part.props.direction}
      </text>
    </g>
  ),
};

// ── Pulse-train outputs ─────────────────────────────────────────────────────
/** Drives OUT with a square wave (`high` = fraction of each period spent HIGH). */
class PulseOut extends PinDevice {
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly hz: number,
    readonly high: number,
    readonly pin = 'OUT',
  ) {
    super(nodes, vcc, gnd, { outputs: [pin], vmin: 2.5 });
  }
  protected onPower(on: boolean) {
    if (!on) return;
    if (this.hz <= 0 || this.high <= 0 || this.high >= 1) {
      this.drive(this.pin, this.high >= 1);
      return;
    }
    const period = 1 / this.hz;
    const cycle = () => {
      this.drive(this.pin, true);
      this.flush();
      this.after(period * this.high, () => {
        this.drive(this.pin, false);
        this.flush();
      });
      this.after(period, cycle);
    };
    cycle();
  }
}

function pulseSensor(o: {
  type: string;
  name: string;
  description: string;
  quantity: { label: string; unit: string; min: number; max: number; default: number; step?: number };
  /** Frequency (Hz) and HIGH fraction for quantity x. */
  wave: (x: number) => [hz: number, high: number];
  pins?: string[];
  color: string;
}): ComponentDef {
  const pins = o.pins ?? ['VCC', 'GND', 'OUT'];
  const width = Math.max(60, pins.length * 10 + 20);
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(pins, 10, 50),
    props: { value: { type: 'range', label: o.quantity.label, default: o.quantity.default, min: o.quantity.min, max: o.quantity.max, step: o.quantity.step ?? 1, unit: o.quantity.unit } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 5000));
      const [hz, high] = o.wave(part.props.value as number);
      ctx.add(new PulseOut(n, n.VCC, n.GND, hz, high, pins[2]));
    },
    Render: ({ part }) => (
      <g>
        <Board w={width} h={40} color={o.color} label={o.name.split(' (')[0]} pins={pins} y={50} />
        <text x={8} y={24} fontSize={5.5} fill="#fff" fontFamily={FONT} fontWeight={800}>
          {part.props.value}
          {o.quantity.unit}
        </text>
      </g>
    ),
  };
}

const PULSE = [
  pulseSensor({
    type: 'yf-s201',
    name: 'YF-S201 water flow sensor',
    description: 'Hall-effect flow meter: OUT pulses at 7.5 Hz per L/min (count rising edges with an interrupt).',
    quantity: { label: 'Flow rate', unit: 'L/min', min: 0, max: 30, default: 5, step: 0.1 },
    wave: (q) => [7.5 * q, 0.5],
    color: '#212121',
  }),
  pulseSensor({
    type: 'speed-sensor-fc03',
    name: 'Slot optical speed sensor (FC-03) with 20-slot disc',
    description: 'Groove coupler reading an encoder disc: OUT pulses 20 times per revolution.',
    quantity: { label: 'Wheel speed', unit: 'rpm', min: 0, max: 600, default: 120 },
    wave: (rpm) => [(rpm / 60) * 20, 0.5],
    pins: ['VCC', 'GND', 'D0'],
    color: '#1d5aa8',
  }),
  pulseSensor({
    type: 'dsm501a',
    name: 'DSM501A dust sensor (PM2.5)',
    description: 'Optical dust sensor: the share of time Vout1 is LOW (low-pulse occupancy) rises with dust; measure it over 30 s with pulseIn(pin, LOW).',
    quantity: { label: 'Low-pulse occupancy', unit: '%', min: 0, max: 20, default: 3, step: 0.1 },
    // 10 Hz pulses, LOW for the occupancy share of each period.
    wave: (pct) => [10, 1 - pct / 100],
    pins: ['VCC', 'GND', 'VOUT1'],
    color: '#333',
  }),
];

// ── KY-040 rotary encoder ───────────────────────────────────────────────────
export class Encoder extends PinDevice {
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly st: { position: number },
    readonly target: number,
    readonly pressed: boolean,
  ) {
    super(nodes, vcc, gnd, { outputs: ['CLK', 'DT', 'SW'], openDrain: ['SW'], pullUps: { CLK: 10_000, DT: 10_000 }, vmin: 2.5 });
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.drive('CLK', true);
    this.drive('DT', true);
    this.drive('SW', this.pressed ? false : 'z');
    this.step();
  }
  /** One detent: CLK and DT each pulse low, in an order that gives the direction. */
  private step() {
    if (this.st.position === this.target) return;
    const cw = this.target > this.st.position;
    const [first, second] = cw ? ['CLK', 'DT'] : ['DT', 'CLK'];
    const ms = 1e-3;
    this.after(ms, () => (this.drive(first, false), this.flush()));
    this.after(2 * ms, () => (this.drive(second, false), this.flush()));
    this.after(3 * ms, () => (this.drive(first, true), this.flush()));
    this.after(4 * ms, () => {
      this.drive(second, true);
      this.flush();
      this.st.position += cw ? 1 : -1;
      this.step();
    });
  }
}

const ky040: ComponentDef = {
  type: 'ky-040',
  name: 'KY-040 rotary encoder',
  category: 'Input',
  description:
    'Incremental encoder with push switch: turning one detent pulses CLK and DT low in quadrature (CLK first = clockwise). SW goes LOW while pressed. Change the position in the inspector, or click the left/right halves of the knob while simulating.',
  width: 70,
  height: 70,
  pins: headerPins(['GND', '+', 'SW', 'DT', 'CLK'], 10, 70),
  props: {
    position: { type: 'range', label: 'Position (detents)', default: 0, min: -100, max: 100, step: 1 },
    pressed: { type: 'boolean', label: 'Button pressed', default: false },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['GND', '+', 'SW', 'DT', 'CLK']);
    ctx.add(new Resistor(n['+'], n.GND, 50_000));
    // Where the shaft is now, kept across rebuilds so changes turn it step by step.
    const st = ctx.state('enc', () => ({ position: part.props.position as number }));
    ctx.add(new Encoder(n, n['+'], n.GND, st, part.props.position as number, !!part.props.pressed));
  },
  Render: ({ part, running, setProp }) => {
    const pos = part.props.position as number;
    const turn = (d: number) => (e: React.PointerEvent) => {
      if (!running) return;
      e.stopPropagation();
      setProp('position', Math.max(-100, Math.min(100, pos + d)));
    };
    return (
      <g>
        <Board w={70} h={60} color="#1d5aa8" label="KY-040" pins={['GND', '+', 'SW', 'DT', 'CLK']} y={70} />
        <circle cx={35} cy={30} r={17} fill="#c0c4c8" stroke="#888" />
        <g transform={`rotate(${pos * 18} 35 30)`}>
          <circle cx={35} cy={30} r={11} fill="#3a3a3a" />
          <rect x={33.5} y={20} width={3} height={8} fill="#ddd" />
        </g>
        <rect x={18} y={13} width={17} height={34} fill="transparent" {...interactive(running)} onPointerDown={turn(-1)} />
        <rect x={35} y={13} width={17} height={34} fill="transparent" {...interactive(running)} onPointerDown={turn(1)} />
        <text x={35} y={58} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {pos}
          {part.props.pressed ? ' · pressed' : ''}
        </text>
      </g>
    );
  },
};

// ── MT8870 DTMF decoder ─────────────────────────────────────────────────────
const DTMF_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '*', '#', 'A', 'B', 'C', 'D'];
/** MT8870 output code for a key (0 is 10, * is 11, # is 12, A–D are 13–15, D is 0). */
const dtmfCode = (k: string) => ({ '0': 10, '*': 11, '#': 12, A: 13, B: 14, C: 15, D: 0 })[k] ?? Number(k);

class Dtmf extends PinDevice {
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly st: { key: string },
    readonly key: string,
  ) {
    super(nodes, vcc, gnd, { outputs: ['Q1', 'Q2', 'Q3', 'Q4', 'STQ'], vmin: 3 });
  }
  protected onPower(on: boolean) {
    if (!on) return;
    const code = dtmfCode(this.st.key);
    ['Q1', 'Q2', 'Q3', 'Q4'].forEach((q, i) => this.drive(q, !!((code >> i) & 1)));
    this.drive('STQ', false);
    if (this.key === this.st.key) return;
    // A new tone: latch its code, then pulse StD (STQ) high for 40 ms.
    this.after(5e-3, () => {
      this.st.key = this.key;
      const c = dtmfCode(this.key);
      ['Q1', 'Q2', 'Q3', 'Q4'].forEach((q, i) => this.drive(q, !!((c >> i) & 1)));
      this.drive('STQ', true);
      this.flush();
    });
    this.after(45e-3, () => (this.drive('STQ', false), this.flush()));
  }
}

const mt8870: ComponentDef = {
  type: 'mt8870',
  name: 'MT8870 DTMF decoder module',
  category: 'Communication',
  description: 'Decodes telephone keypad tones: the key code appears on Q1–Q4 and STQ (StD) pulses HIGH for each new tone. Pick the key in the inspector to "press" it.',
  width: 80,
  height: 50,
  pins: headerPins(['VCC', 'GND', 'Q1', 'Q2', 'Q3', 'Q4', 'STQ'], 10, 50),
  props: { key: { type: 'select', label: 'Tone (key)', default: '1', options: DTMF_KEYS.map((k) => ({ value: k, label: k })) } },
  electrical(ctx, part) {
    const pins = ['VCC', 'GND', 'Q1', 'Q2', 'Q3', 'Q4', 'STQ'];
    const n = nodesOf(ctx, pins);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    const st = ctx.state('dtmf', () => ({ key: part.props.key as string }));
    ctx.add(new Dtmf(n, n.VCC, n.GND, st, part.props.key as string));
  },
  Render: ({ part }) => (
    <g>
      <Board w={80} h={40} color="#1d5aa8" label="MT8870 DTMF" pins={['VCC', 'GND', 'Q1', 'Q2', 'Q3', 'Q4', 'STQ']} y={50} />
      <text x={40} y={26} fontSize={8} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {part.props.key}
      </text>
    </g>
  ),
};

// ── Float switch ────────────────────────────────────────────────────────────
const floatSwitch: ComponentDef = {
  type: 'float-switch',
  name: 'Float switch (tank level)',
  category: 'Sensors',
  description: 'Two-wire level switch: closes when the water lifts the float. Wire it like a push button (input with pull-up).',
  width: 40,
  height: 60,
  pins: [
    { id: '1', x: 10, y: 60, label: 'Wire 1' },
    { id: '2', x: 30, y: 60, label: 'Wire 2' },
  ],
  props: { raised: { type: 'boolean', label: 'Float raised (water high)', default: false } },
  electrical(ctx, part) {
    if (part.props.raised) ctx.add(new Resistor(ctx.node('1'), ctx.node('2'), 0.1));
  },
  Render: ({ part, running, setProp }) => (
    <g>
      <path d="M10 60 V40 M30 60 V40" stroke={LEG} strokeWidth={1.4} />
      <rect x={14} y={4} width={12} height={36} rx={2} fill="#eceff1" stroke="#90a4ae" />
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('raised', !part.props.raised);
        }}
      >
        <rect x={8} y={part.props.raised ? 6 : 24} width={24} height={12} rx={4} fill="#ffb300" stroke="#a66f00" />
      </g>
    </g>
  ),
};

export const SENSORS_5: ComponentDef[] = [...MULTI, rpi1031, ...PULSE, ky040, mt8870, floatSwitch];
