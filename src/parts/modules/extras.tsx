// Extras: BPW34 photodiode, NE556 dual timer, LM386 audio-amp IC, TMC2209 stepper kit, DRV8871
// motor driver, and the SK6812 RGBW / APA102 (DotStar) addressable LEDs.
import type { ComponentDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Timer555 } from '../../sim/devices';
import { Diode, type Element, Resistor, type Stamper } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { Dip, dipPins, dipSize } from '../packages';
import { LEG } from '../common';
import { bridge, stepperKit } from './actuators3';
import { AmpOut } from './modules4';
import { nodesOf } from './sensors';

const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;

// ── BPW34 photodiode ────────────────────────────────────────────────────────
/** Photocurrent source (cathode → anode inside, i.e. reverse current) ∝ illuminance. */
class Photocurrent implements Element {
  constructor(
    readonly k: number,
    readonly a: number,
    readonly amps: number,
  ) {}
  stamp(s: Stamper) {
    s.current(this.a, this.k, this.amps);
  }
}

export const bpw34: ComponentDef = {
  type: 'bpw34',
  name: 'BPW34 photodiode',
  category: 'Sensors',
  description: 'Fast silicon PIN photodiode: in reverse bias (cathode to +) it passes ≈ 50 µA at 1000 lx, proportional to light. Use a large resistor or a transimpedance op-amp.',
  width: 40,
  height: 40,
  pins: [
    { id: 'A', x: 10, y: 40, label: 'Anode' },
    { id: 'K', x: 30, y: 40, label: 'Cathode' },
  ],
  props: { lux: { type: 'range', label: 'Light', default: 500, min: 0, max: 100000, step: 10, unit: 'lx' } },
  electrical(ctx, part) {
    const a = ctx.node('A');
    const k = ctx.node('K');
    ctx.add(new Diode(a, k, { vf: 0.5, iRef: 1e-6 }));
    ctx.add(new Photocurrent(k, a, part.props.lux * 5e-8));
  },
  Render: () => (
    <g>
      <path d="M10 30 V40 M30 30 V40" stroke={LEG} strokeWidth={1.4} />
      <rect x={4} y={6} width={32} height={24} rx={2} fill="#1b1b1b" />
      <rect x={10} y={10} width={20} height={16} fill="#37474f" stroke="#78909c" />
    </g>
  ),
};

// ── NE556 dual timer ────────────────────────────────────────────────────────
const NE556_PINS = ['DIS1', 'THR1', 'CTRL1', 'RESET1', 'OUT1', 'TRIG1', 'GND', 'TRIG2', 'OUT2', 'RESET2', 'CTRL2', 'THR2', 'DIS2', 'VCC'];
export const ne556: ComponentDef = {
  type: 'ne556',
  name: 'NE556 dual timer',
  category: 'ICs',
  description: 'Two independent 555 timers in one DIP-14 (shared VCC pin 14 and GND pin 7).',
  ...dipSize(14),
  pins: dipPins(NE556_PINS),
  electrical(ctx) {
    const n = nodesOf(ctx, NE556_PINS);
    for (const k of ['1', '2']) {
      const pins = { gnd: n.GND, trig: n[`TRIG${k}`], out: n[`OUT${k}`], reset: n[`RESET${k}`], ctrl: n[`CTRL${k}`], thr: n[`THR${k}`], dis: n[`DIS${k}`], vcc: n.VCC };
      ctx.add(new Timer555(pins, ctx.internal(), ctx.state(`ff${k}`, () => ({ q: false }))));
    }
  },
  Render: () => <Dip pins={14} label="NE556" />,
};

