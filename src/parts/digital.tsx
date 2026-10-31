import type { ComponentDef, PartRenderProps, PropSpec } from './types';
import { Diode, Resistor, at } from '../sim/solver';
import { FunctionGenerator } from '../sim/devices';
import { useTraces } from '../sim/traces';
import { formatSI } from '../lib/units';
import { Glow, LEG } from './common';
import { dipPins } from './packages';

const option = (value: string, label = value) => ({ value, label });
const LCD_FONT = "'Cascadia Mono', Consolas, ui-monospace, monospace";
const LED_TINTS: Record<string, { on: string; off: string; vf: number }> = {
  red: { on: '#ff3b2f', off: '#4a1512', vf: 1.9 },
  green: { on: '#3dff6a', off: '#123a1c', vf: 2.1 },
  yellow: { on: '#ffe14a', off: '#3d3410', vf: 2.0 },
  blue: { on: '#4aa8ff', off: '#10243d', vf: 3.0 },
  white: { on: '#ffffff', off: '#3a3a3a', vf: 3.0 },
};
const level = (amps: number) => Math.min(1, Math.sqrt(Math.max(0, amps) / 0.01));

// ── 7-segment display ───────────────────────────────────────────────────────
const SEG_ORDER = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];

/** Segment shapes inside a 30 × 44 box (x 15–45, y 18–62). */
const SEG_SHAPES: Record<string, string> = {
  a: 'M19 18 h22 l-3 4 h-16 z',
  b: 'M42 19 l3 3 v17 l-3 2 l-3 -2 v-16 z',
  c: 'M42 43 l3 2 v17 l-3 3 l-3 -4 v-16 z',
  d: 'M19 66 h22 l-3 -4 h-16 z',
  e: 'M18 43 l3 2 v16 l-3 4 l-3 -3 v-17 z',
  f: 'M18 19 l3 3 v16 l-3 2 l-3 -2 v-17 z',
  g: 'M21 40 h18 l3 2 l-3 2 h-18 l-3 -2 z',
};

export const sevenSegment: ComponentDef = {
  type: 'seven-segment',
  name: '7-segment display',
  category: 'Displays',
  description: '0.56" single digit. Pins: top g f COM a b, bottom e d COM c dp. Use a resistor per segment.',
  width: 60,
  height: 80,
  pins: [
    { id: 'e', x: 10, y: 70 },
    { id: 'd', x: 20, y: 70 },
    { id: 'COM.2', x: 30, y: 70, label: 'Common' },
    { id: 'c', x: 40, y: 70 },
    { id: 'dp', x: 50, y: 70, label: 'Decimal point' },
    { id: 'b', x: 50, y: 10 },
    { id: 'a', x: 40, y: 10 },
    { id: 'COM.1', x: 30, y: 10, label: 'Common' },
    { id: 'f', x: 20, y: 10 },
    { id: 'g', x: 10, y: 10 },
  ],
  internal: [['COM.1', 'COM.2']],
  props: {
    common: { type: 'select', label: 'Type', default: 'cathode', options: [option('cathode', 'Common cathode'), option('anode', 'Common anode')] },
    color: { type: 'select', label: 'Colour', default: 'red', options: Object.keys(LED_TINTS).map((c) => option(c, c[0].toUpperCase() + c.slice(1))) },
  },
  electrical(ctx, part) {
    const com = ctx.node('COM.1');
    const vf = LED_TINTS[part.props.color]?.vf ?? 1.9;
    for (const seg of SEG_ORDER) {
      const pin = ctx.node(seg);
      const d = part.props.common === 'anode' ? new Diode(com, pin, { vf }) : new Diode(pin, com, { vf });
      ctx.add(d);
      ctx.probe(seg, (v) => d.current(v));
    }
  },
  Render: ({ part, state }) => {
    const tint = LED_TINTS[part.props.color] ?? LED_TINTS.red;
    return (
      <g>
        {[10, 20, 30, 40, 50].map((x) => (
          <path key={x} d={`M${x} 10 V14 M${x} 66 V70`} stroke={LEG} strokeWidth={1.6} />
        ))}
        <rect x={4} y={13} width={52} height={54} rx={2} fill="#1b1b1b" stroke="#000" />
        <g transform="translate(-2 0) skewX(-6) translate(4 0)">
          {Object.entries(SEG_SHAPES).map(([seg, d]) => {
            const l = level(state[seg] ?? 0);
            return <path key={seg} d={d} fill={l > 0.02 ? tint.on : tint.off} opacity={l > 0.02 ? 0.35 + 0.65 * l : 1} />;
          })}
        </g>
        <circle cx={49} cy={63} r={2.2} fill={level(state.dp ?? 0) > 0.02 ? tint.on : tint.off} />
      </g>
    );
  },
};

