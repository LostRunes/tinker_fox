import { useRef } from 'react';
import type { ComponentDef, PartRenderProps } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { formatSI } from '../lib/units';
import { Glow, LEG, Warning } from './common';

// ── LED ─────────────────────────────────────────────────────────────────────
const LED_COLORS: Record<string, { fill: string; glow: string; vf: number }> = {
  red: { fill: '#e0262b', glow: '#ff4a3d', vf: 1.9 },
  green: { fill: '#2fbf3c', glow: '#5dff6a', vf: 2.1 },
  yellow: { fill: '#f2cf1d', glow: '#fff04a', vf: 2.0 },
  orange: { fill: '#f28b1d', glow: '#ffa64a', vf: 2.0 },
  blue: { fill: '#2b6cf0', glow: '#5c9bff', vf: 3.0 },
  white: { fill: '#e8eef2', glow: '#ffffff', vf: 3.0 },
  purple: { fill: '#9b3ee0', glow: '#c27bff', vf: 3.1 },
};
const LED_MAX_CURRENT = 0.03;

/** Perceived brightness from average forward current. */
const brightness = (amps: number) => Math.min(1, Math.sqrt(Math.max(0, amps) / 0.02));

function LedBody({ fill, glow, level }: { fill: string; glow: string; level: number }) {
  return (
    <>
      {level > 0.01 && <Glow cx={15} cy={18} r={26} color={glow} intensity={level} />}
      <path d="M5 32 V16 A10 10 0 0 1 25 16 V32 Z" fill={fill} opacity={0.55 + level * 0.45} stroke="#0003" />
      {level > 0.01 && <path d="M7 31 V16 A8 8 0 0 1 23 16 V31 Z" fill={glow} opacity={level * 0.7} />}
      <path d="M3 30 h24 v4 h-24 z" fill={fill} opacity={0.8} />
      <path d="M8.5 10 Q 10 7 13 6.5" stroke="#fff" strokeWidth={1.5} fill="none" opacity={0.5} />
    </>
  );
}

export const led: ComponentDef = {
  type: 'led',
  name: 'LED',
  category: 'Basic',
  description: 'Through-hole LED (3, 5, 8 or 10 mm) or SMD 1206. Long leg (A) is the anode.',
  width: 30,
  height: 50,
  pins: [
    { id: 'C', x: 10, y: 50, label: 'Cathode (−)' },
    { id: 'A', x: 20, y: 50, label: 'Anode (+)' },
  ],
  props: {
    color: {
      type: 'select',
      label: 'Colour',
      default: 'red',
      options: Object.keys(LED_COLORS).map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) })),
    },
    size: {
      type: 'select',
      label: 'Size',
      default: '5',
      options: [
        { value: '3', label: '3 mm' },
        { value: '5', label: '5 mm' },
        { value: '8', label: '8 mm' },
        { value: '10', label: '10 mm' },
        { value: 'smd', label: 'SMD 1206' },
      ],
    },
  },
  electrical(ctx, part) {
    const d = new Diode(ctx.node('A'), ctx.node('C'), { vf: LED_COLORS[part.props.color]?.vf ?? 2 });
    ctx.add(d);
    ctx.probe('current', (v) => d.current(v));
  },
  Render: ({ part, state }) => {
    const c = LED_COLORS[part.props.color] ?? LED_COLORS.red;
    const peak = state.currentMax ?? 0;
    const size = part.props.size ?? '5';
    const level = brightness(state.current ?? 0);
    // Body scaled about the leg tops (x 15, y 34) for 3/8/10 mm; SMD is a flat chip on two pads.
    const scale = ({ '3': 0.7, '8': 1.3, '10': 1.55 } as Record<string, number>)[size] ?? 1;
    return (
      <g>
        <path d="M10 34 V50" stroke={LEG} strokeWidth={1.6} />
        <path d="M20 34 V40 L22 43 V50" stroke={LEG} strokeWidth={1.6} fill="none" />
        {size === 'smd' ? (
          <g>
            {level > 0.01 && <Glow cx={15} cy={30} r={18} color={c.glow} intensity={level} />}
            <rect x={5} y={26} width={20} height={9} rx={1} fill="#e8e2c8" stroke="#0003" />
            <rect x={10} y={27.5} width={10} height={6} rx={1} fill={level > 0.01 ? c.glow : c.fill} opacity={0.6 + level * 0.4} />
          </g>
        ) : (
          <g transform={`translate(15 34) scale(${scale}) translate(-15 -34)`}>
            <LedBody fill={c.fill} glow={c.glow} level={level} />
          </g>
        )}
        {peak > LED_MAX_CURRENT && (
          <Warning x={28} y={4} text={`Overcurrent: ${formatSI(peak, 'A')} (max 20 mA). Add a series resistor.`} />
        )}
      </g>
    );
  },
};

