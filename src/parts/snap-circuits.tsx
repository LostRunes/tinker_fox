// Snap Circuits (Elenco SC-156 set): snap-together blocks whose electrical models are the regular parts —
// resistors, capacitors, transistors, lamp, LED, motor, speaker, photoresistor — plus the music, alarm and
// space-war sound ICs. Snaps sit on a 40-unit grid; wire snap to snap.
import type { ComponentDef, ElecContext, PartRenderProps, PinDef, PropSpec } from './types';
import { PinDevice } from '../sim/device';
import { Resistor, VoltageSource } from '../sim/solver';
import { Glow } from './common';
import { interactive } from './modules/sensors';
import { led, ldr, potentiometer, resistor } from './basic';
import { bc547, bc557, ceramicCap, electrolyticCap } from './analog';
import { torchBulb } from './leds2';
import { electretMic, piezoDisc, speaker } from './passives2';
import { dcMotor } from './modules/actuators';

const PITCH = 40;
const FONT = 'sans-serif';
const option = (value: string, label = value) => ({ value, label });

interface SnapSpec {
  type: string;
  label: string;
  name: string;
  description: string;
  /** Snap ids in order along the part, with their labels. */
  snaps: [string, string][];
  color?: string;
  props?: Record<string, PropSpec>;
  electrical(ctx: ElecContext, part: PartRenderProps['part']): void;
  art?: (p: PartRenderProps, w: number, h: number) => React.ReactNode;
}

function snapPart(o: SnapSpec): ComponentDef {
  const w = PITCH * o.snaps.length;
  const h = 34;
  const pins: PinDef[] = o.snaps.map(([id, label], i) => ({ id, label, x: PITCH / 2 + i * PITCH, y: h / 2 }));
  return {
    type: o.type,
    name: `Snap Circuits ${o.label}: ${o.name}`,
    category: 'Trainer kits',
    description: o.description,
    pinLabels: false,
    width: w,
    height: h,
    pins,
    props: o.props,
    electrical: o.electrical,
    Render: (p) => (
      <g>
        <rect x={1} y={1} width={w - 2} height={h - 2} rx={9} fill={o.color ?? '#1565c0'} stroke="#0b2f5c" strokeWidth={1.2} />
        {o.art?.(p, w, h)}
        {pins.map((pin) => (
          <g key={pin.id}>
            <circle cx={pin.x} cy={pin.y} r={7} fill="#cfd4da" stroke="#7d848c" strokeWidth={1.2} />
            <circle cx={pin.x} cy={pin.y} r={3} fill="#9aa1a9" />
          </g>
        ))}
        <text x={w / 2} y={h - 4} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight="bold">
          {o.label}
        </text>
      </g>
    ),
  };
}

