// Actuator wave 3: more servos and a servo tester, brushed motors and pumps, stepper kits with
// other drivers (DRV8825, TMC2208, EasyDriver, opto-isolated TB6560/TB6600/DM556), small
// H-bridges (MX1508, L9110S, DRV8833, Cytron MDD3A, PWM/DIR boards), solenoids, valves and
// magnets, a linear actuator, Peltier modules, a thermoelectric generator and a crank dynamo.
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice } from '../../sim/device';
import { type Element, Inductor, Resistor, type StepInfo, type Stamper, VoltageSource, at } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';
import { servo } from './actuators';
import { HBridge, type HalfBridge, motor } from './actuators2';
import { Board, FONT } from './sensors';

const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const option = (value: string, label = value) => ({ value, label });
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;

// ── Servos ──────────────────────────────────────────────────────────────────
const SERVOS = [
  servo('servo-mg958', 'MG958 high-torque digital servo', 1.4),
  servo('servo-s3003', 'Futaba S3003 standard servo', 1.3),
  servo('servo-es3003', 'EMAX ES3003 servo', 1.1),
  servo('servo-ds3218', 'DS3218 20 kg digital servo (also 25–80 kg class)', 1.5),
];

/** Servo tester: 50 Hz pulses from the knob (manual), fixed 1.5 ms (neutral) or a slow sweep. */
class ServoTester extends PinDevice {
  private t0 = 0;
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly mode: string,
    readonly knob: number,
  ) {
    super(nodes, vcc, gnd, { outputs: ['S'], vmin: 4 });
  }
  private width() {
    if (this.mode === 'neutral') return 1.5e-3;
    if (this.mode === 'sweep') {
      const phase = ((this.host.now() - this.t0) / 4) % 1;
      return 0.8e-3 + 1.4e-3 * (phase < 0.5 ? phase * 2 : 2 - phase * 2);
    }
    return 0.8e-3 + 1.4e-3 * this.knob;
  }
  private pulse() {
    if (!this.powered) return;
    const w = this.width();
    this.drive('S', true);
    this.flush();
    this.after(w, () => {
      this.drive('S', false);
      this.flush();
    });
    this.after(0.02, () => this.pulse());
  }
  protected onPower(on: boolean) {
    if (!on) return;
    this.t0 = this.host.now();
    this.pulse();
  }
}

export const servoTester: ComponentDef = {
  type: 'servo-tester',
  name: 'Servo tester (CCPM)',
  category: 'Actuators',
  description: 'Generates 50 Hz servo pulses on S (0.8–2.2 ms): Manual follows the knob, Neutral holds 1.5 ms, Sweep moves back and forth every 4 s. Power from 4.8–6 V.',
  width: 60,
  height: 50,
  pins: ['GND', 'V+', 'S'].map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: {
    mode: { type: 'select', label: 'Mode', default: 'manual', options: [option('manual', 'Manual'), option('neutral', 'Neutral'), option('sweep', 'Sweep')] },
    knob: { type: 'range', label: 'Knob', default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['GND', 'V+', 'S']);
    ctx.add(new Resistor(n['V+'], n.GND, 500));
    ctx.add(new ServoTester(n, n['V+'], n.GND, part.props.mode, part.props.knob));
  },
  Render: ({ part }) => (
    <g>
      <Board w={60} h={40} color="#263238" label="SERVO TESTER" pins={['GND', 'V+', 'S']} y={50} />
      <circle cx={44} cy={20} r={7} fill="#e0e0e0" stroke="#999" />
      <path d={`M44 20 L${44 + 6 * Math.cos(Math.PI * (0.75 + 1.5 * part.props.knob))} ${20 + 6 * Math.sin(Math.PI * (0.75 + 1.5 * part.props.knob))}`} stroke="#333" strokeWidth={1.5} />
      <text x={6} y={22} fontSize={5} fill="#fff" fontFamily={FONT}>
        {String(part.props.mode).toUpperCase()}
      </text>
    </g>
  ),
};

