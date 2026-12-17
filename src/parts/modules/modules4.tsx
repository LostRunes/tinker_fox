// Module wave 4: audio amplifiers and audio sources, pulse/PWM generators, thermostat
// controllers, panel volt/amp meter, matrix keypads, Li-ion chargers with a state-of-charge cell,
// BMS and level indicator, and RC electronics (servo reverser, RC switch, receiver, ESCs,
// brushless motors, power module).
import type { ComponentDef, ElecContext, PartRenderProps } from '../types';
import { PinDevice } from '../../sim/device';
import { Capacitor, type Element, Resistor, type StepInfo, type Stamper, at } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { Glow, LEG } from '../common';
import { fitText } from './sensors';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const interactive = (running: boolean) => (running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {});
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;

export function Panel({ w, h, color, title, left = [], right = [] }: { w: number; h: number; color: string; title: string; left?: string[]; right?: string[] }) {
  // The title sits on the bottom line; when the lowest pin label shares that line it fits between the label columns.
  const titleY = h - 5;
  const rows = Math.max(left.length, right.length);
  const shared = rows > 0 && 11.5 + (rows - 1) * 10 > titleY - 6;
  const labelW = (ps: string[]) => Math.max(0, ...ps.map((p) => p.length * 3.8 * 0.6)) + 6;
  const room = shared ? w - 2 * Math.max(labelW(left), labelW(right)) : w - 6;
  const titleFit = fitText(title, room, 4.8, 2.8);
  return (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={3} fill={color} />
      {left.map((p, i) => (
        <text key={`${p}${i}`} x={4} y={11.5 + i * 10} fontSize={3.8} fill="#fff">
          {p}
        </text>
      ))}
      {right.map((p, i) => (
        <text key={`${p}${i}`} x={w - 4} y={11.5 + i * 10} fontSize={3.8} fill="#fff" textAnchor="end">
          {p}
        </text>
      ))}
      <text x={w / 2} y={titleY} {...titleFit} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {title}
      </text>
    </g>
  );
}

// ── Audio amplifiers ────────────────────────────────────────────────────────
/** Amplifier output stage: OUT = mid-rail + sign·gain·V(in), soft-clipped at the rails. */
export class AmpOut implements Element {
  nonlinear = true;
  constructor(
    readonly out: number,
    readonly inp: number,
    readonly ref: number,
    readonly vs: number,
    readonly gnd: number,
    readonly gain: number,
    readonly rout: number,
  ) {}
  stamp(s: Stamper) {
    const vs = s.v(this.vs);
    const vg = s.v(this.gnd);
    const vo = s.v(this.out);
    if (vs - vg < 2) {
      s.conductance(this.out, this.gnd, 1e-6);
      return;
    }
    const half = (vs - vg) / 2 - 0.3;
    const mid = (vs + vg) / 2;
    const vin = s.v(this.inp) - s.v(this.ref);
    const th = Math.tanh((this.gain * vin) / half);
    const target = mid + half * th;
    const d = this.gain * (1 - th * th);
    const g = 1 / this.rout;
    const i = g * (vo - target);
    const rail = i < 0 ? this.vs : this.gnd;
    const row = [g, -g * d, g * d, -g * 0.5, -g * 0.5, 0];
    s.device(
      [this.out, this.inp, this.ref, this.vs, this.gnd, rail],
      [i, 0, 0, 0, 0, -i],
      [row, [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], row.map((x) => -x)],
      [vo, s.v(this.inp), s.v(this.ref), vs, vg, s.v(rail)],
    );
  }
}

interface AmpSpec {
  type: string;
  name: string;
  description: string;
  channels: ('L' | 'R')[];
  gain: number;
  bridged: boolean;
  supply: string;
  color: string;
}

function amplifier(o: AmpSpec): ComponentDef {
  const ins = o.channels.length > 1 ? ['INL', 'INR'] : ['IN'];
  const outs = o.channels.flatMap((c) => (o.channels.length > 1 ? [`${c}+`, `${c}-`] : ['OUT+', 'OUT-']));
  const left = ['VCC', 'GND', ...ins, 'AGND'];
  const h = Math.max(left.length, outs.length) * 10 + 20;
  return {
    type: o.type,
    name: o.name,
    category: 'Audio',
    description: `${o.description} Inputs are AC-coupled; voltage gain ≈ ${o.gain}${o.bridged ? ' (bridged outputs: connect the speaker between + and −, never to ground)' : ''}. Supply ${o.supply}.`,
    width: 80,
    height: h,
    pins: [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...outs.map((id, i) => ({ id, x: 80, y: 10 + i * 10 }))],
    internal: [['GND', 'AGND']],
    electrical(ctx) {
      const n = nodesOf(ctx, [...left, ...outs]);
      ctx.add(new Resistor(n.VCC, n.GND, 500));
      o.channels.forEach((c, k) => {
        const pin = ins[k] ?? ins[0];
        const x = ctx.internal();
        ctx.add(new Capacitor(n[pin], x, 1e-6, ctx.state(`cin${k}`, () => ({ v: 0 }))));
        ctx.add(new Resistor(x, n.GND, 20_000));
        const [plus, minus] = o.channels.length > 1 ? [`${c}+`, `${c}-`] : ['OUT+', 'OUT-'];
        if (o.bridged) {
          ctx.add(new AmpOut(n[plus], x, n.GND, n.VCC, n.GND, o.gain / 2, 0.2));
          ctx.add(new AmpOut(n[minus], n.GND, x, n.VCC, n.GND, o.gain / 2, 0.2));
        } else {
          // Single-ended with the usual output coupling capacitor: OUT− is ground.
          const y = ctx.internal();
          ctx.add(new AmpOut(y, x, n.GND, n.VCC, n.GND, o.gain, 0.2));
          ctx.add(new Capacitor(y, n[plus], 470e-6, ctx.state(`cout${k}`, () => ({ v: 0 }))));
          ctx.add(new Resistor(n[minus], n.GND, 0.01));
        }
      });
    },
    Render: () => <Panel w={80} h={h} color={o.color} title={o.name.split(' (')[0]} left={left.map((p) => (p === 'AGND' ? 'GND' : p))} right={outs} />,
  };
}

const AMPS = [
  amplifier({ type: 'pam8403', name: 'PAM8403 2×3 W class-D amplifier', description: 'Tiny stereo class-D board (also the USB mini amp).', channels: ['L', 'R'], gain: 16, bridged: true, supply: '2.5–5.5 V', color: '#1b5e20' }),
  amplifier({ type: 'pam8610', name: 'PAM8610 2×10 W class-D amplifier', description: '12 V stereo class-D board.', channels: ['L', 'R'], gain: 30, bridged: true, supply: '7–15 V', color: '#1565c0' }),
  amplifier({ type: 'tda2030a', name: 'TDA2030A 18 W amplifier module', description: 'Mono class-AB amplifier with an output capacitor.', channels: ['L'], gain: 30, bridged: false, supply: '6–24 V (single)', color: '#263238' }),
  amplifier({ type: 'tda7297', name: 'TDA7297 2×15 W amplifier module', description: 'Stereo bridge amplifier with a heatsink.', channels: ['L', 'R'], gain: 30, bridged: true, supply: '6.5–18 V', color: '#212121' }),
  amplifier({ type: 'lm386-module', name: 'LM386 amplifier module', description: 'Classic 0.5 W mono amplifier with a volume pot.', channels: ['L'], gain: 20, bridged: false, supply: '4–12 V', color: '#2e7d32' }),
  amplifier({ type: 'xd-58b', name: 'XD-58B (HXJ8002) mini amplifier', description: '3 W mono class-AB bridge amplifier.', channels: ['L'], gain: 10, bridged: true, supply: '2–5.5 V', color: '#1565c0' }),
];