// ── RGB LED ─────────────────────────────────────────────────────────────────
export const rgbLed: ComponentDef = {
  type: 'rgb-led',
  name: 'RGB LED',
  category: 'Basic',
  description: '4-pin RGB LED, common cathode or common anode',
  width: 50,
  height: 50,
  pins: [
    { id: 'R', x: 10, y: 50, label: 'Red' },
    { id: 'COM', x: 20, y: 50, label: 'Common' },
    { id: 'G', x: 30, y: 50, label: 'Green' },
    { id: 'B', x: 40, y: 50, label: 'Blue' },
  ],
  props: {
    common: {
      type: 'select',
      label: 'Type',
      default: 'cathode',
      options: [
        { value: 'cathode', label: 'Common cathode' },
        { value: 'anode', label: 'Common anode' },
      ],
    },
  },
  electrical(ctx, part) {
    const com = ctx.node('COM');
    const vf = { R: 1.9, G: 2.9, B: 3.0 } as const;
    for (const ch of ['R', 'G', 'B'] as const) {
      const pin = ctx.node(ch);
      const d = part.props.common === 'anode' ? new Diode(com, pin, { vf: vf[ch] }) : new Diode(pin, com, { vf: vf[ch] });
      ctx.add(d);
      ctx.probe(ch, (v) => d.current(v));
    }
  },
  Render: ({ state }) => {
    const r = brightness(state.R ?? 0);
    const g = brightness(state.G ?? 0);
    const b = brightness(state.B ?? 0);
    const level = Math.max(r, g, b);
    const mix = `rgb(${Math.round(150 + 105 * r)}, ${Math.round(150 + 105 * g)}, ${Math.round(150 + 105 * b)})`;
    const glow = `#${[r, g, b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
    return (
      <g>
        {[10, 20, 30, 40].map((x) => (
          <path key={x} d={`M${x} 34 V50`} stroke={LEG} strokeWidth={1.6} />
        ))}
        <g transform="translate(10 0)">
          {level > 0.01 && <Glow cx={15} cy={18} r={28} color={glow} intensity={level} />}
          <path d="M5 32 V16 A10 10 0 0 1 25 16 V32 Z" fill={level > 0.01 ? mix : '#e6e9ec'} opacity={0.85} stroke="#0003" />
          <path d="M3 30 h24 v4 h-24 z" fill="#d8dde2" />
        </g>
      </g>
    );
  },
};

// ── Resistor ────────────────────────────────────────────────────────────────
const BAND_COLORS = ['#000', '#7b4a12', '#d32f2f', '#f57c00', '#fbc02d', '#388e3c', '#1e63c4', '#7b1fa2', '#808080', '#fff'];
const GOLD = '#c9a43a';
const SILVER = '#c0c0c0';

function bands(ohms: number): string[] {
  if (!(ohms > 0)) return [BAND_COLORS[0], BAND_COLORS[0], BAND_COLORS[0], GOLD];
  let exp = Math.floor(Math.log10(ohms)) - 1;
  let digits = Math.round(ohms / 10 ** exp);
  if (digits >= 100) {
    digits = Math.round(digits / 10);
    exp++;
  }
  const mult = exp === -1 ? GOLD : exp === -2 ? SILVER : BAND_COLORS[Math.max(0, Math.min(9, exp))];
  return [BAND_COLORS[Math.floor(digits / 10)], BAND_COLORS[digits % 10], mult, GOLD];
}

export const resistor: ComponentDef = {
  type: 'resistor',
  name: 'Resistor',
  pinLabels: false,
  category: 'Basic',
  description: 'Fixed resistor, ¼ W',
  width: 60,
  height: 20,
  pins: [
    { id: '1', x: 10, y: 10 },
    { id: '2', x: 50, y: 10 },
  ],
  props: { resistance: { type: 'number', label: 'Resistance', default: 220, unit: 'Ω', min: 0.01 } },
  electrical(ctx, part) {
    const r = new Resistor(ctx.node('1'), ctx.node('2'), part.props.resistance);
    ctx.add(r);
    ctx.probe('current', (v) => r.current(v));
  },
  Render: ({ part }) => {
    const b = bands(part.props.resistance);
    return (
      <g>
        <path d="M10 10 H50" stroke={LEG} strokeWidth={1.6} />
        <rect x={17} y={5} width={26} height={10} rx={4} fill="#dcc596" stroke="#b39f74" strokeWidth={0.6} />
        {b.map((c, i) => (
          <rect key={i} x={[21, 25, 29, 37][i]} y={5.3} width={2.4} height={9.4} fill={c} />
        ))}
        <title>{formatSI(part.props.resistance, 'Ω')}</title>
      </g>
    );
  },
};

// ── Push button ─────────────────────────────────────────────────────────────
const CAP_COLORS: Record<string, string> = {
  red: '#d83a32',
  green: '#2e9e44',
  blue: '#2f63c9',
  yellow: '#e8c22a',
  black: '#2a2a2a',
  white: '#eeeeee',
};

/** Stops the canvas from treating this pointer as a drag. */
const interactive = (running: boolean) => (running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {});

export const pushbutton: ComponentDef = {
  type: 'pushbutton',
  name: 'Push button',
  category: 'Basic',
  description: '6 mm tactile switch. Pins on the same side are always connected.',
  width: 40,
  height: 50,
  pins: [
    { id: '1.l', x: 10, y: 10, label: '1 (left)' },
    { id: '2.l', x: 10, y: 40, label: '1 (left)' },
    { id: '1.r', x: 30, y: 10, label: '2 (right)' },
    { id: '2.r', x: 30, y: 40, label: '2 (right)' },
  ],
  internal: [
    ['1.l', '2.l'],
    ['1.r', '2.r'],
  ],
  props: {
    color: {
      type: 'select',
      label: 'Cap colour',
      default: 'red',
      options: Object.keys(CAP_COLORS).map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) })),
    },
  },
  electrical(ctx, part) {
    if (part.props.pressed) ctx.add(new Resistor(ctx.node('1.l'), ctx.node('1.r'), 0.05));
  },
  Render: ({ part, running, setProp }) => {
    const pressed = !!part.props.pressed;
    const release = () => setProp('pressed', false);
    return (
      <g>
        {[10, 30].map((x) => (
          <path key={x} d={`M${x} 10 V14 M${x} 36 V40`} stroke={LEG} strokeWidth={1.6} />
        ))}
        <rect x={5} y={13} width={30} height={24} rx={2} fill="#3a3a3a" stroke="#222" />
        <g
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            (e.target as Element).setPointerCapture(e.pointerId);
            setProp('pressed', true);
          }}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <circle cx={20} cy={25} r={pressed ? 7.5 : 8.5} fill={CAP_COLORS[part.props.color] ?? CAP_COLORS.red} stroke="#0004" />
          <circle cx={18} cy={23} r={3} fill="#fff" opacity={pressed ? 0.1 : 0.25} />
        </g>
      </g>
    );
  },
};

// ── Slide switch ────────────────────────────────────────────────────────────
export const slideSwitch: ComponentDef = {
  type: 'slide-switch',
  name: 'Slide switch',
  category: 'Basic',
  description: 'SPDT slide switch. Middle pin is common.',
  width: 40,
  height: 30,
  pins: [
    { id: '1', x: 10, y: 30 },
    { id: '2', x: 20, y: 30, label: 'Common' },
    { id: '3', x: 30, y: 30 },
  ],
  props: { position: { type: 'select', label: 'Position', default: 'left', options: [{ value: 'left', label: 'Left (1–2)' }, { value: 'right', label: 'Right (2–3)' }] } },
  electrical(ctx, part) {
    const other = part.props.position === 'right' ? '3' : '1';
    ctx.add(new Resistor(ctx.node('2'), ctx.node(other), 0.05));
  },
  Render: ({ part, running, setProp }) => {
    const right = part.props.position === 'right';
    return (
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('position', right ? 'left' : 'right');
        }}
      >
        {[10, 20, 30].map((x) => (
          <path key={x} d={`M${x} 20 V30`} stroke={LEG} strokeWidth={1.6} />
        ))}
        <rect x={2} y={4} width={36} height={16} rx={1.5} fill="#2d63b8" stroke="#1d3f75" />
        <rect x={8} y={8} width={24} height={8} rx={1} fill="#1d3f75" />
        <rect x={right ? 20 : 8} y={6} width={12} height={12} rx={1.5} fill="#e9e9e9" stroke="#999" />
      </g>
    );
  },
};

// ── Potentiometer ───────────────────────────────────────────────────────────
function PotRender({ part, running, setProp }: PartRenderProps) {
  const value: number = part.props.value;
  const drag = useRef<{ y: number; v: number } | null>(null);
  const angle = -135 + value * 270;
  return (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 40 V50`} stroke={LEG} strokeWidth={1.6} />
      ))}
      <rect x={3} y={6} width={34} height={36} rx={3} fill="#2f5fa8" stroke="#1d3f75" />
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const v = Math.max(0, Math.min(1, drag.current.v + (drag.current.y - e.clientY) / 150));
          setProp('value', Math.round(v * 1000) / 1000);
        }}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('value', Math.max(0, Math.min(1, Math.round((value - Math.sign(e.deltaY) * 0.02) * 100) / 100)));
        }}
      >
        <circle cx={20} cy={24} r={13} fill="#d9d9d9" stroke="#999" />
        <circle cx={20} cy={24} r={9} fill="#bdbdbd" />
        <line x1={20} y1={24} x2={20} y2={13} stroke="#333" strokeWidth={2.2} strokeLinecap="round" transform={`rotate(${angle} 20 24)`} />
      </g>
    </g>
  );
}

