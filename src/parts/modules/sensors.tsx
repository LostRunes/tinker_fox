import { useRef } from 'react';
import type { ComponentDef, ElecContext, PartRenderProps, PinDef, PropSpec } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { Ratiometric } from '../../sim/devices';
import { Resistor, VoltageSource, at } from '../../sim/solver';
import { Glow, LEG } from '../common';

const option = (value: string, label = value) => ({ value, label });
export const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
export const headerPins = (ids: string[], x: number, y: number, labels: Record<string, string> = {}): PinDef[] =>
  ids.map((id, i) => ({ id, x: x + i * 10, y, label: labels[id] ?? id }));
export const interactive = (running: boolean) => (running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {});
export const FONT = "'Nunito', sans-serif";

/** Font size that fits `text` (Nunito 800, ~0.7 em per character, capitals included) into `width`, at most `max`. */
export const fitFont = (text: string, width: number, max: number) => Math.min(max, width / (Math.max(1, text.length) * 0.7));

/** SVG text props that fit `text` into `width`: shrinks the font down to `min`, then compresses the letters. */
export function fitText(text: string, width: number, max: number, min = 3.2) {
  const size = fitFont(text, width, max);
  return size >= min ? { fontSize: size } : { fontSize: min, textLength: width, lengthAdjust: 'spacingAndGlyphs' as const };
}