// ── LED bar graph ───────────────────────────────────────────────────────────
const BAR_ANODES = Array.from({ length: 10 }, (_, i) => `A${i + 1}`);
const BAR_CATHODES = Array.from({ length: 10 }, (_, i) => `K${10 - i}`);
export const ledBarGraph: ComponentDef = {
  type: 'led-bar',
  name: 'LED bar graph (10)',
  category: 'Displays',
  description: '10 LEDs in a DIP-20 package: anodes on the bottom row, cathodes on the top.',
  width: 110,
  height: 50,
  pins: dipPins([...BAR_ANODES, ...BAR_CATHODES]),
  props: { color: { type: 'select', label: 'Colour', default: 'red', options: Object.keys(LED_TINTS).map((c) => option(c, c[0].toUpperCase() + c.slice(1))) } },
  electrical(ctx, part) {
    const vf = LED_TINTS[part.props.color]?.vf ?? 1.9;
    for (let i = 1; i <= 10; i++) {
      const d = new Diode(ctx.node(`A${i}`), ctx.node(`K${i}`), { vf });
      ctx.add(d);
      ctx.probe(`s${i}`, (v) => d.current(v));
    }
  },
  Render: ({ part, state }) => {
    const tint = LED_TINTS[part.props.color] ?? LED_TINTS.red;
    return (
      <g>
        {Array.from({ length: 10 }, (_, i) => (
          <path key={i} d={`M${10 + i * 10} 8 V14 M${10 + i * 10} 36 V42`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <rect x={3} y={13} width={104} height={24} rx={2} fill="#222" />
        {Array.from({ length: 10 }, (_, i) => {
          const l = level(state[`s${i + 1}`] ?? 0);
          return <rect key={i} x={7 + i * 10} y={16} width={6} height={18} rx={1} fill={l > 0.02 ? tint.on : tint.off} opacity={l > 0.02 ? 0.4 + 0.6 * l : 1} />;
        })}
      </g>
    );
  },
};

// ── DIP switch ──────────────────────────────────────────────────────────────
const DIP_BOTTOM = Array.from({ length: 8 }, (_, i) => `${i + 1}`);
const DIP_TOP = Array.from({ length: 8 }, (_, i) => `${8 - i}'`);
export const dipSwitch: ComponentDef = {
  type: 'dip-switch-8',
  name: 'DIP switch (8-way)',
  category: 'Basic',
  description: 'Switch n connects bottom pin n to the top pin above it. Click a switch to toggle.',
  width: 90,
  height: 50,
  pins: dipPins([...DIP_BOTTOM, ...DIP_TOP]),
  electrical(ctx, part) {
    const bits: string = part.props.state ?? '00000000';
    for (let i = 1; i <= 8; i++) if (bits[i - 1] === '1') ctx.add(new Resistor(ctx.node(`${i}`), ctx.node(`${i}'`), 0.05));
  },
  Render: ({ part, setProp }) => {
    const bits: string = part.props.state ?? '00000000';
    return (
      <g>
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d={`M${10 + i * 10} 8 V14 M${10 + i * 10} 36 V42`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <rect x={3} y={13} width={84} height={24} rx={2} fill="#c62828" />
        {Array.from({ length: 8 }, (_, i) => {
          const on = bits[i] === '1';
          return (
            <g
              key={i}
              data-interactive
              style={{ cursor: 'pointer' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                const next = bits.split('');
                next[i] = on ? '0' : '1';
                setProp('state', next.join(''));
              }}
            >
              <rect x={7 + i * 10} y={16} width={6} height={18} rx={1} fill="#f3f3f3" />
              <rect x={7.5 + i * 10} y={on ? 17 : 25} width={5} height={8} rx={1} fill="#555" />
              <text x={10 + i * 10} y={40} fontSize={3.5} fill="#fff" textAnchor="middle">
                {i + 1}
              </text>
            </g>
          );
        })}
        <text x={6} y={22} fontSize={4} fill="#fff" fontFamily="sans-serif">ON</text>
      </g>
    );
  },
};

// ── Clock generator module ──────────────────────────────────────────────────
const CLOCK_RATES = [0.5, 1, 2, 5, 10, 50, 100, 1000, 10000, 100000];
export const clockModule: ComponentDef = {
  type: 'clock-generator',
  name: 'Clock generator',
  category: 'Signal sources',
  description: 'Square-wave logic clock (0 V / VCC). GND is earth.',
  width: 70,
  height: 50,
  pinLabels: false,
  pins: [
    { id: 'GND', x: 20, y: 50, label: 'GND', ground: true },
    { id: 'CLK', x: 50, y: 50, label: 'Clock out' },
  ],
  props: {
    frequency: { type: 'select', label: 'Frequency', default: '1', options: CLOCK_RATES.map((f) => option(String(f), formatSI(f, 'Hz'))) },
    voltage: { type: 'select', label: 'Logic level', default: '5', options: [option('5', '5 V'), option('3.3', '3.3 V')] },
  },
  electrical(ctx, part) {
    const out = ctx.node('CLK');
    const gnd = ctx.node('GND');
    const v = parseFloat(part.props.voltage);
    ctx.add(new FunctionGenerator(out, gnd, 'square', parseFloat(part.props.frequency), v, v / 2, 0.5));
    ctx.probe('out', (x) => at(x, out) - at(x, gnd));
  },
  Render: ({ part, state, running }) => {
    const high = running && (state.out ?? 0) > parseFloat(part.props.voltage) / 2;
    return (
      <g>
        <path d="M20 40 V50 M50 40 V50" stroke={LEG} strokeWidth={1.6} />
        <rect x={2} y={2} width={66} height={40} rx={4} fill="#1e5aa8" stroke="#123a6e" />
        <text x={8} y={15} fontSize={7} fill="#fff" fontFamily={LCD_FONT}>CLK</text>
        <text x={62} y={15} fontSize={7} fill="#cfe3ff" textAnchor="end" fontFamily={LCD_FONT}>
          {formatSI(parseFloat(part.props.frequency), 'Hz')}
        </text>
        <path d="M8 32 h8 v-8 h8 v8 h8 v-8 h8 v8 h8" stroke="#9fd0ff" strokeWidth={1.4} fill="none" />
        {high && <Glow cx={60} cy={30} r={8} color="#5dff6a" intensity={1} />}
        <circle cx={60} cy={30} r={3} fill={high ? '#5dff6a' : '#183a22'} />
        <text x={20} y={39} fontSize={4.5} fill="#cfe3ff" textAnchor="middle">GND</text>
        <text x={50} y={39} fontSize={4.5} fill="#cfe3ff" textAnchor="middle">OUT</text>
      </g>
    );
  },
};

// ── Logic analyser ──────────────────────────────────────────────────────────
const LA_CH = Array.from({ length: 8 }, (_, i) => `D${i}`);
const LA_COLORS = ['#ff5d5d', '#ffa64a', '#ffe14a', '#5dff6a', '#4ad8ff', '#7c8cff', '#d07bff', '#ffffff'];
const seq125 = (from: number, to: number) => {
  const out: number[] = [];
  for (let e = from; e <= to; e++) for (const m of [1, 2, 5]) out.push(parseFloat((m * 10 ** e).toPrecision(3)));
  return out;
};
const LA_SCREEN = { x: 30, y: 16, w: 280, h: 176 };

function AnalyzerRender({ part, running }: PartRenderProps) {
  const trace = useTraces((s) => s.traces.get(part.id));
  const thr = part.props.threshold;
  const rowH = LA_SCREEN.h / 8;
  return (
    <g>
      <rect x={0} y={0} width={320} height={230} rx={8} fill="#26302b" stroke="#141a17" />
      <rect x={LA_SCREEN.x - 4} y={LA_SCREEN.y - 4} width={LA_SCREEN.w + 8} height={LA_SCREEN.h + 8} rx={3} fill="#0a0f0c" />
      {LA_CH.map((ch, i) => (
        <g key={ch}>
          <text x={8} y={LA_SCREEN.y + rowH * i + rowH / 2 + 2} fontSize={6} fill={LA_COLORS[i]} fontFamily={LCD_FONT}>
            {ch}
          </text>
          <line x1={LA_SCREEN.x} x2={LA_SCREEN.x + LA_SCREEN.w} y1={LA_SCREEN.y + rowH * (i + 1)} y2={LA_SCREEN.y + rowH * (i + 1)} stroke="#17241c" strokeWidth={0.5} />
        </g>
      ))}
      {Array.from({ length: 11 }, (_, i) => (
        <line key={i} x1={LA_SCREEN.x + i * 28} x2={LA_SCREEN.x + i * 28} y1={LA_SCREEN.y} y2={LA_SCREEN.y + LA_SCREEN.h} stroke="#17241c" strokeWidth={0.5} />
      ))}
      {running &&
        trace?.channels.map((data, c) => {
          const top = LA_SCREEN.y + rowH * c + 4;
          const bottom = LA_SCREEN.y + rowH * (c + 1) - 4;
          let d = '';
          let prevY: number | null = null;
          for (let i = 0; i < data.length; i += 3) {
            const x = LA_SCREEN.x + Math.max(0, Math.min(1, data[i])) * LA_SCREEN.w;
            const hi = data[i + 2] > thr;
            const lo = data[i + 1] <= thr;
            const y = hi && !lo ? top : bottom;
            if (prevY === null) d += `M${x.toFixed(1)} ${y}`;
            else {
              if (y !== prevY) d += `L${x.toFixed(1)} ${prevY}L${x.toFixed(1)} ${y}`;
              else d += `L${x.toFixed(1)} ${y}`;
              if (hi && lo) d += `M${x.toFixed(1)} ${top}L${x.toFixed(1)} ${bottom}M${x.toFixed(1)} ${y}`;
            }
            prevY = y;
          }
          return <path key={c} d={d} stroke={LA_COLORS[c]} strokeWidth={1} fill="none" />;
        })}
      <text x={LA_SCREEN.x + LA_SCREEN.w} y={LA_SCREEN.y - 6} fontSize={6} fill="#ccc" textAnchor="end" fontFamily={LCD_FONT}>
        {formatSI(parseFloat(part.props.timeDiv), 's')}/div · thr {thr} V · {running ? (trace?.triggered ? "Trig'd" : 'Auto') : 'Stopped'}
      </text>
      <text x={LA_SCREEN.x} y={LA_SCREEN.y - 6} fontSize={7} fill="#8fe3a0" fontFamily="sans-serif" fontWeight="bold">
        LOGIC ANALYZER
      </text>
      {[...LA_CH, 'GND'].map((ch, i) => (
        <g key={ch}>
          <rect x={52 + i * 27} y={206} width={16} height={18} rx={2} fill="#111" />
          <circle cx={60 + i * 27} cy={220} r={3} fill={ch === 'GND' ? '#222' : LA_COLORS[i]} stroke="#000" />
          <text x={60 + i * 27} y={212} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily={LCD_FONT}>
            {ch}
          </text>
        </g>
      ))}
    </g>
  );
}

const timeDivSpec: PropSpec = {
  type: 'select',
  label: 'Time base',
  default: '0.001',
  options: seq125(-6, 0).filter((v) => v <= 1).map((v) => option(String(v), `${formatSI(v, 's')}/div`)),
};

export const logicAnalyzer: ComponentDef = {
  type: 'logic-analyzer',
  name: 'Logic analyzer (8 ch)',
  category: 'Instruments',
  pinLabels: false,
  description: '8-channel digital timing view with edge trigger. GND is earth.',
  width: 320,
  height: 230,
  pins: [...LA_CH, 'GND'].map((id, i) => ({ id, x: 60 + i * 27, y: 230, label: id === 'GND' ? 'Ground (earth)' : `Channel ${id}`, ground: id === 'GND' || undefined })),
  props: {
    timeDiv: timeDivSpec,
    threshold: { type: 'number', label: 'Threshold', default: 1.5, unit: 'V', min: 0.1, max: 20 },
    trigChannel: { type: 'select', label: 'Trigger channel', default: '0', options: LA_CH.map((c, i) => option(String(i), c)) },
    trigEdge: { type: 'select', label: 'Trigger edge', default: 'rising', options: [option('rising', 'Rising ↑'), option('falling', 'Falling ↓')] },
    trigMode: { type: 'select', label: 'Trigger mode', default: 'auto', options: [option('auto', 'Auto'), option('normal', 'Normal')] },
  },
  electrical(ctx, part) {
    const gnd = ctx.node('GND');
    const channels = LA_CH.map((c) => {
      const n = ctx.node(c);
      ctx.add(new Resistor(n, gnd, 1e6));
      return [n, gnd] as [number, number];
    });
    const p = part.props;
    ctx.scope({
      channels,
      window: parseFloat(p.timeDiv) * 10,
      trigger: { channel: parseInt(p.trigChannel, 10), level: p.threshold, edge: p.trigEdge, mode: p.trigMode },
    });
  },
  Render: AnalyzerRender,
};
