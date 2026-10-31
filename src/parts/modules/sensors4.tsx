// Sensor wave 2: ultrasonic variants, Sharp IR rangers, proximity/motion switches, analogue
// modules, and modules whose output is a waveform (AC mains, microphones, pulse, ECG).
import type { ComponentDef } from '../types';
import type { Stamper } from '../../sim/solver';
import { Ratiometric } from '../../sim/devices';
import { Resistor, VoltageSource } from '../../sim/solver';
import { Board, FONT, Pir, Ultrasonic, headerPins, interactive, nodesOf, sensorModule } from './sensors';
import { LEG } from '../common';

// ── Ultrasonic rangers (same echo timing as the HC-SR04) ────────────────────
function ultrasonic(o: { type: string; name: string; description: string; pins?: string[]; min: number; max: number; vmin: number; color: string }): ComponentDef {
  const pins = o.pins ?? ['VCC', 'TRIG', 'ECHO', 'GND'];
  const width = Math.max(70, pins.length * 10 + 30);
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 60,
    pins: headerPins(pins, 20, 60),
    props: { distance: { type: 'range', label: 'Distance', default: Math.min(100, o.max), min: o.min, max: o.max, step: 1, unit: 'cm' } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 330));
      ctx.add(new Ultrasonic(n, n.VCC, n.GND, part.props.distance, o.vmin));
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={4} width={width} height={46} rx={3} fill={o.color} />
        {[width * 0.27, width * 0.73].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy={25} r={13} fill="#c9cdd1" stroke="#888" />
            <circle cx={cx} cy={25} r={9} fill="#2b2b2b" />
          </g>
        ))}
        {pins.map((p, i) => (
          <g key={p}>
            <path d={`M${20 + i * 10} 50 V60`} stroke={LEG} strokeWidth={1.4} />
            <text x={20 + i * 10} y={48} fontSize={3.4} fill="#fff" textAnchor="middle">
              {p}
            </text>
          </g>
        ))}
        <text x={width / 2} y={10} fontSize={4.5} fill="#fff" textAnchor="middle">
          {o.name.split(' ')[0]} · {part.props.distance} cm
        </text>
      </g>
    ),
  };
}

const ULTRASONICS = [
  ultrasonic({ type: 'hy-srf05', name: 'HY-SRF05 ultrasonic sensor', description: 'HC-SR04 upgrade with an extra OUT pin (unused here): 10 µs pulse on TRIG, echo width ∝ distance, 2–450 cm.', pins: ['VCC', 'TRIG', 'ECHO', 'OUT', 'GND'], min: 2, max: 450, vmin: 4, color: '#1d5aa8' }),
  ultrasonic({ type: 'us-015', name: 'US-015 ultrasonic sensor', description: 'High-precision HC-SR04 alternative (2–400 cm), same TRIG/ECHO timing.', min: 2, max: 400, vmin: 4, color: '#2f6f3a' }),
  ultrasonic({ type: 'rcwl-1670', name: 'RCWL-1670 ultrasonic sensor (3–5 V)', description: 'HC-SR04-compatible ranger that also runs at 3.3 V (ESP32, Pico).', min: 2, max: 400, vmin: 2.8, color: '#3a3a3a' }),
  ultrasonic({ type: 'rcw-0001', name: 'RCW-0001 mini ultrasonic sensor', description: 'Tiny 3.3–5 V ranger, 1–450 cm, HC-SR04 timing.', min: 1, max: 450, vmin: 2.8, color: '#2b4f8f' }),
  ultrasonic({ type: 'jsn-sr04t', name: 'JSN-SR04T waterproof ultrasonic sensor', description: 'Waterproof probe on a cable; 25–450 cm, HC-SR04 timing (blind below 25 cm).', min: 25, max: 450, vmin: 3, color: '#1b1b1b' }),
];