export function Board({ w, h, color = '#1d5aa8', label, pins, y }: { w: number; h: number; color?: string; label: string; pins: string[]; y: number }) {
  return (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={3} fill={color} stroke="#0003" />
      {pins.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} ${Math.min(y - 4, h)} V${y}`} stroke={LEG} strokeWidth={1.4} />
          {/* On the board above its header, sized to the 0.1" pitch so neighbours don't run together. */}
          <text x={10 + i * 10} y={Math.min(y - 7, h - 3)} fontSize={fitFont(p, 9, 3.8)} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            {p}
          </text>
        </g>
      ))}
      <text x={w / 2} y={9} {...fitText(label, w - 6, 5)} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {label}
      </text>
    </g>
  );
}

// ── HC-SR04 ultrasonic ──────────────────────────────────────────────────────
export class Ultrasonic extends PinDevice {
  private rise = 0;
  private busy = false;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly cm: number, vmin = 4) {
    super(nodes, vcc, gnd, { inputs: ['TRIG'], outputs: ['ECHO'], vmin });
  }
  protected onPower(on: boolean) {
    if (on) this.drive('ECHO', false);
  }
  protected onEdge(_pin: string, level: boolean) {
    const t = this.host.now();
    if (level) {
      this.rise = t;
      return;
    }
    if (this.busy || t - this.rise < 8e-6) return;
    this.busy = true;
    const echo = (2 * this.cm) / 34300;
    this.after(250e-6, () => {
      this.drive('ECHO', true);
      this.flush();
    });
    this.after(250e-6 + echo, () => {
      this.drive('ECHO', false);
      this.busy = false;
      this.flush();
    });
  }
}

export const hcsr04: ComponentDef = {
  type: 'hc-sr04',
  name: 'HC-SR04 ultrasonic sensor',
  category: 'Sensors',
  description: 'Distance sensor: 10 µs pulse on TRIG, echo width ∝ distance. Set the distance in the inspector.',
  width: 90,
  height: 60,
  pins: headerPins(['VCC', 'TRIG', 'ECHO', 'GND'], 30, 60),
  props: { distance: { type: 'range', label: 'Distance', default: 100, min: 2, max: 400, step: 1, unit: 'cm' } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', 'TRIG', 'ECHO', 'GND']);
    ctx.add(new Resistor(n.VCC, n.GND, 330));
    ctx.add(new Ultrasonic(n, n.VCC, n.GND, part.props.distance));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={4} width={90} height={46} rx={3} fill="#1d5aa8" />
      {[22, 68].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy={27} r={17} fill="#c9cdd1" stroke="#888" />
          <circle cx={cx} cy={27} r={12} fill="#2b2b2b" />
          <circle cx={cx} cy={27} r={9} fill="#444" />
        </g>
      ))}
      {['VCC', 'TRIG', 'ECHO', 'GND'].map((p, i) => (
        <g key={p}>
          <path d={`M${30 + i * 10} 50 V60`} stroke={LEG} strokeWidth={1.4} />
          <text x={30 + i * 10} y={48} fontSize={3.4} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
      <text x={45} y={10} fontSize={4.5} fill="#fff" textAnchor="middle">HC-SR04 · {part.props.distance} cm</text>
    </g>
  ),
};

// ── DHT11 / DHT22 ───────────────────────────────────────────────────────────
export class DHT extends PinDevice {
  private lowStart = 0;
  private responding = false;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly model: 'dht11' | 'dht22', readonly temp: number, readonly hum: number) {
    super(nodes, vcc, gnd, { inputs: ['DATA'], outputs: ['DATA'], openDrain: ['DATA'], pullUps: { DATA: 10_000 }, vmin: 3 });
  }
  private bytes(): number[] {
    if (this.model === 'dht11') {
      const h = Math.round(Math.max(0, Math.min(100, this.hum)));
      const t = Math.round(Math.max(0, Math.min(50, this.temp)));
      return [h, 0, t, 0];
    }
    const h = Math.round(Math.max(0, Math.min(100, this.hum)) * 10);
    const tAbs = Math.round(Math.abs(this.temp) * 10) & 0x7fff;
    const t = this.temp < 0 ? tAbs | 0x8000 : tAbs;
    return [h >> 8, h & 0xff, t >> 8, t & 0xff];
  }
  protected onEdge(_pin: string, level: boolean) {
    if (this.responding) return;
    const t = this.host.now();
    if (!level) {
      this.lowStart = t;
      return;
    }
    if (t - this.lowStart < 0.5e-3) return;
    this.respond();
  }
  private respond() {
    this.responding = true;
    const data = this.bytes();
    data.push(data.reduce((a, b) => a + b, 0) & 0xff);
    // Sequence of (line level, duration) — low means the sensor pulls DATA down.
    const seq: [boolean, number][] = [
      [true, 30e-6],
      [false, 80e-6],
      [true, 80e-6],
    ];
    for (const byte of data) for (let bit = 7; bit >= 0; bit--) seq.push([false, 50e-6], [true, (byte >> bit) & 1 ? 70e-6 : 26e-6]);
    seq.push([false, 50e-6]);
    let at = 0;
    for (const [lvl, dur] of seq) {
      const level = lvl;
      this.after(at, () => {
        this.drive('DATA', level ? 'z' : false);
        this.flush();
      });
      at += dur;
    }
    this.after(at, () => {
      this.drive('DATA', 'z');
      this.flush();
      this.responding = false;
    });
  }
}

function dht(model: 'dht11' | 'dht22'): ComponentDef {
  const range = model === 'dht11' ? { tMin: 0, tMax: 50 } : { tMin: -40, tMax: 80 };
  return {
    type: model,
    name: `${model.toUpperCase()} temperature & humidity`,
    category: 'Sensors',
    description: `Single-wire digital sensor (3-pin module with pull-up). Works with the Adafruit DHT library.`,
    width: 50,
    height: 70,
    pins: headerPins(['VCC', 'DATA', 'GND'], 10, 70),
    props: {
      temperature: { type: 'range', label: 'Temperature', default: 24, min: range.tMin, max: range.tMax, step: 0.1, unit: '°C' },
      humidity: { type: 'range', label: 'Humidity', default: 55, min: 0, max: 100, step: 0.1, unit: '%' },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, ['VCC', 'DATA', 'GND']);
      ctx.add(new Resistor(n.VCC, n.GND, 5000));
      ctx.add(new DHT(n, n.VCC, n.GND, model, part.props.temperature, part.props.humidity));
    },
    Render: ({ part }) => (
      <g>
        {[10, 20, 30].map((x) => (
          <path key={x} d={`M${x} 58 V70`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <rect x={2} y={2} width={46} height={58} rx={3} fill={model === 'dht11' ? '#2f7fd6' : '#f2f2f2'} stroke="#999" />
        {Array.from({ length: 5 }, (_, r) =>
          Array.from({ length: 4 }, (_, c) => <rect key={`${r}${c}`} x={9 + c * 9} y={8 + r * 7} width={6} height={4} rx={1} fill="#0004" />),
        )}
        <text x={25} y={50} fontSize={5} textAnchor="middle" fill={model === 'dht11' ? '#fff' : '#333'} fontFamily={FONT} fontWeight={800}>
          {part.props.temperature}°C {part.props.humidity}%
        </text>
      </g>
    ),
  };
}
export const dht11 = dht('dht11');
export const dht22 = dht('dht22');

// ── PIR motion sensor ───────────────────────────────────────────────────────
export class Pir extends PinDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly motion: boolean, vmin = 4) {
    super(nodes, vcc, gnd, { outputs: ['OUT'], vmin });
  }
  protected onPower(on: boolean) {
    if (on) this.drive('OUT', this.motion);
  }
}

export const pirSensor: ComponentDef = {
  type: 'pir',
  name: 'PIR motion sensor (HC-SR501)',
  category: 'Sensors',
  description: 'OUT goes high while motion is detected. Click the dome while simulating to wave a hand.',
  width: 70,
  height: 70,
  pins: headerPins(['VCC', 'OUT', 'GND'], 20, 70),
  props: { motion: { type: 'boolean', label: 'Motion detected', default: false } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', 'OUT', 'GND']);
    ctx.add(new Resistor(n.VCC, n.GND, 50_000));
    ctx.add(new Pir(n, n.VCC, n.GND, !!part.props.motion));
  },
  Render: ({ part, running, setProp }) => (
    <g>
      {[20, 30, 40].map((x) => (
        <path key={x} d={`M${x} 60 V70`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={2} y={2} width={66} height={58} rx={3} fill="#2e7d32" />
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('motion', !part.props.motion);
        }}
      >
        <circle cx={35} cy={30} r={22} fill="#f5f5f5" stroke="#bbb" />
        {[14, 9, 4].map((r) => (
          <circle key={r} cx={35} cy={30} r={r} fill="none" stroke="#ddd" />
        ))}
        {part.props.motion && <Glow cx={35} cy={30} r={26} color="#ff5252" intensity={0.6} />}
      </g>
      <text x={35} y={58} fontSize={4.5} fill="#fff" textAnchor="middle">{part.props.motion ? 'MOTION' : 'idle'}</text>
    </g>
  ),
};

// ── Generic analogue / digital sensor modules ───────────────────────────────
export interface ModuleSpec {
  type: string;
  name: string;
  description: string;
  /** The physical quantity the user sets. */
  quantity: { label: string; unit: string; min: number; max: number; default: number; step?: number };
  /** AO as a fraction of VCC for the current quantity (omit for digital-only modules). */
  analog?: (x: number) => number;
  /** DO is "active" when this returns true; `activeLow` modules pull DO low when active. */
  digital?: (x: number, threshold: number) => boolean;
  activeLow?: boolean;
  color?: string;
  /** Absolute AO in volts instead of a fraction (e.g. LM35). */
  absolute?: boolean;
  boolean?: boolean;
}

export function sensorModule(spec: ModuleSpec): ComponentDef {
  const pins = ['VCC', 'GND', ...(spec.digital ? ['DO'] : []), ...(spec.analog ? ['AO'] : [])];
  const props: Record<string, PropSpec> = spec.boolean
    ? { value: { type: 'boolean', label: spec.quantity.label, default: !!spec.quantity.default } }
    : { value: { type: 'range', label: spec.quantity.label, default: spec.quantity.default, min: spec.quantity.min, max: spec.quantity.max, step: spec.quantity.step ?? 1, unit: spec.quantity.unit } };
  if (spec.digital && !spec.boolean) {
    props.threshold = { type: 'range', label: 'DO threshold (trimmer)', default: (spec.quantity.min + spec.quantity.max) / 2, min: spec.quantity.min, max: spec.quantity.max, step: spec.quantity.step ?? 1, unit: spec.quantity.unit };
  }
  const width = Math.max(50, pins.length * 10 + 20);
  return {
    type: spec.type,
    name: spec.name,
    category: 'Sensors',
    description: spec.description,
    width,
    height: 50,
    pins: headerPins(pins, 10, 50),
    props,
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      const x = spec.boolean ? (part.props.value ? 1 : 0) : (part.props.value as number);
      if (spec.analog) {
        if (spec.absolute) ctx.add(new VoltageSource(n.AO, n.GND, spec.analog(x), 100));
        else ctx.add(new Ratiometric(n.AO, n.GND, n.VCC, Math.max(0, Math.min(1, spec.analog(x)))));
      }
      if (spec.digital) {
        const active = spec.digital(x, part.props.threshold ?? 0);
        ctx.add(new Ratiometric(n.DO, n.GND, n.VCC, active !== !!spec.activeLow ? 1 : 0, 100));
        ctx.probe('active', () => (active ? 1 : 0));
      }
      ctx.probe('vcc', (v) => at(v, n.VCC) - at(v, n.GND));
    },
    Render: ({ part, state, running, setProp }) => {
      const powered = running && (state.vcc ?? 0) > 3;
      return (
        <g>
          <Board w={width} h={40} color={spec.color} label={spec.name.split(' (')[0]} pins={pins} y={50} />
          {pins.map((p, i) => (
            <path key={p} d={`M${10 + i * 10} 40 V50`} stroke={LEG} strokeWidth={1.4} />
          ))}
          <circle cx={width - 8} cy={16} r={2.5} fill={powered ? '#ff4040' : '#5a1a1a'} />
          {spec.digital && <circle cx={width - 8} cy={24} r={2.5} fill={powered && state.active ? '#5dff6a' : '#1d4a26'} />}
          {spec.boolean ? (
            <g
              {...interactive(running)}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                setProp('value', !part.props.value);
              }}
            >
              <rect x={6} y={13} width={24} height={14} rx={3} fill={part.props.value ? '#ffd54f' : '#ffffff55'} />
              <text x={18} y={22.5} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
                {part.props.value ? 'ON' : 'OFF'}
              </text>
            </g>
          ) : (
            <text x={8} y={24} fontSize={5.5} fill="#fff" fontFamily={FONT} fontWeight={800}>
              {part.props.value}
              {spec.quantity.unit}
            </text>
          )}
        </g>
      );
    },
  };
}

export const SENSOR_MODULES: ComponentDef[] = [
  sensorModule({
    type: 'lm35',
    name: 'LM35 temperature sensor',
    description: 'Analogue output 10 mV/°C (AO). Read with analogRead().',
    quantity: { label: 'Temperature', unit: '°C', min: 0, max: 150, default: 25, step: 0.5 },
    analog: (t) => t * 0.01,
    absolute: true,
    color: '#37474f',
  }),
  sensorModule({
    type: 'soil-moisture',
    name: 'Soil moisture sensor',
    description: 'AO falls as the soil gets wetter; DO goes low when wetter than the threshold.',
    quantity: { label: 'Moisture', unit: '%', min: 0, max: 100, default: 40 },
    analog: (m) => 1 - 0.75 * (m / 100),
    digital: (m, th) => m > th,
    activeLow: true,
    color: '#5d4037',
  }),
  sensorModule({
    type: 'mq2',
    name: 'MQ-2 gas / smoke sensor',
    description: 'AO rises with gas concentration; DO goes low above the threshold.',
    quantity: { label: 'Gas', unit: ' ppm', min: 200, max: 10000, default: 300, step: 10 },
    analog: (ppm) => 0.1 + 0.85 * Math.log10(ppm / 200) / Math.log10(50),
    digital: (ppm, th) => ppm > th,
    activeLow: true,
    color: '#455a64',
  }),
  sensorModule({
    type: 'sound-sensor',
    name: 'Sound sensor (KY-038)',
    description: 'AO follows loudness; DO goes high above the threshold.',
    quantity: { label: 'Loudness', unit: ' dB', min: 30, max: 120, default: 45 },
    analog: (db) => 0.3 + 0.6 * ((db - 30) / 90),
    digital: (db, th) => db > th,
    color: '#1565c0',
  }),
  sensorModule({
    type: 'flame-sensor',
    name: 'Flame sensor (IR)',
    description: 'AO falls when flame IR increases; DO goes low when a flame is detected.',
    quantity: { label: 'Flame intensity', unit: '%', min: 0, max: 100, default: 0 },
    analog: (x) => 1 - 0.9 * (x / 100),
    digital: (x, th) => x > th,
    activeLow: true,
    color: '#1565c0',
  }),
  sensorModule({
    type: 'rain-sensor',
    name: 'Rain / water drop sensor',
    description: 'AO falls as the plate gets wet; DO goes low when wet.',
    quantity: { label: 'Wetness', unit: '%', min: 0, max: 100, default: 0 },
    analog: (x) => 1 - 0.8 * (x / 100),
    digital: (x, th) => x > th,
    activeLow: true,
    color: '#1565c0',
  }),
  sensorModule({
    type: 'ldr-module',
    name: 'Light sensor module (LDR)',
    description: 'AO falls as light increases; DO goes low when brighter than the threshold.',
    quantity: { label: 'Light', unit: ' lx', min: 0, max: 2000, default: 300 },
    analog: (lx) => 1 / (1 + Math.pow(Math.max(lx, 0.1) / 30, 0.7)),
    digital: (lx, th) => lx > th,
    activeLow: true,
    color: '#1565c0',
  }),
  sensorModule({
    type: 'ntc-module',
    name: 'Thermistor module (NTC 10k)',
    description: 'AO falls as temperature rises (10 kΩ NTC, β = 3950); DO switches at the threshold.',
    quantity: { label: 'Temperature', unit: '°C', min: -20, max: 120, default: 25 },
    analog: (t) => {
      const r = 10000 * Math.exp(3950 * (1 / (t + 273.15) - 1 / 298.15));
      return r / (r + 10000);
    },
    digital: (t, th) => t > th,
    activeLow: true,
    color: '#1565c0',
  }),
  sensorModule({
    type: 'water-level',
    name: 'Water level sensor',
    description: 'AO rises with the water level on the traces.',
    quantity: { label: 'Water level', unit: '%', min: 0, max: 100, default: 0 },
    analog: (x) => 0.85 * (x / 100),
    color: '#c62828',
  }),
  sensorModule({
    type: 'ir-obstacle',
    name: 'IR obstacle sensor',
    description: 'OUT (DO) goes low when an obstacle is in front. Click to place one.',
    quantity: { label: 'Obstacle present', unit: '', min: 0, max: 1, default: 0 },
    digital: (x) => x > 0.5,
    activeLow: true,
    boolean: true,
    color: '#263238',
  }),
  sensorModule({
    type: 'touch-ttp223',
    name: 'Touch sensor (TTP223)',
    description: 'DO goes high while touched. Click to touch.',
    quantity: { label: 'Touched', unit: '', min: 0, max: 1, default: 0 },
    digital: (x) => x > 0.5,
    boolean: true,
    color: '#c62828',
  }),
  sensorModule({
    type: 'tilt-switch',
    name: 'Tilt switch module (SW-520D)',
    description: 'DO goes high when tilted. Click to tilt.',
    quantity: { label: 'Tilted', unit: '', min: 0, max: 1, default: 0 },
    digital: (x) => x > 0.5,
    boolean: true,
    color: '#1565c0',
  }),
  sensorModule({
    type: 'hall-sensor',
    name: 'Hall effect sensor (A3144)',
    description: 'DO goes low when a magnet is near. Click to bring a magnet.',
    quantity: { label: 'Magnet near', unit: '', min: 0, max: 1, default: 0 },
    digital: (x) => x > 0.5,
    activeLow: true,
    boolean: true,
    color: '#1565c0',
  }),
];

// ── 4×4 keypad ──────────────────────────────────────────────────────────────
const KEYS = ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'];
const KEYPAD_PINS = ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'];

function KeypadRender({ part, running, setProp }: PartRenderProps) {
  const pressed: number = part.props.key ?? -1;
  const release = () => setProp('key', -1);
  return (
    <g>
      <rect x={0} y={0} width={100} height={120} rx={4} fill="#202733" />
      {KEYS.map((k, i) => {
        const r = Math.floor(i / 4);
        const c = i % 4;
        const down = pressed === i;
        return (
          <g
            key={k}
            {...interactive(running)}
            onPointerDown={(e) => {
              if (!running) return;
              e.stopPropagation();
              (e.target as Element).setPointerCapture(e.pointerId);
              setProp('key', i);
            }}
            onPointerUp={release}
            onPointerCancel={release}
          >
            <rect x={6 + c * 23} y={6 + r * 23} width={19} height={19} rx={3} fill={down ? '#9fa8b5' : c === 3 ? '#e53935' : r === 3 && c !== 1 ? '#1e88e5' : '#eceff1'} />
            <text x={15.5 + c * 23} y={19 + r * 23} fontSize={8} textAnchor="middle" fill={c === 3 || (r === 3 && c !== 1) ? '#fff' : '#263238'} fontFamily={FONT} fontWeight={800}>
              {k}
            </text>
          </g>
        );
      })}
      <rect x={10} y={100} width={80} height={10} rx={2} fill="#111" />
      {KEYPAD_PINS.map((p, i) => (
        <path key={p} d={`M${10 + i * 10} 105 V120`} stroke={LEG} strokeWidth={1.4} />
      ))}
    </g>
  );
}

export const keypad4x4: ComponentDef = {
  type: 'keypad-4x4',
  name: 'Keypad 4×4 (membrane)',
  category: 'Input',
  description: 'Row/column matrix keypad (R1–R4, C1–C4). Works with the Keypad library. Press keys while simulating.',
  width: 100,
  height: 120,
  pins: KEYPAD_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 120 })),
  electrical(ctx, part) {
    const k: number = part.props.key ?? -1;
    if (k < 0) return;
    ctx.add(new Resistor(ctx.node(`R${Math.floor(k / 4) + 1}`), ctx.node(`C${(k % 4) + 1}`), 50));
  },
  Render: KeypadRender,
};

// ── Joystick module ─────────────────────────────────────────────────────────
function JoystickRender({ part, running, setProp }: PartRenderProps) {
  const drag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const x: number = part.props.x;
  const y: number = part.props.y;
  return (
    <g>
      <rect x={0} y={0} width={70} height={70} rx={4} fill="#1d1d1d" />
      <circle cx={35} cy={32} r={24} fill="#333" />
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { sx: e.clientX, sy: e.clientY, x, y };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          setProp('x', Math.max(0, Math.min(1, d.x + (e.clientX - d.sx) / 80)));
          setProp('y', Math.max(0, Math.min(1, d.y - (e.clientY - d.sy) / 80)));
        }}
        onPointerUp={() => {
          drag.current = null;
          setProp('x', 0.5);
          setProp('y', 0.5);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setProp('pressed', !part.props.pressed);
        }}
      >
        <circle cx={35 + (x - 0.5) * 24} cy={32 - (y - 0.5) * 24} r={14} fill={part.props.pressed ? '#555' : '#4a4a4a'} stroke="#222" />
        <circle cx={35 + (x - 0.5) * 24} cy={32 - (y - 0.5) * 24} r={9} fill="#5b5b5b" />
      </g>
      {['GND', '+5V', 'VRx', 'VRy', 'SW'].map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 62 V70`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={61} fontSize={3.4} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  );
}