/** Runs another part's electrical model with its pins mapped onto snaps (unmapped pins become internal nodes). */
function viaBase(base: ComponentDef, map: Record<string, string>, props: Record<string, unknown> = {}) {
  return (ctx: ElecContext, part: PartRenderProps['part']) => {
    const nodes = new Map<string, number>();
    const node = (id: string) => {
      if (!nodes.has(id)) nodes.set(id, map[id] !== undefined ? ctx.node(map[id]) : ctx.internal());
      return nodes.get(id)!;
    };
    const sub = new Proxy(ctx, {
      get: (t, k) => {
        if (k === 'node') return node;
        const v = t[k as keyof ElecContext];
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    const defaults = Object.fromEntries(Object.entries(base.props ?? {}).map(([k, s]) => [k, (s as { default: unknown }).default]));
    base.electrical!(sub, { ...part, props: { ...defaults, ...props, ...part.props } });
  };
}

const bodyText = (text: string, color = '#fff') => (_p: PartRenderProps, w: number) => (
  <text x={w / 2} y={8.6} fontSize={5.4} fill={color} textAnchor="middle" fontFamily={FONT}>
    {text}
  </text>
);

// ── Snap wires ─────────────────────────────────────────────────────────────
const snapWires = [2, 3, 4, 5, 6, 7].map((n) =>
  snapPart({
    type: `snap-wire-${n}`,
    label: `${n}`,
    name: `${n}-snap wire`,
    description: `A blue conductor with ${n} snaps — every snap is the same node.`,
    snaps: Array.from({ length: n }, (_, i) => [`S${i + 1}`, `snap ${i + 1}`] as [string, string]),
    color: '#1976d2',
    electrical(ctx) {
      for (let i = 1; i < n; i++) ctx.add(new Resistor(ctx.node(`S${i}`), ctx.node(`S${i + 1}`), 0.01));
    },
    art: (_p, w, h) => <rect x={PITCH / 2} y={h / 2 - 3} width={w - PITCH} height={6} fill="#cfd4da" />,
  }),
);

// ── Power and switches ─────────────────────────────────────────────────────
const battery = snapPart({
  type: 'snap-b1',
  label: 'B1',
  name: 'battery holder (2 × AA, 3 V)',
  description: 'Two AA cells in series: 3 V between the + and − snaps.',
  snaps: [
    ['+', '+'],
    ['-', '−'],
  ],
  color: '#424242',
  electrical(ctx) {
    ctx.add(new VoltageSource(ctx.node('+'), ctx.node('-'), 3, 0.4));
  },
  art: bodyText('3V  +  −'),
});

function switchPart(type: string, label: string, name: string, momentary: boolean) {
  return snapPart({
    type,
    label,
    name,
    description: momentary ? 'Press switch: connects its two snaps while pressed (click and hold while simulating).' : 'Slide switch: connects its two snaps when on (click to flip while simulating).',
    snaps: [
      ['1', '1'],
      ['2', '2'],
    ],
    color: '#455a64',
    props: { on: { type: 'boolean', label: momentary ? 'Pressed' : 'On', default: false } },
    electrical(ctx, part) {
      if (part.props.on) ctx.add(new Resistor(ctx.node('1'), ctx.node('2'), 0.05));
    },
    art: ({ part, running, setProp }, w) => (
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('on', momentary ? true : !part.props.on);
        }}
        onPointerUp={() => momentary && running && setProp('on', false)}
      >
        <rect x={w / 2 - 9} y={8} width={18} height={10} rx={2} fill="#212121" />
        <rect x={part.props.on ? w / 2 : w / 2 - 8} y={9} width={8} height={8} rx={1} fill={part.props.on ? '#66bb6a' : '#bdbdbd'} />
      </g>
    ),
  });
}

// ── Output blocks ──────────────────────────────────────────────────────────
const lamp = snapPart({
  type: 'snap-l1',
  label: 'L1',
  name: 'lamp (2.5 V)',
  description: 'A 2.5 V, 0.3 A bulb: bright on 3 V, dim in series with other parts.',
  snaps: [
    ['1', '1'],
    ['2', '2'],
  ],
  color: '#455a64',
  electrical: viaBase(torchBulb, { '1': '1', '2': '2' }, { rating: '2.5' }),
  art: ({ state }, w) => {
    const g = Math.min(1, state.glow ?? 0);
    return (
      <g>
        {g > 0.05 && <Glow cx={w / 2} cy={12} r={14} color="#ffd54f" intensity={g} />}
        <circle cx={w / 2} cy={12} r={6} fill={g > 0.05 ? '#fff59d' : '#eeeeee'} stroke="#999" />
      </g>
    );
  },
});

const ledD1 = snapPart({
  type: 'snap-d1',
  label: 'D1',
  name: 'red LED',
  description: 'Red LED with a built-in protective resistor: current flows from + to −.',
  snaps: [
    ['+', '+'],
    ['-', '−'],
  ],
  color: '#455a64',
  electrical(ctx, part) {
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('+'), mid, 100));
    viaBase(led, { A: '__mid', C: '-' })(
      new Proxy(ctx, { get: (t, k) => (k === 'node' ? (id: string) => (id === '__mid' ? mid : t.node(id)) : typeof t[k as keyof ElecContext] === 'function' ? (t[k as keyof ElecContext] as (...a: unknown[]) => unknown).bind(t) : t[k as keyof ElecContext]) }),
      { ...part, props: { color: 'red' } },
    );
  },
  art: ({ state }, w) => {
    const on = Math.min(1, (state.current ?? 0) / 0.008);
    return (
      <g>
        {on > 0.05 && <Glow cx={w / 2} cy={12} r={10} color="#ff3b2f" intensity={on} />}
        <circle cx={w / 2} cy={12} r={5} fill={on > 0.05 ? '#ff5252' : '#7f1d1d'} />
      </g>
    );
  },
});

