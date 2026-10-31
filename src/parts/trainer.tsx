// Breadboard trainer kits: a full breadboard plus built-in sources and indicators.
import type { ComponentDef, ElecContext, PinDef } from './types';
import { breadboardFull } from './breadboard';
import { Resistor, VoltageSource, at } from '../sim/solver';
import { FunctionGenerator, type Waveform } from '../sim/devices';
import { formatSI } from '../lib/units';
import { Glow } from './common';

const BB_X = 60;
const BB_Y = 150;
const FONT = "'Pixelify Sans', 'Nunito', sans-serif";
const LCD = "'Cascadia Mono', Consolas, monospace";
const option = (value: string, label = value) => ({ value, label });

/** Breadboard pins and strips, shifted into the kit and prefixed with "bb.". */
const bbPins: PinDef[] = breadboardFull.pins.map((p) => ({ ...p, id: `bb.${p.id}`, x: p.x + BB_X, y: p.y + BB_Y }));
const bbInternal = (breadboardFull.internal ?? []).map((g) => g.map((id) => `bb.${id}`));
const BB = breadboardFull.Render;

/** A pair of linked header sockets; returns pin defs and the internal group. */
function header(id: string, x: number, y: number, label: string, count = 2, ground = false): { pins: PinDef[]; group: string[] } {
  const pins = Array.from({ length: count }, (_, i) => ({ id: `${id}.${i + 1}`, x: x + i * 10, y, label, ground: ground || undefined }));
  return { pins, group: pins.map((p) => p.id) };
}

function Socket({ x, y, count = 2, color = '#222' }: { x: number; y: number; count?: number; color?: string }) {
  return (
    <g>
      <rect x={x - 5} y={y - 5} width={count * 10} height={10} rx={2} fill={color} />
      {Array.from({ length: count }, (_, i) => (
        <rect key={i} x={x - 2 + i * 10} y={y - 2} width={4} height={4} fill="#000" stroke="#d4af37" strokeWidth={0.6} />
      ))}
    </g>
  );
}

const Label = ({ x, y, children, size = 7, fill = '#fff', anchor = 'middle' }: { x: number; y: number; children: React.ReactNode; size?: number; fill?: string; anchor?: 'start' | 'middle' | 'end' }) => (
  <text x={x} y={y} fontSize={size} fill={fill} textAnchor={anchor} fontFamily={FONT}>
    {children}
  </text>
);

function Led({ x, y, on, color = '#ff3b2f' }: { x: number; y: number; on: boolean; color?: string }) {
  return (
    <g>
      {on && <Glow cx={x} cy={y} r={12} color={color} intensity={1} />}
      <circle cx={x} cy={y} r={5} fill={on ? color : '#4a1512'} stroke="#000" />
    </g>
  );
}

/** Drives a node to 0 V or `volts` (relative to earth) through a small resistance. */
const logicOut = (ctx: ElecContext, node: number, high: boolean, volts = 5) => ctx.add(new VoltageSource(node, -1, high ? volts : 0, 50));
/** High-impedance indicator input with a voltage probe. */
function senseInput(ctx: ElecContext, pin: string, name: string) {
  const n = ctx.node(pin);
  ctx.add(new Resistor(n, -1, 1e6));
  ctx.probe(name, (v) => at(v, n));
}

const SEGMENTS = [63, 6, 91, 79, 102, 109, 124, 7, 127, 103, 88, 76, 98, 105, 120, 0];
const SEG_SHAPES = [
  'M19 18 h22 l-3 4 h-16 z',
  'M42 19 l3 3 v17 l-3 2 l-3 -2 v-16 z',
  'M42 43 l3 2 v17 l-3 3 l-3 -4 v-16 z',
  'M19 66 h22 l-3 -4 h-16 z',
  'M18 43 l3 2 v16 l-3 4 l-3 -3 v-17 z',
  'M18 19 l3 3 v16 l-3 2 l-3 -2 v-17 z',
  'M21 40 h18 l3 2 l-3 2 h-18 l-3 -2 z',
];
function Digit({ x, y, value }: { x: number; y: number; value: number | null }) {
  const segs = value === null ? 0 : SEGMENTS[value];
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={8} y={12} width={44} height={60} rx={3} fill="#120807" />
      <g transform="skewX(-6) translate(6 0)">
        {SEG_SHAPES.map((d, i) => (
          <path key={i} d={d} fill={(segs >> i) & 1 ? '#ff3b2f' : '#3a1210'} />
        ))}
      </g>
    </g>
  );
}