/** A line-level stereo tone as a stand-in for streamed or decoded audio. */
export class ToneOut implements Element {
  dynamic = true;
  maxDt: number;
  constructor(
    readonly out: number,
    readonly gnd: number,
    readonly freq: number,
    readonly vpk: number,
    readonly playing: boolean,
  ) {
    this.maxDt = 1 / (freq * 40);
  }
  stamp(s: Stamper) {
    const v = this.playing ? 1.25 + this.vpk * Math.sin(2 * Math.PI * this.freq * s.t) : 1.25;
    s.source(this.out, this.gnd, v, 100);
  }
}

function audioSource(type: string, name: string, description: string, color: string): ComponentDef {
  const pins = ['VCC', 'GND', 'L', 'R'];
  return {
    type,
    name,
    category: 'Audio',
    description: `${description} The streamed audio is represented by a test tone (set its pitch and level; Play starts it) as a line-level signal on L/R around 1.25 V.`,
    width: 70,
    height: 50,
    pins: pins.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })),
    props: {
      playing: { type: 'boolean', label: 'Play', default: true },
      frequency: { type: 'range', label: 'Tone', default: 440, min: 50, max: 4000, step: 1, unit: 'Hz' },
      level: { type: 'range', label: 'Level', default: 0.3, min: 0, max: 1, step: 0.01, unit: 'V' },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 200));
      for (const ch of ['L', 'R']) ctx.add(new ToneOut(n[ch], n.GND, part.props.frequency, part.props.level, !!part.props.playing));
    },
    Render: ({ part }) => (
      <g>
        <Panel w={70} h={50} color={color} title={name.split(' (')[0]} left={pins} />
        <text x={46} y={24} fontSize={8} fill={part.props.playing ? '#4fc3f7' : '#777'} textAnchor="middle">
          {part.props.playing ? '♪' : '■'}
        </text>
      </g>
    ),
  };
}

const AUDIO_SOURCES = [
  audioSource('mh-m18', 'MH-M18 Bluetooth audio receiver', 'Bluetooth 4.2 audio receiver board (5 V).', '#1565c0'),
  audioSource('bt-mp3-board', 'Bluetooth MP3 decoder board (SD/USB/FM)', 'Standalone player board with buttons and remote.', '#212121'),
  audioSource('pcm2704', 'PCM2704 USB DAC', 'USB sound card with line output.', '#2e7d32'),
];

// ── Pulse and PWM generators ────────────────────────────────────────────────
class PulseGen extends PinDevice {
  private phase = false;
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly freq: number,
    readonly duty: number,
    readonly outs: string[],
    readonly deadtime = 0,
  ) {
    super(nodes, vcc, gnd, { outputs: outs, vmin: 3, rout: 20 });
  }
  protected onPower(on: boolean) {
    if (on) this.cycle();
  }
  private cycle() {
    if (!this.powered) return;
    const period = 1 / this.freq;
    if (this.outs.length === 1) {
      const high = clamp(this.duty, 0.001, 0.999) * period;
      this.drive(this.outs[0], true);
      this.flush();
      this.after(high, () => {
        this.drive(this.outs[0], false);
        this.flush();
      });
      this.after(period, () => this.cycle());
      return;
    }
    // Push-pull: A and B alternate each half-period with a dead time between them.
    const out = this.outs[this.phase ? 1 : 0];
    this.phase = !this.phase;
    const on = period / 2 - this.deadtime;
    this.drive(out, true);
    this.flush();
    this.after(on, () => {
      this.drive(out, false);
      this.flush();
    });
    this.after(period / 2, () => this.cycle());
  }
}

function pulseModule(o: { type: string; name: string; description: string; fmin: number; fmax: number; fdef: number; pushPull?: boolean; color: string }): ComponentDef {
  const outs = o.pushPull ? ['OUTA', 'OUTB'] : ['OUT'];
  const pins = ['VCC', 'GND', ...outs];
  return {
    type: o.type,
    name: o.name,
    category: 'Modules',
    description: o.description,
    width: 70,
    height: 50,
    pins: pins.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })),
    props: {
      frequency: { type: 'range', label: 'Frequency', default: o.fdef, min: o.fmin, max: o.fmax, step: o.fmin, unit: 'Hz' },
      ...(o.pushPull ? {} : { duty: { type: 'range', label: 'Duty cycle', default: 50, min: 1, max: 99, step: 1, unit: '%' } }),
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 1000));
      ctx.add(new PulseGen(n, n.VCC, n.GND, part.props.frequency, (part.props.duty ?? 50) / 100, outs, o.pushPull ? 0.04 / part.props.frequency : 0));
    },
    Render: ({ part }) => (
      <g>
        <Panel w={70} h={50} color={o.color} title={o.name.split(' (')[0]} left={pins} />
        <text x={46} y={24} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {part.props.frequency >= 1000 ? `${(part.props.frequency / 1000).toFixed(1)}k` : part.props.frequency}Hz{o.pushPull ? '' : ` ${part.props.duty}%`}
        </text>
      </g>
    ),
  };
}

const PULSE = [
  pulseModule({ type: 'ne555-module', name: 'NE555 pulse generator module', description: 'Square wave from a 555 with frequency and duty pots (≈ 1 Hz–200 kHz across its jumper ranges), 5–15 V.', fmin: 1, fmax: 200_000, fdef: 1000, color: '#1565c0' }),
  pulseModule({ type: 'xy-lpwm', name: 'PWM generator XY-LPWM (with display)', description: 'Digital PWM generator, 1 Hz–150 kHz, duty 0–100 %, 3.3–30 V; output level follows VCC.', fmin: 1, fmax: 150_000, fdef: 1000, color: '#212121' }),
  pulseModule({ type: 'sg3525-module', name: 'SG3525 PWM controller module', description: 'Push-pull PWM (OUTA/OUTB alternate with dead time), 100 Hz–100 kHz — drives MOSFET inverters and converters.', fmin: 100, fmax: 100_000, fdef: 50, pushPull: true, color: '#c62828' }),
];

// ── Thermostats and humidistats ─────────────────────────────────────────────
/** Relay contact driven by a hysteresis decision on a measured value. */
class ControlRelay implements Element {
  constructor(
    readonly com: number,
    readonly no: number,
    readonly on: boolean,
  ) {}
  stamp(s: Stamper) {
    if (this.on) s.conductance(this.com, this.no, 1 / 0.03);
  }
}

