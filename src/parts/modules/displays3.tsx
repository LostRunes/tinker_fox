// Segment displays: bare multiplexed 2/4/6-digit 7-segment blocks, the TM1638 "LED&KEY" board
// (8 digits, 8 LEDs, 8 keys; TM1638plus library) and the MAX7219 8-digit module (LedControl).
import type { ComponentDef } from '../types';
import { PinDevice } from '../../sim/device';
import { Diode, Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';
import { FONT, interactive, nodesOf } from './sensors';
import { Max7219, SEG7 } from './displays';

const option = (value: string, label = value) => ({ value, label });
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;
const SEGS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
const TINTS: Record<string, { on: string; off: string; vf: number }> = {
  red: { on: '#ff3b2f', off: '#3a1210', vf: 1.9 },
  green: { on: '#3dff6a', off: '#123a1c', vf: 2.1 },
  blue: { on: '#4aa8ff', off: '#10243d', vf: 3.0 },
  white: { on: '#ffffff', off: '#3a3a3a', vf: 3.0 },
  yellow: { on: '#ffe14a', off: '#3d3410', vf: 2.0 },
};

/** One digit drawn from a segment mask in a…g, dp bit order (bit 0 = a). */
function Digit({ x, y, mask, on, off, opacity = 1 }: { x: number; y: number; mask: number; on: string; off: string; opacity?: number }) {
  return (
    <g transform={`translate(${x} ${y}) skewX(-6)`}>
      {SEG7.map((path, s) => {
        const lit = (mask >> s) & 1;
        return <path key={s} d={path} fill={lit ? on : off} opacity={lit ? opacity : 1} />;
      })}
      <circle cx={17.5} cy={23} r={1.4} fill={(mask >> 7) & 1 ? on : off} opacity={(mask >> 7) & 1 ? opacity : 1} />
    </g>
  );
}

// ── Multiplexed multi-digit 7-segment ───────────────────────────────────────
/** 4-digit 12-pin layout used by 5641AS / SR410568 parts: pin 1 bottom-left … pin 12 top-left. */
const FOUR_BOTTOM = ['e', 'd', 'dp', 'c', 'g', 'D4'];
const FOUR_TOP = ['D1', 'a', 'f', 'D2', 'D3', 'b'];

function multiDigit(count: 2 | 4 | 6): ComponentDef {
  const digits = Array.from({ length: count }, (_, i) => `D${i + 1}`);
  const [bottom, top] = count === 4 ? [FOUR_BOTTOM, FOUR_TOP] : [SEGS, digits];
  const width = Math.max(bottom.length, top.length) * 10 + 20;
  const bodyW = Math.max(width - 8, count * 22 + 8);
  const w = Math.max(width, bodyW + 8);
  return {
    type: `seven-segment-${count}`,
    name: `${count}-digit 7-segment display`,
    category: 'Displays',
    description:
      `${count} multiplexed digits sharing segment pins a–g, dp; D1–D${count} are the digit commons. Light one digit at a time (SevSeg library or your own scan loop) with a resistor per segment.` +
      (count === 4 ? ' Pinout as 5641AS/SR410568: bottom e d dp c g D4, top D1 a f D2 D3 b.' : ''),
    width: w,
    height: 90,
    pins: [...bottom.map((id, i) => ({ id, x: 10 + i * 10, y: 90 })), ...top.map((id, i) => ({ id, x: 10 + i * 10, y: 0 }))],
    props: {
      common: { type: 'select', label: 'Type', default: 'cathode', options: [option('cathode', 'Common cathode'), option('anode', 'Common anode')] },
      color: { type: 'select', label: 'Colour', default: 'red', options: Object.keys(TINTS).map((c) => option(c, c[0].toUpperCase() + c.slice(1))) },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, [...SEGS, ...digits]);
      const vf = TINTS[part.props.color]?.vf ?? 1.9;
      digits.forEach((dg, k) => {
        for (const seg of SEGS) {
          const d = part.props.common === 'anode' ? new Diode(n[dg], n[seg], { vf }) : new Diode(n[seg], n[dg], { vf });
          ctx.add(d);
          ctx.probe(`${k}${seg}`, (v) => d.current(v));
        }
      });
    },
    Render: ({ part, state }) => {
      const tint = TINTS[part.props.color] ?? TINTS.red;
      return (
        <g>
          {[...bottom.map((_, i) => `M${10 + i * 10} 80 V90`), ...top.map((_, i) => `M${10 + i * 10} 0 V10`)].map((d) => (
            <path key={d} d={d} stroke={LEG} strokeWidth={1.4} />
          ))}
          <rect x={4} y={10} width={w - 8} height={70} rx={2} fill="#1b1b1b" />
          {digits.map((_, k) => {
            // Multiplexed: a segment counts as lit once its average current is a fraction of a mA.
            const mask = SEGS.reduce((m, seg, s) => m | (((state[`${k}${seg}`] ?? 0) > 2e-4 ? 1 : 0) << s), 0);
            return <Digit key={k} x={10 + k * ((w - 20) / count) + ((w - 20) / count - 20) / 2} y={32} mask={mask} on={tint.on} off={tint.off} />;
          })}
        </g>
      );
    },
  };
}

