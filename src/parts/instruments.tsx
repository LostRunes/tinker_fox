import type { ComponentDef, PartRenderProps, PropSpec } from './types';
import { Resistor, VoltageSource, at } from '../sim/solver';
import { BenchSupply, FunctionGenerator, type Waveform, waveValue } from '../sim/devices';
import { useTraces } from '../sim/traces';
import { formatSI } from '../lib/units';

const LCD_FONT = "'Cascadia Mono', Consolas, ui-monospace, monospace";
const option = (value: string, label = value) => ({ value, label });
const interactive = (running: boolean) => (running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {});

/** Banana-jack terminal with a label above it; the pin is at (x, y). */
function Terminal({ x, y, color, label }: { x: number; y: number; color: string; label: string }) {
  return (
    <g>
      <text x={x} y={y - 11} fontSize={5.5} fill="#ccc" textAnchor="middle" fontFamily="sans-serif">
        {label}
      </text>
      <circle cx={x} cy={y - 3} r={5.5} fill={color} stroke="#0008" />
      <circle cx={x} cy={y - 3} r={2.2} fill="#222" />
    </g>
  );
}

// ── Digital multimeter ──────────────────────────────────────────────────────
const DMM_MODES = [
  option('dcv', 'V⎓ DC volts'),
  option('acv', 'V~ AC volts (RMS)'),
  option('dca', 'A⎓ DC current'),
  option('ohm', 'Ω Resistance'),
];
const OHM_REF = 1000;
const OHM_V = 1;

function dmmReading(mode: string, s: Record<string, number>): [string, string] {
  if (mode === 'acv') {
    const rms = Math.sqrt(Math.max(0, (s.v2 ?? 0) - (s.v ?? 0) ** 2));
    return [fmt(rms), 'V AC'];
  }
  if (mode === 'dca') return [fmt(s.i ?? 0), 'A'];
  if (mode === 'ohm') {
    const vm = s.vm ?? OHM_V;
    const r = (OHM_REF * vm) / (OHM_V - vm);
    return r > 40e6 || r < 0 ? ['O.L', 'Ω'] : [fmt(r), 'Ω'];
  }
  return [fmt(s.v ?? 0), 'V DC'];
}

/** Four significant digits with an SI prefix, e.g. 4.982 / 12.00m. */
function fmt(v: number) {
  if (Math.abs(v) < 1e-9) return '0.000';
  const s = formatSI(Math.abs(v) >= 1e-6 ? parseFloat(v.toPrecision(4)) : 0);
  return s;
}

export const multimeter: ComponentDef = {
  type: 'multimeter',
  name: 'Digital multimeter',
  category: 'Instruments',
  pinLabels: false,
  description: 'Measures DC/AC voltage, current and resistance. Click the dial to change mode.',
  width: 100,
  height: 170,
  pins: [
    { id: 'COM', x: 25, y: 170, label: 'COM (−)' },
    { id: 'V', x: 50, y: 170, label: 'V/Ω (+)' },
    { id: 'A', x: 75, y: 170, label: 'A (+)' },
  ],
  props: { mode: { type: 'select', label: 'Mode', default: 'dcv', options: DMM_MODES } },
  electrical(ctx, part) {
    const com = ctx.node('COM');
    const vin = ctx.node('V');
    const ain = ctx.node('A');
    const mode = part.props.mode;
    if (mode === 'dca') {
      const shunt = new Resistor(ain, com, 0.01);
      ctx.add(shunt);
      ctx.probe('i', (v) => shunt.current(v));
    } else if (mode === 'ohm') {
      ctx.add(new VoltageSource(vin, com, OHM_V, OHM_REF));
      ctx.probe('vm', (v) => at(v, vin) - at(v, com));
    } else {
      ctx.add(new Resistor(vin, com, 10e6));
      ctx.probe('v', (v) => at(v, vin) - at(v, com));
      ctx.probe('v2', (v) => (at(v, vin) - at(v, com)) ** 2);
    }
  },
  Render: ({ part, state, running, setProp }) => {
    const mode: string = part.props.mode;
    const [value, unit] = running ? dmmReading(mode, state) : ['- - - -', ''];
    const idx = DMM_MODES.findIndex((m) => m.value === mode);
    const short = ['V⎓', 'V~', 'A⎓', 'Ω'];
    return (
      <g>
        <rect x={0} y={0} width={100} height={170} rx={10} fill="#f2b320" stroke="#b98510" />
        <rect x={6} y={6} width={88} height={158} rx={7} fill="#2b2b2b" />
        <rect x={12} y={12} width={76} height={36} rx={3} fill="#a9b89a" stroke="#000" />
        <text x={84} y={34} fontSize={14} fill="#1d2418" textAnchor="end" fontFamily={LCD_FONT}>
          {value}
        </text>
        <text x={84} y={44} fontSize={6} fill="#1d2418" textAnchor="end" fontFamily={LCD_FONT}>
          {unit}
        </text>
        <g
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            setProp('mode', DMM_MODES[(idx + 1) % DMM_MODES.length].value);
          }}
        >
          <circle cx={50} cy={100} r={28} fill="#444" stroke="#111" />
          <circle cx={50} cy={100} r={20} fill="#1b1b1b" />
          <line
            x1={50}
            y1={100}
            x2={50}
            y2={83}
            stroke="#f2b320"
            strokeWidth={3}
            strokeLinecap="round"
            transform={`rotate(${-60 + idx * 40} 50 100)`}
          />
          {short.map((s, i) => {
            const a = ((-60 + i * 40 - 90) * Math.PI) / 180;
            return (
              <text key={s} x={50 + Math.cos(a) * 36} y={100 + Math.sin(a) * 36 + 2} fontSize={6} fill={i === idx ? '#f2b320' : '#bbb'} textAnchor="middle" fontFamily="sans-serif">
                {s}
              </text>
            );
          })}
        </g>
        <Terminal x={25} y={162} color="#222" label="COM" />
        <Terminal x={50} y={162} color="#d32f2f" label="VΩ" />
        <Terminal x={75} y={162} color="#d32f2f" label="A" />
      </g>
    );
  },
};

