// More actuators: relay boards, servo variants, motors and H-bridge drivers.
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice } from '../../sim/device';
import { DCMotor } from '../../sim/devices';
import { Resistor, type Stamper } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { Glow, LEG } from '../common';
import { Dip, dipPins, dipSize } from '../packages';
import { servo } from './actuators';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const option = (value: string, label = value) => ({ value, label });

// ── Multi-channel relay boards ──────────────────────────────────────────────
class RelayBoard extends PinDevice {
  readonly on: boolean[];
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly count: number, readonly activeLow: boolean, vmin: number) {
    super(nodes, vcc, gnd, { inputs: Array.from({ length: count }, (_, i) => `IN${i + 1}`), vmin, thresholds: [1.2, 2.2] });
    this.on = new Array(count).fill(false);
  }
  update(v: Float64Array) {
    let changed = super.update(v);
    for (let i = 0; i < this.count; i++) {
      const pin = `IN${i + 1}`;
      const e = this.powered && this.levels.has(pin) && this.level(pin) !== this.activeLow;
      if (e !== this.on[i]) {
        this.on[i] = e;
        changed = true;
      }
    }
    return changed;
  }
  protected stateKey() {
    return this.on.map((x) => (x ? '1' : '0')).join('');
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    for (let i = 0; i < this.count; i++) {
      const k = i + 1;
      if (this.on[i]) {
        s.conductance(n.VCC, n.GND, 1 / (this.opts.vmin! > 6 ? 400 : 70));
        s.conductance(n[`COM${k}`], n[`NO${k}`], 20);
      } else s.conductance(n[`COM${k}`], n[`NC${k}`], 20);
    }
  }
}

function relayBoard(count: number, coil: 5 | 12): ComponentDef {
  const h = Math.max(60, count * 40 + 10);
  const logic = ['VCC', 'GND', ...Array.from({ length: count }, (_, i) => `IN${i + 1}`)];
  const contacts = Array.from({ length: count }, (_, i) => [`NO${i + 1}`, `COM${i + 1}`, `NC${i + 1}`]).flat();
  return {
    type: `relay-${count}ch-${coil}v`,
    name: `Relay module (${count}-channel, ${coil} V)`,
    category: 'Actuators',
    description: `${count} optocoupled relays with a ${coil} V coil supply. Each COM connects to NC when off and NO when on.`,
    width: 100,
    height: h,
    pins: [...logic.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...contacts.map((id, i) => ({ id, x: 100, y: 10 + i * 10 + Math.floor(i / 3) * 10 }))],
    props: { trigger: { type: 'select', label: 'Inputs', default: 'low', options: [option('high', 'Active high'), option('low', 'Active low')] } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, [...logic, ...contacts]);
      const dev = new RelayBoard(n, n.VCC, n.GND, count, part.props.trigger === 'low', coil === 12 ? 9 : 3.5);
      ctx.add(dev);
      for (let i = 0; i < count; i++) ctx.probe(`on${i + 1}`, () => (dev.on[i] ? 1 : 0));
    },
    Render: ({ state, running }) => (
      <g>
        <rect x={0} y={0} width={100} height={h} rx={3} fill="#1f4fa0" />
        {logic.map((p, i) => (
          <text key={p} x={4} y={12 + i * 10} fontSize={4} fill="#fff">{p}</text>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const on = running && (state[`on${i + 1}`] ?? 0) > 0.5;
          const y = 4 + i * 40;
          return (
            <g key={i}>
              <rect x={30} y={y} width={44} height={32} rx={2} fill="#2f6fd6" stroke="#123a6e" />
              <text x={52} y={y + 18} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>{`K${i + 1} ${coil}V`}</text>
              {on && <Glow cx={24} cy={y + 6} r={7} color="#ff3b2f" intensity={1} />}
              <circle cx={24} cy={y + 6} r={2.2} fill={on ? '#ff3b2f' : '#5a1a1a'} />
              {['NO', 'COM', 'NC'].map((c, j) => (
                <text key={c} x={95} y={12 + (i * 4 + j) * 10} fontSize={3.6} fill="#fff" textAnchor="end">{`${c}${i + 1}`}</text>
              ))}
            </g>
          );
        })}
      </g>
    ),
  };
}