// ── LM386 IC ────────────────────────────────────────────────────────────────
const LM386_PINS = ['GAIN1', 'IN-', 'IN+', 'GND', 'VOUT', 'VS', 'BYPASS', 'GAIN8'];
export const lm386: ComponentDef = {
  type: 'lm386',
  name: 'LM386 audio amplifier IC',
  category: 'ICs',
  description: 'Low-voltage 0.5 W power amp (DIP-8): gain 20 (200 with 10 µF across GAIN pins 1–8), output biased at VS/2 — couple the speaker through 220 µF. Inputs are ground-referenced.',
  ...dipSize(8),
  pins: dipPins(LM386_PINS),
  props: { gain: { type: 'select', label: 'Gain', default: '20', options: [{ value: '20', label: '20 (pins 1–8 open)' }, { value: '200', label: '200 (10 µF on pins 1–8)' }] } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, LM386_PINS);
    ctx.add(new Resistor(n.VS, n.GND, 1500));
    ctx.add(new Resistor(n['IN+'], n.GND, 50_000));
    ctx.add(new Resistor(n['IN-'], n.GND, 50_000));
    ctx.add(new AmpOut(n.VOUT, n['IN+'], n['IN-'], n.VS, n.GND, Number(part.props.gain), 0.5));
  },
  Render: () => <Dip pins={8} label="LM386" />,
};

// ── TMC2209 kit, DRV8871 ────────────────────────────────────────────────────
export const tmc2209 = stepperKit({
  type: 'nema17-tmc2209',
  name: 'NEMA17 stepper + TMC2209 driver',
  driver: 'TMC2209',
  description: 'Silent StealthChop driver (2 A) in STEP/DIR mode — StallGuard and UART are not modelled. 1/8…1/64 microstepping by MS1/MS2. EN low enables. VMOT 4.75–29 V.',
  micro: [8, 16, 32, 64],
  def: 8,
  frame: 17,
});

export const drv8871 = bridge({
  type: 'drv8871',
  name: 'DRV8871 brushed motor driver',
  description: 'Single 3.6 A H-bridge (6.5–45 V): IN1 high → OUT1 high, IN2 high → OUT2 high; both low = coast, both high = brake. PWM one input for speed.',
  inputs: ['IN1', 'IN2'],
  power: ['VM', 'GND'],
  outputs: ['OUT1', 'OUT2'],
  logic: 'VM',
  gnd: 'GND',
  motor: 'VM',
  halves: [
    { out: 'OUT1', logic: (l) => (!l('IN1') && !l('IN2') ? 'z' : l('IN1') && l('IN2') ? false : l('IN1')) },
    { out: 'OUT2', logic: (l) => (!l('IN1') && !l('IN2') ? 'z' : l('IN1') && l('IN2') ? false : l('IN2')) },
  ],
  rout: 0.3,
  color: '#7b1fa2',
});

// ── SK6812 RGBW ─────────────────────────────────────────────────────────────
class SK6812 extends PinDevice {
  private lastRise = 0;
  private lastFall = 0;
  private bitCount = 0;
  private current = 0;
  private index = 0;
  private readonly pending: Uint32Array;
  readonly colors: Uint32Array;
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly count: number) {
    super(n, vcc, gnd, { inputs: ['DIN'], vmin: 3.5 });
    this.pending = new Uint32Array(count);
    this.colors = new Uint32Array(count);
  }
  protected onEdge(_pin: string, level: boolean) {
    const t = this.host.now();
    if (level) {
      if (t - this.lastFall > 50e-6) this.latch();
      this.lastRise = t;
      return;
    }
    this.lastFall = t;
    this.current = ((this.current << 1) | (t - this.lastRise > 0.55e-6 ? 1 : 0)) >>> 0;
    if (++this.bitCount === 32) {
      if (this.index < this.count) this.pending[this.index] = this.current;
      this.index++;
      this.bitCount = 0;
      this.current = 0;
    }
    const fall = t;
    this.after(60e-6, () => {
      if (this.lastFall === fall && this.lastRise < fall) this.latch();
    });
  }
  private latch() {
    if (this.index > 0) {
      this.colors.set(this.pending);
      this.version++;
    }
    this.index = 0;
    this.bitCount = 0;
    this.current = 0;
  }
  snapshot() {
    return { version: this.version, colors: Array.from(this.colors) };
  }
}