// ── Digital IC trainer ──────────────────────────────────────────────────────
const D_W = 760;
const D_H = 560;
const CLOCK_RATES = ['1', '10', '100', '1000'];
const power5 = header('+5V', 30, 70, '+5 V', 4);
const gnd = header('GND', 30, 100, 'Ground', 4, true);
const clk = header('CLK', 220, 100, 'Clock out');
const pulseP = header('P', 350, 100, 'Pulse (high while pressed)');
const pulseN = header('~P', 410, 100, 'Pulse inverted');
const bcdNames = ['D', 'C', 'B', 'A'];
const bcd = [0, 1].flatMap((d) => bcdNames.map((b, i) => header(`${b}${d + 1}`, 520 + d * 110 + i * 20, 120, `Digit ${d + 1} BCD ${b}`, 1)));
const leds = Array.from({ length: 8 }, (_, i) => header(`LED${i + 1}`, 90 + i * 80, 440, `LED indicator ${i + 1}`));
const switches = Array.from({ length: 8 }, (_, i) => header(`SW${i + 1}`, 90 + i * 80, 540, `Logic switch ${i + 1}`));
const digitalHeaders = [power5, gnd, clk, pulseP, pulseN, ...bcd, ...leds, ...switches];

export const digitalTrainer: ComponentDef = {
  type: 'trainer-digital',
  name: 'Digital IC trainer kit',
  category: 'Trainer kits',
  description: 'Breadboard with +5 V, clock, debounced pulser, 2 BCD 7-segment displays, 8 logic switches and 8 LED indicators. GND is earth.',
  width: D_W,
  height: D_H,
  layer: 'base',
  pinLabels: false,
  pins: [...bbPins, ...digitalHeaders.flatMap((h) => h.pins)],
  internal: [...bbInternal, ...digitalHeaders.map((h) => h.group).filter((g) => g.length > 1)],
  props: {
    clock: { type: 'select', label: 'Clock rate', default: '1', options: CLOCK_RATES.map((f) => option(f, formatSI(parseFloat(f), 'Hz'))) },
  },
  electrical(ctx, part) {
    ctx.add(new VoltageSource(ctx.node('+5V.1'), -1, 5, 0.05));
    ctx.add(new FunctionGenerator(ctx.node('CLK.1'), -1, 'square', parseFloat(part.props.clock), 5, 2.5, 0.5));
    ctx.probe('clk', (v) => at(v, ctx.node('CLK.1')));
    const pressed = !!part.props.pulse;
    logicOut(ctx, ctx.node('P.1'), pressed);
    logicOut(ctx, ctx.node('~P.1'), !pressed);
    const sw: string = part.props.switches ?? '00000000';
    for (let i = 1; i <= 8; i++) {
      logicOut(ctx, ctx.node(`SW${i}.1`), sw[i - 1] === '1');
      senseInput(ctx, `LED${i}.1`, `led${i}`);
    }
    for (const d of [1, 2]) for (const b of bcdNames) senseInput(ctx, `${b}${d}.1`, `${b}${d}`);
  },
  Render: ({ part, state, running, setProp }) => {
    const sw: string = part.props.switches ?? '00000000';
    const high = (k: string) => running && (state[k] ?? 0) > 2;
    const digit = (d: number) => (running ? (high(`A${d}`) ? 1 : 0) + (high(`B${d}`) ? 2 : 0) + (high(`C${d}`) ? 4 : 0) + (high(`D${d}`) ? 8 : 0) : null);
    const release = () => setProp('pulse', false);
    return (
      <g>
        <rect x={0} y={0} width={D_W} height={D_H} rx={10} fill="#1f4e79" stroke="#0f2a44" strokeWidth={2} />
        <rect x={6} y={6} width={D_W - 12} height={D_H - 12} rx={8} fill="none" stroke="#5f8fbf" strokeDasharray="4 3" />
        <Label x={D_W / 2} y={24} size={11}>DIGITAL IC TRAINER</Label>

        {/* Power */}
        <rect x={14} y={36} width={150} height={82} rx={5} fill="#173b5e" />
        <Label x={20} y={50} anchor="start" size={7}>POWER</Label>
        <Label x={100} y={73} anchor="start" fill="#ffb4a8">+5 V</Label>
        <Label x={100} y={103} anchor="start" fill="#c8f0d0">GND</Label>
        <Socket x={30} y={70} count={4} color="#b3261e" />
        <Socket x={30} y={100} count={4} color="#222" />
        <Led x={150} y={50} on={running} color="#5dff6a" />

        {/* Clock */}
        <rect x={190} y={36} width={130} height={82} rx={5} fill="#173b5e" />
        <Label x={196} y={50} anchor="start">CLOCK</Label>
        <text x={312} y={70} fontSize={11} fill="#9fd0ff" textAnchor="end" fontFamily={LCD}>
          {formatSI(parseFloat(part.props.clock), 'Hz')}
        </text>
        <Led x={300} y={98} on={high('clk')} color="#ffe14a" />
        <Socket x={220} y={100} />

        {/* Pulser */}
        <rect x={334} y={36} width={150} height={82} rx={5} fill="#173b5e" />
        <Label x={340} y={50} anchor="start">PULSER</Label>
        <g
          {...(running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {})}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            (e.target as Element).setPointerCapture(e.pointerId);
            setProp('pulse', true);
          }}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <rect x={440} y={50} width={30} height={30} rx={4} fill="#333" />
          <circle cx={455} cy={65} r={part.props.pulse ? 9 : 10.5} fill="#d83a32" />
        </g>
        <Label x={355} y={90}>P</Label>
        <Label x={415} y={90}>~P</Label>
        <Socket x={350} y={100} />
        <Socket x={410} y={100} />

        {/* 7-segment displays */}
        <rect x={498} y={36} width={248} height={100} rx={5} fill="#173b5e" />
        <Label x={504} y={50} anchor="start">BCD DISPLAY</Label>
        {[0, 1].map((d) => (
          <g key={d}>
            <Digit x={530 + d * 110} y={30} value={digit(d + 1)} />
            {bcdNames.map((b, i) => (
              <g key={b}>
                <Socket x={520 + d * 110 + i * 20} y={120} count={1} color="#444" />
                <Label x={520 + d * 110 + i * 20} y={110} size={6}>{b}</Label>
              </g>
            ))}
          </g>
        ))}

        {/* Breadboard */}
        <g transform={`translate(${BB_X} ${BB_Y})`}>
          <BB part={part} state={{}} running={running} setProp={setProp} />
        </g>

        {/* LED indicators */}
        <rect x={14} y={380} width={D_W - 28} height={70} rx={5} fill="#173b5e" />
        <Label x={20} y={394} anchor="start">LED INDICATORS</Label>
        {leds.map((_, i) => (
          <g key={i}>
            <Led x={95 + i * 80} y={412} on={high(`led${i + 1}`)} />
            <Label x={130 + i * 80} y={415} size={6}>L{i + 1}</Label>
            <Socket x={90 + i * 80} y={440} />
          </g>
        ))}

        {/* Logic switches */}
        <rect x={14} y={460} width={D_W - 28} height={90} rx={5} fill="#173b5e" />
        <Label x={20} y={474} anchor="start">LOGIC SWITCHES</Label>
        {switches.map((_, i) => {
          const on = sw[i] === '1';
          return (
            <g key={i}>
              <g
                data-interactive
                style={{ cursor: 'pointer' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const next = sw.split('');
                  next[i] = on ? '0' : '1';
                  setProp('switches', next.join(''));
                }}
              >
                <rect x={86 + i * 80} y={482} width={18} height={34} rx={3} fill="#2b2b2b" />
                <rect x={89 + i * 80} y={on ? 485 : 499} width={12} height={14} rx={2} fill={on ? '#5dff6a' : '#bbb'} />
              </g>
              <Label x={125 + i * 80} y={496} size={6}>S{i + 1}</Label>
              <Label x={125 + i * 80} y={506} size={6} fill={on ? '#5dff6a' : '#aaa'}>{on ? 'HI' : 'LO'}</Label>
              <Socket x={90 + i * 80} y={540} />
            </g>
          );
        })}
      </g>
    );
  },
};