// ── Servo variants ──────────────────────────────────────────────────────────
class ContinuousServo extends PinDevice {
  private rise = 0;
  private lastT = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly state: { angle: number; speed: number }) {
    super(nodes, vcc, gnd, { inputs: ['PWM'], vmin: 3.5 });
  }
  /** Integrates rotation up to now at the current speed. */
  advance() {
    const t = this.host?.now() ?? 0;
    this.state.angle = (this.state.angle + this.state.speed * (t - this.lastT)) % 360;
    this.lastT = t;
  }
  protected onEdge(_pin: string, level: boolean) {
    const t = this.host.now();
    if (level) {
      this.rise = t;
      return;
    }
    const width = t - this.rise;
    if (width < 300e-6 || width > 3000e-6) return;
    this.advance();
    // 1.5 ms stops; ±0.5 ms is full speed (~120 rpm = 720°/s), with a small dead band.
    const d = (width - 1.5e-3) / 0.5e-3;
    this.state.speed = Math.abs(d) < 0.03 ? 0 : Math.max(-1, Math.min(1, d)) * 720;
  }
}

export const servo360: ComponentDef = {
  ...servo('servo-sg90-360', 'SG90 continuous rotation servo', 1),
  description: 'Continuous servo: 1.5 ms stops, shorter/longer pulses spin either way (speed ∝ offset). Works with the Servo library (write(90) = stop).',
  electrical(ctx) {
    const n = nodesOf(ctx, ['GND', 'V+', 'PWM']);
    ctx.add(new Resistor(n['V+'], n.GND, 500));
    const st = ctx.state('servo', () => ({ angle: 0, speed: 0 }));
    const dev = new ContinuousServo(n, n['V+'], n.GND, st);
    ctx.add(dev);
    ctx.probe('angle', () => {
      dev.advance();
      return ((st.angle % 360) + 360) % 360;
    });
    ctx.probe('rpm', () => st.speed / 6);
  },
};
export const servoMG90S = servo('servo-mg90s', 'MG90S metal-gear micro servo', 1);
export const servoMG995 = servo('servo-mg995', 'MG995 servo (high torque)', 1.4);

// ── Motor family ────────────────────────────────────────────────────────────
type MotorVisual = 'n20' | 'toy' | 'pump' | 'vibration' | 'fan';
export interface MotorSpec {
  type: string;
  name: string;
  description: string;
  ratedV: number;
  rpm: number;
  ohms: number;
  visual: MotorVisual;
}