// ── Waveform outputs ────────────────────────────────────────────────────────
/** Ratiometric output whose fraction of VCC follows a function of time (forces time stepping). */
class WaveOut extends Ratiometric {
  dynamic = true;
  constructor(
    out: number,
    ref: number,
    vcc: number,
    readonly wave: (t: number) => number,
    readonly maxDt: number,
  ) {
    super(out, ref, vcc, 0, 200);
  }
  stamp(s: Stamper) {
    this.fraction = Math.max(0, Math.min(1, this.wave(s.t)));
    super.stamp(s);
  }
}

/** A heartbeat-like pulse (PPG) shape over one beat, 0…1. */
const ppg = (phase: number) => Math.exp(-((phase - 0.15) ** 2) / 0.004) + 0.35 * Math.exp(-((phase - 0.4) ** 2) / 0.01);
/** A simplified ECG (P, QRS, T) over one beat, centred on 0. */
const ecg = (p: number) =>
  0.12 * Math.exp(-((p - 0.12) ** 2) / 0.0008) -
  0.15 * Math.exp(-((p - 0.235) ** 2) / 0.00006) +
  1 * Math.exp(-((p - 0.25) ** 2) / 0.00008) -
  0.25 * Math.exp(-((p - 0.27) ** 2) / 0.00008) +
  0.3 * Math.exp(-((p - 0.5) ** 2) / 0.004);