function controller(o: { type: string; name: string; description: string; quantity: 'temp' | 'rh'; relays: ('heat' | 'cool' | 'humid' | 'dry')[]; color: string }): ComponentDef {
  const isT = o.quantity === 'temp';
  const unit = isT ? '°C' : '%';
  const contacts = o.relays.flatMap((_, i) => (o.relays.length > 1 ? [`COM${i + 1}`, `NO${i + 1}`] : ['COM', 'NO']));
  const pins = ['V+', 'GND', ...contacts];
  return {
    type: o.type,
    name: o.name,
    category: 'Modules',
    description: o.description,
    width: 90,
    height: pins.length * 10 + 10,
    pins: [...pins.slice(0, 2).map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...contacts.map((id, i) => ({ id, x: 90, y: 10 + i * 10 }))],
    props: {
      value: { type: 'range', label: isT ? 'Probe temperature' : 'Humidity', default: isT ? 22 : 55, min: isT ? -50 : 0, max: isT ? 110 : 100, step: 0.1, unit },
      setpoint: { type: 'range', label: 'Set point', default: isT ? 25 : 60, min: isT ? -50 : 0, max: isT ? 110 : 100, step: 0.1, unit },
      hysteresis: { type: 'range', label: 'Hysteresis', default: isT ? 1 : 3, min: 0.1, max: 15, step: 0.1, unit },
      ...(o.relays.length === 1 && isT ? { mode: { type: 'select', label: 'Mode', default: 'heat', options: [option('heat', 'Heating (on below set)'), option('cool', 'Cooling (on above set)')] } } : {}),
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n['V+'], n.GND, 240));
      const st = ctx.state('ctl', () => ({ on: o.relays.map(() => false) }));
      const x = part.props.value;
      const sp = part.props.setpoint;
      const hy = part.props.hysteresis;
      o.relays.forEach((kind0, i) => {
        const kind = o.relays.length === 1 && isT ? part.props.mode : kind0;
        const below = kind === 'heat' || kind === 'humid';
        const on = st.on[i];
        // Hysteresis: switch on past set − hyst (heating) / set + hyst (cooling), off at the set point.
        const next = below ? (on ? x < sp : x < sp - hy) : on ? x > sp : x > sp + hy;
        st.on[i] = next;
        ctx.add(new ControlRelay(ctx.node(contacts[i * 2]), ctx.node(contacts[i * 2 + 1]), next));
        ctx.probe(`k${i}`, () => (st.on[i] ? 1 : 0));
      });
    },
    Render: ({ part, state, running }) => (
      <g>
        <Panel w={90} h={pins.length * 10 + 10} color={o.color} title={o.name.split(' (')[0]} left={['V+', 'GND']} right={contacts} />
        <rect x={22} y={22} width={40} height={14} rx={1} fill="#1b1b1b" />
        <text x={42} y={32} fontSize={8} fill="#ff3d00" textAnchor="middle" fontFamily="monospace">
          {Number(part.props.value).toFixed(1)}
        </text>
        {o.relays.map((_, i) => (
          <circle key={i} cx={67} cy={25 + i * 8} r={2.2} fill={running && state[`k${i}`] ? '#ff3b2f' : '#5a1a1a'} />
        ))}
      </g>
    ),
  };
}

const CONTROLLERS = [
  controller({ type: 'xh-w1209', name: 'XH-W1209 thermostat (NTC + relay)', description: '12 V digital thermostat with NTC probe and a 10 A relay: heating mode closes COM–NO below the set point minus hysteresis; cooling mode above it.', quantity: 'temp', relays: ['heat'], color: '#c62828' }),
  controller({ type: 'xh-m452', name: 'XH-M452 humidity controller', description: '12 V RH controller: humidify (relay on) below set − hysteresis, off at the set point.', quantity: 'rh', relays: ['humid'], color: '#1565c0' }),
  controller({ type: 'stc-1000', name: 'Panel thermostat STC-1000 (W3230 / XH-W3001)', description: 'Panel controller with separate heating (relay 1) and cooling (relay 2) outputs around one set point.', quantity: 'temp', relays: ['heat', 'cool'], color: '#212121' }),
];

// ── Panel volt / amp meter ──────────────────────────────────────────────────
export const voltAmpMeter: ComponentDef = {
  type: 'dsn-vc288',
  name: 'Panel volt-amp meter (DSN-VC288)',
  category: 'Instruments',
  description: 'Dual display: the thin red lead powers it (4.5–30 V), the yellow lead measures voltage (0–100 V) and the load current returns through the thick black → shunt (0–10 A).',
  width: 90,
  height: 50,
  pins: [
    { id: 'VCC', x: 0, y: 10, label: 'Power + (thin red)' },
    { id: 'GND', x: 0, y: 20, label: 'Power − (thin black)' },
    { id: 'V', x: 0, y: 30, label: 'Measure V (yellow)' },
    { id: 'A-', x: 90, y: 20, label: 'Load − in (thick black)' },
    { id: 'A+', x: 90, y: 30, label: 'To supply − (thick red)' },
  ],
  internal: [['GND', 'A+']],
  electrical(ctx) {
    const n = nodesOf(ctx, ['VCC', 'GND', 'V', 'A-', 'A+']);
    ctx.add(new Resistor(n.VCC, n.GND, 250));
    ctx.add(new Resistor(n.V, n.GND, 200_000));
    const shunt = new Resistor(n['A-'], n['A+'], 0.01);
    ctx.add(shunt);
    ctx.probe('volts', (v) => at(v, n.V) - at(v, n.GND));
    ctx.probe('amps', (v) => shunt.current(v));
    ctx.probe('on', (v) => at(v, n.VCC) - at(v, n.GND));
  },
  Render: ({ state, running }) => {
    const on = running && (state.on ?? 0) > 4;
    return (
      <g>
        <rect x={0} y={0} width={90} height={50} rx={3} fill="#212121" />
        <rect x={14} y={6} width={62} height={18} fill="#1b1b1b" />
        <rect x={14} y={26} width={62} height={18} fill="#1b1b1b" />
        <text x={45} y={19} fontSize={11} fill={on ? '#ff3d00' : '#3a1210'} textAnchor="middle" fontFamily="monospace">
          {on ? (state.volts ?? 0).toFixed(2) : '8.88'}
        </text>
        <text x={45} y={39} fontSize={11} fill={on ? '#2979ff' : '#10243d'} textAnchor="middle" fontFamily="monospace">
          {on ? Math.abs(state.amps ?? 0).toFixed(2) : '8.88'}
        </text>
      </g>
    );
  },
};

