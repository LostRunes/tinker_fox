// Flight controllers as behavioural models: they read a receiver (SBUS, CRSF, PPM or PWM), arm on AUX1 with
// throttle low, mix throttle/roll/pitch/yaw (with self-levelling against the tilt set in the inspector) onto
// quad-X motor outputs, fail safe when the signal stops, and talk MSP (Betaflight / INAV) or MAVLink
// (ArduPilot / PX4) on their telemetry UART. Firmware itself is not run.
import type { ComponentDef, PinDef } from '../types';
import { PinDevice } from '../../sim/device';
import { Resistor, VoltageSource, at } from '../../sim/solver';
import { Regulator } from '../../sim/devices';
import { FONT, nodesOf } from './sensors';
import { UartDevice } from './uart';
import { clamp } from './sensors-i2c';
import { useViews } from '../../sim/traces';

type N = Record<string, number>;
type RcInput = 'sbus' | 'crsf' | 'ppm' | 'pwm';
type Telemetry = 'msp' | 'mavlink' | null;
const option = (value: string, label = value) => ({ value, label });

/** Betaflight quad-X mixer rows: roll, pitch, yaw factors for M1 (rear right), M2 (front right), M3 (rear left), M4 (front left). */
const QUAD_X = [
  [-1, 1, -1],
  [-1, -1, 1],
  [1, 1, 1],
  [1, -1, -1],
];

/** Live state shared with the telemetry port and the part's display. */
interface FcState {
  channels: number[];
  lastFrame: number;
  armed: boolean;
  motors: number[];
  roll: number;
  pitch: number;
  yaw: number;
  vbat: number;
  version: number;
}