function MotorVisualArt({ id, visual, running, rpm }: { id: string; visual: MotorVisual; running: boolean; rpm: number }) {
  const view = useViews((s) => s.views.get(id)) as { angle: number } | undefined;
  const deg = running ? ((view?.angle ?? 0) * 180) / Math.PI : 0;
  const spin = (cx: number, cy: number) => ({ transform: `rotate(${deg}deg)`, transformOrigin: `${cx}px ${cy}px` });
  const active = running && Math.abs(rpm) > 5;
  return (
    <g>
      <path d="M0 20 H10 M0 30 H10" stroke={LEG} strokeWidth={1.6} />
      {visual === 'fan' ? (
        <g>
          <rect x={10} y={0} width={60} height={60} rx={6} fill="#222" />
          <circle cx={40} cy={30} r={26} fill="#111" />
          <g style={spin(40, 30)}>
            {[0, 72, 144, 216, 288].map((a) => (
              <path key={a} d="M40 30 Q50 10 44 6 Q34 12 40 30" fill="#3a3a3a" stroke="#555" transform={`rotate(${a} 40 30)`} />
            ))}
          </g>
          <circle cx={40} cy={30} r={7} fill="#2a2a2a" stroke="#555" />
        </g>
      ) : visual === 'pump' ? (
        <g>
          <rect x={10} y={12} width={44} height={26} rx={6} fill="#263238" />
          <rect x={54} y={18} width={14} height={8} fill="#455a64" />
          <rect x={20} y={2} width={8} height={12} fill="#455a64" />
          {active && (
            <g>
              <path d="M68 22 q8 -2 12 6" stroke="#4fc3f7" strokeWidth={3} fill="none" strokeLinecap="round" />
              <circle cx={82} cy={32} r={2} fill="#4fc3f7" />
            </g>
          )}
          <text x={32} y={28} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>PUMP</text>
        </g>
      ) : visual === 'vibration' ? (
        <g transform={active ? `translate(${Math.sin(deg) * 1.2} 0)` : undefined}>
          <circle cx={30} cy={25} r={14} fill="#bdbdbd" stroke="#888" />
          <circle cx={30} cy={25} r={10} fill="#d6d6d6" />
          {active && <path d="M48 15 q4 10 0 20 M52 12 q6 13 0 26" stroke="#888" fill="none" />}
        </g>
      ) : (
        <g>
          <rect x={10} y={visual === 'n20' ? 16 : 10} width={visual === 'n20' ? 34 : 44} height={visual === 'n20' ? 18 : 30} rx={visual === 'toy' ? 12 : 3} fill={visual === 'n20' ? '#b0bec5' : '#cfd8dc'} stroke="#78909c" />
          {visual === 'n20' && <rect x={44} y={18} width={12} height={14} fill="#ffd54f" stroke="#c9a43a" />}
          <g style={spin(66, 25)}>
            <rect x={63} y={13} width={6} height={24} rx={1} fill="#90a4ae" />
          </g>
          <circle cx={66} cy={25} r={2.5} fill="#555" />
        </g>
      )}
    </g>
  );
}

export function motor(spec: MotorSpec): ComponentDef {
  return {
    type: spec.type,
    name: spec.name,
    category: 'Actuators',
    description: spec.description,
    width: spec.visual === 'pump' ? 90 : 80,
    height: spec.visual === 'fan' ? 60 : 50,
    pinLabels: false,
    pins: [
      { id: '+', x: 0, y: 20, label: '+ (red)' },
      { id: '-', x: 0, y: 30, label: '− (black)' },
    ],
    electrical(ctx) {
      const w0 = (spec.rpm * 2 * Math.PI) / 60;
      const k = spec.ratedV / w0;
      const st = ctx.state('motor', () => ({ w: 0, angle: 0 }));
      const m = new DCMotor(ctx.node('+'), ctx.node('-'), spec.ohms, k, (0.08 * k * k) / spec.ohms, (0.02 * k * k) / spec.ohms, st);
      ctx.add(m);
      ctx.probe('rpm', () => (st.w * 60) / (2 * Math.PI));
      ctx.probe('current', (v) => m.current(v));
      ctx.view(() => ({ version: Math.round(st.angle * 40), angle: st.angle }));
    },
    Render: ({ part, state, running }) => <MotorVisualArt id={part.id} visual={spec.visual} running={running} rpm={state.rpm ?? 0} />,
  };
}

export const MOTORS: ComponentDef[] = [
  motor({ type: 'n20-motor', name: 'N20 micro gear motor (6 V, 300 rpm)', description: 'Small metal gear motor for robots.', ratedV: 6, rpm: 300, ohms: 20, visual: 'n20' }),
  motor({ type: 'toy-motor', name: 'Toy DC motor (130 size)', description: 'Ungeared hobby motor, 3–6 V, ~10 000 rpm.', ratedV: 6, rpm: 10000, ohms: 2.5, visual: 'toy' }),
  motor({ type: 'water-pump', name: 'Mini submersible water pump (3–6 V)', description: 'DC pump; flow follows motor speed. Drive it through a transistor or relay.', ratedV: 6, rpm: 3000, ohms: 8, visual: 'pump' }),
  motor({ type: 'vibration-motor', name: 'Coin vibration motor', description: '3 V eccentric-mass vibration motor.', ratedV: 3, rpm: 12000, ohms: 40, visual: 'vibration' }),
  motor({ type: 'cooling-fan', name: 'Cooling fan (12 V)', description: '12 V DC fan; speed follows voltage.', ratedV: 12, rpm: 3000, ohms: 80, visual: 'fan' }),
];