// ── TM1638 LED&KEY ──────────────────────────────────────────────────────────
class TM1638 extends PinDevice {
  private active = false;
  private first = true;
  private bits = 0;
  private byte = 0;
  private reading = false;
  private readPos = -1;
  private keyBytes = [0, 0, 0, 0];
  private fixed = false;
  private addr = 0;
  on = false;
  brightness = 2;
  version = 0;
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly mem: Uint8Array,
    readonly keys: number,
  ) {
    super(nodes, vcc, gnd, { inputs: ['STB', 'CLK', 'DIO'], outputs: ['DIO'], openDrain: ['DIO'], pullUps: { DIO: 10_000 }, vmin: 3 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'STB') {
      this.active = !level;
      this.first = true;
      this.bits = 0;
      this.byte = 0;
      if (this.reading) {
        this.reading = false;
        this.drive('DIO', 'z');
        this.flush();
      }
      return;
    }
    if (pin !== 'CLK' || !this.active) return;
    if (this.reading) {
      // Key data changes on falling CLK; the MCU samples while CLK is high.
      if (!level && ++this.readPos < 32) {
        const bit = (this.keyBytes[this.readPos >> 3] >> (this.readPos & 7)) & 1;
        this.drive('DIO', bit ? 'z' : false);
        this.flush();
      }
      return;
    }
    if (!level) return;
    this.byte |= (this.level('DIO') ? 1 : 0) << this.bits;
    if (++this.bits === 8) {
      const b = this.byte;
      this.bits = 0;
      this.byte = 0;
      this.receive(b);
    }
  }
  private receive(b: number) {
    if (this.first) {
      this.first = false;
      const kind = b & 0xc0;
      if (kind === 0x40) {
        this.fixed = (b & 0x04) !== 0;
        if (b & 0x02) {
          // Key scan: byte i carries K(i+1) in bit 0 and K(i+5) in bit 4.
          this.keyBytes = [0, 1, 2, 3].map((i) => ((this.keys >> i) & 1) | (((this.keys >> (i + 4)) & 1) << 4));
          this.reading = true;
          this.readPos = -1;
        }
      } else if (kind === 0x80) {
        this.on = (b & 0x08) !== 0;
        this.brightness = b & 0x07;
        this.version++;
      } else if (kind === 0xc0) this.addr = b & 0x0f;
      return;
    }
    this.mem[this.addr] = b;
    if (!this.fixed) this.addr = (this.addr + 1) & 0x0f;
    this.version++;
  }
  snapshot() {
    return { version: this.version, mem: Array.from(this.mem), on: this.on && this.powered, brightness: this.brightness };
  }
}

