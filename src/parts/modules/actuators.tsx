import type { ComponentDef, ElecContext } from '../types';
import { PinDevice } from '../../sim/device';
import { DCMotor, Regulator } from '../../sim/devices';
import { Resistor, type Stamper } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { Glow, LEG } from '../common';

const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const FONT = "'Nunito', sans-serif";
const pinLegs = (ids: string[], x: number, y: number, len = 8) =>
  ids.map((p, i) => <path key={p} d={`M${x + i * 10} ${y - len} V${y}`} stroke={LEG} strokeWidth={1.4} />);

// ── Servo ───────────────────────────────────────────────────────────────────
class ServoDevice extends PinDevice {
  private rise = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly state: { angle: number }, readonly range: [number, number]) {
    super(nodes, vcc, gnd, { inputs: ['PWM'], vmin: 3.5 });
  }
  protected onEdge(_pin: string, level: boolean) {
    const t = this.host.now();
    if (level) {
      this.rise = t;
      return;
    }
    const width = t - this.rise;
    if (width < 300e-6 || width > 3000e-6) return;
    const [lo, hi] = this.range;
    this.state.angle = Math.max(0, Math.min(180, ((width - lo) / (hi - lo)) * 180));
  }
}

export function servo(type: string, name: string, size: number): ComponentDef {
  const w = 60 * size;
  const h = 40 * size;
  return {
    type,
    name,
    category: 'Actuators',
    description: 'Hobby servo: 50 Hz pulses of 0.5–2.4 ms set 0–180°. Works with the Servo library. Wires: GND (brown), V+ (red), PWM (orange).',
    width: w + 10,
    height: h,
    pinLabels: false,
    pins: [
      { id: 'GND', x: 0, y: 10, label: 'GND (brown)' },
      { id: 'V+', x: 0, y: 20, label: 'V+ (red)' },
      { id: 'PWM', x: 0, y: 30, label: 'Signal (orange)' },
    ],
    electrical(ctx) {
      const n = nodesOf(ctx, ['GND', 'V+', 'PWM']);
      ctx.add(new Resistor(n['V+'], n.GND, 500));
      const st = ctx.state('servo', () => ({ angle: 90 }));
      ctx.add(new ServoDevice(n, n['V+'], n.GND, st, [544e-6, 2400e-6]));
      ctx.probe('angle', () => st.angle);
    },
    Render: ({ state, running }) => {
      const angle = running ? state.angle ?? 90 : 90;
      const cx = 10 + w * 0.7;
      const cy = h / 2;
      return (
        <g>
          {['#5d4037', '#d32f2f', '#f57c00'].map((c, i) => (
            <path key={c} d={`M0 ${10 + i * 10} H${14}`} stroke={c} strokeWidth={2.2} />
          ))}
          <rect x={14} y={4} width={w - 8} height={h - 8} rx={3} fill="#1e5aa8" stroke="#123a6e" />
          <rect x={10} y={h / 2 - 3} width={w + 0} height={6} rx={2} fill="#1e5aa8" opacity={0.6} />
          <text x={24} y={h - 8} fontSize={5} fill="#cfe3ff" fontFamily={FONT} fontWeight={800}>{name.split(' ')[0]}</text>
          <circle cx={cx} cy={cy} r={8 * size} fill="#e8e8e8" stroke="#999" />
          <g style={{ transform: `rotate(${angle - 90}deg)`, transformOrigin: `${cx}px ${cy}px`, transition: 'transform 0.18s ease-out' }}>
            <path d={`M${cx - 3 * size} ${cy} L${cx} ${cy - 22 * size} L${cx + 3 * size} ${cy} Z`} fill="#fafafa" stroke="#aaa" />
            <circle cx={cx} cy={cy - 18 * size} r={1.4} fill="#bbb" />
          </g>
          <circle cx={cx} cy={cy} r={3} fill="#ccc" stroke="#888" />
        </g>
      );
    },
  };
}
export const servoSG90 = servo('servo-sg90', 'SG90 micro servo', 1);
export const servoMG996R = servo('servo-mg996r', 'MG996R servo (high torque)', 1.4);