// ── H-bridge drivers ────────────────────────────────────────────────────────
export interface HalfBridge {
  out: string;
  /** Returns the drive for this output from input levels. */
  logic(level: (pin: string) => boolean): boolean | 'z';
}

/** Logic inputs → half-bridge outputs driven from the motor supply. */
export class HBridge extends PinDevice {
  constructor(nodes: Record<string, number>, logicVcc: number, gnd: number, motorVcc: number, inputs: string[], readonly halves: HalfBridge[], rout: number) {
    super(nodes, logicVcc, gnd, { inputs, outputs: halves.map((h) => h.out), thresholds: [1.2, 2.0], rout, vmin: 2.7, driveRail: motorVcc });
  }
  update(v: Float64Array) {
    const before = this.signature();
    const changed = super.update(v);
    if (!this.powered) return changed;
    for (const h of this.halves) this.drive(h.out, h.logic((p) => this.level(p)));
    return changed || this.signature() !== before;
  }
}

const TB_LOGIC = ['PWMA', 'AIN2', 'AIN1', 'STBY', 'BIN1', 'BIN2', 'PWMB', 'GND'];
const TB_POWER = ['VM', 'VCC', 'GND2', 'AO1', 'AO2', 'BO2', 'BO1', 'GND3'];
export const tb6612: ComponentDef = {
  type: 'tb6612fng',
  name: 'TB6612FNG dual motor driver',
  category: 'Actuators',
  description: 'Efficient MOSFET dual H-bridge (2.5–13.5 V motors). IN1/IN2 set direction, PWM sets speed, STBY must be high.',
  width: 90,
  height: 60,
  pins: [...TB_LOGIC.map((id, i) => ({ id, x: 10 + i * 10, y: 60 })), ...TB_POWER.map((id, i) => ({ id, x: 10 + i * 10, y: 0 }))],
  internal: [['GND', 'GND2', 'GND3']],
  electrical(ctx) {
    const n = nodesOf(ctx, [...TB_LOGIC, ...TB_POWER]);
    const half = (out: string, a: string, b: string, pwm: string, mine: string): HalfBridge => ({
      out,
      logic: (l) => {
        if (!l('STBY')) return 'z';
        const i1 = l(a);
        const i2 = l(b);
        if (i1 && i2) return false; // short brake
        if (!i1 && !i2) return 'z'; // coast
        if (!l(pwm)) return false; // PWM low = brake
        return l(mine);
      },
    });
    const halves = [half('AO1', 'AIN1', 'AIN2', 'PWMA', 'AIN1'), half('AO2', 'AIN1', 'AIN2', 'PWMA', 'AIN2'), half('BO1', 'BIN1', 'BIN2', 'PWMB', 'BIN1'), half('BO2', 'BIN1', 'BIN2', 'PWMB', 'BIN2')];
    ctx.add(new HBridge(n, n.VCC, n.GND, n.VM, ['PWMA', 'AIN1', 'AIN2', 'STBY', 'BIN1', 'BIN2', 'PWMB'], halves, 0.5));
  },
  Render: () => (
    <g>
      <rect x={2} y={4} width={86} height={52} rx={3} fill="#c62828" />
      <rect x={34} y={20} width={22} height={20} fill="#111" />
      <text x={45} y={32} fontSize={4} fill="#ccc" textAnchor="middle">TB6612</text>
      {TB_POWER.map((p, i) => (
        <text key={p} x={10 + i * 10} y={12} fontSize={3.2} fill="#fff" textAnchor="middle">{p.replace(/\d$/, '').replace('GND', 'G')}</text>
      ))}
      {TB_LOGIC.map((p, i) => (
        <text key={p} x={10 + i * 10} y={52} fontSize={3.2} fill="#fff" textAnchor="middle">{p}</text>
      ))}
    </g>
  ),
};

