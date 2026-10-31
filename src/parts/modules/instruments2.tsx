// Measuring instruments that live in the circuit: PZEM-004T AC energy meter (Modbus RTU over
// UART, true RMS from the simulated waveforms), an AC/DC clamp meter and a battery capacity
// (constant-current discharge) tester.
import type { ComponentDef } from '../types';
import { type Element, type StepInfo, type Stamper, at } from '../../sim/solver';
import { Resistor } from '../../sim/solver';
import { nodesOf } from './sensors';
import { UartDevice } from './uart';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const MONO = "'VT323', 'Cascadia Mono', monospace";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Running true-RMS / mean-power meter over a fixed time window, with energy and frequency. */
class AcMeter implements Element {
  dynamic = true;
  maxDt = 0.0005;
  private acc = { t: 0, v2: 0, i2: 0, p: 0, i: 0, crossings: 0, lastV: 0 };
  constructor(
    readonly va: number,
    readonly vb: number,
    readonly ia: number,
    readonly ib: number,
    readonly shunt: number,
    readonly out: { vrms: number; irms: number; power: number; energy: number; freq: number; idc: number },
    readonly window = 0.2,
  ) {}
  stamp(s: Stamper) {
    s.conductance(this.ia, this.ib, 1 / this.shunt);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (!info.transient || info.dt <= 0) return;
    const volts = at(v, this.va) - at(v, this.vb);
    const amps = (at(v, this.ia) - at(v, this.ib)) / this.shunt;
    const a = this.acc;
    const dt = info.dt;
    a.t += dt;
    a.v2 += volts * volts * dt;
    a.i2 += amps * amps * dt;
    a.p += volts * amps * dt;
    a.i += amps * dt;
    if (a.lastV < 0 && volts >= 0) a.crossings++;
    a.lastV = volts;
    this.out.energy += (volts * amps * dt) / 3600;
    if (a.t >= this.window) {
      this.out.vrms = Math.sqrt(a.v2 / a.t);
      this.out.irms = Math.sqrt(a.i2 / a.t);
      this.out.power = a.p / a.t;
      this.out.idc = a.i / a.t;
      this.out.freq = a.crossings / a.t;
      this.acc = { t: 0, v2: 0, i2: 0, p: 0, i: 0, crossings: 0, lastV: volts };
    }
  }
}

/** Modbus RTU CRC-16 (poly 0xA001, init 0xFFFF), low byte first on the wire. */
export function modbusCrc(bytes: number[]) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return [crc & 0xff, crc >> 8];
}

class PZEM004T extends UartDevice {
  private buf: number[] = [];
  constructor(
    n: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly m: { vrms: number; irms: number; power: number; energy: number; freq: number; idc: number },
    readonly address: number,
  ) {
    super(n, vcc, gnd, 'RX', 'TX', 9600);
  }
  protected onByte(b: number) {
    this.buf.push(b);
    if (this.buf.length > 8) this.buf.shift();
    if (this.buf.length < 8) return;
    const f = this.buf;
    const [lo, hi] = modbusCrc(f.slice(0, 6));
    if (f[6] !== lo || f[7] !== hi) return;
    this.buf = [];
    const addr = f[0];
    if (addr !== this.address && addr !== 0xf8) return;
    if (f[1] === 0x04) {
      const m = this.m;
      const vrms = m.vrms > 1 ? m.vrms : 0;
      const pf = vrms && m.irms > 1e-4 ? clamp(m.power / (vrms * m.irms), 0, 1) : 0;
      const u32 = (x: number) => {
        const v = clamp(Math.round(x), 0, 0xffffffff);
        return [(v >> 8) & 0xff, v & 0xff, (v >>> 24) & 0xff, (v >> 16) & 0xff];
      };
      const u16 = (x: number) => {
        const v = clamp(Math.round(x), 0, 0xffff);
        return [v >> 8, v & 0xff];
      };
      const data = [...u16(vrms * 10), ...u32(m.irms * 1000), ...u32(Math.max(0, m.power) * 10), ...u32(Math.max(0, m.energy)), ...u16(m.freq * 10), ...u16(pf * 100), 0, 0];
      const resp = [addr, 0x04, data.length, ...data];
      this.after(0.02, () => this.send([...resp, ...modbusCrc(resp)]));
    } else if (f[1] === 0x42) {
      this.m.energy = 0;
      const resp = [addr, 0x42];
      this.send([...resp, ...modbusCrc(resp)]);
    }
  }
}

