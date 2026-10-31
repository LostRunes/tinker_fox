// Miscellany: bare 8×8 LED matrix (1088AS), WS2811 12 V addressable strip, 940 nm IR LED,
// UBECs and the Mega2560 Pro (mini) board.
import type { ComponentDef } from './types';
import { Diode } from '../sim/solver';
import { useViews } from '../sim/traces';
import { LEG } from './common';
import { arduinoMega } from './arduino';
import { NeoPixel } from './modules/displays';
import { converter } from './modules/power';
import { nodesOf } from './modules/sensors';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;

// ── Bare 8×8 LED matrix ─────────────────────────────────────────────────────
const ROWS = Array.from({ length: 8 }, (_, i) => `R${i + 1}`);
const COLS = Array.from({ length: 8 }, (_, i) => `C${i + 1}`);
export const ledMatrix8x8: ComponentDef = {
  type: 'led-matrix-8x8',
  name: '8×8 LED dot matrix (1088AS, bare)',
  category: 'Displays',
  description: '64 LEDs in a row/column grid (16 pins): with row-anode wiring an LED lights when its row is high and its column low. Scan one row at a time with resistors on the columns, or drive it through a MAX7219.',
  width: 100,
  height: 110,
  pins: [...ROWS.map((id, i) => ({ id, x: 10 + i * 10, y: 110 })), ...COLS.map((id, i) => ({ id, x: 10 + i * 10, y: 0 }))],
  props: {
    wiring: { type: 'select', label: 'Wiring', default: 'row-anode', options: [option('row-anode', 'Rows = anodes (1088AS)'), option('row-cathode', 'Rows = cathodes (1088BS)')] },
    color: { type: 'select', label: 'Colour', default: '#ff3020', options: [option('#ff3020', 'Red'), option('#30ff50', 'Green'), option('#4aa8ff', 'Blue')] },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, [...ROWS, ...COLS]);
    const rowAnode = part.props.wiring !== 'row-cathode';
    ROWS.forEach((r, i) =>
      COLS.forEach((c, j) => {
        const d = rowAnode ? new Diode(n[r], n[c], { vf: 1.9 }) : new Diode(n[c], n[r], { vf: 1.9 });
        ctx.add(d);
        ctx.probe(`${i}${j}`, (v) => d.current(v));
      }),
    );
  },
  Render: ({ part, state }) => (
    <g>
      {[...ROWS, ...COLS].map((_, k) => (
        <path key={k} d={k < 8 ? `M${10 + k * 10} 100 V110` : `M${10 + (k - 8) * 10} 0 V10`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={2} y={10} width={96} height={90} rx={2} fill="#141414" />
      {ROWS.map((_, i) =>
        COLS.map((_, j) => {
          const lit = (state[`${i}${j}`] ?? 0) > 2e-4;
          return <circle key={`${i}${j}`} cx={15 + j * 10} cy={20 + i * 10} r={3.8} fill={lit ? part.props.color : '#2a1210'} />;
        }),
      )}
    </g>
  ),
};

// ── WS2811 12 V strip ───────────────────────────────────────────────────────
export const ws2811Strip: ComponentDef = {
  type: 'ws2811-12v',
  name: 'WS2811 12 V addressable strip (10 ICs)',
  category: 'Displays',
  description: '12 V strip where each WS2811 IC drives a group of 3 LEDs (one "pixel" per group), WS2812 timing. Works with Adafruit_NeoPixel / FastLED (usually NEO_BRG or NEO_RGB order — set it to match).',
  width: 220,
  height: 40,
  pins: [
    { id: 'GND', x: 0, y: 10 },
    { id: 'VCC', x: 0, y: 20, label: '+12V' },
    { id: 'DIN', x: 0, y: 30 },
  ],
  electrical(ctx) {
    const n = nodesOf(ctx, ['GND', 'VCC', 'DIN']);
    const dev = new NeoPixel(n, n.VCC, n.GND, 10, [1.5, 3]);
    const st = ctx.state('px', () => ({ colors: null as Uint32Array | null }));
    if (st.colors?.length === 10) dev.colors.set(st.colors);
    st.colors = dev.colors;
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    const colors: number[] = view?.colors ?? [];
    return (
      <g>
        <rect x={6} y={4} width={212} height={32} rx={2} fill="#f2f2f2" stroke="#bbb" />
        {Array.from({ length: 10 }, (_, i) => {
          // Shown in arrival order as R, G, B (most WS2811 strips are RGB; set the library order to match).
          const c = colors[i] ?? 0;
          const [r, g, b] = [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
          const lit = r + g + b > 0;
          return [0, 1, 2].map((k) => <rect key={`${i}${k}`} x={10 + i * 21 + k * 6.5} y={14} width={5} height={10} rx={1} fill={lit ? `rgb(${r},${g},${b})` : '#f6eccf'} stroke="#ccc" />);
        })}
        <text x={110} y={34} fontSize={4} textAnchor="middle" fontFamily={FONT}>
          WS2811 12V
        </text>
      </g>
    );
  },
};

// ── IR LED ──────────────────────────────────────────────────────────────────
export const irLed: ComponentDef = {
  type: 'ir-led',
  name: 'IR LED 940 nm (5 mm)',
  category: 'Basic',
  description: 'Infrared emitter for remote controls (≈ 1.2 V drop, up to 50 mA continuous). Invisible to the eye — the simulator shows a faint violet tint when it carries current. Drive it at 38 kHz with IRremote.',
  width: 30,
  height: 50,
  pins: [
    { id: 'C', x: 10, y: 50, label: 'Cathode (−)' },
    { id: 'A', x: 20, y: 50, label: 'Anode (+)' },
  ],
  electrical(ctx) {
    const d = new Diode(ctx.node('A'), ctx.node('C'), { vf: 1.2, iRef: 0.02 });
    ctx.add(d);
    ctx.probe('current', (v) => d.current(v));
  },
  Render: ({ state }) => {
    const on = (state.current ?? 0) > 0.001;
    return (
      <g>
        <path d="M10 34 V50 M20 34 V40 L22 43 V50" stroke={LEG} strokeWidth={1.6} fill="none" />
        <path d="M5 32 V16 A10 10 0 0 1 25 16 V32 Z" fill={on ? '#7e57c2' : '#4a4a6a'} opacity={0.85} stroke="#0003" />
        <path d="M3 30 h24 v4 h-24 z" fill="#4a4a6a" />
      </g>
    );
  },
};

// ── UBECs ───────────────────────────────────────────────────────────────────
const UBECS = [
  converter({ type: 'ubec-5v', name: 'UBEC 5 V (3 A)', mode: 'buck', range: [5, 5], def: 5, vinMin: 6, amps: 3, color: '#212121', fixed: true }),
  converter({ type: 'ubec-6v', name: 'UBEC 6 V (5 A)', mode: 'buck', range: [6, 6], def: 6, vinMin: 7, amps: 5, color: '#212121', fixed: true }),
  converter({ type: 'ubec-12v', name: 'UBEC 12 V (3 A)', mode: 'buck', range: [12, 12], def: 12, vinMin: 13.5, amps: 3, color: '#212121', fixed: true }),
];

// ── Mega2560 Pro (mini) ─────────────────────────────────────────────────────
const MegaRender = arduinoMega.Render;
export const mega2560Pro: ComponentDef = {
  ...arduinoMega,
  type: 'mega2560-pro',
  name: 'Mega2560 Pro (mini)',
  description: `Compact ATmega2560 board (CH340): the same pins, peripherals and sketches as the Mega 2560. ${arduinoMega.description}`,
  Render: (props) => (
    <g>
      <MegaRender {...props} />
      <rect x={60} y={40} width={110} height={16} rx={2} fill="#000000aa" />
      <text x={115} y={51} fontSize={8} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        MEGA2560 PRO
      </text>
    </g>
  ),
};

export const MISC_2: ComponentDef[] = [ledMatrix8x8, ws2811Strip, irLed, ...UBECS, mega2560Pro];