// ── Bench power supply ──────────────────────────────────────────────────────
export const powerSupply: ComponentDef = {
  type: 'power-supply',
  name: 'DC power supply',
  category: 'Instruments',
  pinLabels: false,
  description: 'Adjustable bench supply, 0–30 V, with current limit (CV/CC).',
  width: 200,
  height: 120,
  pins: [
    { id: 'GND', x: 120, y: 120, label: 'Earth' , ground: true },
    { id: '-', x: 150, y: 120, label: '−' },
    { id: '+', x: 180, y: 120, label: '+' },
  ],
  props: {
    voltage: { type: 'range', label: 'Voltage', default: 5, min: 0, max: 30, step: 0.1, unit: 'V' },
    limit: { type: 'range', label: 'Current limit', default: 1, min: 0, max: 5, step: 0.01, unit: 'A' },
    on: { type: 'boolean', label: 'Output on', default: true },
  },
  electrical(ctx, part) {
    const p = ctx.node('+');
    const m = ctx.node('-');
    if (!part.props.on) return;
    const psu = new BenchSupply(p, m, part.props.voltage, part.props.limit);
    ctx.add(psu);
    ctx.probe('v', (v) => at(v, p) - at(v, m));
    ctx.probe('i', (v) => psu.output(v));
    ctx.probe('cc', () => (psu.cc ? 1 : 0));
  },
  Render: ({ part, state, running, setProp }) => {
    const on = running && part.props.on;
    const cc = (state.cc ?? 0) > 0.5;
    return (
      <g>
        <rect x={0} y={0} width={200} height={120} rx={6} fill="#d9dde2" stroke="#9aa1a9" />
        <rect x={8} y={8} width={184} height={50} rx={3} fill="#1b1d20" />
        <text x={64} y={40} fontSize={17} fill={on ? '#ff5b4a' : '#4a2b28'} textAnchor="end" fontFamily={LCD_FONT}>
          {on ? (state.v ?? 0).toFixed(2) : '0.00'}
        </text>
        <text x={67} y={40} fontSize={8} fill="#ff5b4a" fontFamily={LCD_FONT}>V</text>
        <text x={150} y={40} fontSize={17} fill={on ? '#5ef07a' : '#24452b'} textAnchor="end" fontFamily={LCD_FONT}>
          {on ? Math.max(0, state.i ?? 0).toFixed(3) : '0.000'}
        </text>
        <text x={153} y={40} fontSize={8} fill="#5ef07a" fontFamily={LCD_FONT}>A</text>
        <circle cx={176} cy={22} r={3} fill={on && !cc ? '#5ef07a' : '#333'} />
        <text x={182} y={24} fontSize={5} fill="#aaa" fontFamily="sans-serif">CV</text>
        <circle cx={176} cy={36} r={3} fill={on && cc ? '#ff5b4a' : '#333'} />
        <text x={182} y={38} fontSize={5} fill="#aaa" fontFamily="sans-serif">CC</text>
        <text x={14} y={53} fontSize={5} fill="#777" fontFamily="sans-serif">
          SET {part.props.voltage.toFixed(1)} V · LIMIT {part.props.limit.toFixed(2)} A
        </text>
        {[
          { x: 30, v: part.props.voltage / 30, label: 'VOLTAGE' },
          { x: 75, v: part.props.limit / 5, label: 'CURRENT' },
        ].map((k) => (
          <g key={k.label}>
            <circle cx={k.x} cy={88} r={14} fill="#2a2a2a" stroke="#111" />
            <line x1={k.x} y1={88} x2={k.x} y2={77} stroke="#eee" strokeWidth={2} transform={`rotate(${-135 + k.v * 270} ${k.x} 88)`} />
            <text x={k.x} y={112} fontSize={5} fill="#555" textAnchor="middle" fontFamily="sans-serif">{k.label}</text>
          </g>
        ))}
        <g
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            setProp('on', !part.props.on);
          }}
        >
          <rect x={92} y={78} width={18} height={18} rx={2} fill={part.props.on ? '#22a95a' : '#666'} />
          <text x={101} y={104} fontSize={5} fill="#555" textAnchor="middle" fontFamily="sans-serif">OUTPUT</text>
        </g>
        <Terminal x={120} y={112} color="#2e9e44" label="GND" />
        <Terminal x={150} y={112} color="#222" label="−" />
        <Terminal x={180} y={112} color="#d32f2f" label="+" />
      </g>
    );
  },
};