export const pzem004t: ComponentDef = {
  type: 'pzem-004t',
  name: 'PZEM-004T AC energy meter (v3)',
  category: 'Instruments',
  description:
    'Measures AC voltage across L/N and the current flowing L-IN → L-OUT (its CT), and reports V, A, W, kWh, Hz and PF over Modbus RTU at 9600 baud. Works with the PZEM-004T-v30 library. The UART side runs on 5 V.',
  width: 120,
  height: 70,
  pins: [
    { id: '5V', x: 0, y: 10 },
    { id: 'RX', x: 0, y: 20 },
    { id: 'TX', x: 0, y: 30 },
    { id: 'GND', x: 0, y: 40 },
    { id: 'L', x: 120, y: 10, label: 'Mains L (voltage sense)' },
    { id: 'N', x: 120, y: 20, label: 'Mains N' },
    { id: 'LIN', x: 120, y: 40, label: 'Load current in (CT)' },
    { id: 'LOUT', x: 120, y: 50, label: 'Load current out' },
  ],
  props: { address: { type: 'range', label: 'Modbus address', default: 1, min: 1, max: 247, step: 1, unit: '' } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['5V', 'RX', 'TX', 'GND', 'L', 'N', 'LIN', 'LOUT']);
    ctx.add(new Resistor(n['5V'], n.GND, 500));
    ctx.add(new Resistor(n.L, n.N, 1e6));
    const m = ctx.state('pzem', () => ({ vrms: 0, irms: 0, power: 0, energy: 0, freq: 0, idc: 0 }));
    ctx.add(new AcMeter(n.L, n.N, n.LIN, n.LOUT, 0.001, m));
    ctx.add(new PZEM004T({ ...n, VCC: n['5V'] }, n['5V'], n.GND, m, part.props.address));
    ctx.probe('vrms', () => m.vrms);
    ctx.probe('irms', () => m.irms);
    ctx.probe('power', () => m.power);
  },
  Render: ({ state }) => (
    <g>
      <rect x={4} y={2} width={112} height={66} rx={3} fill="#1b5e20" />
      {['5V', 'RX', 'TX', 'GND'].map((p, i) => (
        <text key={p} x={8} y={12 + i * 10} fontSize={4} fill="#fff">
          {p}
        </text>
      ))}
      <rect x={30} y={10} width={56} height={34} rx={2} fill="#0b1a10" />
      <text x={34} y={20} fontSize={7} fill="#8fe3a0" fontFamily={MONO}>
        {(state.vrms ?? 0).toFixed(1)} V
      </text>
      <text x={34} y={29} fontSize={7} fill="#8fe3a0" fontFamily={MONO}>
        {(state.irms ?? 0).toFixed(3)} A
      </text>
      <text x={34} y={38} fontSize={7} fill="#8fe3a0" fontFamily={MONO}>
        {(state.power ?? 0).toFixed(1)} W
      </text>
      <text x={60} y={60} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        PZEM-004T
      </text>
    </g>
  ),
};

export const clampMeter: ComponentDef = {
  type: 'clamp-meter',
  name: 'Clamp meter (AC/DC)',
  category: 'Instruments',
  description: 'Put it in series with the wire it "clamps": shows the true-RMS AC current and the DC (average) current flowing A → B, without breaking the circuit (≈ 0 Ω).',
  width: 70,
  height: 100,
  pins: [
    { id: 'A', x: 20, y: 0, label: 'Wire in' },
    { id: 'B', x: 50, y: 0, label: 'Wire out' },
  ],
  electrical(ctx) {
    const a = ctx.node('A');
    const b = ctx.node('B');
    const m = ctx.state('clamp', () => ({ vrms: 0, irms: 0, power: 0, energy: 0, freq: 0, idc: 0 }));
    ctx.add(new AcMeter(a, b, a, b, 0.0005, m));
    ctx.probe('irms', () => m.irms);
    ctx.probe('idc', () => m.idc);
  },
  Render: ({ state }) => (
    <g>
      <path d="M20 0 V10 M50 0 V10" stroke={LEG} strokeWidth={1.6} />
      <path d="M12 26 A23 23 0 1 1 58 26" fill="none" stroke="#fdd835" strokeWidth={8} />
      <rect x={8} y={30} width={54} height={66} rx={6} fill="#fdd835" stroke="#c6a700" />
      <rect x={14} y={38} width={42} height={24} rx={2} fill="#0b1a10" />
      <text x={35} y={48} fontSize={7} fill="#8fe3a0" textAnchor="middle" fontFamily={MONO}>
        ~{(state.irms ?? 0).toFixed(2)}A
      </text>
      <text x={35} y={58} fontSize={7} fill="#8fe3a0" textAnchor="middle" fontFamily={MONO}>
        ={(state.idc ?? 0).toFixed(2)}A
      </text>
      <text x={35} y={84} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        CLAMP
      </text>
    </g>
  ),
};