const L293_PINS = ['1,2EN', '1A', '1Y', 'GND1', 'GND2', '2Y', '2A', 'VCC2', '3,4EN', '3A', '3Y', 'GND3', 'GND4', '4Y', '4A', 'VCC1'];
export const l293d: ComponentDef = {
  type: 'l293d',
  name: 'L293D quad half-H driver',
  category: 'ICs',
  description: 'DIP-16 motor driver: each Y follows its A while its EN is high. VCC1 (16) logic 5 V, VCC2 (8) motor supply, pins 4/5/12/13 ground.',
  ...dipSize(16),
  pins: dipPins(L293_PINS),
  internal: [['GND1', 'GND2', 'GND3', 'GND4']],
  electrical(ctx) {
    const n = nodesOf(ctx, L293_PINS);
    const half = (out: string, a: string, en: string): HalfBridge => ({ out, logic: (l) => (l(en) ? l(a) : 'z') });
    ctx.add(
      new HBridge(n, n.VCC1, n.GND1, n.VCC2, ['1,2EN', '1A', '2A', '3,4EN', '3A', '4A'], [half('1Y', '1A', '1,2EN'), half('2Y', '2A', '1,2EN'), half('3Y', '3A', '3,4EN'), half('4Y', '4A', '3,4EN')], 1.2),
    );
  },
  Render: () => <Dip pins={16} label="L293D" />,
};

const BTS_PINS = ['RPWM', 'LPWM', 'R_EN', 'L_EN', 'R_IS', 'L_IS', 'VCC', 'GND'];
export const bts7960: ComponentDef = {
  type: 'bts7960',
  name: 'BTS7960 43 A motor driver',
  category: 'Actuators',
  description: 'High-current H-bridge: M+ follows RPWM, M− follows LPWM while R_EN/L_EN are high. B+/B− is the motor supply (6–27 V).',
  width: 110,
  height: 90,
  pins: [
    ...BTS_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 90 })),
    { id: 'B+', x: 110, y: 20, label: 'Motor supply +' },
    { id: 'B-', x: 110, y: 30, label: 'Motor supply −' },
    { id: 'M+', x: 110, y: 50, label: 'Motor +' },
    { id: 'M-', x: 110, y: 60, label: 'Motor −' },
  ],
  internal: [['GND', 'B-']],
  electrical(ctx) {
    const n = nodesOf(ctx, [...BTS_PINS, 'B+', 'B-', 'M+', 'M-']);
    const half = (out: string, pwm: string, en: string): HalfBridge => ({ out, logic: (l) => (l(en) ? l(pwm) : 'z') });
    ctx.add(new HBridge(n, n.VCC, n.GND, n['B+'], ['RPWM', 'LPWM', 'R_EN', 'L_EN'], [half('M+', 'RPWM', 'R_EN'), half('M-', 'LPWM', 'L_EN')], 0.05));
  },
  Render: () => (
    <g>
      <rect x={0} y={0} width={110} height={82} rx={3} fill="#c62828" />
      <rect x={20} y={8} width={60} height={46} rx={2} fill="#9e9e9e" />
      {Array.from({ length: 9 }, (_, i) => (
        <rect key={i} x={22 + i * 6.5} y={8} width={3} height={46} fill="#7a7a7a" />
      ))}
      <text x={50} y={66} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>BTS7960</text>
      {BTS_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 82 V90`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={78} fontSize={3} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
      {['B+', 'B−', '', 'M+', 'M−'].map((p, i) => (
        <text key={i} x={106} y={22 + i * 10} fontSize={4} fill="#fff" textAnchor="end">{p}</text>
      ))}
    </g>
  ),
};

export const ACTUATORS2: ComponentDef[] = [
  relayBoard(2, 5),
  relayBoard(4, 5),
  relayBoard(1, 12),
  servoMG90S,
  servoMG995,
  servo360,
  ...MOTORS,
  tb6612,
  l293d,
  bts7960,
];