// ── Analog trainer ──────────────────────────────────────────────────────────
const A_W = 760;
const A_H = 520;
const pos12 = header('+12V', 30, 70, '+12 V', 3);
const neg12 = header('-12V', 30, 100, '−12 V', 3);
const pos5 = header('A+5V', 30, 130, '+5 V', 3);
const agnd = header('AGND', 100, 130, 'Ground', 3, true);
const vvar = header('VAR', 200, 120, 'Variable 0–15 V');
const fgOut = header('FG', 330, 120, 'Function generator output');
const fgGnd = header('FGND', 380, 120, 'Function generator ground', 2, true);
const vmPlus = header('VM+', 560, 120, 'Voltmeter +', 1);
const vmMinus = header('VM-', 600, 120, 'Voltmeter −', 1);
const pot1 = ['P1.1', 'P1.W', 'P1.2'].map((id, i) => ({ id, x: 120 + i * 10, y: 480, label: `1 kΩ pot ${['end 1', 'wiper', 'end 2'][i]}` }));
const pot2 = ['P2.1', 'P2.W', 'P2.2'].map((id, i) => ({ id, x: 320 + i * 10, y: 480, label: `10 kΩ pot ${['end 1', 'wiper', 'end 2'][i]}` }));
const analogHeaders = [pos12, neg12, pos5, agnd, vvar, fgOut, fgGnd, vmPlus, vmMinus];
const ABB_Y = 160;