// ── Function generator ──────────────────────────────────────────────────────
const WAVES = [option('sine', 'Sine'), option('square', 'Square'), option('triangle', 'Triangle'), option('sawtooth', 'Sawtooth')];

function WaveIcon({ wave, x, y }: { wave: Waveform; x: number; y: number }) {
  const pts = Array.from({ length: 41 }, (_, i) => `${x + i * 0.75},${y - waveValue(wave, (i / 40) % 1, 0.5) * 6}`).join(' ');
  return <polyline points={pts} fill="none" stroke="#7fd4ff" strokeWidth={1.2} />;
}

export const functionGenerator: ComponentDef = {
  type: 'function-generator',
  name: 'Function generator',
  category: 'Instruments',
  pinLabels: false,
  description: 'Sine, square, triangle and sawtooth output; 50 Ω source.',
  width: 200,
  height: 110,
  pins: [
    { id: 'COM', x: 150, y: 110, label: 'COM (earth)', ground: true },
    { id: 'OUT', x: 180, y: 110, label: 'Output' },
  ],
  props: {
    wave: { type: 'select', label: 'Waveform', default: 'sine', options: WAVES },
    frequency: { type: 'number', label: 'Frequency', default: 1000, unit: 'Hz', min: 0.01, max: 1e6 },
    amplitude: { type: 'number', label: 'Amplitude', default: 5, unit: 'Vpp', min: 0, max: 20 },
    offset: { type: 'number', label: 'DC offset', default: 0, unit: 'V', min: -10, max: 10 },
    duty: { type: 'range', label: 'Duty cycle (square)', default: 0.5, min: 0.01, max: 0.99, step: 0.01 },
  },
  electrical(ctx, part) {
    const p = part.props;
    ctx.add(new FunctionGenerator(ctx.node('OUT'), ctx.node('COM'), p.wave, p.frequency, p.amplitude, p.offset, p.duty));
  },
  Render: ({ part, running }) => {
    const p = part.props;
    return (
      <g>
        <rect x={0} y={0} width={200} height={110} rx={6} fill="#3a4250" stroke="#20252d" />
        <rect x={8} y={8} width={124} height={44} rx={3} fill="#0d1a24" />
        <WaveIcon wave={p.wave} x={14} y={22} />
        <text x={126} y={26} fontSize={12} fill="#7fd4ff" textAnchor="end" fontFamily={LCD_FONT}>
          {formatSI(p.frequency, 'Hz')}
        </text>
        <text x={14} y={46} fontSize={7} fill="#7fd4ff" fontFamily={LCD_FONT}>
          {formatSI(p.amplitude)}Vpp {p.offset ? `${p.offset > 0 ? '+' : ''}${formatSI(p.offset)}V` : ''}
          {p.wave === 'square' ? ` ${Math.round(p.duty * 100)}%` : ''}
        </text>
        <circle cx={168} cy={30} r={16} fill="#20252d" stroke="#111" />
        <circle cx={168} cy={30} r={11} fill="#555c66" />
        <circle cx={186} cy={10} r={3} fill={running ? '#5ef07a' : '#222'} />
        {['SIN', 'SQR', 'TRI', 'SAW'].map((w, i) => (
          <g key={w}>
            <rect x={10 + i * 30} y={62} width={24} height={12} rx={2} fill={WAVES[i].value === p.wave ? '#7fd4ff' : '#5b6472'} />
            <text x={22 + i * 30} y={70} fontSize={5} fill="#111" textAnchor="middle" fontFamily="sans-serif">{w}</text>
          </g>
        ))}
        <Terminal x={150} y={102} color="#222" label="COM" />
        <Terminal x={180} y={102} color="#d32f2f" label="OUT" />
      </g>
    );
  },
};