// ── Brushed motors and pumps ────────────────────────────────────────────────
const MOTORS_3 = [
  motor({ type: 'rs-385', name: 'RS-385 DC motor (12 V)', description: 'Brushed motor (also RS-280/RS-555 class), 12 V, ~6000 rpm, ~1 A loaded.', ratedV: 12, rpm: 6000, ohms: 3, visual: 'toy' }),
  motor({ type: 'rs-775', name: 'RS-775 DC motor (12 V)', description: 'High-power brushed motor (also RS-755), 12 V, ~12 000 rpm; stall current tens of amps.', ratedV: 12, rpm: 12000, ohms: 0.4, visual: 'toy' }),
  motor({ type: 'my1016', name: 'MY1016 e-bike motor (24 V, 250 W)', description: 'Brushed scooter/e-bike motor (also MY1016Z/MY6812), 24 V, 2750 rpm, ~13 A at rated load.', ratedV: 24, rpm: 2750, ohms: 0.35, visual: 'toy' }),
  motor({ type: 'diaphragm-pump', name: 'Diaphragm pump R385 (12 V)', description: 'Self-priming diaphragm pump, 6–12 V, ~0.5 A.', ratedV: 12, rpm: 3000, ohms: 6, visual: 'pump' }),
  motor({ type: 'air-pump', name: 'Mini air / vacuum pump (6 V)', description: 'Small aquarium/suction pump, 3–12 V.', ratedV: 6, rpm: 4000, ohms: 15, visual: 'pump' }),
  motor({ type: 'peristaltic-pump', name: 'Peristaltic dosing pump (6 V)', description: 'Geared roller pump: flow ∝ speed (≈ 100 rpm at 6 V) for metered dosing.', ratedV: 6, rpm: 100, ohms: 30, visual: 'pump' }),
];

// ── Stepper kits ────────────────────────────────────────────────────────────
/** STEP/DIR/EN logic: each STEP rising edge moves one microstep while enabled. */
class StepDir extends PinDevice {
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly state: { micro: number },
    readonly enableHigh: boolean,
    thresholds?: [number, number],
  ) {
    super(nodes, vcc, gnd, { inputs: ['STEP', 'DIR', 'EN'], vmin: 3, thresholds });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'STEP' || !level) return;
    // EN floats low on these boards (enabled); opto drivers are disabled while ENA+ is driven.
    if (this.level('EN') !== this.enableHigh) return;
    this.state.micro += this.level('DIR') ? 1 : -1;
  }
}

export interface KitSpec {
  type: string;
  name: string;
  driver: string;
  description: string;
  micro: number[];
  def: number;
  frame: 17 | 23;
  opto?: boolean;
}

function StepperKitArt({ id, running, driver, frame, pins }: { id: string; running: boolean; driver: string; frame: number; pins: { id: string; y: number }[] }) {
  const view = useView(id) as { deg: number } | undefined;
  const deg = running ? (view?.deg ?? 0) : 0;
  const s = frame === 23 ? 1.2 : 1;
  return (
    <g>
      <rect x={4} y={8} width={44} height={88} rx={3} fill={driver.startsWith('TB66') || driver.startsWith('DM') || driver.startsWith('TB65') ? '#263238' : '#2e7d32'} />
      <text x={26} y={14} fontSize={Math.min(4.5, 40 / (driver.length * 0.62))} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={700}>
        {driver}
      </text>
      {pins.map((p) => (
        <g key={p.id}>
          <line x1={0} y1={p.y} x2={6} y2={p.y} stroke={LEG} strokeWidth={1.6} />
          <rect x={4.5} y={p.y - 2.5} width={5} height={5} rx={0.8} fill="#2a9d3a" stroke="#d4af37" strokeWidth={0.9} />
          <text x={11.5} y={p.y + 1.4} fontSize={3.8} fill="#fff" fontFamily={FONT} fontWeight={700}>
            {p.id.replace('-', '−')}
          </text>
        </g>
      ))}
      <path d="M48 48 H62" stroke="#555" strokeWidth={4} />
      <g transform={`translate(104 50) scale(${s}) translate(-104 -50)`}>
        <rect x={62} y={8} width={84} height={84} rx={6} fill="#2b2b2b" stroke="#111" />
        <rect x={70} y={16} width={68} height={68} rx={4} fill="#3c3c3c" />
        <circle cx={104} cy={50} r={16} fill="#555" />
        <g style={{ transform: `rotate(${deg}deg)`, transformOrigin: '104px 50px' }}>
          <circle cx={104} cy={50} r={6} fill="#c0c0c0" />
          <rect x={102} y={44} width={4} height={6} fill="#888" />
        </g>
        <text x={104} y={88} fontSize={4} fill="#bbb" textAnchor="middle">
          NEMA {frame}
        </text>
      </g>
    </g>
  );
}

