// Analogue sensors that are only voltages and currents: ADXL335 accelerometer, ENC-03 rate gyro,
// industrial pressure transducers (0.5–4.5 V and 4–20 mA), a 4–20 mA receiver board, a bare
// K-type thermocouple, bridge load cells, a foil strain gauge and the MPX10DP pressure bridge.
import type { ComponentDef, PropSpec } from '../types';
import { Ratiometric } from '../../sim/devices';
import { type Element, Resistor, type Stamper, VoltageSource } from '../../sim/solver';
import { Board, FONT, headerPins, nodesOf } from './sensors';
import { clamp } from './sensors-i2c';
import { LEG } from '../common';

const option = (value: string, label = value) => ({ value, label });
const range = (label: string, def: number, min: number, max: number, step: number, unit: string): PropSpec => ({ type: 'range', label, default: def, min, max, step, unit });

/** Linear voltage-controlled output: V(out) − V(ref) = k·(V(a) − V(b)) + offset, through `rout`. */
class Vcvs implements Element {
  constructor(
    readonly out: number,
    readonly ref: number,
    readonly a: number,
    readonly b: number,
    readonly k: number,
    readonly offset: number,
    readonly rout = 50,
  ) {}
  stamp(s: Stamper) {
    const g = 1 / this.rout;
    const [vo, vr, va, vb] = [s.v(this.out), s.v(this.ref), s.v(this.a), s.v(this.b)];
    const i = g * (vo - vr - this.k * (va - vb) - this.offset);
    const row = [g, -g, -g * this.k, g * this.k];
    s.device([this.out, this.ref, this.a, this.b], [i, -i, 0, 0], [row, row.map((x) => -x), [0, 0, 0, 0], [0, 0, 0, 0]], [vo, vr, va, vb]);
  }
}

/** Two-wire loop transmitter: sinks `amps` from + to − once the loop gives it a few volts. */
class LoopSink implements Element {
  nonlinear = true;
  constructor(
    readonly p: number,
    readonly n: number,
    readonly amps: number,
  ) {}
  stamp(s: Stamper) {
    const v = s.v(this.p) - s.v(this.n);
    const th = Math.tanh(Math.max(0, v) / 2);
    const i = this.amps * th;
    const d = v > 0 ? (this.amps * (1 - th * th)) / 2 : 0;
    const row = [d + 1e-9, -d - 1e-9];
    s.device([this.p, this.n], [i + v * 1e-9, -i - v * 1e-9], [row, row.map((x) => -x)], [s.v(this.p), s.v(this.n)]);
  }
}