// ── Relay module ────────────────────────────────────────────────────────────
class RelayDevice extends PinDevice {
  energized = false;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly activeLow: boolean) {
    super(nodes, vcc, gnd, { inputs: ['IN'], vmin: 3.5 });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    const e = this.powered && this.levels.has('IN') && this.level('IN') !== this.activeLow;
    if (e === this.energized) return changed;
    this.energized = e;
    return true;
  }
  protected stateKey() {
    return this.energized ? 'E' : 'e';
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    if (this.energized && this.powered) {
      s.conductance(n.VCC, n.GND, 1 / 70); // coil + driver ≈ 70 mA
      s.conductance(n.COM, n.NO, 1 / 0.05);
    } else s.conductance(n.COM, n.NC, 1 / 0.05);
  }
}

export const relayModule: ComponentDef = {
  type: 'relay-module',
  name: 'Relay module (1-channel, 5 V)',
  category: 'Actuators',
  description: 'Logic-controlled relay. COM connects to NC when off and NO when energised. Choose active-high or active-low input.',
  width: 90,
  height: 60,
  pins: [
    { id: 'VCC', x: 0, y: 20 },
    { id: 'GND', x: 0, y: 30 },
    { id: 'IN', x: 0, y: 40 },
    { id: 'NO', x: 90, y: 20, label: 'Normally open' },
    { id: 'COM', x: 90, y: 30, label: 'Common' },
    { id: 'NC', x: 90, y: 40, label: 'Normally closed' },
  ],
  props: { trigger: { type: 'select', label: 'Input', default: 'high', options: [option('high', 'Active high'), option('low', 'Active low')] } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', 'GND', 'IN', 'NO', 'COM', 'NC']);
    const dev = new RelayDevice(n, n.VCC, n.GND, part.props.trigger === 'low');
    ctx.add(dev);
    ctx.probe('on', () => (dev.energized ? 1 : 0));
  },
  Render: ({ state, running }) => {
    const on = running && (state.on ?? 0) > 0.5;
    return (
      <g>
        <rect x={0} y={4} width={90} height={52} rx={3} fill="#1f4fa0" />
        <rect x={22} y={10} width={44} height={36} rx={2} fill="#2f6fd6" stroke="#123a6e" />
        <text x={44} y={26} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>SRD-05VDC</text>
        <text x={44} y={36} fontSize={4} fill="#cfe3ff" textAnchor="middle">10A 250VAC</text>
        {on && <Glow cx={14} cy={12} r={8} color="#ff3b2f" intensity={1} />}
        <circle cx={14} cy={12} r={2.5} fill={on ? '#ff3b2f' : '#5a1a1a'} />
        {['VCC', 'GND', 'IN'].map((p, i) => (
          <text key={p} x={4} y={22 + i * 10} fontSize={4} fill="#fff">{p}</text>
        ))}
        {['NO', 'COM', 'NC'].map((p, i) => (
          <g key={p}>
            <rect x={72} y={15 + i * 10} width={14} height={9} rx={1} fill="#1565c0" stroke="#0d3c78" />
            <text x={70} y={22 + i * 10} fontSize={4} fill="#fff" textAnchor="end">{p}</text>
          </g>
        ))}
        <path d={on ? 'M66 30 L72 20' : 'M66 30 L72 40'} stroke="#ffd54f" strokeWidth={1.5} />
      </g>
    );
  },
};