/** Constant-current load that stops at a cut-off voltage and counts mAh. */
class CapacityLoad implements Element {
  nonlinear = true;
  dynamic = true;
  maxDt = 0.05;
  constructor(
    readonly p: number,
    readonly m: number,
    readonly amps: number,
    readonly cutoff: number,
    readonly st: { mah: number; done: boolean },
  ) {}
  stamp(s: Stamper) {
    const v = s.v(this.p) - s.v(this.m);
    if (this.st.done || v <= 0) {
      s.conductance(this.p, this.m, 1e-9);
      return;
    }
    // Constant current above ~0.2 V, softened near 0 V for convergence.
    const th = Math.tanh(v / 0.2);
    const i = this.amps * th;
    const g = (this.amps * (1 - th * th)) / 0.2 + 1e-9;
    s.device([this.p, this.m], [i, -i], [[g, -g], [-g, g]], [s.v(this.p), s.v(this.m)]);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (!info.transient || this.st.done) return;
    const volts = at(v, this.p) - at(v, this.m);
    if (volts < this.cutoff) {
      this.st.done = true;
      return;
    }
    this.st.mah += (this.amps * Math.tanh(volts / 0.2) * info.dt * 1000) / 3600;
  }
}

export const capacityTester: ComponentDef = {
  type: 'capacity-tester',
  name: 'Battery capacity tester (HW-586)',
  category: 'Instruments',
  description: 'Discharges a cell at a constant current until it reaches the cut-off voltage, counting the mAh delivered. Pair it with the Li-ion cell that tracks its charge.',
  width: 80,
  height: 50,
  pins: [
    { id: 'B+', x: 0, y: 20, label: 'Battery +' },
    { id: 'B-', x: 0, y: 30, label: 'Battery −' },
  ],
  props: {
    current: { type: 'range', label: 'Discharge current', default: 1, min: 0.1, max: 3, step: 0.05, unit: 'A' },
    cutoff: { type: 'range', label: 'Cut-off voltage', default: 3, min: 1, max: 12, step: 0.1, unit: 'V' },
  },
  electrical(ctx, part) {
    const p = ctx.node('B+');
    const m = ctx.node('B-');
    const st = ctx.state('cap', () => ({ mah: 0, done: false }));
    ctx.add(new CapacityLoad(p, m, part.props.current, part.props.cutoff, st));
    ctx.probe('mah', () => st.mah);
    ctx.probe('done', () => (st.done ? 1 : 0));
    ctx.probe('v', (v) => at(v, p) - at(v, m));
  },
  Render: ({ state }) => (
    <g>
      <rect x={4} y={4} width={74} height={42} rx={3} fill="#1565c0" />
      <rect x={16} y={10} width={56} height={22} rx={2} fill="#0b1a10" />
      <text x={44} y={20} fontSize={7} fill="#ff5252" textAnchor="middle" fontFamily={MONO}>
        {(state.v ?? 0).toFixed(2)}V
      </text>
      <text x={44} y={29} fontSize={7} fill="#ff5252" textAnchor="middle" fontFamily={MONO}>
        {Math.round(state.mah ?? 0)}mAh{state.done ? ' END' : ''}
      </text>
      <path d="M0 20 H4 M0 30 H4" stroke={LEG} strokeWidth={1.4} />
    </g>
  ),
};

export const INSTRUMENTS_2: ComponentDef[] = [pzem004t, clampMeter, capacityTester];