// ── APA102 (DotStar) ────────────────────────────────────────────────────────
class APA102 extends PinDevice implements SPITarget {
  private word = 0;
  private bits = 0;
  private index = 0;
  private zeros = 0;
  readonly colors: Uint32Array;
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly count: number) {
    super(n, vcc, gnd, { inputs: ['DI', 'CI'], vmin: 3.5 });
    this.spi = this;
    this.bus = { spi: { mosi: n.DI, sck: n.CI } };
    this.colors = new Uint32Array(count);
  }
  spiSelected() {
    return this.powered;
  }
  spiTransfer(b: number) {
    for (let i = 7; i >= 0; i--) this.bit((b >> i) & 1);
    return 0;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CI' && level) this.bit(this.level('DI') ? 1 : 0);
  }
  private bit(b: number) {
    this.word = ((this.word << 1) | b) >>> 0;
    if (++this.bits < 32) return;
    this.bits = 0;
    const w = this.word;
    this.word = 0;
    if (w === 0) {
      // Start frame: the next LED frame is LED 0.
      this.index = 0;
      this.zeros++;
      return;
    }
    if (w >>> 29 === 7 && this.index < this.count) {
      // 111 + 5-bit brightness, then B, G, R — stored as brightness-scaled 0xRRGGBB.
      const bright = ((w >>> 24) & 0x1f) / 31;
      const [bl, g, r] = [(w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff].map((c) => Math.round(c * bright));
      this.colors[this.index++] = (r << 16) | (g << 8) | bl;
      this.version++;
    }
  }
  snapshot() {
    return { version: this.version, colors: Array.from(this.colors) };
  }
}

function ledStrip(o: { type: string; name: string; description: string; count: number; pins: string[]; make: (n: Record<string, number>) => SK6812 | APA102; rgbOf: (c: number) => [number, number, number] }): ComponentDef {
  const w = o.count * 20 + 20;
  return {
    type: o.type,
    name: o.name,
    category: 'Displays',
    description: o.description,
    width: w,
    height: 40,
    pins: o.pins.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })),
    electrical(ctx) {
      const n = nodesOf(ctx, o.pins);
      ctx.add(new Resistor(n.VCC, n.GND, 5000 / o.count));
      const dev = o.make(n);
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => {
      const view = useView(part.id);
      const colors: number[] = view?.colors ?? [];
      return (
        <g>
          <rect x={6} y={2} width={w - 6} height={36} rx={3} fill="#1b1b1b" />
          {Array.from({ length: o.count }, (_, i) => {
            const [r, g, b] = o.rgbOf(colors[i] ?? 0);
            const lit = r + g + b > 0;
            return <rect key={i} x={14 + i * 20} y={10} width={14} height={14} rx={2} fill={lit ? `rgb(${r},${g},${b})` : '#eeeeee'} stroke="#999" />;
          })}
        </g>
      );
    },
  };
}

const sk = (c: number): [number, number, number] => {
  // GRBW: white adds equally to all three for display.
  const g = (c >>> 24) & 0xff;
  const r = (c >>> 16) & 0xff;
  const b = (c >>> 8) & 0xff;
  const wh = c & 0xff;
  return [Math.min(255, r + wh), Math.min(255, g + wh), Math.min(255, b + wh)];
};

export const sk6812 = ledStrip({
  type: 'sk6812-rgbw-8',
  name: 'SK6812 RGBW strip (8)',
  description: 'Addressable LEDs with a dedicated white channel (WS2812 timing, 32 bits per LED in GRBW order). Works with Adafruit_NeoPixel using NEO_GRBW + NEO_KHZ800.',
  count: 8,
  pins: ['GND', 'VCC', 'DIN'],
  make: (n) => new SK6812(n, n.VCC, n.GND, 8),
  rgbOf: sk,
});

export const apa102 = ledStrip({
  type: 'apa102-8',
  name: 'APA102 DotStar strip (8)',
  description: 'Clocked addressable LEDs (data + clock, any speed): start frame of zeros, then 0xE0 | brightness, blue, green, red per LED. Works with Adafruit_DotStar (software or hardware SPI) and FastLED.',
  count: 8,
  pins: ['GND', 'VCC', 'DI', 'CI'],
  make: (n) => new APA102(n, n.VCC, n.GND, 8),
  rgbOf: (c) => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff],
});

export const EXTRAS: ComponentDef[] = [bpw34, ne556, lm386, tmc2209, drv8871, sk6812, apa102];