export function stepperKit(k: KitSpec): ComponentDef {
  const pins = k.opto
    ? [
        { id: 'PUL+', x: 0, y: 20, label: 'PUL+ (step)' },
        { id: 'PUL-', x: 0, y: 30, label: 'PUL−' },
        { id: 'DIR+', x: 0, y: 40, label: 'DIR+' },
        { id: 'DIR-', x: 0, y: 50, label: 'DIR−' },
        { id: 'ENA+', x: 0, y: 60, label: 'ENA+ (high = motor off)' },
        { id: 'ENA-', x: 0, y: 70, label: 'ENA−' },
        { id: 'V+', x: 0, y: 80, label: 'Motor supply + (9–42 V)' },
        { id: 'V-', x: 0, y: 90, label: 'Motor supply −' },
      ]
    : [
        { id: 'EN', x: 0, y: 20, label: 'EN (low = enabled)' },
        { id: 'STEP', x: 0, y: 30 },
        { id: 'DIR', x: 0, y: 40 },
        { id: 'VDD', x: 0, y: 60, label: 'Logic supply (3.3–5 V)' },
        { id: 'GND', x: 0, y: 70, label: 'Ground' },
        { id: 'VMOT', x: 0, y: 80, label: 'Motor supply' },
      ];
  return {
    type: k.type,
    name: k.name,
    category: 'Actuators',
    description: k.description,
    width: 160,
    height: 100,
    pins,
    // Common-cathode wiring: PUL−/DIR−/ENA− and the supply − share the controller's ground.
    internal: k.opto ? [['PUL-', 'DIR-', 'ENA-', 'V-']] : undefined,
    props: {
      microstep: { type: 'select', label: 'Microstepping', default: String(k.def), options: k.micro.map((m) => option(String(m), m === 1 ? 'Full step' : `1/${m} step`)) },
    },
    electrical(ctx, part) {
      const micro = parseInt(part.props.microstep, 10) || 1;
      const st = ctx.state('stepper', () => ({ micro: 0 }));
      if (k.opto) {
        const n = nodesOf(ctx, ['PUL+', 'DIR+', 'ENA+', 'PUL-', 'V+']);
        ctx.add(new Resistor(n['V+'], n['PUL-'], 50));
        // Opto inputs: ~10 mA LED current through 270 Ω at 5 V.
        for (const p of ['PUL+', 'DIR+', 'ENA+']) ctx.add(new Resistor(n[p], n['PUL-'], 330));
        ctx.add(new StepDir({ STEP: n['PUL+'], DIR: n['DIR+'], EN: n['ENA+'] }, n['V+'], n['PUL-'], st, false, [1.5, 2.5]));
      } else {
        const n = nodesOf(ctx, ['EN', 'STEP', 'DIR', 'VDD', 'GND', 'VMOT']);
        ctx.add(new Resistor(n.VMOT, n.GND, 30));
        ctx.add(new StepDir(n, n.VDD, n.GND, st, false));
      }
      ctx.probe('angle', () => ((((st.micro / micro) * 1.8) % 360) + 360) % 360);
      ctx.view(() => ({ version: st.micro, deg: (st.micro / micro) * 1.8 }));
    },
    Render: ({ part, running }) => <StepperKitArt id={part.id} running={running} driver={k.driver} frame={k.frame} pins={pins} />,
  };
}