const motor = snapPart({
  type: 'snap-m1',
  label: 'M1',
  name: 'motor (with fan)',
  description: 'A small DC motor; put the fan blade on top. Reverse the snaps to reverse it.',
  snaps: [
    ['+', '+'],
    ['-', '−'],
  ],
  color: '#455a64',
  electrical: viaBase(dcMotor, { '+': '+', '-': '-' }, { rpm: 6000, ohms: 4 }),
  art: ({ state }, w) => {
    const rpm = state.rpm ?? 0;
    return (
      <g transform={`rotate(${(Date.now() * rpm * 0.006) % 360} ${w / 2} 13)`}>
        <ellipse cx={w / 2} cy={7} rx={3} ry={6} fill="#ffeb3b" />
        <ellipse cx={w / 2} cy={19} rx={3} ry={6} fill="#ffeb3b" />
      </g>
    );
  },
});

const speakerSp = snapPart({
  type: 'snap-sp',
  label: 'SP',
  name: 'speaker (8 Ω)',
  description: 'An 8 Ω speaker for the sound ICs or an oscillator.',
  snaps: [
    ['+', '1'],
    ['-', '2'],
  ],
  color: '#455a64',
  electrical: viaBase(speaker, { '+': '+', '-': '-' }, { impedance: '8' }),
  art: ({ state }, w) => <circle cx={w / 2} cy={12} r={7} fill={(state.power ?? 0) > 0.002 ? '#90caf9' : '#263238'} stroke="#999" />,
});

const whistle = snapPart({
  type: 'snap-wc',
  label: 'WC',
  name: 'whistle chip (piezo)',
  description: 'A piezo element: sounds when driven with a tone, and makes a voltage when tapped or hit by sound.',
  snaps: [
    ['+', '+'],
    ['-', '−'],
  ],
  color: '#455a64',
  props: { pressure: piezoDisc.props!.pressure },
  electrical: viaBase(piezoDisc, { '+': '+', '-': '-' }),
  art: (_p, w) => <circle cx={w / 2} cy={12} r={7} fill="#d4af37" stroke="#8d6e00" />,
});

// ── Input blocks ───────────────────────────────────────────────────────────
const photoresistor = snapPart({
  type: 'snap-rp',
  label: 'RP',
  name: 'photoresistor',
  description: 'Light-dependent resistor: low resistance in bright light, high in the dark.',
  snaps: [
    ['1', '1'],
    ['2', '2'],
  ],
  color: '#455a64',
  props: { lux: ldr.props!.lux },
  electrical: viaBase(ldr, { '1': '1', '2': '2' }),
  art: (_p, w) => <circle cx={w / 2} cy={12} r={6} fill="#ffcc80" stroke="#8d6e63" />,
});

const microphone = snapPart({
  type: 'snap-x1',
  label: 'X1',
  name: 'microphone',
  description: 'Electret microphone: + to the supply through a resistor, the signal rides on that + snap.',
  snaps: [
    ['+', '+'],
    ['-', '−'],
  ],
  color: '#455a64',
  props: { level: electretMic.props!.level, frequency: electretMic.props!.frequency },
  electrical: viaBase(electretMic, { '+': '+', '-': '-' }),
  art: (_p, w) => <circle cx={w / 2} cy={12} r={6} fill="#212121" stroke="#9e9e9e" />,
});

const adjustable = snapPart({
  type: 'snap-rv',
  label: 'RV',
  name: 'adjustable resistor (50 kΩ)',
  description: 'A 50 kΩ potentiometer: the middle snap is the wiper. Turn it in the inspector.',
  snaps: [
    ['1', '1'],
    ['W', 'wiper'],
    ['2', '2'],
  ],
  color: '#455a64',
  props: { value: potentiometer.props!.value },
  electrical: viaBase(potentiometer, { '1': '1', W: 'W', '2': '2' }, { resistance: 50_000 }),
  art: bodyText('50k ⟲'),
});

// ── Resistors, capacitors, transistors ─────────────────────────────────────
const resistors = (
  [
    ['R1', 100, '100 Ω'],
    ['R2', 1000, '1 kΩ'],
    ['R3', 5100, '5.1 kΩ'],
    ['R4', 10_000, '10 kΩ'],
    ['R5', 100_000, '100 kΩ'],
  ] as const
).map(([label, ohms, text]) =>
  snapPart({
    type: `snap-${label.toLowerCase()}`,
    label,
    name: `${text} resistor`,
    description: `A ${text} resistor.`,
    snaps: [
      ['1', '1'],
      ['2', '2'],
    ],
    color: '#455a64',
    electrical: viaBase(resistor, { '1': '1', '2': '2' }, { resistance: ohms }),
    art: bodyText(text),
  }),
);