/** Receiver decoding, arming, mixing and motor pulses. */
class FcCore extends PinDevice {
  private edgeT = 0;
  private lastRx = false;
  private phase = 0;
  private bitIdx = 0;
  private value = 0;
  private ppmLast = 0;
  private ppmIdx = -1;
  private ppm: number[] = [];
  private readonly rise = new Map<string, number>();
  private buf: number[] = [];
  constructor(
    n: N,
    readonly st: FcState,
    readonly input: RcInput,
    readonly motorPins: string[],
    readonly tilt: { roll: number; pitch: number },
    readonly vbatScale: number,
    private readonly pwmIns: string[],
  ) {
    // Motor outputs swing at the MCU's 3.3 V.
    super(n, n['5V'], n.GND, { inputs: input === 'pwm' ? pwmIns : input === 'ppm' ? ['PPM'] : ['RX'], outputs: motorPins, vmin: 4, rout: 30, driveRail: n.V33 });
  }
  update(v: Float64Array) {
    // The VBAT pad sees the battery (the divider is on the board).
    this.st.vbat = at(v, this.nodes.VBAT);
    return super.update(v);
  }
  protected onPower(on: boolean) {
    if (!on) {
      this.st.armed = false;
      return;
    }
    // The serial line starts idle: high for CRSF, low for (inverted) SBUS.
    this.lastRx = this.input === 'crsf';
    this.edgeT = this.host.now();
    this.motorFrame();
    this.after(0.02, () => this.control());
  }
  // ── Receiver ───────────────────────────────────────────────────────────
  protected onEdge(pin: string, high: boolean) {
    const now = this.host.now();
    if (pin === 'RX' && (this.input === 'sbus' || this.input === 'crsf')) {
      // Decode from edge timing: each edge closes a run of whole bits at the previous level, which keeps
      // working at CRSF's 2.4 µs bits. SBUS is inverted 100 kbaud 8E2, CRSF 420 kbaud 8N1.
      const inverted = this.input === 'sbus';
      const bit = 1 / (inverted ? 100_000 : 420_000);
      const run = Math.min(24, Math.round((now - this.edgeT) / bit));
      const logical = inverted ? !this.lastRx : this.lastRx;
      for (let i = 0; i < run; i++) this.rxBit(logical ? 1 : 0, inverted);
      this.edgeT = now;
      this.lastRx = high;
    } else if (pin === 'PPM' && high) {
      const gap = now - this.ppmLast;
      this.ppmLast = now;
      if (gap > 0.0027) {
        if (this.ppm.length >= 4) this.setChannels(this.ppm);
        this.ppm = [];
        this.ppmIdx = 0;
      } else if (this.ppmIdx >= 0) this.ppm.push(Math.round(gap * 1e6));
    } else if (this.pwmIns.includes(pin)) {
      if (high) this.rise.set(pin, now);
      else {
        const t0 = this.rise.get(pin);
        if (t0 === undefined) return;
        const w = Math.round((now - t0) * 1e6);
        if (w < 800 || w > 2200) return;
        const ch = [...this.st.channels];
        ch[this.pwmIns.indexOf(pin)] = w;
        this.setChannels(ch);
      }
    }
  }
  /** UART receiver fed one bit at a time: start, 8 data bits (LSB first), parity (SBUS), stop. */
  private rxBit(b: number, parity: boolean) {
    if (this.phase === 0) {
      if (!b) {
        this.phase = 1;
        this.bitIdx = 0;
        this.value = 0;
      }
    } else if (this.phase === 1) {
      this.value |= b << this.bitIdx++;
      if (this.bitIdx === 8) this.phase = parity ? 2 : 3;
    } else if (this.phase === 2) this.phase = 3;
    else {
      this.phase = 0;
      this.byte(this.value);
    }
  }
  private byte(b: number) {
    const f = this.buf;
    f.push(b);
    if (this.input === 'sbus') {
      if (f[0] !== 0x0f) f.length = 0;
      if (f.length === 25) {
        // Byte 23 bit 3: failsafe.
        if (!(f[23] & 0x08)) this.setChannels(unpack11(f.slice(1, 23)).map((v) => Math.round(0.625 * v + 880)));
        f.length = 0;
      }
    } else {
      if (f[0] !== 0xc8) f.length = 0;
      if (f.length >= 2 && f.length === f[1] + 2) {
        if (f[2] === 0x16) this.setChannels(unpack11(f.slice(3, 25)).map((v) => Math.round(0.625 * v + 880)));
        f.length = 0;
      }
    }
  }
  private setChannels(ch: number[]) {
    this.st.channels = ch.slice(0, 16);
    this.st.lastFrame = this.host.now();
  }
  // ── Control loop ───────────────────────────────────────────────────────
  private control() {
    if (!this.powered) return;
    const s = this.st;
    const now = this.host.now();
    const ch = s.channels;
    const signal = now - s.lastFrame < 0.5 && ch.length >= 4;
    const aux1 = ch[4] ?? 1000;
    const thrUs = ch[2] ?? 1000;
    if (!signal || aux1 < 1700) s.armed = false;
    else if (!s.armed && thrUs < 1050) s.armed = true;
    // Self-levelling: stick angle (±45°) against the measured tilt.
    const n = (us: number | undefined) => clamp(((us ?? 1500) - 1500) / 500, -1, 1);
    s.roll = this.tilt.roll;
    s.pitch = this.tilt.pitch;
    const rollCmd = n(ch[0]) - this.tilt.roll / 45;
    const pitchCmd = n(ch[1]) - this.tilt.pitch / 45;
    const yawCmd = n(ch[3]);
    const thr = clamp((thrUs - 1000) / 1000, 0, 1);
    s.motors = this.motorPins.map((_, i) => {
      if (!s.armed) return 1000;
      const [r, p, y] = QUAD_X[i % 4];
      const mix = 0.25 * (r * rollCmd + p * pitchCmd + y * yawCmd);
      return Math.round(1000 + 1000 * clamp(0.055 + thr * 0.945 + mix, 0.055, 1));
    });
    s.version++;
    this.after(0.01, () => this.control());
  }
  private motorFrame() {
    if (!this.powered) return;
    this.motorPins.forEach((pin, i) => {
      this.drive(pin, true);
      this.after((this.st.motors[i] ?? 1000) * 1e-6, () => {
        this.drive(pin, false);
        this.flush();
      });
    });
    this.flush();
    this.after(0.0025, () => this.motorFrame());
  }
}

function unpack11(bytes: number[]) {
  const out: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const b of bytes) {
    acc |= b << bits;
    bits += 8;
    while (bits >= 11) {
      out.push(acc & 0x7ff);
      acc >>>= 11;
      bits -= 11;
    }
  }
  return out;
}