// ── DC gear motor ───────────────────────────────────────────────────────────
export const dcMotor: ComponentDef = {
  type: 'dc-motor',
  name: 'DC gear motor (TT, 3–6 V)',
  category: 'Actuators',
  description: 'Brushed motor with back-EMF and inertia: speed follows voltage, current rises under start-up. Reverse polarity to reverse.',
  width: 90,
  height: 50,
  pins: [
    { id: '+', x: 0, y: 20, label: 'Terminal +' },
    { id: '-', x: 0, y: 30, label: 'Terminal −' },
  ],
  props: {
    rpm: { type: 'number', label: 'No-load speed at 6 V', default: 200, unit: 'rpm', min: 1, max: 30000 },
    ohms: { type: 'number', label: 'Winding resistance', default: 8, unit: 'Ω', min: 0.1, max: 1000 },
  },
  electrical(ctx, part) {
    const w0 = (part.props.rpm * 2 * Math.PI) / 60;
    const k = 6 / w0;
    const r = part.props.ohms;
    const st = ctx.state('motor', () => ({ w: 0, angle: 0 }));
    // Inertia chosen for a ~0.1 s mechanical time constant.
    const m = new DCMotor(ctx.node('+'), ctx.node('-'), r, k, (0.1 * k * k) / r, (0.02 * k * k) / r, st);
    ctx.add(m);
    ctx.probe('rpm', () => (st.w * 60) / (2 * Math.PI));
    ctx.probe('current', (v) => m.current(v));
    ctx.view(() => ({ version: Math.round(st.angle * 40), angle: st.angle }));
  },
  Render: ({ part, state, running }) => (
    <MotorArt id={part.id} running={running} rpm={state.rpm ?? 0} amps={state.current ?? 0} />
  ),
};

function MotorArt({ id, running, rpm, amps }: { id: string; running: boolean; rpm: number; amps: number }) {
  const view = useViews((s) => s.views.get(id)) as { angle: number } | undefined;
  const deg = running ? (((view?.angle ?? 0) * 180) / Math.PI) : 0;
  return (
    <g>
      <path d="M0 20 H10 M0 30 H10" stroke={LEG} strokeWidth={1.6} />
      <rect x={8} y={10} width={44} height={30} rx={4} fill="#f2c218" stroke="#b38b0c" />
      <rect x={52} y={16} width={10} height={18} fill="#d8d8d8" stroke="#999" />
      <g style={{ transform: `rotate(${deg}deg)`, transformOrigin: '74px 25px' }}>
        <circle cx={74} cy={25} r={14} fill="#333" />
        <circle cx={74} cy={25} r={10} fill="#ffd54f" />
        {[0, 60, 120].map((a) => (
          <rect key={a} x={72.5} y={14} width={3} height={22} fill="#e0a800" transform={`rotate(${a} 74 25)`} />
        ))}
        <circle cx={74} cy={25} r={2.5} fill="#666" />
      </g>
      <text x={30} y={22} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {running ? `${Math.round(rpm)} rpm` : 'DC MOTOR'}
      </text>
      {running && (
        <text x={30} y={31} fontSize={4.5} textAnchor="middle" fontFamily={FONT}>
          {(Math.abs(amps) * 1000).toFixed(0)} mA
        </text>
      )}
    </g>
  );
}

// ── L298N dual H-bridge ─────────────────────────────────────────────────────
const L298_IN = ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'];
class L298N extends PinDevice {
  constructor(nodes: Record<string, number>, gnd: number, vmotor: number, readonly enaJumper: boolean, readonly enbJumper: boolean) {
    super(nodes, vmotor, gnd, {
      inputs: L298_IN,
      outputs: ['OUT1', 'OUT2', 'OUT3', 'OUT4'],
      thresholds: [1.5, 2.3],
      rout: 1.5,
      vmin: 4.5,
      driveRail: vmotor,
    });
  }
  update(v: Float64Array) {
    const before = this.signature();
    const changed = super.update(v);
    if (!this.powered) return changed;
    const ena = this.enaJumper || this.level('ENA');
    const enb = this.enbJumper || this.level('ENB');
    this.drive('OUT1', ena ? this.level('IN1') : 'z');
    this.drive('OUT2', ena ? this.level('IN2') : 'z');
    this.drive('OUT3', enb ? this.level('IN3') : 'z');
    this.drive('OUT4', enb ? this.level('IN4') : 'z');
    return changed || this.signature() !== before;
  }
}