function simpleBoard(o: {
  type: string;
  name: string;
  description: string;
  pins: string[];
  props: Record<string, PropSpec>;
  color: string;
  summary: (p: Record<string, any>) => string;
  build: (n: Record<string, number>, p: Record<string, any>, add: (e: Element) => void) => void;
  internal?: [string, string][];
}): ComponentDef {
  const width = Math.max(60, o.pins.length * 10 + 20);
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(o.pins, 10, 50),
    props: o.props,
    internal: o.internal,
    electrical(ctx, part) {
      const n = nodesOf(ctx, o.pins);
      o.build(n, part.props, (e) => ctx.add(e));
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

// NIST ITS-90 type K reference functions (mV, °C).
const K_POS = [-0.17600413686e-1, 0.38921204975e-1, 0.18558770032e-4, -0.99457592874e-7, 0.31840945719e-9, -0.56072844889e-12, 0.56075059059e-15, -0.32020720003e-18, 0.97151147152e-22, -0.12104721275e-25];
const K_NEG = [0, 0.39450128025e-1, 0.23622373598e-4, -0.32858906784e-6, -0.49904828777e-8, -0.67509059173e-10, -0.57410327428e-12, -0.31088872894e-14, -0.10451609365e-16, -0.19889266878e-19, -0.16322697486e-22];
const poly = (c: number[], t: number) => c.reduce((sum, k, i) => sum + k * t ** i, 0);
/** Type K thermocouple EMF in volts at `t` °C (reference junction at 0 °C). */
export const typeK = (t: number) => 1e-3 * (t >= 0 ? poly(K_POS, t) + 0.118597600 * Math.exp(-0.1183432e-3 * (t - 126.9686) ** 2) : poly(K_NEG, t));

export const SENSORS_6: ComponentDef[] = [
  simpleBoard({
    type: 'adxl335',
    name: 'ADXL335 accelerometer (GY-61)',
    description: '3-axis ±3 g analogue accelerometer: each output sits at VCC/2 at 0 g and moves VCC/10 per g (330 mV/g at 3.3 V).',
    pins: ['VCC', 'X', 'Y', 'Z', 'GND'],
    props: { ax: range('Accel X', 0, -3, 3, 0.01, 'g'), ay: range('Accel Y', 0, -3, 3, 0.01, 'g'), az: range('Accel Z', 1, -3, 3, 0.01, 'g') },
    color: '#7b1fa2',
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
    build(n, p, add) {
      add(new Resistor(n.VCC, n.GND, 10_000));
      for (const [pin, g] of [['X', p.ax], ['Y', p.ay], ['Z', p.az]] as const) add(new Ratiometric(n[pin], n.GND, n.VCC, clamp(0.5 + g / 10, 0, 1), 32_000));
    },
  }),
  simpleBoard({
    type: 'enc-03',
    name: 'ENC-03 rate gyro (GY-35)',
    description: 'Single-axis analogue gyro: OUT = 1.35 V at rest, +0.67 mV per °/s (±300 °/s).',
    pins: ['VCC', 'GND', 'OUT'],
    props: { rate: range('Rotation rate', 0, -300, 300, 1, '°/s') },
    color: '#1d5aa8',
    summary: (p) => `${p.rate} °/s`,
    build(n, p, add) {
      add(new Resistor(n.VCC, n.GND, 10_000));
      add(new VoltageSource(n.OUT, n.GND, 1.35 + 0.00067 * p.rate, 1000));
    },
  }),
  simpleBoard({
    type: 'pressure-transducer',
    name: 'Pressure transducer (0.5–4.5 V)',
    description: 'Stainless-steel liquid/gas pressure sensor, 5 V: OUT = 0.5 V at 0 and 4.5 V at full scale (ratiometric). Wires: red VCC, black GND, yellow OUT.',
    pins: ['VCC', 'GND', 'OUT'],
    props: {
      pressure: range('Pressure', 0.4, 0, 3, 0.01, 'MPa'),
      span: { type: 'select', label: 'Full scale', default: '1.2', options: [option('1.2', '1.2 MPa'), option('3', '3 MPa')] },
    },
    color: '#78909c',
    summary: (p) => `${p.pressure} MPa`,
    build(n, p, add) {
      add(new Resistor(n.VCC, n.GND, 5000));
      add(new Ratiometric(n.OUT, n.GND, n.VCC, clamp(0.1 + (0.8 * p.pressure) / Number(p.span), 0.1, 0.9), 100));
    },
  }),
  simpleBoard({
    type: 'bp-801',
    name: 'BP-801 4–20 mA pressure transmitter',
    description: 'Two-wire 0–6 MPa transmitter: draws 4 mA at 0 and 20 mA at full scale from a 12–24 V loop (+ to −). Read it with a 250 Ω resistor or a 4–20 mA board.',
    pins: ['+', '-'],
    props: { pressure: range('Pressure', 1.5, 0, 6, 0.01, 'MPa') },
    color: '#455a64',
    summary: (p) => `${p.pressure} MPa`,
    build(n, p, add) {
      add(new LoopSink(n['+'], n['-'], 0.004 + (0.016 * clamp(p.pressure, 0, 6)) / 6));
    },
  }),
  simpleBoard({
    type: 'current-loop-receiver',
    name: '4–20 mA to 0–5 V converter',
    description: 'Current-loop receiver board: the loop flows I+ → I− through a 100 Ω shunt; VOUT = 0 V at 4 mA and 5 V at 20 mA (zero/span trimmed).',
    pins: ['VCC', 'GND', 'VOUT', 'I+', 'I-'],
    props: {},
    color: '#1565c0',
    summary: () => '4–20 mA → 5 V',
    build(n, _p, add) {
      add(new Resistor(n.VCC, n.GND, 2000));
      add(new Resistor(n['I+'], n['I-'], 100));
      // V(shunt) = I·100 → VOUT = (I − 4 mA)/16 mA · 5 V = 3.125·V(shunt) − 1.25.
      add(new Vcvs(n.VOUT, n.GND, n['I+'], n['I-'], 3.125, -1.25));
    },
  }),
  simpleBoard({
    type: 'thermocouple-k',
    name: 'K-type thermocouple probe (bare)',
    description: 'Bare chromel/alumel junction: about 41 µV per °C above the cold junction (25 °C). Needs an amplifier (AD8495, op-amp) or a MAX6675/MAX31855 board.',
    pins: ['+', '-'],
    props: { temperature: range('Hot junction', 200, -50, 1000, 1, '°C') },
    color: '#c9a74a',
    summary: (p) => `${p.temperature} °C`,
    build(n, p, add) {
      add(new VoltageSource(n['+'], n['-'], typeK(p.temperature) - typeK(25), 5));
    },
  }),
  simpleBoard({
    type: 'load-cell',
    name: 'Load cell (bar, full bridge)',
    description: 'Strain-gauge bar load cell, 1 mV/V at rated load. Wires: red E+, black E−, green A+, white A−; feed an HX711 or instrumentation amplifier.',
    pins: ['E+', 'E-', 'A+', 'A-'],
    props: {
      weight: range('Load', 500, 0, 40_000, 1, 'g'),
      capacity: { type: 'select', label: 'Rated load', default: '5', options: ['1', '3', '5', '10', '20', '40', '50'].map((k) => option(k, `${k} kg`)) },
    },
    color: '#b0bec5',
    summary: (p) => `${p.weight} g`,
    build(n, p, add) {
      // Opposite arms strain by ±ε; the differential output is VEXC·ε (ε = 1 mV/V at rated load).
      const e = (0.001 * clamp(p.weight, 0, 1.5 * Number(p.capacity) * 1000)) / (Number(p.capacity) * 1000);
      const r = 1000;
      add(new Resistor(n['E+'], n['A+'], r * (1 - e)));
      add(new Resistor(n['A+'], n['E-'], r * (1 + e)));
      add(new Resistor(n['E+'], n['A-'], r * (1 + e)));
      add(new Resistor(n['A-'], n['E-'], r * (1 - e)));
    },
  }),
  simpleBoard({
    type: 'bf350',
    name: 'BF350 strain gauge',
    description: '350 Ω foil gauge, gauge factor 2.0: R = 350 Ω × (1 + 2·strain). Use in a Wheatstone bridge.',
    pins: ['1', '2'],
    props: { strain: range('Strain', 0, -3000, 3000, 10, 'µε') },
    color: '#ffb74d',
    summary: (p) => `${p.strain} µε`,
    build(n, p, add) {
      add(new Resistor(n['1'], n['2'], 350 * (1 + 2 * p.strain * 1e-6)));
    },
  }),
  simpleBoard({
    type: 'mpx10dp',
    name: 'MPX10DP differential pressure sensor',
    description: '0–10 kPa uncompensated bridge: differential output (pin 2 − pin 4) ≈ 35 mV at 10 kPa with 3 V supply (ratiometric). Pins: 1 GND, 2 +OUT, 3 VS, 4 −OUT.',
    pins: ['GND', 'OUT+', 'VS', 'OUT-'],
    props: { pressure: range('Pressure difference', 5, 0, 10, 0.1, 'kPa') },
    color: '#37474f',
    summary: (p) => `${p.pressure} kPa`,
    build(n, p, add) {
      const d = (0.035 / 3) * (clamp(p.pressure, 0, 10) / 10);
      add(new Resistor(n.VS, n.GND, 5000));
      add(new Ratiometric(n['OUT+'], n.GND, n.VS, 0.5 + d / 2, 2500));
      add(new Ratiometric(n['OUT-'], n.GND, n.VS, 0.5 - d / 2, 2500));
    },
  }),
];