// ── Telemetry: MSP (Betaflight / INAV) and MAVLink (ArduPilot / PX4) ───────
const MSP = { API_VERSION: 1, FC_VARIANT: 2, FC_VERSION: 3, BOARD_INFO: 4, STATUS: 101, MOTOR: 104, RC: 105, ATTITUDE: 108, ANALOG: 110 };
const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const f32 = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)];

class TelemetryPort extends UartDevice {
  private buf: number[] = [];
  private seq = 0;
  constructor(
    n: N,
    vcc: number,
    gnd: number,
    rx: string,
    tx: string,
    baud: number,
    readonly st: FcState,
    readonly kind: Exclude<Telemetry, null>,
    readonly variant: string,
    readonly autopilot: number,
  ) {
    super(n, vcc, gnd, rx, tx, baud, { vmin: 3 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on && this.kind === 'mavlink') this.mavlinkLoop(0);
  }
  protected onByte(b: number) {
    if (this.kind !== 'msp') return;
    const f = this.buf;
    f.push(b);
    if (f.length === 1 && f[0] !== 0x24) f.length = 0;
    if (f.length === 2 && f[1] !== 0x4d) f.length = 0;
    if (f.length === 3 && f[2] !== 0x3c) f.length = 0;
    if (f.length >= 5 && f.length === 6 + f[3]) {
      const [size, cmd] = [f[3], f[4]];
      let crc = size ^ cmd;
      for (let i = 0; i < size; i++) crc ^= f[5 + i];
      if (crc === f[5 + size]) this.reply(cmd);
      f.length = 0;
    }
  }
  private reply(cmd: number) {
    const s = this.st;
    let p: number[] | null = null;
    if (cmd === MSP.API_VERSION) p = [0, 1, 46];
    else if (cmd === MSP.FC_VARIANT) p = [...this.variant].map((c) => c.charCodeAt(0));
    else if (cmd === MSP.FC_VERSION) p = [4, 5, 1];
    else if (cmd === MSP.BOARD_INFO) p = [...'S405'].map((c) => c.charCodeAt(0)).concat([0, 0]);
    else if (cmd === MSP.STATUS) p = [...u16(500), ...u16(0), ...u16(0b1111), ...u32(s.armed ? 1 : 0), 0];
    else if (cmd === MSP.RC) p = s.channels.flatMap(u16);
    else if (cmd === MSP.MOTOR) p = Array.from({ length: 8 }, (_, i) => s.motors[i] ?? 0).flatMap(u16);
    else if (cmd === MSP.ATTITUDE) p = [...u16((Math.round(s.roll * 10) + 65536) % 65536), ...u16((Math.round(s.pitch * 10) + 65536) % 65536), ...u16(Math.round(s.yaw))];
    else if (cmd === MSP.ANALOG) p = [Math.round(s.vbat * 10) & 0xff, ...u16(0), ...u16(0), ...u16(0)];
    if (!p) return;
    let crc = p.length ^ cmd;
    for (const b of p) crc ^= b;
    this.send([0x24, 0x4d, 0x3e, p.length, cmd, ...p, crc]);
  }
  /** HEARTBEAT at 1 Hz and ATTITUDE at 10 Hz (MAVLink v1). */
  private mavlinkLoop(tick: number) {
    if (!this.powered) return;
    const s = this.st;
    if (tick % 10 === 0) this.mavlink(0, 50, [...u32(0), 2, this.autopilot, (s.armed ? 0x80 : 0) | 0x01, s.armed ? 4 : 3, 3]);
    const rad = Math.PI / 180;
    this.mavlink(30, 39, [...u32(Math.round(this.host.now() * 1000)), ...f32(s.roll * rad), ...f32(s.pitch * rad), ...f32(s.yaw * rad), ...f32(0), ...f32(0), ...f32(0)]);
    this.after(0.1, () => this.mavlinkLoop(tick + 1));
  }
  private mavlink(id: number, extra: number, payload: number[]) {
    const frame = [payload.length, this.seq++ & 0xff, 1, 1, id, ...payload];
    let crc = 0xffff;
    for (const b of [...frame, extra]) {
      let t = (b ^ (crc & 0xff)) & 0xff;
      t ^= (t << 4) & 0xff;
      crc = ((crc >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xffff;
    }
    this.send([0xfe, ...frame, crc & 0xff, crc >> 8]);
  }
}

// ── Parts ──────────────────────────────────────────────────────────────────
interface FcSpec {
  type: string;
  name: string;
  description: string;
  firmware: string;
  inputs: RcInput[];
  motors: number;
  telemetry: Telemetry;
  /** MSP variant ("BTFL", "INAV") or MAVLink autopilot id (3 ArduPilot, 12 PX4). */
  variant?: string;
  autopilot?: number;
  pwmIns?: number;
  /** Integrated 4-in-1 ESC: BAT+/BAT− in, motor current drawn from the battery. */
  aio?: boolean;
  lcd?: boolean;
  color: string;
  w?: number;
}

/** Text colour for a board: dark on light bodies, white on dark ones. */
function inkFor(color: string) {
  const c = parseInt(color.slice(1), 16);
  const luma = (0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255)) / 255;
  return luma > 0.6 ? '#212121' : '#fff';
}

function FcDisplay({ id, lcd, ink }: { id: string; lcd: boolean; ink: string }) {
  const v = useViews((s) => s.views.get(id)) as { armed?: boolean; motors?: number[]; signal?: boolean } | undefined;
  const text = !v ? 'NO POWER' : !v.signal ? 'NO RX SIGNAL' : v.armed ? 'ARMED' : 'SAFE';
  return lcd ? (
    <g>
      <rect x={24} y={14} width={64} height={30} rx={2} fill="#9ccc65" stroke="#333" />
      <text x={56} y={27} fontSize={6} fill="#1b1b1b" textAnchor="middle" fontFamily="monospace">
        {text}
      </text>
      <text x={56} y={37} fontSize={4.4} fill="#1b1b1b" textAnchor="middle" fontFamily="monospace">
        {(v?.motors ?? []).slice(0, 4).join(' ')}
      </text>
    </g>
  ) : (
    <g>
      <circle cx={20} cy={20} r={3} fill={v?.armed ? '#ff3b2f' : '#4caf50'} />
      <text x={28} y={22} fontSize={5} fill={ink} fontFamily={FONT}>
        {text}
      </text>
    </g>
  );
}

function flightController(o: FcSpec): ComponentDef {
  const motorPins = Array.from({ length: o.motors }, (_, i) => `M${i + 1}`);
  const pwmIns = Array.from({ length: o.pwmIns ?? 0 }, (_, i) => `IN${i + 1}`);
  const inputPins = [...(o.inputs.includes('sbus') || o.inputs.includes('crsf') ? ['RX'] : []), ...(o.inputs.includes('ppm') ? ['PPM'] : []), ...pwmIns];
  const telem = o.telemetry ? ['TX2', 'RX2'] : [];
  const left = [...(o.aio ? ['BAT+', 'BAT-'] : []), '5V', 'GND', ...inputPins, ...telem, 'VBAT'];
  const right = motorPins;
  const w = o.w ?? 110;
  const ink = inkFor(o.color);
  const h = Math.max(left.length, right.length) * 10 + 20;
  const pins: PinDef[] = [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10, ground: id === 'GND' || id === 'BAT-' || undefined })), ...right.map((id, i) => ({ id, x: w, y: 10 + i * 10 }))];
  return {
    type: o.type,
    name: o.name,
    category: 'RC',
    description: `${o.description} Simulated as ${o.firmware} behaviour: receiver on ${o.inputs.map((i) => i.toUpperCase()).join(' / ')}; arm with AUX1 (CH5) high and throttle low; ${o.motors} motor outputs (M1 rear-right, M2 front-right, M3 rear-left, M4 front-left for a quad X) as 400 Hz PWM to ESCs; motors stop on failsafe.${o.telemetry === 'msp' ? ' MSP on TX2/RX2 (115200): MSP_FC_VARIANT, STATUS, RC, MOTOR, ATTITUDE, ANALOG.' : o.telemetry === 'mavlink' ? ' MAVLink v1 on TX2/RX2 (TELEM1, 57600): HEARTBEAT at 1 Hz and ATTITUDE at 10 Hz.' : ''} VBAT reads the battery through a 1:11 divider. Tilt the frame in the inspector to see self-levelling.`,
    width: w,
    height: h,
    pins,
    internal: o.aio ? [['GND', 'BAT-']] : undefined,
    props: {
      ...(o.inputs.length > 1 ? { input: { type: 'select', label: 'Receiver input', default: o.inputs[0], options: o.inputs.map((i) => option(i, i.toUpperCase())) } } : {}),
      tiltRoll: { type: 'range', label: 'Frame roll (tilt)', default: 0, min: -45, max: 45, step: 1, unit: '°' },
      tiltPitch: { type: 'range', label: 'Frame pitch (tilt)', default: 0, min: -45, max: 45, step: 1, unit: '°' },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins.map((p) => p.id));
      const st = ctx.state('fc', (): FcState => ({ channels: [], lastFrame: -1, armed: false, motors: motorPins.map(() => 1000), roll: 0, pitch: 0, yaw: 0, vbat: 0, version: 0 }));
      if (o.aio) {
        // The board's BEC makes 5 V from the battery.
        ctx.add(new Resistor(n['BAT+'], n['BAT-'], 2000));
        ctx.add(new Regulator(n['BAT+'], n['BAT-'], n['5V'], 5, 2, 0.01));
      }
      ctx.add(new Resistor(n['5V'], n.GND, 500));
      n.V33 = ctx.internal();
      ctx.add(new VoltageSource(n.V33, n.GND, 3.3, 1));
      ctx.add(new Resistor(n.VBAT, n.GND, 110_000));
      const input = String(part.props.input ?? o.inputs[0]) as RcInput;
      const core = new FcCore(n, st, input, motorPins, { roll: part.props.tiltRoll, pitch: part.props.tiltPitch }, 11, pwmIns);
      ctx.add(core);
      if (o.telemetry) ctx.add(new TelemetryPort(n, n['5V'], n.GND, 'RX2', 'TX2', o.telemetry === 'msp' ? 115200 : 57600, st, o.telemetry, o.variant ?? 'BTFL', o.autopilot ?? 3));
      motorPins.forEach((_, i) => ctx.probe(`m${i + 1}`, () => st.motors[i] ?? 1000));
      ctx.probe('armed', () => (st.armed ? 1 : 0));
      ctx.view(() => ({ version: st.version, armed: st.armed, motors: [...st.motors], signal: core.host ? core.host.now() - st.lastFrame < 0.5 : false }));
    },
    Render: ({ part }) => (
      <g>
        <rect x={4} y={0} width={w - 8} height={h} rx={4} fill={o.color} stroke="#111" />
        <FcDisplay id={part.id} lcd={!!o.lcd} ink={ink} />
        <text x={w / 2} y={h - 6} fontSize={5} fill={ink} textAnchor="middle" fontFamily={FONT}>
          {o.name.split(' (')[0]}
        </text>
        {pins.map((p) => (
          <text key={p.id} x={p.x < w / 2 ? p.x + 8 : p.x - 8} y={p.y + 2} fontSize={4} fill={ink} textAnchor={p.x < w / 2 ? 'start' : 'end'} fontFamily={FONT}>
            {p.id}
          </text>
        ))}
      </g>
    ),
  };
}