export const l298n: ComponentDef = {
  type: 'l298n',
  name: 'L298N motor driver',
  category: 'Actuators',
  description: 'Dual H-bridge for two DC motors (or one stepper). 12V in powers the motors; the onboard regulator outputs 5 V. ENA/ENB jumpers keep a channel enabled.',
  width: 120,
  height: 110,
  pins: [
    { id: 'OUT1', x: 0, y: 30 },
    { id: 'OUT2', x: 0, y: 40 },
    { id: 'OUT3', x: 120, y: 30 },
    { id: 'OUT4', x: 120, y: 40 },
    { id: '12V', x: 20, y: 110, label: '+12 V motor supply' },
    { id: 'GND', x: 30, y: 110, label: 'Ground' },
    { id: '5V', x: 40, y: 110, label: '+5 V (regulator out)' },
    ...L298_IN.map((id, i) => ({ id, x: 60 + i * 10, y: 110 })),
  ],
  props: {
    ena: { type: 'boolean', label: 'ENA jumper fitted', default: true },
    enb: { type: 'boolean', label: 'ENB jumper fitted', default: true },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['OUT1', 'OUT2', 'OUT3', 'OUT4', '12V', 'GND', '5V', ...L298_IN]);
    ctx.add(new Regulator(n['12V'], n.GND, n['5V'], 5, 2));
    ctx.add(new Resistor(n['12V'], n.GND, 600));
    ctx.add(new L298N(n, n.GND, n['12V'], !!part.props.ena, !!part.props.enb));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={120} height={102} rx={4} fill="#c62828" stroke="#8e1b1b" />
      <rect x={38} y={8} width={44} height={40} rx={2} fill="#222" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} x={40 + i * 6} y={8} width={3} height={40} fill="#333" />
      ))}
      <rect x={44} y={52} width={32} height={16} rx={1} fill="#111" />
      <text x={60} y={62} fontSize={5} fill="#ddd" textAnchor="middle">L298N</text>
      {['OUT1', 'OUT2'].map((p, i) => (
        <g key={p}>
          <rect x={2} y={25 + i * 10} width={12} height={9} fill="#1565c0" />
          <text x={17} y={32 + i * 10} fontSize={4} fill="#fff">{p}</text>
        </g>
      ))}
      {['OUT3', 'OUT4'].map((p, i) => (
        <g key={p}>
          <rect x={106} y={25 + i * 10} width={12} height={9} fill="#1565c0" />
          <text x={103} y={32 + i * 10} fontSize={4} fill="#fff" textAnchor="end">{p}</text>
        </g>
      ))}
      <rect x={12} y={84} width={36} height={12} fill="#1565c0" />
      {['12V', 'GND', '5V'].map((p, i) => (
        <text key={p} x={20 + i * 10} y={81} fontSize={3.6} fill="#fff" textAnchor="middle">{p}</text>
      ))}
      {L298_IN.map((p, i) => (
        <text key={p} x={60 + i * 10} y={88} fontSize={3.4} fill="#fff" textAnchor="middle">{p}</text>
      ))}
      {pinLegs(['12V', 'GND', '5V'], 20, 110, 14)}
      {pinLegs(L298_IN, 60, 110, 12)}
      {part.props.ena && <rect x={57} y={92} width={6} height={4} fill="#111" />}
      {part.props.enb && <rect x={107} y={92} width={6} height={4} fill="#111" />}
    </g>
  ),
};