const STEPPER_KITS = [
  stepperKit({ type: 'nema17-drv8825', name: 'NEMA17 stepper + DRV8825 driver', driver: 'DRV8825', description: 'A4988-compatible driver, up to 1/32 microstepping and 2.2 A. STEP rising edges move one microstep; DIR sets direction; EN low enables. VMOT 8.2–45 V.', micro: [1, 2, 4, 8, 16, 32], def: 1, frame: 17 }),
  stepperKit({ type: 'nema17-tmc2208', name: 'NEMA17 stepper + TMC2208 driver', driver: 'TMC2208', description: 'Silent StealthChop driver in STEP/DIR mode (UART not modelled); 1/2–1/16 microstepping (interpolated to 256). EN low enables. VMOT 4.75–36 V.', micro: [2, 4, 8, 16], def: 8, frame: 17 }),
  stepperKit({ type: 'nema17-easydriver', name: 'NEMA17 stepper + EasyDriver (A3967)', driver: 'EasyDriver', description: 'A3967 board, 750 mA, 1/8 microstep by default (MS1/MS2). STEP/DIR; EN low enables. M+ 6–30 V.', micro: [1, 2, 4, 8], def: 8, frame: 17 }),
  stepperKit({ type: 'nema23-tb6600', name: 'NEMA23 stepper + TB6600 driver', driver: 'TB6600', description: 'Enclosed 4 A opto-isolated driver. Common-cathode wiring: PUL−/DIR−/ENA− to GND, PUL+/DIR+ from the controller; ENA+ high disables. 9–42 V.', micro: [1, 2, 4, 8, 16, 32], def: 8, frame: 23, opto: true }),
  stepperKit({ type: 'nema23-tb6560', name: 'NEMA23 stepper + TB6560 driver', driver: 'TB6560', description: '3 A opto-isolated driver board (PUL/DIR/ENA inputs, common-cathode wiring here). 10–35 V.', micro: [1, 2, 8, 16], def: 8, frame: 23, opto: true }),
  stepperKit({ type: 'nema23-dm556', name: 'NEMA23 stepper + DM556 digital driver', driver: 'DM556', description: 'Industrial 5.6 A digital driver (also B1206): opto PUL/DIR/ENA inputs, microstepping up to 1/128 by DIP switch. 20–50 V.', micro: [2, 4, 8, 16, 32, 64, 128], def: 8, frame: 23, opto: true }),
];

// ── Small H-bridges ─────────────────────────────────────────────────────────
/** Two-input half-bridge pair: both low = coast, both high = brake, otherwise OUTa follows INa. */
const pairCoast = (a: string, b: string, outA: string, outB: string): HalfBridge[] => [
  { out: outA, logic: (l) => (!l(a) && !l(b) ? 'z' : l(a)) },
  { out: outB, logic: (l) => (!l(a) && !l(b) ? 'z' : l(b)) },
];

export interface BridgeSpec {
  type: string;
  name: string;
  description: string;
  inputs: string[];
  power: string[];
  outputs: string[];
  logic: string;
  gnd: string;
  motor: string;
  halves: HalfBridge[];
  rout: number;
  color: string;
  internal?: [string, string][];
}

export function bridge(b: BridgeSpec): ComponentDef {
  const left = [...b.inputs, ...b.power];
  const height = Math.max(left.length, b.outputs.length) * 10 + 20;
  return {
    type: b.type,
    name: b.name,
    category: 'Actuators',
    description: b.description,
    width: 80,
    height,
    pins: [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...b.outputs.map((id, i) => ({ id, x: 80, y: 10 + i * 10 }))],
    internal: b.internal,
    electrical(ctx) {
      const n = nodesOf(ctx, [...left, ...b.outputs]);
      ctx.add(new Resistor(n[b.motor], n[b.gnd], 20_000));
      ctx.add(new HBridge(n, n[b.logic], n[b.gnd], n[b.motor], b.inputs, b.halves, b.rout));
    },
    Render: () => (
      <g>
        <rect x={0} y={2} width={80} height={height - 4} rx={3} fill={b.color} />
        <rect x={30} y={height / 2 - 9} width={20} height={18} fill="#111" />
        {left.map((p, i) => (
          <text key={p} x={4} y={11.5 + i * 10} fontSize={3.6} fill="#fff">
            {p}
          </text>
        ))}
        {b.outputs.map((p, i) => (
          <text key={p} x={76} y={11.5 + i * 10} fontSize={3.6} fill="#fff" textAnchor="end">
            {p}
          </text>
        ))}
        <text x={40} y={height - 6} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {b.name.split(' ')[0]}
        </text>
      </g>
    ),
  };
}