const BF_INPUTS: RcInput[] = ['sbus', 'crsf', 'ppm'];
export const FLIGHT_CONTROLLERS: ComponentDef[] = [
  flightController({
    type: 'fc-stack-f405',
    name: 'FC + 4-in-1 ESC stack / AIO (SpeedyBee F405 V4/V5, Mini, Blue Jay AIO)',
    description: 'A Betaflight F405 flight controller on top of a 4-in-1 BLHeli ESC (or both on one AIO board): battery on BAT+/BAT−, the FC’s 5 V BEC powers the receiver, M1–M4 are the ESC signal pads.',
    firmware: 'Betaflight',
    inputs: BF_INPUTS,
    motors: 4,
    telemetry: 'msp',
    variant: 'BTFL',
    aio: true,
    color: '#1b1b1f',
  }),
  flightController({
    type: 'fc-f405',
    name: 'F405 flight controller (Aocoda-RC F405 V2)',
    description: 'STM32F405 FC with an AT7456E OSD (not simulated), barometer and blackbox; Betaflight or INAV.',
    firmware: 'Betaflight / INAV',
    inputs: BF_INPUTS,
    motors: 8,
    telemetry: 'msp',
    variant: 'BTFL',
    color: '#263238',
  }),
  flightController({
    type: 'fc-f722',
    name: 'F722 flight controller (incl. Radiolink F722)',
    description: 'STM32F722 FC, Betaflight.',
    firmware: 'Betaflight',
    inputs: BF_INPUTS,
    motors: 8,
    telemetry: 'msp',
    variant: 'BTFL',
    color: '#311b92',
  }),
  flightController({
    type: 'pixhawk-248',
    name: 'Pixhawk 2.4.8 (PX4 / ArduPilot, with PPM encoder)',
    description: '32-bit autopilot: RC IN takes SBUS or PPM (use the PPM encoder for PWM receivers), MAIN OUT 1–8 drive the ESCs, TELEM1 carries MAVLink to a SiK radio or a companion board.',
    firmware: 'ArduPilot',
    inputs: ['ppm', 'sbus'],
    motors: 8,
    telemetry: 'mavlink',
    autopilot: 3,
    color: '#eceff1',
    w: 120,
  }),
  flightController({
    type: 'pixhawk-6c',
    name: 'Holybro Pixhawk 6C / 6C Mini',
    description: 'STM32H743 autopilot with triple IMUs, running PX4 (or ArduPilot).',
    firmware: 'PX4',
    inputs: ['sbus', 'ppm'],
    motors: 8,
    telemetry: 'mavlink',
    autopilot: 12,
    color: '#212121',
  }),
  flightController({
    type: 'cube-orange-plus',
    name: 'CubePilot Cube Orange+ (with ADS-B carrier board)',
    description: 'Triple-redundant, heated-IMU autopilot on its carrier (ADS-B receiver not simulated), ArduPilot.',
    firmware: 'ArduPilot',
    inputs: ['sbus', 'ppm'],
    motors: 8,
    telemetry: 'mavlink',
    autopilot: 3,
    color: '#e65100',
  }),
  flightController({
    type: 'apm-28',
    name: 'APM 2.8 flight controller (ATmega2560)',
    description: 'The classic ArduPilot Mega board: 8 PWM (or one PPM) inputs and 8 outputs, MAVLink on its telemetry port.',
    firmware: 'ArduPilot (APM)',
    inputs: ['pwm', 'ppm'],
    pwmIns: 6,
    motors: 8,
    telemetry: 'mavlink',
    autopilot: 3,
    color: '#1565c0',
  }),
  flightController({
    type: 'kk215',
    name: 'KK 2.1.5 LCD flight controller (incl. QQ Super)',
    description: 'Hobbyking’s LCD-tuned multirotor board: five PWM receiver inputs (aileron, elevator, throttle, rudder, aux) and eight motor outputs; the LCD shows SAFE / ARMED and the motor values.',
    firmware: 'KK2 firmware',
    inputs: ['pwm'],
    pwmIns: 5,
    motors: 8,
    telemetry: null,
    lcd: true,
    color: '#5d4037',
  }),
  flightController({
    type: 'cc3d-evo',
    name: 'OpenPilot CC3D EVO',
    description: 'STM32F1 flight controller with PWM or PPM receiver input (LibrePilot / Betaflight-era).',
    firmware: 'LibrePilot',
    inputs: ['ppm', 'pwm'],
    pwmIns: 6,
    motors: 6,
    telemetry: null,
    color: '#424242',
  }),
  flightController({
    type: 'radiolink-crossflight',
    name: 'Radiolink CrossFlight FC (with OSD)',
    description: 'ArduPilot-based FC with on-board OSD (not simulated), SBUS/PPM input and MAVLink telemetry.',
    firmware: 'ArduPilot',
    inputs: ['sbus', 'ppm'],
    motors: 8,
    telemetry: 'mavlink',
    autopilot: 3,
    color: '#b71c1c',
  }),
  flightController({
    type: 'jiyi-kpp-v2',
    name: 'Jiyi K++ V2 agricultural flight controller',
    description: 'Spray-drone controller: SBUS from the handset, up to 8 motor outputs (pump/spray outputs not simulated).',
    firmware: 'Jiyi',
    inputs: ['sbus', 'pwm'],
    pwmIns: 6,
    motors: 8,
    telemetry: null,
    color: '#2e7d32',
  }),
];