export const joystick: ComponentDef = {
  type: 'joystick',
  name: 'Joystick module (KY-023)',
  category: 'Input',
  description: 'Two potentiometers (VRx, VRy) and a push switch (SW to GND). Drag the stick; double-click to press.',
  width: 70,
  height: 70,
  pins: ['GND', '+5V', 'VRx', 'VRy', 'SW'].map((id, i) => ({ id, x: 10 + i * 10, y: 70 })),
  props: {
    x: { type: 'range', label: 'X position', default: 0.5, min: 0, max: 1, step: 0.01 },
    y: { type: 'range', label: 'Y position', default: 0.5, min: 0, max: 1, step: 0.01 },
    pressed: { type: 'boolean', label: 'Button pressed', default: false },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['GND', '+5V', 'VRx', 'VRy', 'SW']);
    for (const [pin, pos] of [
      ['VRx', part.props.x],
      ['VRy', part.props.y],
    ] as const) {
      ctx.add(new Resistor(n['+5V'], n[pin], Math.max(10000 * (1 - pos), 1)));
      ctx.add(new Resistor(n[pin], n.GND, Math.max(10000 * pos, 1)));
    }
    if (part.props.pressed) ctx.add(new Resistor(n.SW, n.GND, 1));
  },
  Render: JoystickRender,
};