// ── 28BYJ-48 + ULN2003 ──────────────────────────────────────────────────────
/** Half-step coil patterns (IN1..IN4 as bits 0..3). */
const HALF_STEPS = [0b0001, 0b0011, 0b0010, 0b0110, 0b0100, 0b1100, 0b1000, 0b1001];
class Stepper28BYJ extends PinDevice {
  private phase = -1;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly state: { steps: number }) {
    super(nodes, vcc, gnd, { inputs: ['IN1', 'IN2', 'IN3', 'IN4'], thresholds: [1.2, 2.2], vmin: 4 });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    if (!this.powered) return changed;
    const pattern = (this.level('IN1') ? 1 : 0) | (this.level('IN2') ? 2 : 0) | (this.level('IN3') ? 4 : 0) | (this.level('IN4') ? 8 : 0);
    const p = HALF_STEPS.indexOf(pattern);
    if (p >= 0) {
      if (this.phase >= 0 && p !== this.phase) {
        let d = (p - this.phase + 8) % 8;
        if (d > 4) d -= 8;
        this.state.steps += d;
      }
      this.phase = p;
    }
    return changed;
  }
  coils() {
    return ['IN1', 'IN2', 'IN3', 'IN4'].map((p) => this.powered && this.level(p));
  }
}

export const stepper28byj: ComponentDef = {
  type: 'stepper-28byj48',
  name: '28BYJ-48 stepper + ULN2003 driver',
  category: 'Actuators',
  description: '5 V geared stepper (4096 half-steps per turn) with its ULN2003 board. Works with Stepper (2048 steps) and AccelStepper.',
  width: 140,
  height: 90,
  pins: [...['IN1', 'IN2', 'IN3', 'IN4'].map((id, i) => ({ id, x: 0, y: 20 + i * 10 })), { id: '+', x: 0, y: 70, label: '+5 V' }, { id: '-', x: 0, y: 80, label: 'GND' }],
  electrical(ctx) {
    const n = nodesOf(ctx, ['IN1', 'IN2', 'IN3', 'IN4', '+', '-']);
    ctx.add(new Resistor(n['+'], n['-'], 25));
    const st = ctx.state('stepper', () => ({ steps: 0 }));
    const dev = new Stepper28BYJ(n, n['+'], n['-'], st);
    ctx.add(dev);
    ctx.probe('angle', () => (((st.steps / 4096) * 360) % 360 + 360) % 360);
    ctx.view(() => ({ version: st.steps * 16 + dev.coils().reduce((a, c, i) => a + (c ? 1 << i : 0), 0), steps: st.steps, coils: dev.coils() }));
  },
  Render: ({ part, running }) => <StepperArt id={part.id} running={running} />,
};

function StepperArt({ id, running }: { id: string; running: boolean }) {
  const view = useViews((s) => s.views.get(id)) as { steps: number; coils: boolean[] } | undefined;
  const deg = running ? ((view?.steps ?? 0) / 4096) * 360 : 0;
  return (
    <g>
      <rect x={2} y={10} width={44} height={76} rx={3} fill="#1b5e20" />
      {['IN1', 'IN2', 'IN3', 'IN4'].map((p, i) => (
        <g key={p}>
          <text x={8} y={22 + i * 10} fontSize={4} fill="#fff">{p}</text>
          <circle cx={36} cy={20 + i * 10} r={2.6} fill={running && view?.coils?.[i] ? '#ff3b2f' : '#4a1512'} />
        </g>
      ))}
      <text x={8} y={72} fontSize={4} fill="#fff">+5V</text>
      <text x={8} y={82} fontSize={4} fill="#fff">GND</text>
      <rect x={20} y={56} width={22} height={10} fill="#111" />
      <text x={31} y={63} fontSize={3.5} fill="#ccc" textAnchor="middle">ULN2003</text>
      <path d="M46 48 C60 48 60 45 72 45" stroke="#f57c00" strokeWidth={3} fill="none" />
      <circle cx={100} cy={45} r={34} fill="#c0c4c8" stroke="#888" />
      <circle cx={100} cy={45} r={27} fill="#d8dcdf" />
      <g style={{ transform: `rotate(${deg}deg)`, transformOrigin: '100px 45px' }}>
        <rect x={97} y={22} width={6} height={30} rx={2} fill="#f2c218" />
        <circle cx={100} cy={45} r={5} fill="#e0a800" />
      </g>
      <text x={100} y={78} fontSize={4} textAnchor="middle" fill="#444">28BYJ-48</text>
    </g>
  );
}