const TM_PINS = ['VCC', 'GND', 'STB', 'CLK', 'DIO'];
export const tm1638: ComponentDef = {
  type: 'tm1638',
  name: 'TM1638 LED&KEY board',
  category: 'Displays',
  description: '8 seven-segment digits, 8 red LEDs and 8 push keys on one TM1638 (STB/CLK/DIO). Works with TM1638plus (displayText, setLED, readButtons). Click the keys while simulating.',
  width: 220,
  height: 100,
  pins: TM_PINS.map((id, i) => ({ id, x: 10, y: 30 + i * 10, label: id })),
  props: { keys: { type: 'number', label: 'Pressed keys (bit mask)', default: 0, min: 0, max: 255 } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, TM_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 500));
    const st = ctx.state('mem', () => ({ mem: new Uint8Array(16) }));
    const dev = new TM1638(n, n.VCC, n.GND, st.mem, Number(part.props.keys) | 0);
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part, running, setProp }) => {
    const view = useView(part.id);
    const mem: number[] = view?.mem ?? [];
    const on = !!view?.on;
    const opacity = 0.45 + ((view?.brightness as number) ?? 2) / 12;
    const keys = Number(part.props.keys) | 0;
    return (
      <g>
        <rect x={0} y={0} width={220} height={100} rx={4} fill="#1e4fa0" />
        {TM_PINS.map((p, i) => (
          <text key={p} x={16} y={31.5 + i * 10} fontSize={4} fill="#fff">
            {p}
          </text>
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <circle key={i} cx={42 + i * 22} cy={10} r={3.2} fill={on && (mem[i * 2 + 1] ?? 0) & 1 ? '#ff3020' : '#4a1512'} />
        ))}
        <rect x={32} y={18} width={182} height={40} rx={2} fill="#141414" />
        {Array.from({ length: 8 }, (_, i) => (
          <Digit key={i} x={36 + i * 22} y={26} mask={on ? (mem[i * 2] ?? 0) : 0} on="#ff3020" off="#3a1210" opacity={opacity} />
        ))}
        {Array.from({ length: 8 }, (_, i) => {
          const down = (keys >> i) & 1;
          return (
            <g
              key={i}
              {...interactive(running)}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                setProp('keys', keys | (1 << i));
              }}
              onPointerUp={() => setProp('keys', (Number(part.props.keys) | 0) & ~(1 << i))}
              onPointerLeave={() => down && setProp('keys', (Number(part.props.keys) | 0) & ~(1 << i))}
            >
              <rect x={35 + i * 22} y={68} width={14} height={14} rx={2} fill="#ddd" />
              <circle cx={42 + i * 22} cy={75} r={4.5} fill={down ? '#555' : '#222'} />
              <text x={42 + i * 22} y={93} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
                S{i + 1}
              </text>
            </g>
          );
        })}
      </g>
    );
  },
};

// ── MAX7219 8-digit module ──────────────────────────────────────────────────
/** Code-B font (0–9, −, E, H, L, P, blank) as a…g masks. */
const CODE_B = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x40, 0x79, 0x76, 0x38, 0x73, 0x00];
/** Digit register value → a…g, dp mask (bit 0 = a). Undecoded data is dp a b c d e f g, MSB first. */
export function max7219Mask(value: number, decoded: boolean) {
  const dp = value & 0x80;
  if (decoded) return CODE_B[value & 0x0f] | dp;
  let m = 0;
  for (let s = 0; s < 7; s++) if ((value >> (6 - s)) & 1) m |= 1 << s;
  return m | dp;
}

const MAX_PINS = ['VCC', 'GND', 'DIN', 'CS', 'CLK'];
export const max7219Digits: ComponentDef = {
  type: 'max7219-8digit',
  name: 'MAX7219 8-digit 7-segment module',
  category: 'Displays',
  description: 'Eight red digits driven by a MAX7219 (DIN/CS/CLK). Works with LedControl (setDigit, setChar, setRow); digit 0 is the rightmost.',
  width: 220,
  height: 60,
  pins: MAX_PINS.map((id, i) => ({ id, x: 10, y: 10 + i * 10, label: id })),
  electrical(ctx) {
    const n = nodesOf(ctx, MAX_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 500));
    const dev = new Max7219(n, n.VCC, n.GND);
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    const rows: number[] = view?.rows ?? [];
    const on = !!view?.on;
    const opacity = 0.45 + ((view?.intensity as number) ?? 7) / 30;
    return (
      <g>
        <rect x={0} y={0} width={220} height={60} rx={3} fill="#1b5e20" />
        {MAX_PINS.map((p, i) => (
          <text key={p} x={16} y={11.5 + i * 10} fontSize={4} fill="#fff">
            {p}
          </text>
        ))}
        <rect x={32} y={8} width={182} height={44} rx={2} fill="#141414" />
        {Array.from({ length: 8 }, (_, i) => {
          const digit = 7 - i;
          const shown = on && (view?.test || digit <= (view?.scan ?? 7));
          const mask = view?.test ? 0xff : max7219Mask(rows[digit] ?? 0, ((view?.decode ?? 0) >> digit) & 1 ? true : false);
          return <Digit key={i} x={36 + i * 22} y={17} mask={shown ? mask : 0} on="#ff3020" off="#3a1210" opacity={opacity} />;
        })}
      </g>
    );
  },
};

export const DISPLAYS_3: ComponentDef[] = [multiDigit(2), multiDigit(4), multiDigit(6), tm1638, max7219Digits];