export const potentiometer: ComponentDef = {
  type: 'potentiometer',
  name: 'Potentiometer',
  category: 'Basic',
  description: 'Rotary potentiometer. Drag the knob up/down while simulating.',
  width: 40,
  height: 50,
  pins: [
    { id: '1', x: 10, y: 50, label: 'End 1' },
    { id: 'W', x: 20, y: 50, label: 'Wiper' },
    { id: '2', x: 30, y: 50, label: 'End 2' },
  ],
  props: {
    resistance: { type: 'number', label: 'Resistance', default: 10000, unit: 'Ω', min: 1 },
    value: { type: 'range', label: 'Position', default: 0.5, min: 0, max: 1, step: 0.001 },
  },
  electrical(ctx, part) {
    const r = part.props.resistance;
    const v = part.props.value;
    ctx.add(new Resistor(ctx.node('1'), ctx.node('W'), Math.max(r * v, 0.1)));
    ctx.add(new Resistor(ctx.node('W'), ctx.node('2'), Math.max(r * (1 - v), 0.1)));
  },
  Render: PotRender,
};

// ── Buzzer ──────────────────────────────────────────────────────────────────
export const buzzer: ComponentDef = {
  type: 'buzzer',
  name: 'Buzzer',
  category: 'Basic',
  description: 'Piezo buzzer. Active buzzers beep on DC; passive ones play tone().',
  width: 40,
  height: 50,
  pins: [
    { id: '-', x: 10, y: 50, label: '−' },
    { id: '+', x: 30, y: 50, label: '+' },
  ],
  props: {
    kind: {
      type: 'select',
      label: 'Type',
      default: 'passive',
      options: [
        { value: 'passive', label: 'Passive (tone)' },
        { value: 'active', label: 'Active (DC beep)' },
      ],
    },
  },
  electrical(ctx) {
    const plus = ctx.node('+');
    const minus = ctx.node('-');
    ctx.add(new Resistor(plus, minus, 150));
    ctx.probe('voltage', (v) => (plus < 0 ? 0 : v[plus]) - (minus < 0 ? 0 : v[minus]), { edges: 2 });
  },
  Render: ({ state }) => {
    const sounding = (state.voltageFreq ?? 0) > 20 || (state.voltage ?? 0) > 2;
    return (
      <g>
        <path d="M10 36 V50 M30 36 V50" stroke={LEG} strokeWidth={1.6} />
        <circle cx={20} cy={20} r={18} fill="#1d1d1d" stroke="#000" />
        <circle cx={20} cy={20} r={3} fill="#444" />
        <text x={8} y={10} fontSize={7} fill="#bbb" fontFamily="sans-serif">
          +
        </text>
        {sounding && (
          <path d="M42 10 q6 10 0 20 M47 6 q9 14 0 28" stroke="#888" strokeWidth={1.3} fill="none" />
        )}
      </g>
    );
  },
};