// ── NEMA17 + A4988 ──────────────────────────────────────────────────────────
export class A4988 extends PinDevice {
  constructor(nodes: Record<string, number>, vlogic: number, gnd: number, readonly vmot: number, readonly state: { micro: number }, readonly micro: number) {
    super(nodes, vlogic, gnd, { inputs: ['STEP', 'DIR', 'EN'], vmin: 3 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'STEP' || !level || this.level('EN')) return;
    this.state.micro += this.level('DIR') ? 1 : -1;
  }
}

export const nema17: ComponentDef = {
  type: 'nema17-a4988',
  name: 'NEMA17 stepper + A4988 driver',
  category: 'Actuators',
  description: '1.8° stepper on an A4988: each STEP rising edge moves one (micro)step; DIR sets direction; EN low enables. Needs 8–35 V on VMOT.',
  width: 150,
  height: 100,
  pins: [
    ...['EN', 'STEP', 'DIR'].map((id, i) => ({ id, x: 0, y: 20 + i * 10 })),
    { id: 'VDD', x: 0, y: 60, label: 'Logic supply (3.3–5 V)' },
    { id: 'GND', x: 0, y: 70, label: 'Ground' },
    { id: 'VMOT', x: 0, y: 80, label: 'Motor supply (8–35 V)' },
  ],
  props: {
    microstep: { type: 'select', label: 'Microstepping (MS1–MS3)', default: '1', options: ['1', '2', '4', '8', '16'].map((m) => option(m, m === '1' ? 'Full step' : `1/${m} step`)) },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['EN', 'STEP', 'DIR', 'VDD', 'GND', 'VMOT']);
    ctx.add(new Resistor(n.VMOT, n.GND, 30));
    const micro = parseInt(part.props.microstep, 10);
    const st = ctx.state('a4988', () => ({ micro: 0 }));
    ctx.add(new A4988(n, n.VDD, n.GND, n.VMOT, st, micro));
    ctx.probe('angle', () => ((((st.micro / micro) * 1.8) % 360) + 360) % 360);
    ctx.view(() => ({ version: st.micro, deg: (st.micro / micro) * 1.8 }));
  },
  Render: ({ part, running }) => <NemaArt id={part.id} running={running} />,
};

function NemaArt({ id, running }: { id: string; running: boolean }) {
  const view = useViews((s) => s.views.get(id)) as { deg: number } | undefined;
  const deg = running ? view?.deg ?? 0 : 0;
  return (
    <g>
      <rect x={4} y={10} width={40} height={76} rx={3} fill="#2e7d32" />
      {['EN', 'STEP', 'DIR', '', 'VDD', 'GND', 'VMOT'].map((p, i) => (
        <text key={i} x={8} y={22 + i * 10} fontSize={4} fill="#fff">{p}</text>
      ))}
      <rect x={24} y={40} width={14} height={14} fill="#111" />
      <text x={31} y={49} fontSize={3} fill="#bbb" textAnchor="middle">A4988</text>
      <path d="M44 48 H62" stroke="#555" strokeWidth={4} />
      <rect x={62} y={8} width={84} height={84} rx={6} fill="#2b2b2b" stroke="#111" />
      <rect x={70} y={16} width={68} height={68} rx={4} fill="#3c3c3c" />
      <circle cx={104} cy={50} r={16} fill="#555" />
      <g style={{ transform: `rotate(${deg}deg)`, transformOrigin: '104px 50px' }}>
        <circle cx={104} cy={50} r={6} fill="#c0c0c0" />
        <rect x={102} y={44} width={4} height={6} fill="#888" />
      </g>
      <text x={104} y={88} fontSize={4} fill="#bbb" textAnchor="middle">NEMA 17</text>
    </g>
  );
}

export const ACTUATORS: ComponentDef[] = [servoSG90, servoMG996R, relayModule, dcMotor, l298n, stepper28byj, nema17];