// ── Matrix keypads ──────────────────────────────────────────────────────────
function keypad(type: string, name: string, rows: number, cols: number, labels: string[]): ComponentDef {
  const pins = [...Array.from({ length: rows }, (_, i) => `R${i + 1}`), ...Array.from({ length: cols }, (_, i) => `C${i + 1}`)];
  const w = Math.max(cols * 22 + 12, pins.length * 10 + 10);
  const h = rows * 22 + 28;
  function Render({ part, running, setProp }: PartRenderProps) {
    const pressed: number = part.props.key ?? -1;
    return (
      <g>
        <rect x={0} y={0} width={w} height={h - 10} rx={4} fill="#202733" />
        {labels.map((k, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const down = pressed === i;
          return (
            <g
              key={i}
              {...interactive(running)}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                (e.target as globalThis.Element).setPointerCapture(e.pointerId);
                setProp('key', i);
              }}
              onPointerUp={() => setProp('key', -1)}
              onPointerCancel={() => setProp('key', -1)}
            >
              <rect x={8 + c * 22} y={6 + r * 22} width={18} height={18} rx={3} fill={down ? '#3949ab' : '#e8eaf6'} />
              <text x={17 + c * 22} y={18 + r * 22} fontSize={8} textAnchor="middle" fill={down ? '#fff' : '#283593'} fontFamily={FONT} fontWeight={800}>
                {k}
              </text>
            </g>
          );
        })}
        {pins.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} ${h - 10} V${h}`} stroke={LEG} strokeWidth={1.4} />
        ))}
      </g>
    );
  }
  return {
    type,
    name,
    category: 'Input',
    description: `Membrane keypad, ${rows} row${rows > 1 ? 's' : ''} × ${cols} column${cols > 1 ? 's' : ''}: a pressed key joins its row and column pins. Works with the Keypad library. Press keys while simulating.`,
    width: w,
    height: h,
    pins: pins.map((id, i) => ({ id, x: 10 + i * 10, y: h })),
    electrical(ctx, part) {
      const k: number = part.props.key ?? -1;
      if (k < 0 || k >= labels.length) return;
      ctx.add(new Resistor(ctx.node(`R${Math.floor(k / cols) + 1}`), ctx.node(`C${(k % cols) + 1}`), 50));
    },
    Render,
  };
}

const KEYPADS = [
  keypad('keypad-4x3', 'Keypad 4×3 (membrane, phone layout)', 4, 3, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']),
  keypad('keypad-1x4', 'Keypad 1×4 (membrane)', 1, 4, ['1', '2', '3', '4']),
  keypad('keypad-1x1', 'Single-key membrane button', 1, 1, ['●']),
];

// ── Li-ion cell with state of charge, chargers, BMS, level indicator ────────
/** Open-circuit voltage of a Li-ion cell vs state of charge (0–1). */
const ocv = (soc: number) => 3.0 + 1.2 * soc - 0.35 * Math.exp(-soc * 12) + 0.15 * Math.max(0, soc - 0.9) * 10 * 0.1;

class LiionCell implements Element {
  dynamic = true;
  maxDt = 0.05;
  constructor(
    readonly p: number,
    readonly m: number,
    readonly mah: number,
    readonly st: { soc: number },
    readonly r = 0.08,
  ) {}
  stamp(s: Stamper) {
    s.source(this.p, this.m, ocv(this.st.soc), this.r);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (!info.transient) return;
    const i = (ocv(this.st.soc) - (at(v, this.p) - at(v, this.m))) / this.r; // discharge current
    this.st.soc = clamp(this.st.soc - (i * info.dt) / 3600 / (this.mah / 1000), 0, 1);
  }
}

export const liionCell: ComponentDef = {
  type: 'li-ion-cell',
  name: 'Li-ion cell with charge state (18650)',
  category: 'Power',
  description: 'Rechargeable cell whose voltage follows its state of charge (3.0 V empty → 4.2 V full) as current flows in or out. Set capacity and starting charge; pair it with a TP4056.',
  width: 50,
  height: 80,
  pins: [
    { id: '-', x: 10, y: 0, label: '−' },
    { id: '+', x: 40, y: 0, label: '+' },
  ],
  props: {
    capacity: { type: 'select', label: 'Capacity', default: '2600', options: ['500', '1000', '2000', '2600', '3400'].map((c) => option(c, `${c} mAh`)) },
    charge: { type: 'range', label: 'Starting charge', default: 50, min: 0, max: 100, step: 1, unit: '%' },
  },
  electrical(ctx, part) {
    const st = ctx.state('cell', () => ({ soc: part.props.charge / 100 }));
    ctx.add(new LiionCell(ctx.node('+'), ctx.node('-'), Number(part.props.capacity), st));
    ctx.probe('soc', () => st.soc * 100);
  },
  Render: ({ state, running, part }) => {
    const soc = running ? (state.soc ?? part.props.charge) : part.props.charge;
    return (
      <g>
        <rect x={6} y={0} width={8} height={8} rx={1} fill="#9aa" />
        <rect x={36} y={0} width={8} height={8} rx={1} fill="#9aa" />
        <rect x={2} y={8} width={46} height={72} rx={4} fill="#6a1b9a" stroke="#0005" />
        <rect x={10} y={22 + 50 * (1 - soc / 100)} width={30} height={50 * (soc / 100)} fill={soc > 20 ? '#69f0ae' : '#ff5252'} opacity={0.8} />
        <text x={25} y={50} fontSize={9} fill="#fff" textAnchor="middle" fontWeight="bold" fontFamily="sans-serif">
          {Math.round(soc)}%
        </text>
      </g>
    );
  },
};

/** Linear CC/CV charger: draws from IN, pushes up to `amps` into BAT until it reaches `vfull`. */
export class Charger implements Element {
  nonlinear = true;
  private static readonly G = 50;
  charging = 0;
  constructor(
    readonly inP: number,
    readonly inN: number,
    readonly bp: number,
    readonly bn: number,
    readonly vfull: number,
    readonly amps: number,
    readonly vinMin: number,
  ) {}
  stamp(s: Stamper) {
    const vin = s.v(this.inP) - s.v(this.inN);
    const vb = s.v(this.bp) - s.v(this.bn);
    s.conductance(this.inP, this.inN, 1e-4);
    if (vin < this.vinMin || vin < vb + 0.2) {
      this.charging = 0;
      return;
    }
    const G = Charger.G;
    const cv = G * (this.vfull - vb);
    if (cv <= 0) {
      this.charging = 0;
      return;
    }
    if (cv >= this.amps) {
      this.charging = this.amps;
      s.current(this.bp, this.bn, this.amps);
      s.current(this.inN, this.inP, this.amps);
      return;
    }
    // CV region: i = G·(Vfull − Vb), drawn from the input as well.
    this.charging = cv;
    const nodes = [this.bp, this.bn, this.inP, this.inN];
    const v = nodes.map((x) => s.v(x));
    s.device(nodes, [-cv, cv, cv, -cv], [[G, -G, 0, 0], [-G, G, 0, 0], [-G, G, 0, 0], [G, -G, 0, 0]], v);
  }
}

function charger(o: { type: string; name: string; description: string; vfull: number; amps: number; vinMin: number; color: string }): ComponentDef {
  const pins = ['IN+', 'IN-', 'B+', 'B-', 'OUT+', 'OUT-'];
  return {
    type: o.type,
    name: o.name,
    category: 'Power',
    description: o.description,
    width: 80,
    height: 50,
    pins: [
      { id: 'IN+', x: 0, y: 10, label: 'Input + (USB 5 V)' },
      { id: 'IN-', x: 0, y: 20, label: 'Input −' },
      { id: 'B+', x: 80, y: 10, label: 'Battery +' },
      { id: 'B-', x: 80, y: 20, label: 'Battery −' },
      { id: 'OUT+', x: 80, y: 30, label: 'Load + (protected)' },
      { id: 'OUT-', x: 80, y: 40, label: 'Load −' },
    ],
    internal: [
      ['B+', 'OUT+'],
      ['IN-', 'B-', 'OUT-'],
    ],
    electrical(ctx) {
      const n = nodesOf(ctx, pins);
      const c = new Charger(n['IN+'], n['IN-'], n['B+'], n['B-'], o.vfull, o.amps, o.vinMin);
      ctx.add(c);
      ctx.probe('charging', () => c.charging);
      ctx.probe('vin', (v) => at(v, n['IN+']) - at(v, n['IN-']));
    },
    Render: ({ state, running }) => {
      const powered = running && (state.vin ?? 0) > o.vinMin;
      const charging = powered && (state.charging ?? 0) > o.amps * 0.1;
      return (
        <g>
          <Panel w={80} h={50} color={o.color} title={o.name.split(' (')[0]} left={['IN+', 'IN−']} right={['B+', 'B−', 'OUT+', 'OUT−']} />
          {charging && <Glow cx={30} cy={30} r={6} color="#ff3b2f" intensity={1} />}
          <circle cx={30} cy={30} r={2.2} fill={charging ? '#ff3b2f' : '#5a1a1a'} />
          <circle cx={40} cy={30} r={2.2} fill={powered && !charging ? '#4aa8ff' : '#10243d'} />
        </g>
      );
    },
  };
}

const CHARGERS = [
  charger({ type: 'tp4056', name: 'TP4056 Li-ion charger (1 A, with protection)', description: 'Single-cell CC/CV charger from 5 V USB: up to 1 A until the cell reaches 4.2 V, then tapering. Red LED = charging, blue = done. OUT± is the protected load output (DW01).', vfull: 4.2, amps: 1, vinMin: 4.3, color: '#1565c0' }),
  charger({ type: 'tp5100', name: 'TP5100 1S/2S charger (2 A)', description: 'Switching charger, 2 A, set for one cell (4.2 V) here; 5–18 V input.', vfull: 4.2, amps: 2, vinMin: 5, color: '#1b5e20' }),
  charger({ type: 'tp5000', name: 'TP5000 LiFePO4 / Li-ion charger', description: '1 A switching charger, configured for LiFePO4 (3.6 V full).', vfull: 3.6, amps: 1, vinMin: 4.5, color: '#2e7d32' }),
  charger({ type: 'cn3761', name: 'CN3761 solar Li-ion charger', description: 'Solar-friendly charger (input-voltage regulation keeps a panel near its power point), 4.2 V, ~1 A.', vfull: 4.2, amps: 1, vinMin: 4.5, color: '#f9a825' }),
  charger({ type: 'usbc-2s-charger', name: 'USB-C multi-cell charger (2S, 8.4 V)', description: '5 V USB-C boost charger for series packs (here 2S, 8.4 V full, ~1 A).', vfull: 8.4, amps: 1, vinMin: 4.5, color: '#212121' }),
];

/** Battery protection: disconnects P− from B− outside the cell-voltage window (with hysteresis). */
class Protection implements Element {
  dynamic = true;
  maxDt = 0.01;
  constructor(
    readonly bp: number,
    readonly bn: number,
    readonly pn: number,
    readonly cells: number,
    readonly st: { open: boolean },
  ) {}
  stamp(s: Stamper) {
    s.conductance(this.bn, this.pn, this.st.open ? 1e-9 : 1 / 0.01);
  }
  accept(v: Float64Array) {
    const vc = (at(v, this.bp) - at(v, this.bn)) / this.cells;
    if (!this.st.open && (vc < 2.5 || vc > 4.28)) this.st.open = true;
    else if (this.st.open && vc > 2.9 && vc < 4.15) this.st.open = false;
  }
}

export const bms: ComponentDef = {
  type: 'bms',
  name: 'Li-ion BMS / protection board',
  category: 'Power',
  description: 'Protects a series pack: cuts P− off when any cell would drop below 2.5 V or exceed 4.28 V (reconnects at 2.9 V / 4.15 V). B+/B− to the pack, P+/P− to the load or charger.',
  width: 70,
  height: 50,
  pins: [
    { id: 'B+', x: 0, y: 10, label: 'Pack +' },
    { id: 'B-', x: 0, y: 20, label: 'Pack −' },
    { id: 'P+', x: 70, y: 10, label: 'Output +' },
    { id: 'P-', x: 70, y: 20, label: 'Output − (switched)' },
  ],
  internal: [['B+', 'P+']],
  props: { cells: { type: 'select', label: 'Cells', default: '1', options: ['1', '2', '3', '4', '6'].map((c) => option(c, `${c}S`)) } },
  electrical(ctx, part) {
    const st = ctx.state('bms', () => ({ open: false }));
    ctx.add(new Protection(ctx.node('B+'), ctx.node('B-'), ctx.node('P-'), Number(part.props.cells), st));
    ctx.probe('open', () => (st.open ? 1 : 0));
  },
  Render: ({ part, state }) => (
    <g>
      <Panel w={70} h={50} color="#1b5e20" title={`BMS ${part.props.cells}S`} left={['B+', 'B−']} right={['P+', 'P−']} />
      <text x={35} y={32} fontSize={5} fill={state.open ? '#ff5252' : '#69f0ae'} textAnchor="middle" fontFamily={FONT}>
        {state.open ? 'CUT OFF' : 'OK'}
      </text>
    </g>
  ),
};

export const batteryIndicator: ComponentDef = {
  type: 'battery-indicator',
  name: 'Battery level indicator (KA2284, 4 LEDs)',
  category: 'Power',
  description: 'Four LEDs light at 25/50/75/100 % of the pack range (1S: 3.0–4.2 V per cell). Connect across the battery.',
  width: 70,
  height: 40,
  pins: [
    { id: 'B+', x: 0, y: 10 },
    { id: 'B-', x: 0, y: 20 },
  ],
  props: { cells: { type: 'select', label: 'Cells', default: '1', options: ['1', '2', '3', '4'].map((c) => option(c, `${c}S`)) } },
  electrical(ctx) {
    const p = ctx.node('B+');
    const m = ctx.node('B-');
    ctx.add(new Resistor(p, m, 400));
    ctx.probe('v', (v) => at(v, p) - at(v, m));
  },
  Render: ({ part, state, running }) => {
    const cells = Number(part.props.cells);
    const frac = clamp(((state.v ?? 0) / cells - 3.0) / 1.2, 0, 1);
    const lit = running ? Math.ceil(frac * 4 - 0.01) : 0;
    return (
      <g>
        <Panel w={70} h={40} color="#212121" title="KA2284" left={['B+', 'B−']} />
        {[0, 1, 2, 3].map((i) => (
          <circle key={i} cx={28 + i * 10} cy={16} r={3} fill={i < lit ? ['#ff3b2f', '#ffd23f', '#3dff6a', '#3dff6a'][i] : '#333'} />
        ))}
      </g>
    );
  },
};

// ── RC electronics ──────────────────────────────────────────────────────────
/** Measures servo pulse widths on S and keeps the latest (seconds) in `st.width`. */
class PulseReader extends PinDevice {
  private rise = 0;
  private key = '';
  /** `keyOf` buckets the width into the states that change the circuit (part of the solution cache key). */
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly st: { width: number },
    readonly onWidth?: (w: number) => void,
    outputs: string[] = [],
    readonly keyOf: (w: number) => string = () => '',
  ) {
    super(nodes, vcc, gnd, { inputs: ['S'], outputs, vmin: 3, thresholds: [1, 2] });
  }
  protected stateKey() {
    return this.key;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'S') return;
    const t = this.host.now();
    if (level) {
      this.rise = t;
      return;
    }
    const w = t - this.rise;
    if (w < 0.0005 || w > 0.0025) return;
    this.st.width = w;
    const key = this.keyOf(w);
    if (key !== this.key) {
      this.key = key;
      this.markChanged();
      this.flush();
    }
    this.onWidth?.(w);
  }
  pulse(pin: string, width: number) {
    this.drive(pin, true);
    this.flush();
    this.after(width, () => {
      this.drive(pin, false);
      this.flush();
    });
  }
}

export const servoReverser: ComponentDef = {
  type: 'servo-reverser',
  name: 'Servo signal reverser',
  category: 'RC',
  description: 'Mirrors a servo signal around 1.5 ms (an input of 1.0 ms becomes 2.0 ms), so a servo turns the opposite way. In: S, power +/−; out: OUT.',
  width: 60,
  height: 50,
  pins: ['-', '+', 'S', 'OUT'].map((id, i) => ({ id, x: 0, y: 10 + i * 10 })),
  electrical(ctx) {
    const n = nodesOf(ctx, ['-', '+', 'S', 'OUT']);
    ctx.add(new Resistor(n['+'], n['-'], 2000));
    const st = ctx.state('rev', () => ({ width: 0.0015 }));
    const dev: PulseReader = new PulseReader(n, n['+'], n['-'], st, (w) => dev.pulse('OUT', 0.003 - w), ['OUT']);
    ctx.add(dev);
  },
  Render: () => <Panel w={60} h={50} color="#455a64" title="REVERSE" left={['−', '+', 'S', 'OUT']} />,
};

class RcSwitch implements Element {
  constructor(
    readonly a: number,
    readonly b: number,
    readonly st: { width: number },
  ) {}
  stamp(s: Stamper) {
    s.conductance(this.a, this.b, this.st.width > 0.0015 ? 1 / 0.01 : 1e-9);
  }
}

export const rcSwitch: ComponentDef = {
  type: 'rc-switch',
  name: 'RC PWM electronic switch (30 A)',
  category: 'RC',
  description: 'Receiver-controlled power switch: a servo pulse longer than 1.5 ms closes LOAD− to BAT− (MOSFET low side). 3.7–27 V, 30 A.',
  width: 80,
  height: 50,
  pins: [
    { id: '-', x: 0, y: 10, label: 'Signal −' },
    { id: '+', x: 0, y: 20, label: 'Signal +' },
    { id: 'S', x: 0, y: 30, label: 'Signal' },
    { id: 'BAT-', x: 80, y: 10, label: 'Battery −' },
    { id: 'LOAD-', x: 80, y: 20, label: 'Load −' },
  ],
  electrical(ctx) {
    const n = nodesOf(ctx, ['-', '+', 'S', 'BAT-', 'LOAD-']);
    ctx.add(new Resistor(n['+'], n['-'], 5000));
    const st = ctx.state('rcsw', () => ({ width: 0.001 }));
    ctx.add(new PulseReader(n, n['+'], n['-'], st, undefined, [], (w) => (w > 0.0015 ? '1' : '0')));
    ctx.add(new RcSwitch(n['LOAD-'], n['BAT-'], st));
    ctx.probe('on', () => (st.width > 0.0015 ? 1 : 0));
  },
  Render: ({ state, running }) => (
    <g>
      <Panel w={80} h={50} color="#212121" title="RC SWITCH" left={['−', '+', 'S']} right={['BAT−', 'LOAD−']} />
      <circle cx={40} cy={28} r={3} fill={running && state.on ? '#3dff6a' : '#123a1c'} />
    </g>
  ),
};

/** Receiver: emits 50 Hz servo pulses on CH1…CH6 from the stick/switch positions (−100…100). */
class Receiver extends PinDevice {
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly channels: number[],
  ) {
    super(nodes, vcc, gnd, { outputs: channels.map((_, i) => `CH${i + 1}`), vmin: 4, rout: 100 });
  }
  protected onPower(on: boolean) {
    if (on) this.frame();
  }
  private frame() {
    if (!this.powered) return;
    let t = 0;
    this.channels.forEach((pos, i) => {
      const w = 0.0015 + (clamp(pos, -100, 100) / 100) * 0.0005;
      this.after(t, () => {
        this.drive(`CH${i + 1}`, true);
        this.flush();
      });
      this.after(t + w, () => {
        this.drive(`CH${i + 1}`, false);
        this.flush();
      });
      t += 0.0025;
    });
    this.after(0.02, () => this.frame());
  }
}

const CH = ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6'];
export const rcReceiver: ComponentDef = {
  type: 'rc-receiver',
  name: 'RC receiver (FlySky FS-iA6B, PWM)',
  category: 'RC',
  description: '6-channel 2.4 GHz receiver with its transmitter folded into the inspector: each CH pin outputs 50 Hz servo pulses (1.0–2.0 ms) from the stick and switch positions. Powered from 4–6.5 V (BEC).',
  width: 90,
  height: 90,
  pins: [{ id: '+', x: 0, y: 10 }, { id: '-', x: 0, y: 20 }, ...CH.map((id, i) => ({ id, x: 90, y: 10 + i * 10 }))],
  props: Object.fromEntries(
    ['Roll (CH1)', 'Pitch (CH2)', 'Throttle (CH3)', 'Yaw (CH4)', 'SwA (CH5)', 'SwB (CH6)'].map((label, i) => [`ch${i + 1}`, { type: 'range', label, default: i === 2 ? -100 : 0, min: -100, max: 100, step: 1, unit: '' }]),
  ),
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['+', '-', ...CH]);
    ctx.add(new Resistor(n['+'], n['-'], 100));
    ctx.add(new Receiver(n, n['+'], n['-'], CH.map((_, i) => part.props[`ch${i + 1}`])));
  },
  Render: () => <Panel w={90} h={90} color="#212121" title="FS-iA6B" left={['+', '−']} right={CH} />,
};

/** ESC power stage: motor terminals driven from the battery by the throttle (signed for brushed). */
class EscStage implements Element {
  nonlinear = true;
  constructor(
    readonly bp: number,
    readonly bn: number,
    readonly ma: number,
    readonly mb: number,
    readonly st: { width: number },
    readonly bidirectional: boolean,
  ) {}
  throttle() {
    const w = this.st.width;
    if (this.bidirectional) return clamp((w - 0.0015) / 0.0005, -1, 1);
    return clamp((w - 0.00105) / 0.0009, 0, 1);
  }
  stamp(s: Stamper) {
    const thr = this.throttle();
    const g = 1 / 0.02;
    // Each motor terminal is a voltage divided from the battery (an averaged half-bridge).
    const fa = Math.max(0, thr);
    const fb = Math.max(0, -thr);
    for (const [out, f] of [[this.ma, fa], [this.mb, fb]] as const) {
      const vo = s.v(out);
      const vp = s.v(this.bp);
      const vn = s.v(this.bn);
      const i = g * (vo - vn - f * (vp - vn));
      const row = [g, -g * f, -g + g * f];
      s.device([out, this.bp, this.bn], [i, -i * f, -i * (1 - f)], [row, row.map((x) => -x * f), row.map((x) => -x * (1 - f))], [vo, vp, vn]);
    }
  }
}

export const brushedEsc: ComponentDef = {
  type: 'brushed-esc',
  name: 'Brushed ESC (QuicRun, bidirectional)',
  category: 'RC',
  description: 'Car/boat speed controller: 1.5 ms is stop, 2.0 ms full forward, 1.0 ms full reverse. Battery on B+/B−, motor on M+/M−; the BEC gives 6 V for the receiver.',
  width: 90,
  height: 60,
  pins: [
    { id: 'S', x: 0, y: 10, label: 'Signal' },
    { id: 'BEC+', x: 0, y: 20, label: 'BEC 6 V out' },
    { id: 'BEC-', x: 0, y: 30, label: 'BEC −' },
    { id: 'B+', x: 90, y: 10, label: 'Battery +' },
    { id: 'B-', x: 90, y: 20, label: 'Battery −' },
    { id: 'M+', x: 90, y: 40, label: 'Motor +' },
    { id: 'M-', x: 90, y: 50, label: 'Motor −' },
  ],
  internal: [['BEC-', 'B-']],
  electrical(ctx) {
    const n = nodesOf(ctx, ['S', 'BEC+', 'BEC-', 'B+', 'B-', 'M+', 'M-']);
    const st = ctx.state('esc', () => ({ width: 0.0015 }));
    ctx.add(new PulseReader({ S: n.S }, n['B+'], n['B-'], st, undefined, [], (w) => String(Math.round(w * 1e5))));
    ctx.add(new EscStage(n['B+'], n['B-'], n['M+'], n['M-'], st, true));
    ctx.add(new Resistor(n['BEC+'], n['BEC-'], 1e6));
    ctx.add(new EscBec(n['B+'], n['B-'], n['BEC+'], 6));
  },
  Render: () => <Panel w={90} h={60} color="#1565c0" title="ESC" left={['S', 'BEC+', 'BEC−']} right={['B+', 'B−', '', 'M+', 'M−']} />,
};

/** Linear BEC: regulates `volts` from the battery when it can. */
class EscBec implements Element {
  // Conditional on the solved battery voltage, so the solver must iterate.
  nonlinear = true;
  constructor(
    readonly bp: number,
    readonly bn: number,
    readonly out: number,
    readonly volts: number,
  ) {}
  stamp(s: Stamper) {
    const vb = s.v(this.bp) - s.v(this.bn);
    if (vb > this.volts + 0.5) s.source(this.out, this.bn, this.volts, 0.05);
  }
}

/** Brushless ESC + outrunner: battery power ∝ throttle³, speed = KV · V · throttle. */
class BldcDrive implements Element {
  constructor(
    readonly bp: number,
    readonly bn: number,
    readonly st: { width: number },
    readonly watts: number,
  ) {}
  throttle() {
    return clamp((this.st.width - 0.00105) / 0.0009, 0, 1);
  }
  stamp(s: Stamper) {
    const vb = Math.max(1, s.v(this.bp) - s.v(this.bn));
    const p = this.watts * this.throttle() ** 3;
    s.conductance(this.bp, this.bn, p / (vb * vb) + 1e-6);
  }
}

function bldc(type: string, name: string, description: string, kv: number, watts: number): ComponentDef {
  return {
    type,
    name,
    category: 'RC',
    description: `${description} Arm with a 1.0 ms signal; 1.1–2.0 ms sets the throttle. The ESC's BEC gives 5 V.`,
    width: 120,
    height: 70,
    pins: [
      { id: 'S', x: 0, y: 10, label: 'Signal' },
      { id: 'BEC+', x: 0, y: 20, label: 'BEC 5 V' },
      { id: 'BEC-', x: 0, y: 30, label: 'BEC −' },
      { id: 'B+', x: 0, y: 50, label: 'Battery +' },
      { id: 'B-', x: 0, y: 60, label: 'Battery −' },
    ],
    internal: [['BEC-', 'B-']],
    electrical(ctx) {
      const n = nodesOf(ctx, ['S', 'BEC+', 'BEC-', 'B+', 'B-']);
      const st = ctx.state('esc', () => ({ width: 0.001 }));
      ctx.add(new PulseReader({ S: n.S }, n['B+'], n['B-'], st, undefined, [], (w) => String(Math.round(w * 1e5))));
      const drive = new BldcDrive(n['B+'], n['B-'], st, watts);
      ctx.add(drive);
      ctx.add(new Resistor(n['BEC+'], n['BEC-'], 1e6));
      ctx.add(new EscBec(n['B+'], n['B-'], n['BEC+'], 5));
      ctx.probe('rpm', (v) => kv * Math.max(0, at(v, n['B+']) - at(v, n['B-'])) * drive.throttle());
      ctx.view(() => ({ version: Math.round(drive.throttle() * 100), throttle: drive.throttle() }));
    },
    Render: ({ part, state, running }) => {
      const view = useView(part.id);
      const spin = running && (view?.throttle ?? 0) > 0.02;
      return (
        <g>
          {[
            ['S', 10, '#ffeb3b'],
            ['BEC+', 20, '#e53935'],
            ['BEC−', 30, '#212121'],
            ['B+', 50, '#e53935'],
            ['B−', 60, '#212121'],
          ].map(([l, y, c]) => (
            <path key={l as string} d={`M0 ${y} H8`} stroke={c as string} strokeWidth={1.6} />
          ))}
          <rect x={4} y={4} width={40} height={60} rx={3} fill="#263238" />
          {[
            ['S', 10],
            ['BEC+', 20],
            ['BEC−', 30],
            ['B+', 50],
            ['B−', 60],
          ].map(([l, y]) => (
            <text key={l as string} x={7} y={(y as number) + 1.3} fontSize={3.6} fill="#fff" fontFamily={FONT} fontWeight={700}>
              {l}
            </text>
          ))}
          <text x={28} y={42} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            ESC
          </text>
          <path d="M44 34 H62" stroke="#c62828" strokeWidth={3} />
          <circle cx={90} cy={34} r={24} fill="#37474f" stroke="#111" />
          <g style={spin ? { transformOrigin: '90px 34px', animation: `spin ${Math.max(0.05, 0.6 - 0.55 * (view?.throttle ?? 0))}s linear infinite` } : undefined}>
            <path d="M66 34 H114" stroke="#90a4ae" strokeWidth={5} strokeLinecap="round" />
          </g>
          <circle cx={90} cy={34} r={5} fill="#b0bec5" />
          <text x={90} y={68} fontSize={4.5} textAnchor="middle" fontFamily={FONT}>
            {running ? `${Math.round(state.rpm ?? 0)} rpm` : `${kv} KV`}
          </text>
        </g>
      );
    },
  };
}