// ── Photoresistor (LDR) ─────────────────────────────────────────────────────
export const ldr: ComponentDef = {
  type: 'ldr',
  name: 'Photoresistor (LDR)',
  category: 'Sensors',
  description: 'GL5528 light-dependent resistor. Set light level in the inspector.',
  width: 40,
  height: 40,
  pins: [
    { id: '1', x: 10, y: 40 },
    { id: '2', x: 30, y: 40 },
  ],
  props: { lux: { type: 'range', label: 'Light (lux)', default: 300, min: 0, max: 2000, step: 1, unit: 'lx' } },
  electrical(ctx, part) {
    const lux = Math.max(part.props.lux, 0.01);
    const ohms = Math.min(1e6, 15000 * Math.pow(lux / 10, -0.7));
    ctx.add(new Resistor(ctx.node('1'), ctx.node('2'), ohms));
  },
  Render: ({ part }) => (
    <g>
      <path d="M10 26 V40 M30 26 V40" stroke={LEG} strokeWidth={1.6} />
      <circle cx={20} cy={16} r={12} fill="#f3e3b5" stroke="#b9a46d" />
      <path d="M12 12 h16 v3 h-16 v3 h16 v3 h-16" stroke="#c0392b" strokeWidth={1.4} fill="none" />
      <title>{`${part.props.lux} lux`}</title>
    </g>
  ),
};