const capacitors = (
  [
    ['C1', 0.02e-6, '0.02 µF', false],
    ['C2', 0.1e-6, '0.1 µF', false],
    ['C3', 10e-6, '10 µF', true],
    ['C4', 100e-6, '100 µF', true],
    ['C5', 470e-6, '470 µF', true],
  ] as const
).map(([label, f, text, polar]) =>
  snapPart({
    type: `snap-${label.toLowerCase()}`,
    label,
    name: `${text} capacitor`,
    description: polar ? `A ${text} electrolytic capacitor: keep + towards the positive side.` : `A ${text} disc capacitor.`,
    snaps: polar
      ? [
          ['+', '+'],
          ['-', '−'],
        ]
      : [
          ['1', '1'],
          ['2', '2'],
        ],
    color: '#455a64',
    electrical: polar ? viaBase(electrolyticCap, { '+': '+', '-': '-' }, { capacitance: f, rating: 16 }) : viaBase(ceramicCap, { '1': '1', '2': '2' }, { capacitance: f }),
    art: bodyText(text),
  }),
);

const transistors = (
  [
    ['Q1', 'PNP transistor', bc557],
    ['Q2', 'NPN transistor', bc547],
  ] as const
).map(([label, name, base]) =>
  snapPart({
    type: `snap-${label.toLowerCase()}`,
    label,
    name,
    description: `${name}: collector, base and emitter snaps (left to right).`,
    snaps: [
      ['C', 'C'],
      ['B', 'B'],
      ['E', 'E'],
    ],
    color: '#455a64',
    electrical: viaBase(base, { C: 'C', B: 'B', E: 'E' }),
    art: bodyText(label === 'Q1' ? 'PNP' : 'NPN'),
  }),
);

// ── Sound ICs ──────────────────────────────────────────────────────────────
type Seg = [number, number, number]; // start Hz, end Hz (0 = rest), seconds
const NOTE = (n: string) => 440 * 2 ** (('C D EF G A B'.indexOf(n[0]) - 9 + (Number(n.slice(-1)) - 4) * 12 + (n.includes('#') ? 1 : 0)) / 12);
const tune = (notes: string, beat: number): Seg[] =>
  notes.split(' ').flatMap((t) => {
    const [n, len] = t.split('/');
    const d = beat * Number(len ?? 1);
    return n === '-' ? [[0, 0, d] as Seg] : [[NOTE(n), NOTE(n), d * 0.9] as Seg, [0, 0, d * 0.1] as Seg];
  });
const MELODY = tune('C4 C4 D4/2 C4/2 F4/2 E4/4 C4 C4 D4/2 C4/2 G4/2 F4/4', 0.18);
const SOUNDS: Record<string, Seg[]> = {
  siren: [[600, 1200, 0.5], [1200, 600, 0.5]],
  police: [[700, 1300, 0.15], [1300, 700, 0.15]],
  fire: [[400, 1400, 1.2]],
  machinegun: Array.from({ length: 8 }, () => [[1500, 1500, 0.04], [0, 0, 0.06]] as Seg[]).flat(),
};
const SPACE: Seg[][] = [
  [[2000, 400, 0.25]],
  [[300, 1800, 0.2], [1800, 300, 0.2]],
  [[1200, 1200, 0.05], [0, 0, 0.05], [900, 900, 0.05], [0, 0, 0.05], [600, 600, 0.1]],
];

/** Square-wave sound generator on OUT: plays segments (with sweeps), once or looping. */
class SoundChip extends PinDevice {
  private gen = 0;
  private segs: Seg[] = [];
  private seg = 0;
  private segStart = 0;
  private high = false;
  constructor(
    n: Record<string, number>,
    inputs: string[],
    private readonly program: () => Seg[],
    private readonly loop: (chip: SoundChip) => boolean,
    private readonly trigger: string | null,
    private readonly autoStart: boolean,
  ) {
    super(n, n['+'], n['-'], { inputs, outputs: ['OUT'], vmin: 2, rout: 4 });
  }
  isHigh(pin: string) {
    return this.level(pin);
  }
  private start() {
    this.segs = this.program();
    this.seg = 0;
    this.segStart = this.host.now();
    const g = ++this.gen;
    this.tick(g);
  }
  private stop() {
    this.gen++;
    this.drive('OUT', false);
    this.flush();
  }
  private tick(g: number) {
    if (g !== this.gen || !this.powered) return;
    const now = this.host.now();
    let s = this.segs[this.seg];
    while (s && now - this.segStart >= s[2]) {
      this.segStart += s[2];
      s = this.segs[++this.seg];
    }
    if (!s) {
      if (this.loop(this)) this.start();
      else this.stop();
      return;
    }
    const k = (now - this.segStart) / s[2];
    const f = s[0] + (s[1] - s[0]) * k;
    if (f <= 0) {
      this.high = false;
      this.drive('OUT', false);
      this.flush();
      this.after(Math.max(1e-4, s[2] - (now - this.segStart)), () => this.tick(g));
      return;
    }
    this.high = !this.high;
    this.drive('OUT', this.high);
    this.flush();
    this.after(1 / (2 * f), () => this.tick(g));
  }
  protected onPower(on: boolean) {
    if (on && this.autoStart) this.start();
    else if (on && this.trigger) {
      // A trigger already held high at power-up counts as a press (inputs are read after onPower).
      const t = this.trigger;
      this.after(1e-6, () => this.level(t) && this.start());
    } else if (!on) this.gen++;
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === this.trigger && high) this.start();
  }
}

