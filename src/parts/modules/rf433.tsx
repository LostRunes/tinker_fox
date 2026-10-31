// 433/315 MHz ASK radio: FS1000A transmitter, XY-MK-5V receiver, a 4-button key fob with its
// 2272-style receiver board, and HT12E/HT12D encoder/decoder chips. Everything on one frequency
// shares the "air": a transmitter's DATA edges appear on every receiver's DATA pin. Frames use
// RCSwitch protocol-1 timing (350 µs units), so the rc-switch and RadioHead (RH_ASK) libraries
// work across the link.
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { Dip, dipPins, dipSize } from '../packages';
import { Board, FONT, headerPins, nodesOf } from './sensors';
import { LEG } from '../common';

const option = (value: string, label = value) => ({ value, label });
const T = 350e-6;

/** Everything listening on a frequency. */
const AIR = new Map<string, Set<{ air(level: boolean): void }>>();
export const listeners = (freq: string) => {
  let s = AIR.get(freq);
  if (!s) AIR.set(freq, (s = new Set()));
  return s;
};
const broadcast = (freq: string, level: boolean) => listeners(freq).forEach((l) => l.air(level));

/** Decodes RCSwitch protocol-1 frames (data bits, then a 1:31 sync) from line edges. */
export class Proto1Decoder {
  private lastEdge = 0;
  private highStart = 0;
  private highLen = 0;
  private bits: number[] = [];
  constructor(readonly length: number, readonly onCode: (code: number) => void) {}
  edge(level: boolean, t: number) {
    const dur = t - this.lastEdge;
    this.lastEdge = t;
    if (level) {
      // Rising: we now know the previous high and low durations.
      const high = this.highLen;
      const low = dur;
      this.highStart = t;
      if (low > 20 * T) {
        if (this.bits.length === this.length) this.onCode(this.bits.reduce((c, b) => (c << 1) | b, 0) >>> 0);
        this.bits = [];
        return;
      }
      if (high > 2 * T && low < 2 * T) this.bits.push(1);
      else if (high < 2 * T && low > 2 * T) this.bits.push(0);
      else this.bits = [];
      return;
    }
    this.highLen = t - this.highStart;
  }
}

/** Schedules protocol-1 frames of `code` (MSB first, `length` bits) on `send(level)`; returns the frame time. */
function sendFrame(after: (dt: number, fn: () => void) => void, code: number, length: number, send: (l: boolean) => void, start: number) {
  let t = start;
  const pulse = (hi: number, lo: number) => {
    after(t, () => send(true));
    t += hi * T;
    after(t, () => send(false));
    t += lo * T;
  };
  for (let i = length - 1; i >= 0; i--) {
    if ((code >> i) & 1) pulse(3, 1);
    else pulse(1, 3);
  }
  pulse(1, 31);
  return t - start;
}

// ── FS1000A transmitter / XY-MK-5V receiver ─────────────────────────────────
class AskTx extends PinDevice {
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly freq: string) {
    super(n, vcc, gnd, { inputs: ['DATA'], vmin: 2.8 });
  }
  protected onEdge(_pin: string, level: boolean) {
    broadcast(this.freq, level);
  }
}

class AskRx extends PinDevice {
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly freq: string) {
    super(n, vcc, gnd, { outputs: ['DATA', 'DATA2'], vmin: 4, rout: 200 });
  }
  air(level: boolean) {
    if (!this.powered) return;
    this.drive('DATA', level);
    this.drive('DATA2', level);
    this.flush();
  }
  protected onPower(on: boolean) {
    if (on) {
      listeners(this.freq).add(this);
      this.air(false);
    } else listeners(this.freq).delete(this);
  }
  detach() {
    listeners(this.freq).delete(this);
    super.detach();
  }
}

const FREQ = { freq: { type: 'select' as const, label: 'Frequency', default: '433', options: [option('433', '433.92 MHz'), option('315', '315 MHz')] } };