// ── I²C register devices ────────────────────────────────────────────────────
/** Simple register-file I²C device: first written byte sets the pointer, then auto-increment. */
export class RegisterDevice extends PinDevice implements I2CTarget {
  protected readonly regs = new Uint8Array(256);
  protected ptr = 0;
  private first = true;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(nodes, vcc, gnd, { vmin: 2.3 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.first = true;
    else this.beforeRead(this.ptr);
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.ptr = b;
      this.first = false;
    } else {
      this.writeReg(this.ptr, b);
      this.ptr = (this.ptr + 1) & 0xff;
    }
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
  protected writeReg(r: number, v: number) {
    this.regs[r] = v;
  }
  /** Refresh live registers before a read burst. */
  protected beforeRead(_ptr: number) {}
}

export class MPU6050 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly motion: Record<string, number>) {
    super(nodes, vcc, gnd, address);
    this.regs[0x75] = 0x68;
    this.regs[0x6b] = 0x40;
  }
  protected beforeRead() {
    const m = this.motion;
    const aScale = 16384 / (1 << ((this.regs[0x1c] >> 3) & 3));
    const gScale = 131 / (1 << ((this.regs[0x1b] >> 3) & 3));
    const put = (reg: number, value: number) => {
      const v = Math.max(-32768, Math.min(32767, Math.round(value))) & 0xffff;
      this.regs[reg] = v >> 8;
      this.regs[reg + 1] = v & 0xff;
    };
    put(0x3b, m.ax * aScale);
    put(0x3d, m.ay * aScale);
    put(0x3f, m.az * aScale);
    put(0x41, (m.temp - 36.53) * 340);
    put(0x43, m.gx * gScale);
    put(0x45, m.gy * gScale);
    put(0x47, m.gz * gScale);
  }
}