const BRIDGES = [
  bridge({
    type: 'mx1508',
    name: 'MX1508 dual H-bridge',
    description: 'Mini 1.5 A dual driver with no enable pin: IN1/IN2 drive motor A, IN3/IN4 motor B (PWM one input for speed). Both low = coast, both high = brake. 2–10 V.',
    inputs: ['IN1', 'IN2', 'IN3', 'IN4'],
    power: ['+', '-'],
    outputs: ['MA1', 'MA2', 'MB1', 'MB2'],
    logic: '+',
    gnd: '-',
    motor: '+',
    halves: [...pairCoast('IN1', 'IN2', 'MA1', 'MA2'), ...pairCoast('IN3', 'IN4', 'MB1', 'MB2')],
    rout: 0.4,
    color: '#c62828',
  }),
  bridge({
    type: 'l9110s',
    name: 'L9110S dual motor driver',
    description: '800 mA dual driver (HG7881): A-IA/A-IB drive motor A, B-IA/B-IB motor B. 2.5–12 V on VCC powers logic and motors.',
    inputs: ['A-IA', 'A-IB', 'B-IA', 'B-IB'],
    power: ['VCC', 'GND'],
    outputs: ['OA1', 'OA2', 'OB1', 'OB2'],
    logic: 'VCC',
    gnd: 'GND',
    motor: 'VCC',
    halves: [...pairCoast('A-IA', 'A-IB', 'OA1', 'OA2'), ...pairCoast('B-IA', 'B-IB', 'OB1', 'OB2')],
    rout: 1.5,
    color: '#2e7d32',
  }),
  bridge({
    type: 'drv8833',
    name: 'DRV8833 dual motor driver',
    description: '1.5 A dual H-bridge for 2.7–10.8 V: AIN1/AIN2 → AOUT, BIN1/BIN2 → BOUT. Pull SLP (nSLEEP) high to enable; both inputs low = coast.',
    inputs: ['AIN1', 'AIN2', 'BIN1', 'BIN2', 'SLP'],
    power: ['VM', 'GND'],
    outputs: ['AOUT1', 'AOUT2', 'BOUT1', 'BOUT2'],
    logic: 'VM',
    gnd: 'GND',
    motor: 'VM',
    halves: [...pairCoast('AIN1', 'AIN2', 'AOUT1', 'AOUT2'), ...pairCoast('BIN1', 'BIN2', 'BOUT1', 'BOUT2')].map((h) => ({ out: h.out, logic: (l) => (l('SLP') ? h.logic(l) : 'z') })),
    rout: 0.4,
    color: '#7b1fa2',
  }),
  bridge({
    type: 'cytron-mdd3a',
    name: 'Cytron MDD3A dual motor driver',
    description: '3 A dual driver, 4–16 V: M1A/M1B set motor 1 (A high = forward, B high = backward, both low = brake); same for M2A/M2B. Inputs are 1.8/3.3/5 V compatible.',
    inputs: ['M1A', 'M1B', 'M2A', 'M2B'],
    power: ['VB+', 'VB-'],
    outputs: ['M1+', 'M1-', 'M2+', 'M2-'],
    logic: 'VB+',
    gnd: 'VB-',
    motor: 'VB+',
    halves: [
      { out: 'M1+', logic: (l) => l('M1A') },
      { out: 'M1-', logic: (l) => l('M1B') },
      { out: 'M2+', logic: (l) => l('M2A') },
      { out: 'M2-', logic: (l) => l('M2B') },
    ],
    rout: 0.1,
    color: '#1565c0',
  }),
  bridge({
    type: 'pwm-dir-driver',
    name: 'PWM/DIR dual motor driver (SmartElex 15D / MDD10A class)',
    description: 'High-current sign-magnitude driver: PWMx sets speed (low = brake), DIRx sets direction. 7–30 V, 10–15 A per channel.',
    inputs: ['PWM1', 'DIR1', 'PWM2', 'DIR2'],
    power: ['VB+', 'VB-'],
    outputs: ['MA1', 'MB1', 'MA2', 'MB2'],
    logic: 'VB+',
    gnd: 'VB-',
    motor: 'VB+',
    halves: [
      { out: 'MA1', logic: (l) => l('PWM1') && !l('DIR1') },
      { out: 'MB1', logic: (l) => l('PWM1') && l('DIR1') },
      { out: 'MA2', logic: (l) => l('PWM2') && !l('DIR2') },
      { out: 'MB2', logic: (l) => l('PWM2') && l('DIR2') },
    ],
    rout: 0.02,
    color: '#ef6c00',
  }),
];