export const analogTrainer: ComponentDef = {
  type: 'trainer-analog',
  name: 'Analog trainer kit',
  category: 'Trainer kits',
  description: 'Breadboard with ±12 V, +5 V, variable 0–15 V, function generator, 1 kΩ and 10 kΩ pots and a DC voltmeter. Ground is earth.',
  width: A_W,
  height: A_H,
  layer: 'base',
  pinLabels: false,
  pins: [
    ...breadboardFull.pins.map((p) => ({ ...p, id: `bb.${p.id}`, x: p.x + BB_X, y: p.y + ABB_Y })),
    ...analogHeaders.flatMap((h) => h.pins),
    ...pot1,
    ...pot2,
  ],
  internal: [...bbInternal, ...analogHeaders.map((h) => h.group).filter((g) => g.length > 1)],
  props: {
    vvar: { type: 'range', label: 'Variable supply', default: 5, min: 0, max: 15, step: 0.1, unit: 'V' },
    wave: { type: 'select', label: 'Generator waveform', default: 'sine', options: [option('sine', 'Sine'), option('square', 'Square'), option('triangle', 'Triangle')] },
    freq: { type: 'number', label: 'Generator frequency', default: 1000, unit: 'Hz', min: 0.1, max: 100000 },
    amp: { type: 'number', label: 'Generator amplitude', default: 2, unit: 'Vpp', min: 0, max: 20 },
    pot1: { type: 'range', label: '1 kΩ pot position', default: 0.5, min: 0, max: 1, step: 0.01 },
    pot2: { type: 'range', label: '10 kΩ pot position', default: 0.5, min: 0, max: 1, step: 0.01 },
  },
  electrical(ctx, part) {
    const p = part.props;
    ctx.add(new VoltageSource(ctx.node('+12V.1'), -1, 12, 0.05));
    ctx.add(new VoltageSource(ctx.node('-12V.1'), -1, -12, 0.05));
    ctx.add(new VoltageSource(ctx.node('A+5V.1'), -1, 5, 0.05));
    ctx.add(new VoltageSource(ctx.node('VAR.1'), -1, p.vvar, 0.05));
    ctx.add(new FunctionGenerator(ctx.node('FG.1'), -1, p.wave as Waveform, p.freq, p.amp, 0, 0.5));
    for (const [prefix, ohms, pos] of [
      ['P1', 1000, p.pot1],
      ['P2', 10000, p.pot2],
    ] as const) {
      ctx.add(new Resistor(ctx.node(`${prefix}.1`), ctx.node(`${prefix}.W`), Math.max(ohms * pos, 0.1)));
      ctx.add(new Resistor(ctx.node(`${prefix}.W`), ctx.node(`${prefix}.2`), Math.max(ohms * (1 - pos), 0.1)));
    }
    const vp = ctx.node('VM+.1');
    const vm = ctx.node('VM-.1');
    ctx.add(new Resistor(vp, vm, 10e6));
    ctx.probe('vm', (v) => at(v, vp) - at(v, vm));
  },
  Render: ({ part, state, running, setProp }) => {
    const p = part.props;
    return (
      <g>
        <rect x={0} y={0} width={A_W} height={A_H} rx={10} fill="#2f5d3a" stroke="#18321e" strokeWidth={2} />
        <rect x={6} y={6} width={A_W - 12} height={A_H - 12} rx={8} fill="none" stroke="#7fb58a" strokeDasharray="4 3" />
        <Label x={A_W / 2} y={24} size={11}>ANALOG TRAINER</Label>

        <rect x={14} y={36} width={160} height={110} rx={5} fill="#244a2e" />
        <Label x={20} y={50} anchor="start">DC SUPPLIES</Label>
        <Socket x={30} y={70} count={3} color="#b3261e" />
        <Label x={70} y={73} anchor="start" fill="#ffb4a8">+12 V</Label>
        <Socket x={30} y={100} count={3} color="#1e4fb3" />
        <Label x={70} y={103} anchor="start" fill="#b4ccff">−12 V</Label>
        <Socket x={30} y={130} count={3} color="#b3261e" />
        <Label x={45} y={146} size={6}>+5 V</Label>
        <Socket x={100} y={130} count={3} color="#222" />
        <Label x={115} y={146} size={6}>GND</Label>

        <rect x={186} y={36} width={120} height={110} rx={5} fill="#244a2e" />
        <Label x={192} y={50} anchor="start">VARIABLE</Label>
        <text x={296} y={80} fontSize={14} fill="#ff6b5a" textAnchor="end" fontFamily={LCD}>
          {p.vvar.toFixed(1)}V
        </text>
        <Socket x={200} y={120} color="#b3261e" />

        <rect x={318} y={36} width={220} height={110} rx={5} fill="#244a2e" />
        <Label x={324} y={50} anchor="start">FUNCTION GENERATOR</Label>
        <text x={530} y={72} fontSize={10} fill="#9fe7ff" textAnchor="end" fontFamily={LCD}>
          {p.wave.toUpperCase()} {formatSI(p.freq, 'Hz')}
        </text>
        <text x={530} y={88} fontSize={10} fill="#9fe7ff" textAnchor="end" fontFamily={LCD}>
          {formatSI(p.amp)}Vpp
        </text>
        <Socket x={330} y={120} color="#b3261e" />
        <Label x={335} y={110} size={6}>OUT</Label>
        <Socket x={380} y={120} color="#222" />
        <Label x={385} y={110} size={6}>GND</Label>

        <rect x={550} y={36} width={196} height={110} rx={5} fill="#244a2e" />
        <Label x={556} y={50} anchor="start">DC VOLTMETER</Label>
        <rect x={562} y={58} width={170} height={36} rx={3} fill="#a9b89a" />
        <text x={724} y={84} fontSize={18} fill="#1d2418" textAnchor="end" fontFamily={LCD}>
          {running ? (state.vm ?? 0).toFixed(2) : '- - -'} V
        </text>
        <Socket x={560} y={120} count={1} color="#b3261e" />
        <Label x={575} y={123} size={6} anchor="start">+</Label>
        <Socket x={600} y={120} count={1} color="#222" />
        <Label x={615} y={123} size={6} anchor="start">−</Label>

        <g transform={`translate(${BB_X} ${ABB_Y})`}>
          <BB part={part} state={{}} running={running} setProp={setProp} />
        </g>

        <rect x={14} y={384} width={A_W - 28} height={122} rx={5} fill="#244a2e" />
        {[
          { x: 130, label: '1 kΩ', key: 'pot1' },
          { x: 330, label: '10 kΩ', key: 'pot2' },
        ].map((k) => (
          <g key={k.key}>
            <circle cx={k.x} cy={430} r={20} fill="#ccc" stroke="#777" />
            <line x1={k.x} y1={430} x2={k.x} y2={413} stroke="#333" strokeWidth={3} transform={`rotate(${-135 + p[k.key] * 270} ${k.x} 430)`} />
            <Label x={k.x} y={464}>{k.label}</Label>
            <Socket x={k.x - 10} y={480} count={3} color="#444" />
          </g>
        ))}
        <Label x={540} y={440} size={8} fill="#cfe9d4">Adjust supplies, generator and pots</Label>
        <Label x={540} y={454} size={8} fill="#cfe9d4">in the inspector.</Label>
      </g>
    );
  },
};