export const mpu6050: ComponentDef = {
  type: 'mpu6050',
  name: 'MPU6050 accelerometer + gyro (GY-521)',
  category: 'Sensors',
  description: '6-axis IMU on I²C (0x68, or 0x69 with AD0 high). Set motion in the inspector.',
  width: 90,
  height: 60,
  pins: headerPins(['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'], 10, 60),
  props: {
    address: { type: 'select', label: 'I²C address (AD0)', default: '104', options: [option('104', '0x68 (AD0 low)'), option('105', '0x69 (AD0 high)')] },
    ax: { type: 'range', label: 'Accel X', default: 0, min: -2, max: 2, step: 0.01, unit: 'g' },
    ay: { type: 'range', label: 'Accel Y', default: 0, min: -2, max: 2, step: 0.01, unit: 'g' },
    az: { type: 'range', label: 'Accel Z', default: 1, min: -2, max: 2, step: 0.01, unit: 'g' },
    gx: { type: 'range', label: 'Gyro X', default: 0, min: -250, max: 250, step: 1, unit: '°/s' },
    gy: { type: 'range', label: 'Gyro Y', default: 0, min: -250, max: 250, step: 1, unit: '°/s' },
    gz: { type: 'range', label: 'Gyro Z', default: 0, min: -250, max: 250, step: 1, unit: '°/s' },
    temp: { type: 'range', label: 'Temperature', default: 25, min: -40, max: 85, step: 0.5, unit: '°C' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', 'GND', 'SCL', 'SDA']);
    ctx.add(new Resistor(n.VCC, n.GND, 1000));
    ctx.add(new MPU6050(n, n.VCC, n.GND, parseInt(part.props.address, 10), part.props));
  },
  Render: () => (
    <g>
      <Board w={90} h={50} label="GY-521 MPU6050" pins={['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT']} y={60} />
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} d={`M${10 + i * 10} 50 V60`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={34} y={14} width={20} height={20} rx={1} fill="#1a1a1a" />
      <text x={44} y={26} fontSize={4} fill="#aaa" textAnchor="middle">MPU</text>
    </g>
  ),
};

const bcd = (n: number) => ((Math.floor(n / 10) << 4) | n % 10) & 0xff;
const unbcd = (b: number) => (b >> 4) * 10 + (b & 0x0f);

class RTC extends RegisterDevice {
  /** Wall-clock seconds at simulated time 0 (adjusted when the sketch sets the time). */
  private epoch: number;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly ds3231: boolean, state: { epoch: number }, readonly temp: number) {
    super(nodes, vcc, gnd, 0x68);
    this.epoch = state.epoch;
    this.state = state;
  }
  private state: { epoch: number };
  private nowDate() {
    return new Date((this.epoch + (this.host?.now() ?? 0)) * 1000);
  }
  protected beforeRead() {
    const d = this.nowDate();
    this.regs[0] = bcd(d.getUTCSeconds());
    this.regs[1] = bcd(d.getUTCMinutes());
    this.regs[2] = bcd(d.getUTCHours());
    this.regs[3] = d.getUTCDay() + 1;
    this.regs[4] = bcd(d.getUTCDate());
    this.regs[5] = bcd(d.getUTCMonth() + 1);
    this.regs[6] = bcd(d.getUTCFullYear() % 100);
    if (this.ds3231) {
      const t = Math.round(this.temp * 4);
      this.regs[0x11] = (t >> 2) & 0xff;
      this.regs[0x12] = (t & 3) << 6;
    }
  }
  protected writeReg(r: number, v: number) {
    super.writeReg(r, v);
    if (r === 6) {
      // Year written last by RTClib's adjust(): rebuild the epoch from registers 0–6.
      const t = Date.UTC(2000 + unbcd(v), unbcd(this.regs[5]) - 1, unbcd(this.regs[4]), unbcd(this.regs[2] & 0x3f), unbcd(this.regs[1]), unbcd(this.regs[0] & 0x7f)) / 1000;
      this.epoch = this.state.epoch = t - (this.host?.now() ?? 0);
    }
  }
}