// ── Oscilloscope ────────────────────────────────────────────────────────────
const seq125 = (from: number, to: number) => {
  const out: number[] = [];
  for (let e = from; e <= to; e++) for (const m of [1, 2, 5]) out.push(parseFloat((m * 10 ** e).toPrecision(3)));
  return out;
};
const TIME_DIVS = seq125(-6, 0).filter((v) => v <= 1);
const VOLT_DIVS = seq125(-2, 1).filter((v) => v <= 10);
const selectOf = (label: string, values: number[], unit: string, def: number): PropSpec => ({
  type: 'select',
  label,
  default: String(def),
  options: values.map((v) => option(String(v), `${formatSI(v, unit)}/div`)),
});

const SCREEN = { x: 14, y: 14, w: 200, h: 160 };
const CH_COLORS = ['#ffe14a', '#4ad8ff'];

function tracePath(data: Float32Array, vdiv: number) {
  const cy = SCREEN.y + SCREEN.h / 2;
  const sy = (v: number) => cy - (v / vdiv) * 20;
  let d = '';
  for (let i = 0; i < data.length; i += 3) {
    const x = (SCREEN.x + data[i] * SCREEN.w).toFixed(1);
    d += `${i ? 'L' : 'M'}${x} ${sy(data[i + 1]).toFixed(1)}`;
    if (data[i + 2] !== data[i + 1]) d += `L${x} ${sy(data[i + 2]).toFixed(1)}`;
  }
  return d;
}

function ScopeRender({ part, state, running }: PartRenderProps) {
  const trace = useTraces((s) => s.traces.get(part.id));
  const p = part.props;
  const vdivs = [parseFloat(p.ch1Div), parseFloat(p.ch2Div)];
  const clip = `scope-clip-${part.id}`;
  const freq = state.ch1Freq ?? 0;
  return (
    <g>
      <rect x={0} y={0} width={320} height={230} rx={8} fill="#2d3138" stroke="#16191d" />
      <rect x={SCREEN.x - 4} y={SCREEN.y - 4} width={SCREEN.w + 8} height={SCREEN.h + 8} rx={3} fill="#0b0f0c" />
      <defs>
        <clipPath id={clip}>
          <rect x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h} />
        </clipPath>
      </defs>
      <g stroke="#1f3a2a" strokeWidth={0.5}>
        {Array.from({ length: 11 }, (_, i) => (
          <line key={`v${i}`} x1={SCREEN.x + i * 20} y1={SCREEN.y} x2={SCREEN.x + i * 20} y2={SCREEN.y + SCREEN.h} />
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <line key={`h${i}`} x1={SCREEN.x} y1={SCREEN.y + i * 20} x2={SCREEN.x + SCREEN.w} y2={SCREEN.y + i * 20} />
        ))}
      </g>
      <line x1={SCREEN.x} y1={SCREEN.y + 80} x2={SCREEN.x + SCREEN.w} y2={SCREEN.y + 80} stroke="#2f5a40" strokeWidth={0.7} />
      <line x1={SCREEN.x + 100} y1={SCREEN.y} x2={SCREEN.x + 100} y2={SCREEN.y + SCREEN.h} stroke="#2f5a40" strokeWidth={0.7} />
      {running && trace && (
        <g clipPath={`url(#${clip})`} fill="none" strokeWidth={1.1} strokeLinejoin="round">
          {trace.channels.map((data, c) => (
            <path key={c} d={tracePath(data, vdivs[c])} stroke={CH_COLORS[c]} />
          ))}
        </g>
      )}
      <g fontSize={6} fontFamily={LCD_FONT}>
        <text x={SCREEN.x + 2} y={SCREEN.y + 8} fill={CH_COLORS[0]}>CH1 {formatSI(vdivs[0], 'V')}</text>
        <text x={SCREEN.x + 52} y={SCREEN.y + 8} fill={CH_COLORS[1]}>CH2 {formatSI(vdivs[1], 'V')}</text>
        <text x={SCREEN.x + SCREEN.w - 2} y={SCREEN.y + 8} fill="#ddd" textAnchor="end">
          {formatSI(parseFloat(p.timeDiv), 's')}/div
        </text>
        <text x={SCREEN.x + 2} y={SCREEN.y + SCREEN.h - 3} fill="#9ab">
          {running ? (trace?.triggered ? "Trig'd" : p.trigMode === 'auto' ? 'Auto' : 'Wait') : 'Stopped'}
        </text>
        {running && freq > 0 && (
          <text x={SCREEN.x + SCREEN.w - 2} y={SCREEN.y + SCREEN.h - 3} fill={CH_COLORS[0]} textAnchor="end">
            f={formatSI(freq, 'Hz')}
          </text>
        )}
      </g>
      {running && (
        <path
          d={`M${SCREEN.x + SCREEN.w} ${SCREEN.y + 80 - (p.trigLevel / vdivs[p.trigSource === 'ch2' ? 1 : 0]) * 20} l5 -3 v6 z`}
          fill={CH_COLORS[p.trigSource === 'ch2' ? 1 : 0]}
        />
      )}
      <text x={267} y={22} fontSize={9} fill="#ddd" textAnchor="middle" fontFamily="sans-serif" fontWeight="bold">
        DSO
      </text>
      {[
        { x: 245, y: 55, label: 'TIME' },
        { x: 290, y: 55, label: 'TRIG' },
        { x: 245, y: 110, label: 'CH1' },
        { x: 290, y: 110, label: 'CH2' },
      ].map((k) => (
        <g key={k.label}>
          <circle cx={k.x} cy={k.y} r={13} fill="#1d2025" stroke="#0e1013" />
          <circle cx={k.x} cy={k.y} r={9} fill="#4a5059" />
          <text x={k.x} y={k.y + 22} fontSize={5} fill="#aaa" textAnchor="middle" fontFamily="sans-serif">
            {k.label}
          </text>
        </g>
      ))}
      <rect x={232} y={150} width={78} height={42} rx={3} fill="#24272d" />
      <Terminal x={250} y={222} color={CH_COLORS[0]} label="CH1" />
      <Terminal x={275} y={222} color={CH_COLORS[1]} label="CH2" />
      <Terminal x={300} y={222} color="#222" label="GND" />
    </g>
  );
}