export function waveModule(o: {
  type: string;
  name: string;
  description: string;
  quantity: { label: string; unit: string; min: number; max: number; default: number; step?: number };
  /** Output as a fraction of VCC at time t for quantity x. */
  wave: (t: number, x: number) => number;
  maxDt: number;
  color: string;
  /** Header pins: supply, ground, output first. */
  pins?: string[];
}): ComponentDef {
  const pins = o.pins ?? ['VCC', 'GND', 'OUT'];
  const [vccPin, gndPin, outPin] = pins;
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
      ctx.add(new Resistor(n[vccPin], n[gndPin], 5000));
      const x = part.props.value as number;
      ctx.add(new WaveOut(n[outPin], n[gndPin], n[vccPin], (t) => o.wave(t, x), o.maxDt));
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

const WAVE_MODULES = [
  waveModule({
    type: 'zmpt101b',
    name: 'ZMPT101B AC voltage sensor',
    description: 'Isolated mains-voltage sensor: OUT is a 50 Hz sine centred on VCC/2 whose amplitude follows the mains voltage (trimmer set so 230 V ≈ 1 V peak). Measure its RMS in code.',
    quantity: { label: 'Mains voltage (RMS)', unit: 'V', min: 0, max: 260, default: 230 },
    wave: (t, v) => 0.5 + ((v / 230) * 1.0 * Math.sin(2 * Math.PI * 50 * t)) / 5,
    maxDt: 1 / 5000,
    color: '#1d5aa8',
  }),
  waveModule({
    type: 'zmct103c',
    name: 'ZMCT103C AC current sensor (5 A)',
    description: 'Current-transformer module: OUT is a 50 Hz sine centred on VCC/2, about 0.2 V peak per amp.',
    quantity: { label: 'Load current (RMS)', unit: 'A', min: 0, max: 5, default: 2, step: 0.1 },
    wave: (t, a) => 0.5 + (a * 1.414 * 0.2 * Math.sin(2 * Math.PI * 50 * t)) / 5,
    maxDt: 1 / 5000,
    color: '#2e7d32',
  }),
  waveModule({
    type: 'sct-013',
    name: 'SCT-013 split-core CT (30 A, 1 V output)',
    description: 'Clip-on current transformer with a burden resistor: 1 V RMS at 30 A, as a 50 Hz sine. Bias it to VCC/2 with two resistors and a capacitor, as in OpenEnergyMonitor circuits.',
    quantity: { label: 'Load current (RMS)', unit: 'A', min: 0, max: 30, default: 10, step: 0.5 },
    wave: (t, a) => 0.5 + ((a / 30) * 1.414 * Math.sin(2 * Math.PI * 50 * t)) / 5,
    maxDt: 1 / 5000,
    color: '#333',
    pins: ['VCC', 'GND', 'OUT'],
  }),
  waveModule({
    type: 'max4466',
    name: 'MAX4466 electret microphone',
    description: 'Microphone with adjustable-gain amplifier: OUT is the audio around VCC/2. A 440 Hz tone whose loudness you set.',
    quantity: { label: 'Loudness', unit: 'dB', min: 30, max: 110, default: 70 },
    wave: (t, db) => 0.5 + 0.45 * Math.min(1, Math.pow(10, (db - 110) / 20) * 10) * Math.sin(2 * Math.PI * 440 * t),
    maxDt: 1 / 20000,
    color: '#6a1b9a',
  }),
  waveModule({
    type: 'max9814',
    name: 'MAX9814 microphone with AGC',
    description: 'Microphone with automatic gain control: OUT is the audio around 1.25 V; the AGC keeps loud sounds from clipping.',
    quantity: { label: 'Loudness', unit: 'dB', min: 30, max: 110, default: 70 },
    wave: (t, db) => 0.25 + 0.2 * Math.min(1, Math.pow(10, (db - 70) / 40)) * Math.sin(2 * Math.PI * 440 * t),
    maxDt: 1 / 20000,
    color: '#4a148c',
    pins: ['VCC', 'GND', 'OUT', 'GAIN', 'AR'],
  }),
  waveModule({
    type: 'pulse-sensor',
    name: 'Pulse sensor (PPG heartbeat)',
    description: 'Optical heartbeat sensor: OUT rises with each pulse (around VCC/2). Count beats in code or use the PulseSensor Playground library.',
    quantity: { label: 'Heart rate', unit: 'BPM', min: 40, max: 180, default: 72 },
    wave: (t, bpm) => 0.5 + 0.25 * ppg((t * bpm) / 60 % 1),
    maxDt: 1 / 500,
    color: '#c62828',
    pins: ['VCC', 'GND', 'S'],
  }),
  waveModule({
    type: 'ad8232',
    name: 'AD8232 ECG module',
    description: 'Single-lead heart monitor front end: OUTPUT is the ECG (P-QRS-T) around VCC/2. Plot it with the Serial Plotter.',
    quantity: { label: 'Heart rate', unit: 'BPM', min: 40, max: 180, default: 72 },
    wave: (t, bpm) => 0.5 + 0.35 * ecg((t * bpm) / 60 % 1),
    maxDt: 1 / 1000,
    color: '#ad1457',
    pins: ['3.3V', 'GND', 'OUTPUT', 'LO-', 'LO+'],
  }),
];
// ── Analogue / digital modules ──────────────────────────────────────────────
/** Divider output for a sensor resistance R against a fixed resistor (sensor on the low side). */
const divider = (r: number, fixed: number) => r / (r + fixed);
/** Solves f(v) = target for v in [lo, hi] (monotonic f). */
function invert(f: (v: number) => number, target: number, lo: number, hi: number) {
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if ((f(mid) - target) * (f(lo) - target) <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

const ANALOG_MODULES = [
  sensorModule({
    type: 'gp2y0a21',
    name: 'Sharp GP2Y0A21YK0F IR distance sensor (10–80 cm)',
    description: 'Infrared triangulation ranger: the analogue voltage falls with distance (about 2.4 V at 10 cm to 0.4 V at 80 cm). distance ≈ 27.86 · V^−1.15.',
    quantity: { label: 'Distance', unit: 'cm', min: 10, max: 80, default: 30 },
    analog: (d) => Math.pow(27.86 / d, 1 / 1.15),
    absolute: true,
    color: '#333',
  }),
  sensorModule({
    type: 'gp2y0a41',
    name: 'Sharp GP2Y0A41SK0F IR distance sensor (4–30 cm)',
    description: 'Short-range IR ranger: about 2.8 V at 4 cm to 0.4 V at 30 cm. distance ≈ 12.08 · V^−1.058.',
    quantity: { label: 'Distance', unit: 'cm', min: 4, max: 30, default: 12 },
    analog: (d) => Math.pow(12.08 / d, 1 / 1.058),
    absolute: true,
    color: '#333',
  }),
  sensorModule({
    type: 'hr202',
    name: 'HR202 humidity sensor module',
    description: 'Resistive humidity sensor: AO falls as humidity rises; DO switches at the trimmer setting (LOW above it).',
    quantity: { label: 'Humidity', unit: '%', min: 20, max: 95, default: 50 },
    analog: (h) => divider(1e6 * Math.pow(10, -(h - 20) / 30), 100e3),
    digital: (h, th) => h > th,
    activeLow: true,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'lm335',
    name: 'LM335 temperature sensor',
    description: 'Zener-type sensor: 10 mV per kelvin (2.98 V at 25 °C). °C = V × 100 − 273.15.',
    quantity: { label: 'Temperature', unit: '°C', min: -40, max: 100, default: 25, step: 0.5 },
    analog: (t) => (t + 273.15) * 0.01,
    absolute: true,
    color: '#444',
  }),
  sensorModule({
    type: 'temt6000',
    name: 'TEMT6000 ambient light sensor',
    description: 'Phototransistor with a 10 kΩ load: about 10 µA per 20 lux, so AO ≈ lux × 5 mV (saturates near 1000 lux at 5 V).',
    quantity: { label: 'Illuminance', unit: 'lx', min: 0, max: 1000, default: 300 },
    analog: (lx) => (lx * 0.005) / 5,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'guva-s12sd',
    name: 'GUVA-S12SD UV sensor',
    description: 'UV photodiode with amplifier: UV index ≈ Vout / 0.1 V.',
    quantity: { label: 'UV index', unit: '', min: 0, max: 11, default: 5, step: 0.5 },
    analog: (uvi) => uvi * 0.1,
    absolute: true,
    color: '#4a148c',
  }),
  sensorModule({
    type: 'hall-49e',
    name: '49E linear Hall sensor module',
    description: 'Linear Hall sensor: AO = VCC/2 + 1.4 mV per gauss (south pole raises it); DO switches past the trimmer.',
    quantity: { label: 'Magnetic field', unit: 'G', min: -1000, max: 1000, default: 0, step: 10 },
    analog: (g) => 0.5 + (g * 0.0014) / 5,
    digital: (g, th) => g > th,
    activeLow: true,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'fsr402',
    name: 'FSR402 force sensor (with 10 kΩ)',
    description: 'Force-sensitive resistor in a divider with 10 kΩ: AO rises with pressing force (≈ 30 kΩ at 100 g, 1 kΩ at 10 kg).',
    quantity: { label: 'Force', unit: 'g', min: 0, max: 10000, default: 500, step: 10 },
    analog: (g) => (g <= 0 ? 0 : 1 - divider(Math.max(250, 3e6 / g), 10e3)),
    color: '#222',
  }),
  sensorModule({
    type: 'flex-sensor',
    name: 'Flex sensor 2.2" (with 47 kΩ)',
    description: 'Bend sensor (≈ 25 kΩ flat, 100 kΩ at 90°) in a divider with 47 kΩ: AO falls as it bends.',
    quantity: { label: 'Bend', unit: '°', min: 0, max: 90, default: 0 },
    analog: (deg) => divider(47e3, 25e3 + (75e3 * deg) / 90),
    color: '#555',
  }),
  sensorModule({
    type: 'vibration-801s',
    name: '801S vibration sensor module',
    description: 'High-sensitivity vibration sensor: AO rises with vibration; DO goes HIGH past the trimmer.',
    quantity: { label: 'Vibration', unit: '%', min: 0, max: 100, default: 0 },
    analog: (x) => x / 100,
    digital: (x, th) => x > th,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'piezo-vibration',
    name: 'Piezo vibration sensor module',
    description: 'Piezo film/disc vibration sensor: AO pulses with knocks and vibration; DO switches past the trimmer.',
    quantity: { label: 'Vibration', unit: '%', min: 0, max: 100, default: 0 },
    analog: (x) => x / 100,
    digital: (x, th) => x > th,
    color: '#424242',
  }),
  sensorModule({
    type: 'soil-capacitive',
    name: 'Capacitive soil moisture sensor v1.2',
    description: 'Corrosion-free soil sensor: AO about 2.8 V in dry air down to 1.2 V in water (at 5 V; ratiometric).',
    quantity: { label: 'Moisture', unit: '%', min: 0, max: 100, default: 40 },
    analog: (m) => 0.56 - 0.32 * (m / 100),
    color: '#1b1b1b',
  }),
  sensorModule({
    type: 'ina169',
    name: 'INA169 high-side current sensor',
    description: 'Current sense amplifier (0.1 Ω shunt, 10 kΩ load): 1 V per amp of load current.',
    quantity: { label: 'Load current', unit: 'A', min: 0, max: 5, default: 1, step: 0.05 },
    analog: (a) => a * 1.0,
    absolute: true,
    color: '#5d4037',
  }),
  sensorModule({
    type: 'max471',
    name: 'MAX471 current sensor (3 A)',
    description: 'High-side current sensor: 1 V per amp on AT.',
    quantity: { label: 'Load current', unit: 'A', min: 0, max: 3, default: 1, step: 0.05 },
    analog: (a) => a,
    absolute: true,
    color: '#5d4037',
  }),
  sensorModule({
    type: 'gsr-sensor',
    name: 'GSR skin conductance sensor',
    description: 'Galvanic skin response: AO falls as skin conductance (sweat) rises.',
    quantity: { label: 'Conductance', unit: 'µS', min: 0.5, max: 20, default: 4, step: 0.1 },
    analog: (us) => divider(1e6 / us, 100e3),
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'emg-sensor',
    name: 'EMG muscle sensor V3',
    description: 'Muscle activity envelope: AO rises as the muscle contracts harder.',
    quantity: { label: 'Muscle activity', unit: '%', min: 0, max: 100, default: 10 },
    analog: (x) => 0.05 + 0.85 * (x / 100),
    color: '#ad1457',
  }),
  sensorModule({
    type: 'ph-4502c',
    name: 'pH sensor module (PH-4502C + probe)',
    description: 'pH probe amplifier: Po ≈ 2.5 V at pH 7, falling ~0.18 V per pH unit (calibrate with the trimmer in practice).',
    quantity: { label: 'pH', unit: '', min: 0, max: 14, default: 7, step: 0.1 },
    analog: (ph) => 2.5 + (7 - ph) * 0.18,
    absolute: true,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'tds-meter',
    name: 'TDS meter V1.0 (water quality)',
    description: 'Conductivity probe board (DFRobot style): TDS ppm ≈ (133.42 V³ − 255.86 V² + 857.39 V) × 0.5 at 25 °C.',
    quantity: { label: 'TDS', unit: 'ppm', min: 0, max: 1000, default: 300 },
    analog: (ppm) => invert((v) => (133.42 * v ** 3 - 255.86 * v ** 2 + 857.39 * v) * 0.5, ppm, 0, 2.3),
    absolute: true,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'turbidity',
    name: 'Turbidity sensor',
    description: 'Water clarity: about 4.2 V in clear water, lower as it clouds. NTU ≈ −1120.4 V² + 5742.3 V − 4352.9 (for 2.5–4.2 V).',
    quantity: { label: 'Turbidity', unit: 'NTU', min: 0, max: 3000, default: 100, step: 10 },
    analog: (ntu) => invert((v) => -(-1120.4 * v * v + 5742.3 * v - 4352.9), -Math.min(ntu, 3000), 2.5, 4.2),
    digital: (ntu, th) => ntu > th,
    absolute: true,
    color: '#333',
  }),
  sensorModule({
    type: 'mq-136',
    name: 'MQ-136 hydrogen sulphide sensor',
    description: 'H₂S gas sensor: AO rises with concentration; DO goes LOW above the trimmer.',
    quantity: { label: 'H₂S', unit: 'ppm', min: 1, max: 200, default: 5 },
    analog: (ppm) => 0.1 + 0.8 * Math.log10(ppm) / Math.log10(200),
    digital: (ppm, th) => ppm > th,
    activeLow: true,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'mq-137',
    name: 'MQ-137 ammonia sensor',
    description: 'NH₃ gas sensor: AO rises with concentration; DO goes LOW above the trimmer.',
    quantity: { label: 'NH₃', unit: 'ppm', min: 5, max: 500, default: 20 },
    analog: (ppm) => 0.1 + 0.8 * Math.log10(ppm / 5) / 2,
    digital: (ppm, th) => ppm > th,
    activeLow: true,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'mp-503',
    name: 'MP-503 air-quality (VOC) sensor',
    description: 'VOC sensor: AO rises with pollutant level.',
    quantity: { label: 'Air pollution', unit: '%', min: 0, max: 100, default: 20 },
    analog: (x) => 0.1 + 0.8 * (x / 100),
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'mics-5524',
    name: 'MiCS-5524 CO/H₂/CH₄ sensor',
    description: 'MEMS reducing-gas sensor: AO rises with concentration.',
    quantity: { label: 'Gas', unit: 'ppm', min: 1, max: 1000, default: 10 },
    analog: (ppm) => 0.1 + 0.8 * Math.log10(ppm) / 3,
    color: '#5d4037',
  }),
  sensorModule({
    type: 'ky-036',
    name: 'KY-036 metal touch sensor',
    description: 'Body-touch sensor: AO rises when the metal wire is touched; DO goes HIGH past the trimmer.',
    quantity: { label: 'Touch', unit: '%', min: 0, max: 100, default: 0 },
    analog: (x) => 0.1 + 0.8 * (x / 100),
    digital: (x, th) => x > th,
    color: '#1d5aa8',
  }),
  sensorModule({
    type: 'tcrt5000-module',
    name: 'TCRT5000 reflective sensor module',
    description: 'IR reflective sensor for line following: AO falls over a white (reflective) surface; DO goes LOW when reflection passes the trimmer.',
    quantity: { label: 'Reflectance', unit: '%', min: 0, max: 100, default: 20 },
    analog: (r) => 0.95 - 0.85 * (r / 100),
    digital: (r, th) => r > th,
    activeLow: true,
    color: '#1d5aa8',
  }),
];

// ── Digital switches and detectors (click to toggle while simulating) ───────
const sw = (type: string, name: string, description: string, label: string, activeLow = false, color = '#1d5aa8') =>
  sensorModule({ type, name, description, quantity: { label, unit: '', min: 0, max: 1, default: 0 }, digital: (x) => x > 0.5, boolean: true, activeLow, color });

const DIGITAL_MODULES = [
  sw('ky-032', 'KY-032 IR obstacle sensor (modulated)', 'Modulated IR obstacle detector, robust in sunlight: OUT goes LOW when an obstacle is near.', 'Obstacle', true),
  sw('e18-d80nk', 'E18-D80NK IR proximity switch', 'Adjustable 3–80 cm IR switch (NPN): OUT is pulled LOW when an object is detected.', 'Object detected', true, '#333'),
  sw('inductive-prox', 'Inductive proximity sensor (LJ12A3-4-Z/BX, NPN)', 'Metal detector for industrial use (NPN, normally open): OUT goes LOW within ~4 mm of metal. Real sensors need 6–36 V; here any supply works.', 'Metal near', true, '#f9a825'),
  sw('capacitive-prox', 'Capacitive proximity sensor (LJC18A3)', 'Detects non-metal objects and liquids through walls: OUT goes HIGH (PNP) when something is near.', 'Object near', false, '#f9a825'),
  sw('e3f-ds30c4', 'E3F-DS30C4 photoelectric sensor (NPN)', 'Diffuse-reflection sensor, up to 30 cm: OUT goes LOW when an object reflects the beam.', 'Object detected', true, '#333'),
  sw('ir-beam-break', 'IR beam-break sensor (receiver)', 'Transmitter/receiver pair: OUT goes LOW while the beam is blocked.', 'Beam blocked', true, '#333'),
  sw('rcwl-0516', 'RCWL-0516 microwave radar motion sensor', 'Doppler radar that sees through plastic: OUT goes HIGH (3.3 V) for ~2 s on movement.', 'Motion'),
  sw('ky-021', 'KY-021 reed switch module', 'Magnet-operated switch: OUT goes LOW while a magnet is near.', 'Magnet near', true),
  sw('sw-420', 'SW-420 vibration sensor module', 'Spring vibration switch with comparator: OUT goes HIGH while vibrating.', 'Vibration'),
  sw('ky-031', 'KY-031 knock sensor', 'Spring knock switch: OUT goes LOW on a knock.', 'Knock', true),
  sw('xkc-y26', 'XKC-Y26 contactless liquid level sensor', 'Senses liquid through a non-metal tank wall: OUT goes HIGH when liquid is present.', 'Liquid present', false, '#333'),
  sw('t30-level', 'T30 optical liquid level sensor', 'Prism-type level switch: OUT goes HIGH when the tip is in liquid.', 'In liquid', false, '#333'),
  sw('eye-blink', 'Eye-blink IR sensor', 'IR reflective sensor on a glasses frame: OUT goes HIGH while the eye is closed.', 'Eye closed'),
  sw('touch-pad', 'Capacitive touch pad (disk)', 'Single touch electrode with controller: OUT goes HIGH while touched.', 'Touched'),
  sw('metal-detector', 'Metal detector module (induction)', 'Non-contact metal detector: OUT goes LOW when metal is close to the coil.', 'Metal near', true, '#2e7d32'),
];

// ── Mini PIR sensors ────────────────────────────────────────────────────────
function miniPir(type: string, name: string, description: string, vmin: number): ComponentDef {
  return {
    type,
    name,
    category: 'Sensors',
    description,
    width: 40,
    height: 50,
    pins: headerPins(['VCC', 'OUT', 'GND'], 10, 50),
    props: { motion: { type: 'boolean', label: 'Motion detected', default: false } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, ['VCC', 'OUT', 'GND']);
      ctx.add(new Resistor(n.VCC, n.GND, 50_000));
      ctx.add(new Pir(n, n.VCC, n.GND, !!part.props.motion, vmin));
    },
    Render: ({ part, running, setProp }) => (
      <g>
        {[10, 20, 30].map((x) => (
          <path key={x} d={`M${x} 40 V50`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <rect x={2} y={8} width={36} height={32} rx={3} fill="#2e7d32" />
        <g
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            setProp('motion', !part.props.motion);
          }}
        >
          <circle cx={20} cy={18} r={12} fill={part.props.motion ? '#ffecec' : '#f5f5f5'} stroke="#bbb" />
          <circle cx={20} cy={18} r={6} fill="none" stroke="#ddd" />
        </g>
        <text x={20} y={38} fontSize={4} fill="#fff" textAnchor="middle">
          {part.props.motion ? 'MOTION' : 'idle'}
        </text>
      </g>
    ),
  };
}

const MINI_PIRS = [
  miniPir('hc-sr505', 'HC-SR505 mini PIR sensor', 'Tiny PIR: OUT goes HIGH for ~8 s after motion (click the lens to wave a hand).', 4),
  miniPir('am312', 'AM312 micro PIR sensor (3.3 V)', 'Very small 2.7–12 V PIR: OUT goes HIGH on motion.', 2.6),
  miniPir('sr602', 'MH-SR602 mini PIR sensor', 'Low-power mini PIR: OUT goes HIGH on motion.', 3),
];

// Silence unused-import warnings for helpers kept for upcoming parts.
void VoltageSource;

export const SENSORS_4: ComponentDef[] = [...ULTRASONICS, ...WAVE_MODULES, ...ANALOG_MODULES, ...DIGITAL_MODULES, ...MINI_PIRS];