// ── Batteries ───────────────────────────────────────────────────────────────
/** Coin / button cell in the 50×80 battery box: silver disc showing its "+" face, with a "−" tab
 *  from the back (pin at x = 10) and a "+" tab welded on the face (pin at x = 40), both on y = 0. */
export function CoinCell({ label, volts }: { label: string; volts: number }) {
  return (
    <g>
      <path d="M10 0 V30" stroke={LEG} strokeWidth={1.6} />
      <rect x={6} y={14} width={8} height={18} rx={1} fill="#9aa" stroke="#0004" strokeWidth={0.5} />
      <circle cx={25} cy={48} r={23} fill="#8d969e" stroke="#5f676e" />
      <circle cx={25} cy={48} r={20.5} fill="#d3d8dc" stroke="#9aa3aa" strokeWidth={0.8} />
      <path d="M40 0 V12" stroke={LEG} strokeWidth={1.6} />
      <path d="M36 8 H44 V22 L34 34 L28 30 L36 20 Z" fill="#b8c0c6" stroke="#6f777e" strokeWidth={0.6} />
      <circle cx={33} cy={29} r={1} fill="#7d858c" />
      <text x={20} y={46} fontSize={9} fill="#555" textAnchor="middle" fontWeight="bold" fontFamily="sans-serif">+</text>
      <text x={25} y={56} fontSize={label.length > 5 ? 6 : 7} fill="#333" textAnchor="middle" fontWeight="bold" fontFamily="sans-serif">
        {label}
      </text>
      <text x={25} y={63} fontSize={5} fill="#555" textAnchor="middle" fontFamily="sans-serif">
        {volts}V
      </text>
      <text x={4} y={8} fontSize={6} fill="#555" textAnchor="middle" fontFamily="sans-serif">−</text>
      <text x={47} y={8} fontSize={6} fill="#555" textAnchor="middle" fontFamily="sans-serif">+</text>
    </g>
  );
}

function battery(type: string, name: string, volts: number, rInternal: number, color: string, coin = false): ComponentDef {
  return {
    type,
    name,
    category: 'Power',
    description: `${volts} V cell, ${rInternal} Ω internal resistance`,
    width: 50,
    height: 80,
    pins: [
      { id: '-', x: 10, y: 0, label: '−' },
      { id: '+', x: 40, y: 0, label: '+' },
    ],
    electrical(ctx) {
      ctx.add(new VoltageSource(ctx.node('+'), ctx.node('-'), volts, rInternal));
    },
    Render: () => (coin ? <CoinCell label={name.split(' ')[0]} volts={volts} /> : (
      <g>
        <rect x={6} y={0} width={8} height={8} rx={1} fill="#9aa" />
        <rect x={36} y={0} width={8} height={8} rx={1} fill="#9aa" />
        <rect x={2} y={8} width={46} height={72} rx={4} fill={color} stroke="#0005" />
        <text x={25} y={50} fontSize={13} fill="#fff" textAnchor="middle" fontWeight="bold" fontFamily="sans-serif">
          {volts}V
        </text>
        <text x={10} y={22} fontSize={10} fill="#fff" textAnchor="middle" fontFamily="sans-serif">−</text>
        <text x={40} y={22} fontSize={10} fill="#fff" textAnchor="middle" fontFamily="sans-serif">+</text>
      </g>
    )),
  };
}

export const battery9v = battery('battery-9v', '9V battery', 9, 1.5, '#2c3e50');
export const batteryAA2 = battery('battery-2aa', '2× AA battery pack', 3, 0.3, '#1f6f43');
export const batteryLiion = battery('battery-18650', '18650 Li-ion cell', 3.7, 0.08, '#7a2fb0');
export const batteryAA = battery('battery-aa', 'AA cell', 1.5, 0.15, '#c0392b');
export const batteryCoin = battery('battery-cr2032', 'CR2032 coin cell', 3, 15, '#8d969e', true);