function moduleDef(o: { type: string; name: string; description: string; pins: string[]; color: string; props?: ComponentDef['props']; build: (ctx: ElecContext, n: Record<string, number>, p: Record<string, any>) => void }): ComponentDef {
  const width = Math.max(60, o.pins.length * 10 + 20);
  return {
    type: o.type,
    name: o.name,
    category: 'Communication',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(o.pins, 10, 50),
    props: o.props,
    electrical(ctx, part) {
      o.build(ctx, nodesOf(ctx, o.pins), part.props);
    },
    Render: ({ part }) => (
      <g>
        <Board w={width} h={40} color={o.color} label={o.name.split(' (')[0]} pins={o.pins} y={50} />
        {o.pins.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} 40 V50`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <text x={width / 2} y={26} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {part.props.freq ?? '433'} MHz
        </text>
      </g>
    ),
  };
}

// ── Key fob and 2272 receiver board ─────────────────────────────────────────
const FOB_BASE = 0xa5a5a0;

class KeyFob extends PinDevice {
  constructor(readonly freq: string, readonly button: number) {
    super({}, -1, -1, { vmin: 0 });
  }
  protected onPower(on: boolean) {
    if (on && this.button >= 0) this.repeat();
  }
  private repeat() {
    const code = FOB_BASE | (1 << this.button);
    const dt = sendFrame((t, fn) => this.after(t, fn), code, 24, (l) => broadcast(this.freq, l), 0);
    this.after(dt, () => this.repeat());
  }
}

class Rx2272 extends PinDevice {
  private readonly decoder: Proto1Decoder;
  private lastCode = -1;
  private lastAt = -1;
  private latched = [false, false, false, false];
  private momentary = [false, false, false, false];
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly freq: string, readonly latching: boolean, readonly st: { latched: boolean[] }) {
    super(n, vcc, gnd, { outputs: ['D0', 'D1', 'D2', 'D3', 'VT'], vmin: 4, rout: 200 });
    this.latched = st.latched;
    this.decoder = new Proto1Decoder(24, (code) => this.code(code));
  }
  air(level: boolean) {
    if (this.powered) this.decoder.edge(level, this.host.now());
  }
  protected onPower(on: boolean) {
    if (on) {
      listeners(this.freq).add(this);
      this.apply();
    } else listeners(this.freq).delete(this);
  }
  detach() {
    listeners(this.freq).delete(this);
    super.detach();
  }
  private code(code: number) {
    if ((code & ~0xf) !== FOB_BASE) return;
    const now = this.host.now();
    const fresh = code !== this.lastCode || now - this.lastAt > 0.2;
    this.lastCode = code;
    this.lastAt = now;
    const bits = [0, 1, 2, 3].map((i) => ((code >> i) & 1) === 1);
    if (this.latching) {
      if (fresh) bits.forEach((b, i) => b && (this.latched[i] = !this.latched[i]));
    } else this.momentary = bits;
    this.apply(true);
    const at = now;
    this.after(0.15, () => {
      if (this.lastAt === at) {
        this.momentary = [false, false, false, false];
        this.apply(false);
      }
    });
  }
  private apply(valid = false) {
    const out = this.latching ? this.latched : this.momentary;
    out.forEach((b, i) => this.drive(`D${i}`, b));
    this.drive('VT', valid);
    this.flush();
  }
}

// ── HT12E / HT12D ───────────────────────────────────────────────────────────
const HT12E_PINS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'VSS', 'AD8', 'AD9', 'AD10', 'AD11', 'TE', 'OSC1', 'OSC2', 'DOUT', 'VDD'];
const HT12D_PINS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'VSS', 'D8', 'D9', 'D10', 'D11', 'DIN', 'OSC1', 'OSC2', 'VT', 'VDD'];
const ADDR = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];

class HT12E extends PinDevice {
  private sending = false;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: [...ADDR, 'AD8', 'AD9', 'AD10', 'AD11', 'TE'], outputs: ['DOUT'], vmin: 2.4, pullUps: Object.fromEntries([...ADDR, 'AD8', 'AD9', 'AD10', 'AD11', 'TE'].map((p) => [p, 100_000])) });
  }
  private word() {
    // 8 address bits then 4 data bits; floating/high = 1 (internal pull-ups).
    return [...ADDR, 'AD8', 'AD9', 'AD10', 'AD11'].reduce((w, p) => (w << 1) | (this.level(p) ? 1 : 0), 0);
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.drive('DOUT', false);
    this.flush();
    // Inputs are read after power-up, so check TE a moment later (it may simply be tied low).
    this.after(0.001, () => {
      if (this.levels.get('TE') === false && !this.sending) this.frame();
    });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'TE' && !level && !this.sending) this.frame();
  }
  private frame() {
    if (!this.powered || this.level('TE')) {
      this.sending = false;
      return;
    }
    this.sending = true;
    const dt = sendFrame(
      (t, fn) => this.after(t, fn),
      this.word(),
      12,
      (l) => {
        this.drive('DOUT', l);
        this.flush();
      },
      0,
    );
    this.after(dt, () => this.frame());
  }
}

class HT12D extends PinDevice {
  private readonly decoder: Proto1Decoder;
  private lastAt = -1;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly st: { data: number }) {
    super(n, vcc, gnd, { inputs: [...ADDR, 'DIN'], outputs: ['D8', 'D9', 'D10', 'D11', 'VT'], vmin: 2.4, rout: 200, pullUps: Object.fromEntries(ADDR.map((p) => [p, 100_000])) });
    this.decoder = new Proto1Decoder(12, (w) => this.word(w));
  }
  protected onPower(on: boolean) {
    if (on) this.out(false);
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'DIN') this.decoder.edge(level, this.host.now());
  }
  private word(w: number) {
    const addr = ADDR.reduce((a, p) => (a << 1) | (this.level(p) ? 1 : 0), 0);
    if (w >> 4 !== addr) return;
    // Data outputs latch the last valid word; VT stays high while frames keep arriving.
    this.st.data = w & 0xf;
    this.out(true);
    const at = (this.lastAt = this.host.now());
    this.after(0.1, () => this.lastAt === at && this.out(false));
  }
  private out(valid: boolean) {
    ['D8', 'D9', 'D10', 'D11'].forEach((p, i) => this.drive(p, ((this.st.data >> (3 - i)) & 1) === 1));
    this.drive('VT', valid);
    this.flush();
  }
}

export const RF433: ComponentDef[] = [
  moduleDef({
    type: 'fs1000a',
    name: 'FS1000A 433 MHz ASK transmitter',
    description: 'On/off-keyed transmitter: whatever level you put on DATA is radiated to every receiver on the same frequency. Use RadioHead RH_ASK or rc-switch (enableTransmit). 3–12 V.',
    pins: ['DATA', 'VCC', 'GND'],
    props: FREQ,
    color: '#2e7d32',
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 1000));
      ctx.add(new AskTx(n, n.VCC, n.GND, p.freq));
    },
  }),
  moduleDef({
    type: 'xy-mk-5v',
    name: 'XY-MK-5V 433 MHz ASK receiver',
    description: 'Superregenerative receiver: DATA (both pins) follows the carrier of any transmitter on the same frequency. Use RadioHead RH_ASK or rc-switch (enableReceive on an interrupt pin). 5 V.',
    pins: ['VCC', 'DATA', 'DATA2', 'GND'],
    props: FREQ,
    color: '#1b5e20',
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 1000));
      ctx.add(new AskRx(n, n.VCC, n.GND, p.freq));
    },
  }),
  {
    type: 'rf-keyfob',
    name: '433 MHz 4-button key fob',
    category: 'Communication',
    description: 'Battery remote: while a button is held it repeats a 24-bit PT2262-style code (protocol 1, 350 µs) — button A..D sets bit 0..3 of 0xA5A5Ax. Readable with rc-switch or the 2272 receiver board.',
    width: 40,
    height: 70,
    pins: [],
    props: { ...FREQ, button: { type: 'select', label: 'Held button', default: 'none', options: [option('none', 'None'), option('0', 'A'), option('1', 'B'), option('2', 'C'), option('3', 'D')] } },
    electrical(ctx, part) {
      ctx.add(new KeyFob(part.props.freq, part.props.button === 'none' ? -1 : Number(part.props.button)));
    },
    Render: ({ part, running, setProp }) => (
      <g>
        <rect x={2} y={2} width={36} height={66} rx={14} fill="#212121" />
        {['A', 'B', 'C', 'D'].map((b, i) => {
          const held = part.props.button === String(i);
          return (
            <g
              key={b}
              {...(running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {})}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                (e.target as globalThis.Element).setPointerCapture(e.pointerId);
                setProp('button', String(i));
              }}
              onPointerUp={() => setProp('button', 'none')}
            >
              <circle cx={i % 2 ? 27 : 13} cy={20 + Math.floor(i / 2) * 18} r={6} fill={held ? '#9e9e9e' : '#e0e0e0'} />
              <text x={i % 2 ? 27 : 13} y={22 + Math.floor(i / 2) * 18} fontSize={5} textAnchor="middle" fontFamily={FONT}>
                {b}
              </text>
            </g>
          );
        })}
        <circle cx={20} cy={60} r={2} fill={part.props.button !== 'none' && running ? '#ff3b2f' : '#5a1a1a'} />
      </g>
    ),
  },
  moduleDef({
    type: 'rf-receiver-2272',
    name: '433 MHz 4-channel receiver board (2272)',
    description: 'Decodes the key fob: D0–D3 follow buttons A–D (momentary) or toggle on each press (latching), VT pulses high on every valid code. 5 V.',
    pins: ['VCC', 'GND', 'D0', 'D1', 'D2', 'D3', 'VT'],
    props: { ...FREQ, mode: { type: 'select', label: 'Outputs', default: 'momentary', options: [option('momentary', 'Momentary (M4)'), option('latching', 'Latching (L4)')] } },
    color: '#1d5aa8',
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 1000));
      const st = ctx.state('latch', () => ({ latched: [false, false, false, false] }));
      ctx.add(new Rx2272(n, n.VCC, n.GND, p.freq, p.mode === 'latching', st));
    },
  }),
  {
    type: 'ht12e',
    name: 'HT12E encoder',
    category: 'ICs',
    description: 'Serial encoder (DIP-18): while TE is low it repeats frames of 8 address bits (A0–A7) and 4 data bits (AD8–AD11) on DOUT — inputs have pull-ups, so open = 1. Pair with an HT12D on the same address, by wire or through a 433 MHz TX/RX pair.',
    ...dipSize(18),
    pins: dipPins(HT12E_PINS),
    electrical(ctx) {
      const n = nodesOf(ctx, HT12E_PINS);
      ctx.add(new Resistor(n.VDD, n.VSS, 20_000));
      ctx.add(new HT12E(n, n.VDD, n.VSS));
    },
    Render: () => <Dip pins={18} label="HT12E" />,
  },
  {
    type: 'ht12d',
    name: 'HT12D decoder',
    category: 'ICs',
    description: 'Serial decoder (DIP-18): accepts HT12E frames whose address matches its A0–A7 (pull-ups: open = 1), latches the 4 data bits on D8–D11 and holds VT high while frames arrive.',
    ...dipSize(18),
    pins: dipPins(HT12D_PINS),
    electrical(ctx) {
      const n = nodesOf(ctx, HT12D_PINS);
      ctx.add(new Resistor(n.VDD, n.VSS, 20_000));
      ctx.add(new HT12D(n, n.VDD, n.VSS, ctx.state('ht12d', () => ({ data: 0 }))));
    },
    Render: () => <Dip pins={18} label="HT12D" />,
  },
];