const BLDCS = [
  bldc('bldc-fpv', 'Brushless ESC + FPV motor (2207, 1900 KV)', '30–45 A BLHeli ESC with a 2207-class outrunner (2306/2807/2812 similar), 4S.', 1900, 600),
  bldc('bldc-multirotor', 'Brushless ESC + multirotor motor (3115, 900 KV)', 'ESC with a larger, low-KV motor (4006/5010 class) for camera drones.', 900, 800),
  bldc('bldc-thruster', 'Underwater thruster BLDC (ESC + 700 KV)', 'Waterproof thruster motor for ROVs (CW/CCW pairs), with its ESC.', 700, 350),
];

export const powerModule: ComponentDef = {
  type: 'apm-power-module',
  name: 'Flight-controller power module (APM/Pixhawk PM)',
  category: 'RC',
  description: 'Sits between battery and ESCs (XT60 in/out): supplies 5.3 V to the controller and reports battery voltage (VOLT = V / 10.1) and current (CURR = 0.0588 V per amp).',
  width: 90,
  height: 60,
  pins: [
    { id: 'IN+', x: 0, y: 10, label: 'Battery +' },
    { id: 'IN-', x: 0, y: 20, label: 'Battery −' },
    { id: 'OUT+', x: 90, y: 10, label: 'To ESCs +' },
    { id: 'OUT-', x: 90, y: 20, label: 'To ESCs −' },
    { id: '5V', x: 90, y: 30 },
    { id: 'VOLT', x: 90, y: 40 },
    { id: 'CURR', x: 90, y: 50 },
  ],
  internal: [['IN+', 'OUT+']],
  electrical(ctx) {
    const n = nodesOf(ctx, ['IN+', 'IN-', 'OUT+', 'OUT-', '5V', 'VOLT', 'CURR']);
    const shunt = new Resistor(n['OUT-'], n['IN-'], 0.0005);
    ctx.add(shunt);
    ctx.add(new EscBec(n['IN+'], n['IN-'], n['5V'], 5.3));
    ctx.add(new Resistor(n['IN+'], n.VOLT, 9100));
    ctx.add(new Resistor(n.VOLT, n['IN-'], 1000));
    // Current-sense amplifier: 0.0588 V/A from the shunt drop (0.5 mΩ → gain 117.6).
    ctx.add(new SenseAmp(n.CURR, n['IN-'], n['OUT-'], n['IN-'], 117.6));
  },
  Render: () => <Panel w={90} h={60} color="#c62828" title="POWER MODULE" left={['IN+', 'IN−']} right={['OUT+', 'OUT−', '5V', 'VOLT', 'CURR']} />,
};