// ── Solenoids, valves, locks and magnets ────────────────────────────────────
type CoilArt = 'plunger' | 'lock' | 'magnet' | 'valve';
function coil(type: string, name: string, description: string, volts: number, ohms: number, henries: number, art: CoilArt): ComponentDef {
  const rated = volts / ohms;
  return {
    type,
    name,
    category: 'Actuators',
    description: `${description} Coil ${ohms} Ω (${(rated * 1000).toFixed(0)} mA at ${volts} V): switch it with a transistor/MOSFET and a flyback diode.`,
    width: 80,
    height: 50,
    pins: [
      { id: '+', x: 0, y: 20, label: '+' },
      { id: '-', x: 0, y: 30, label: '−' },
    ],
    electrical(ctx) {
      const st = ctx.state('coil', () => ({ i: 0 }));
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node('+'), mid, ohms));
      ctx.add(new Inductor(mid, ctx.node('-'), henries, st));
      ctx.probe('current', () => st.i);
      ctx.probe('on', () => (Math.abs(st.i) > rated * 0.6 ? 1 : 0));
    },
    Render: ({ state, running }) => {
      const on = running && !!state.on;
      return (
        <g>
          <path d="M0 20 H10 M0 30 H10" stroke={LEG} strokeWidth={1.6} />
          {art === 'magnet' ? (
            <g>
              <circle cx={40} cy={25} r={20} fill="#9e9e9e" stroke="#666" />
              <circle cx={40} cy={25} r={9} fill={on ? '#b71c1c' : '#757575'} />
              {on && <path d="M62 10 q6 15 0 30 M68 6 q8 19 0 38" stroke="#b71c1c" fill="none" />}
            </g>
          ) : art === 'valve' ? (
            <g>
              <rect x={24} y={2} width={28} height={24} rx={2} fill="#212121" />
              <rect x={10} y={30} width={60} height={16} rx={3} fill="#c9a74a" stroke="#8d7330" />
              {on && <path d="M70 38 h8" stroke="#4fc3f7" strokeWidth={4} strokeLinecap="round" />}
              <text x={38} y={17} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
                {on ? 'OPEN' : 'CLOSED'}
              </text>
            </g>
          ) : art === 'lock' ? (
            <g>
              <rect x={10} y={8} width={50} height={34} rx={3} fill="#424242" />
              <rect x={on ? 58 : 60} y={18} width={on ? 4 : 16} height={14} rx={2} fill="#bdbdbd" />
              <text x={35} y={28} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
                {on ? 'UNLOCKED' : 'LOCKED'}
              </text>
            </g>
          ) : (
            <g>
              <rect x={10} y={10} width={40} height={30} rx={2} fill="#b0bec5" stroke="#78909c" />
              <rect x={on ? 44 : 50} y={20} width={22} height={10} rx={2} fill="#eceff1" stroke="#999" />
            </g>
          )}
        </g>
      );
    },
  };
}

const COILS = [
  coil('solenoid-push-pull', 'Push-pull solenoid (12 V)', 'Linear plunger (JF-0530B/0630B class): pulls in while energised.', 12, 20, 0.06, 'plunger'),
  coil('solenoid-lock', 'Solenoid lock (12 V)', 'Cabinet/door latch: the bolt retracts while energised (fail-secure).', 12, 18, 0.05, 'lock'),
  coil('electromagnet', 'Lifting electromagnet (12 V)', 'Holding magnet (KK-P20/15 – P40/25 class, 3–35 kg).', 12, 30, 0.2, 'magnet'),
  coil('solenoid-valve', 'Solenoid water valve 12 V (NC)', 'Normally closed ½" valve: water flows only while energised.', 12, 24, 0.1, 'valve'),
];