const musicIc = snapPart({
  type: 'snap-u1',
  label: 'U1',
  name: 'music IC',
  description: 'Plays a tune on OUT (drive the speaker from OUT to −) when powered from + and −. Touching TRG to + restarts it; with HLD at + it repeats.',
  snaps: [
    ['+', '+'],
    ['TRG', 'TRG'],
    ['HLD', 'HLD'],
    ['OUT', 'OUT'],
    ['-', '−'],
  ],
  color: '#5d4037',
  electrical(ctx) {
    const n = Object.fromEntries(['+', 'TRG', 'HLD', 'OUT', '-'].map((id) => [id, ctx.node(id)]));
    ctx.add(new Resistor(n.TRG, n['-'], 100_000));
    ctx.add(new Resistor(n.HLD, n['-'], 100_000));
    ctx.add(new SoundChip(n, ['TRG', 'HLD'], () => MELODY, (c) => c.isHigh('HLD'), 'TRG', true));
  },
  art: bodyText('♪ MUSIC'),
});

const alarmIc = snapPart({
  type: 'snap-u2',
  label: 'U2',
  name: 'alarm IC',
  description: 'Sounds an alarm on OUT (speaker from OUT to −) while powered from + and −. Pick the sound in the inspector: siren, police, fire engine or machine gun.',
  snaps: [
    ['+', '+'],
    ['OUT', 'OUT'],
    ['-', '−'],
  ],
  color: '#5d4037',
  props: { sound: { type: 'select', label: 'Sound', default: 'siren', options: [option('siren', 'Siren'), option('police', 'Police'), option('fire', 'Fire engine'), option('machinegun', 'Machine gun')] } },
  electrical(ctx, part) {
    const n = Object.fromEntries(['+', 'OUT', '-'].map((id) => [id, ctx.node(id)]));
    const segs = SOUNDS[part.props.sound] ?? SOUNDS.siren;
    ctx.add(new SoundChip(n, [], () => segs, () => true, null, true));
  },
  art: bodyText('ALARM'),
});

const spaceWarIc = snapPart({
  type: 'snap-u3',
  label: 'U3',
  name: 'space war IC',
  description: 'Space-battle sounds on OUT (speaker from OUT to −): each time IN is touched to +, a different laser or explosion effect plays.',
  snaps: [
    ['+', '+'],
    ['IN', 'IN'],
    ['OUT', 'OUT'],
    ['-', '−'],
  ],
  color: '#5d4037',
  electrical(ctx) {
    const n = Object.fromEntries(['+', 'IN', 'OUT', '-'].map((id) => [id, ctx.node(id)]));
    ctx.add(new Resistor(n.IN, n['-'], 100_000));
    const st = ctx.state('fx', () => ({ next: 0 }));
    ctx.add(new SoundChip(n, ['IN'], () => SPACE[st.next++ % SPACE.length], () => false, 'IN', false));
  },
  art: bodyText('SPACE WAR'),
});

export const SNAP_CIRCUITS: ComponentDef[] = [
  ...snapWires,
  battery,
  switchPart('snap-s1', 'S1', 'slide switch', false),
  switchPart('snap-s2', 'S2', 'press switch', true),
  lamp,
  ledD1,
  motor,
  speakerSp,
  whistle,
  photoresistor,
  microphone,
  adjustable,
  ...resistors,
  ...capacitors,
  ...transistors,
  musicIc,
  alarmIc,
  spaceWarIc,
];