/** Unidirectional sense amplifier: OUT − REF = gain · (A − B), clamped at 0. */
class SenseAmp implements Element {
  nonlinear = true;
  constructor(
    readonly out: number,
    readonly ref: number,
    readonly a: number,
    readonly b: number,
    readonly gain: number,
  ) {}
  stamp(s: Stamper) {
    const g = 1 / 100;
    const vd = s.v(this.a) - s.v(this.b);
    const k = vd > 0 ? this.gain : 0;
    const v = [s.v(this.out), s.v(this.ref), s.v(this.a), s.v(this.b)];
    const i = g * (v[0] - v[1] - k * vd);
    const row = [g, -g, -g * k, g * k];
    s.device([this.out, this.ref, this.a, this.b], [i, -i, 0, 0], [row, row.map((x) => -x), [0, 0, 0, 0], [0, 0, 0, 0]], v);
  }
}

export const pdb: ComponentDef = {
  type: 'pdb',
  name: 'Power distribution board (100 A)',
  category: 'RC',
  description: 'Splits the battery (XT60) to four ESCs: all + pads are joined, all − pads are joined.',
  width: 80,
  height: 80,
  pins: [
    { id: 'BAT+', x: 0, y: 30 },
    { id: 'BAT-', x: 0, y: 50 },
    ...[1, 2, 3, 4].flatMap((i) => [
      { id: `ESC${i}+`, x: 80, y: i * 20 - 15 + 0, label: `ESC ${i} +` },
      { id: `ESC${i}-`, x: 80, y: i * 20 - 5, label: `ESC ${i} −` },
    ]),
  ].map((p) => ({ ...p, y: Math.round(p.y / 10) * 10 || 10 })),
  internal: [
    ['BAT+', 'ESC1+', 'ESC2+', 'ESC3+', 'ESC4+'],
    ['BAT-', 'ESC1-', 'ESC2-', 'ESC3-', 'ESC4-'],
  ],
  Render: () => (
    <g>
      <path d="M0 30 H8" stroke="#e53935" strokeWidth={2} />
      <path d="M0 50 H8" stroke="#212121" strokeWidth={2} />
      <rect x={4} y={2} width={72} height={82} rx={6} fill="#212121" />
      <circle cx={40} cy={40} r={18} fill="#c62828" />
      {[
        ['BAT+', 30],
        ['BAT−', 50],
      ].map(([l, y]) => (
        <g key={l as string}>
          <rect x={5} y={(y as number) - 3} width={6} height={6} rx={1} fill="#d4af37" />
          <text x={12.5} y={(y as number) + 1.4} fontSize={3.6} fill="#fff" fontFamily={FONT} fontWeight={700}>
            {l}
          </text>
        </g>
      ))}
      {[1, 2, 3, 4].flatMap((i) => [
        [`${i}+`, i * 20 - 10],
        [`${i}−`, i * 20],
      ]).map(([l, y]) => (
        <g key={l as string}>
          <path d={`M72 ${y} H80`} stroke={LEG} strokeWidth={1.6} />
          <rect x={69} y={(y as number) - 3} width={6} height={6} rx={1} fill="#d4af37" />
          <text x={67.5} y={(y as number) + 1.2} fontSize={3.2} fill="#fff" textAnchor="end" fontFamily={FONT} fontWeight={700}>
            {`ESC${l}`}
          </text>
        </g>
      ))}
      <text x={40} y={42} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        PDB
      </text>
    </g>
  ),
};

export const MODULES_4: ComponentDef[] = [
  ...AMPS,
  ...AUDIO_SOURCES,
  ...PULSE,
  ...CONTROLLERS,
  voltAmpMeter,
  ...KEYPADS,
  liionCell,
  ...CHARGERS,
  bms,
  batteryIndicator,
  servoReverser,
  rcSwitch,
  rcReceiver,
  brushedEsc,
  ...BLDCS,
  powerModule,
  pdb,
];