export const oscilloscope: ComponentDef = {
  type: 'oscilloscope',
  name: 'Oscilloscope (DSO)',
  category: 'Instruments',
  pinLabels: false,
  description: '2-channel digital storage oscilloscope with edge trigger. Probe ground is earth.',
  width: 320,
  height: 230,
  pins: [
    { id: 'CH1', x: 250, y: 230, label: 'Channel 1' },
    { id: 'CH2', x: 275, y: 230, label: 'Channel 2' },
    { id: 'GND', x: 300, y: 230, label: 'Probe ground (earth)', ground: true },
  ],
  props: {
    timeDiv: selectOf('Time base', TIME_DIVS, 's', 0.001),
    ch1Div: selectOf('CH1 scale', VOLT_DIVS, 'V', 1),
    ch2Div: selectOf('CH2 scale', VOLT_DIVS, 'V', 1),
    trigSource: { type: 'select', label: 'Trigger source', default: 'ch1', options: [option('ch1', 'CH1'), option('ch2', 'CH2')] },
    trigLevel: { type: 'number', label: 'Trigger level', default: 1, unit: 'V', min: -100, max: 100 },
    trigEdge: { type: 'select', label: 'Trigger edge', default: 'rising', options: [option('rising', 'Rising ↑'), option('falling', 'Falling ↓')] },
    trigMode: { type: 'select', label: 'Trigger mode', default: 'auto', options: [option('auto', 'Auto'), option('normal', 'Normal')] },
  },
  electrical(ctx, part) {
    const p = part.props;
    const gnd = ctx.node('GND');
    const ch1 = ctx.node('CH1');
    const ch2 = ctx.node('CH2');
    ctx.add(new Resistor(ch1, gnd, 1e6));
    ctx.add(new Resistor(ch2, gnd, 1e6));
    const trigCh = p.trigSource === 'ch2' ? 1 : 0;
    ctx.scope({
      channels: [
        [ch1, gnd],
        [ch2, gnd],
      ],
      window: parseFloat(p.timeDiv) * 10,
      trigger: { channel: trigCh, level: p.trigLevel, edge: p.trigEdge, mode: p.trigMode },
    });
    ctx.probe('ch1', (v) => at(v, ch1) - at(v, gnd), { edges: p.trigSource === 'ch1' ? p.trigLevel : 0 });
  },
  Render: ScopeRender,
};