// ── Linear actuator ─────────────────────────────────────────────────────────
/** DC linear actuator with end-stop switches: travels at a speed ∝ voltage and stops at each end. */
class LinearActuator implements Element {
  dynamic = true;
  maxDt = 0.01;
  private g = 1 / 4;
  constructor(
    readonly a: number,
    readonly b: number,
    readonly ratedV: number,
    readonly stroke: number,
    readonly speed: number,
    readonly st: { pos: number },
  ) {}
  stamp(s: Stamper) {
    const v = s.v(this.a) - s.v(this.b);
    // The internal limit switch opens at an end but its diode still lets the reverse direction run.
    const blocked = (v > 0 && this.st.pos >= this.stroke) || (v < 0 && this.st.pos <= 0);
    this.g = blocked ? 1e-7 : 1 / 4;
    s.conductance(this.a, this.b, this.g);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (!info.transient || this.g < 1e-3) return;
    const volts = at(v, this.a) - at(v, this.b);
    this.st.pos = Math.max(0, Math.min(this.stroke, this.st.pos + (volts / this.ratedV) * this.speed * info.dt));
  }
  current(v: Float64Array) {
    return (at(v, this.a) - at(v, this.b)) * this.g;
  }
}

export const linearActuator: ComponentDef = {
  type: 'linear-actuator',
  name: 'Linear actuator 12 V',
  category: 'Actuators',
  description: 'Push rod driven by a DC motor: + to + extends, reversed polarity retracts (≈ 10 mm/s at 12 V). Built-in limit switches stop it at each end. Drive it with an H-bridge or two relays.',
  width: 160,
  height: 40,
  pins: [
    { id: '+', x: 0, y: 10, label: '+ (extend)' },
    { id: '-', x: 0, y: 20, label: '−' },
  ],
  props: { stroke: { type: 'select', label: 'Stroke', default: '100', options: ['50', '100', '200', '300', '600'].map((s) => option(s, `${s} mm`)) } },
  electrical(ctx, part) {
    const stroke = Number(part.props.stroke);
    const st = ctx.state('actuator', () => ({ pos: 0 }));
    st.pos = Math.min(st.pos, stroke);
    const act = new LinearActuator(ctx.node('+'), ctx.node('-'), 12, stroke, 10, st);
    ctx.add(act);
    ctx.probe('position', () => st.pos);
    ctx.probe('current', (v) => act.current(v));
  },
  Render: ({ part, state }) => {
    const stroke = Number(part.props.stroke);
    const frac = Math.max(0, Math.min(1, (state.position ?? 0) / stroke));
    return (
      <g>
        <path d="M0 10 H8 M0 20 H8" stroke={LEG} strokeWidth={1.6} />
        <rect x={8} y={4} width={30} height={28} rx={4} fill="#424242" />
        <rect x={38} y={10} width={60} height={16} rx={2} fill="#9e9e9e" />
        <rect x={60 + frac * 40} y={14} width={38} height={8} fill="#e0e0e0" stroke="#999" />
        <circle cx={100 + frac * 40} cy={18} r={4} fill="#bdbdbd" stroke="#777" />
        <text x={70} y={38} fontSize={5} fill="#555" textAnchor="middle" fontFamily={FONT}>
          {(state.position ?? 0).toFixed(0)} / {stroke} mm
        </text>
      </g>
    );
  },
};

// ── Peltier, thermoelectric generator, crank dynamo ─────────────────────────
export const peltier: ComponentDef = {
  type: 'peltier',
  name: 'Peltier module TEC1-12706',
  category: 'Actuators',
  description: 'Thermoelectric cooler: ≈ 2 Ω, about 6 A at 12 V (also 12705/12709/12715 ratings). One face gets cold, the other hot — it needs a heatsink.',
  width: 60,
  height: 60,
  pins: [
    { id: '+', x: 0, y: 20, label: '+ (red)' },
    { id: '-', x: 0, y: 30, label: '− (black)' },
  ],
  props: { model: { type: 'select', label: 'Model', default: '12706', options: [option('12705', 'TEC1-12705 (5 A)'), option('12706', 'TEC1-12706 (6 A)'), option('12710', 'TEC1-12710 (10 A)'), option('12715', 'TEC1-12715 (15 A)')] } },
  electrical(ctx, part) {
    const amps = Number(String(part.props.model).slice(3)) || 6;
    const r = new Resistor(ctx.node('+'), ctx.node('-'), 12 / amps);
    ctx.add(r);
    ctx.probe('current', (v) => r.current(v));
  },
  Render: ({ state }) => {
    const p = Math.min(1, Math.max(0, (state.current ?? 0) / 6));
    return (
      <g>
        <path d="M0 20 H8 M0 30 H8" stroke={LEG} strokeWidth={1.6} />
        <rect x={8} y={6} width={48} height={48} fill={`rgb(${Math.round(230 - 60 * p)}, ${Math.round(235 - 20 * p)}, 255)`} stroke="#999" />
        <text x={32} y={30} fontSize={5} textAnchor="middle" fontFamily={FONT}>
          TEC1-12706
        </text>
        <text x={32} y={40} fontSize={5} textAnchor="middle" fill="#1565c0" fontFamily={FONT}>
          {p > 0.05 ? `cold side, ΔT≈${Math.round(60 * p)} K` : 'off'}
        </text>
      </g>
    );
  },
};