function rtc(ds3231: boolean): ComponentDef {
  const pins = ds3231 ? ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'] : ['SQ', 'DS', 'SCL', 'SDA', 'VCC', 'GND', 'BAT'];
  return {
    type: ds3231 ? 'ds3231' : 'ds1307',
    name: ds3231 ? 'DS3231 precision RTC' : 'DS1307 RTC (Tiny RTC)',
    category: 'Sensors',
    description: 'Real-time clock on I²C (0x68), starting from your computer clock (UTC). Works with RTClib.',
    width: pins.length * 10 + 10,
    height: 60,
    pins: headerPins(pins, 10, 60),
    props: ds3231 ? { temp: { type: 'range', label: 'Temperature', default: 25, min: -40, max: 85, step: 0.25, unit: '°C' } } : undefined,
    electrical(ctx, part) {
      const n = nodesOf(ctx, ['SCL', 'SDA', 'VCC', 'GND']);
      ctx.add(new Resistor(n.VCC, n.GND, 5000));
      const st = ctx.state('rtc', () => ({ epoch: Math.floor(Date.now() / 1000) }));
      ctx.add(new RTC(n, n.VCC, n.GND, ds3231, st, part.props.temp ?? 25));
    },
    Render: () => (
      <g>
        <Board w={pins.length * 10 + 10} h={50} label={ds3231 ? 'DS3231 RTC' : 'Tiny RTC DS1307'} pins={pins} y={60} />
        {pins.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} 50 V60`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <circle cx={(pins.length * 10 + 10) / 2} cy={28} r={11} fill="#c0c0c0" stroke="#888" />
        <text x={(pins.length * 10 + 10) / 2} y={30} fontSize={4} textAnchor="middle" fill="#555">CR2032</text>
      </g>
    ),
  };
}
export const ds1307 = rtc(false);
export const ds3231 = rtc(true);

export const SENSORS: ComponentDef[] = [hcsr04, dht11, dht22, pirSensor, ...SENSOR_MODULES, mpu6050, ds1307, ds3231, keypad4x4, joystick];