export const teg: ComponentDef = {
  type: 'teg-sp1848',
  name: 'Thermoelectric generator SP1848-27145',
  category: 'Power',
  description: 'Generates ≈ 45 mV per kelvin of temperature difference between its faces (≈ 1.8 V at ΔT = 40 K, open circuit), with ≈ 2 Ω internal resistance.',
  width: 60,
  height: 60,
  pins: [
    { id: '+', x: 0, y: 20, label: '+ (red)' },
    { id: '-', x: 0, y: 30, label: '− (black)' },
  ],
  props: { dt: { type: 'range', label: 'Temperature difference', default: 40, min: 0, max: 100, step: 1, unit: 'K' } },
  electrical(ctx, part) {
    ctx.add(new VoltageSource(ctx.node('+'), ctx.node('-'), 0.045 * part.props.dt, 2));
  },
  Render: ({ part }) => (
    <g>
      <path d="M0 20 H8 M0 30 H8" stroke={LEG} strokeWidth={1.6} />
      <rect x={8} y={6} width={48} height={48} fill="#eceff1" stroke="#999" />
      <text x={32} y={30} fontSize={5} textAnchor="middle" fontFamily={FONT}>
        SP1848
      </text>
      <text x={32} y={40} fontSize={5} textAnchor="middle" fill="#c62828" fontFamily={FONT}>
        ΔT {part.props.dt} K
      </text>
    </g>
  ),
};

export const crankGenerator: ComponentDef = {
  type: 'crank-generator',
  name: 'Hand-crank DC generator',
  category: 'Power',
  description: 'Dynamo: output ∝ cranking speed (≈ 6 V per turn per second, ~20 Ω internal), up to ~300 mA. Add a diode and capacitor to store the energy.',
  width: 70,
  height: 50,
  pins: [
    { id: '+', x: 0, y: 20, label: '+' },
    { id: '-', x: 0, y: 30, label: '−' },
  ],
  props: { speed: { type: 'range', label: 'Cranking speed', default: 1, min: -3, max: 3, step: 0.1, unit: 'turns/s' } },
  electrical(ctx, part) {
    ctx.add(new VoltageSource(ctx.node('+'), ctx.node('-'), 6 * part.props.speed, 20));
  },
  Render: ({ part, running }) => (
    <g>
      <path d="M0 20 H10 M0 30 H10" stroke={LEG} strokeWidth={1.6} />
      <rect x={10} y={10} width={34} height={30} rx={6} fill="#ffb300" stroke="#c68400" />
      <g
        style={{
          transformOrigin: '52px 25px',
          animation: running && part.props.speed ? `spin ${Math.abs(1 / part.props.speed)}s linear infinite ${part.props.speed < 0 ? 'reverse' : ''}` : undefined,
        }}
      >
        <path d="M52 25 L64 25 L64 14" stroke="#555" strokeWidth={3} fill="none" />
        <circle cx={64} cy={14} r={3} fill="#c62828" />
      </g>
      <circle cx={52} cy={25} r={3} fill="#777" />
    </g>
  ),
};

export const ACTUATORS_3: ComponentDef[] = [...SERVOS, servoTester, ...MOTORS_3, ...STEPPER_KITS, ...BRIDGES, ...COILS, linearActuator, peltier, teg, crankGenerator];
