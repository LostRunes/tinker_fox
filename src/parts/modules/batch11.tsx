// Batch 11: RC radio gear (FlySky FS-i6, ExpressLRS and Skydroid transmitters; ExpressLRS CRSF,
// Radiolink R12DS and Skydroid SBUS/PWM receivers), SiK telemetry radio, NX4 gyro stabiliser,
// ASR-PRO voice board, ZK-502L Bluetooth amplifier, high-voltage arc generator, IR illuminator and
// USB connector breakouts.
import type { ComponentDef } from '../types';
import { PinDevice, type UARTTarget } from '../../sim/device';
import { BenchSupply } from '../../sim/devices';
import { Capacitor, Resistor, at } from '../../sim/solver';
import { Glow } from '../common';
import { FONT, nodesOf } from './sensors';
import { simpleDef } from './batch9';
import { UartDevice } from './uart';
import { AmpOut, Panel, ToneOut } from './modules4';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const pos = (label: string, def = 0) => ({ type: 'range' as const, label, default: def, min: -100, max: 100, step: 1, unit: '' });

// ── Transmitters on the air ────────────────────────────────────────────────
type TxEntry = { protocol: string; bind: number; channels: number[] };
/** Powered handsets, by protocol and bind (model) number; receivers bound to the same pair follow them. */
const RC_AIR = new Set<TxEntry>();
const findTx = (protocol: string, bind: number) => [...RC_AIR].find((e) => e.protocol === protocol && e.bind === bind);

class AirTx extends PinDevice {
  constructor(readonly entry: TxEntry) {
    super({}, -1, -1);
    RC_AIR.add(entry);
  }
  detach() {
    super.detach();
    RC_AIR.delete(this.entry);
  }
}

/** Stick or switch position (−100…100) → pulse width in µs. */
const toUs = (p: number) => 1500 + 5 * clamp(Number(p) || 0, -100, 100);

function transmitter(o: { type: string; name: string; description: string; protocol: string; labels: string[]; color: string; title: string }): ComponentDef {
  return {
    type: o.type,
    name: o.name,
    category: 'RC',
    description: `${o.description} Receivers of the same protocol set to the same bind number follow its sticks (switched off, they fall back to their own inspector sticks).`,
    width: 120,
    height: 80,
    pins: [],
    props: {
      power: { type: 'boolean', label: 'Power', default: true },
      bind: { type: 'range', label: 'Bind / model number', default: 1, min: 1, max: 20, step: 1, unit: '' },
      ...Object.fromEntries(o.labels.map((label, i) => [`ch${i + 1}`, pos(`${label} (CH${i + 1})`, label.startsWith('Throttle') ? -100 : 0)])),
    },
    electrical(ctx, part) {
      if (!part.props.power) return;
      ctx.add(new AirTx({ protocol: o.protocol, bind: Number(part.props.bind), channels: o.labels.map((_, i) => toUs(part.props[`ch${i + 1}`])) }));
    },
    Render: ({ part }) => {
      const stick = (cx: number, x: number, y: number) => <circle cx={cx + (x / 100) * 12} cy={44 - (y / 100) * 12} r={4} fill="#9e9e9e" stroke="#424242" />;
      return (
        <g>
          <rect x={0} y={8} width={120} height={70} rx={14} fill={o.color} stroke="#111" />
          <rect x={44} y={16} width={32} height={18} rx={2} fill={part.props.power ? '#9ccc65' : '#333'} />
          <text x={60} y={27} fontSize={5} textAnchor="middle" fontFamily={FONT} fill="#1b1b1b">
            {part.props.power ? `M${part.props.bind}` : 'OFF'}
          </text>
          {[30, 90].map((cx) => (
            <rect key={cx} x={cx - 16} y={28} width={32} height={32} rx={16} fill="#1b1b1b" />
          ))}
          {stick(30, part.props.ch4, part.props.ch3)}
          {stick(90, part.props.ch1, part.props.ch2)}
          <text x={60} y={72} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={800} fill="#fff">
            {o.title}
          </text>
          <rect x={56} y={0} width={8} height={10} rx={2} fill="#333" />
        </g>
      );
    },
  };
}

const AETR = ['Roll', 'Pitch', 'Throttle', 'Yaw'];
const fsI6 = transmitter({
  type: 'flysky-fs-i6',
  name: 'FlySky FS-i6 / i6X / i6S transmitter',
  description: '2.4 GHz AFHDS 2A handset (6 channels, 10 on the i6X): Mode 2 sticks, two-position switches and two knobs. Binds to the FS-iA6B-class receivers below.',
  protocol: 'afhds2a',
  labels: [...AETR, 'SwA', 'SwB', 'VrA', 'VrB', 'SwC', 'SwD'],
  color: '#263238',
  title: 'FS-i6X',
});
const elrsTx = transmitter({
  type: 'elrs-transmitter',
  name: 'ExpressLRS radio transmitter (RadioMaster Pocket / Boxer / T8L / TX15)',
  description: 'EdgeTX handset with an internal ExpressLRS module (2.4 GHz). Channel 5 is the arm switch by ELRS convention.',
  protocol: 'elrs',
  labels: [...AETR, 'Arm (SA)', 'SB', 'SC', 'SD'],
  color: '#37474f',
  title: 'ELRS',
});
const skydroidTx = transmitter({
  type: 'skydroid-handset',
  name: 'Skydroid T10 / T12 / H12 ground handset',
  description: 'Long-range 2.4 GHz handset (T12 with a built-in video screen, H12 Android) for agricultural and industrial drones.',
  protocol: 'skydroid',
  labels: [...AETR, 'SWA', 'SWB', 'SWC', 'SWD', 'VRA', 'VRB', 'K1', 'K2'],
  color: '#455a64',
  title: 'SKYDROID',
});

// ── Receivers: PWM, SBUS and CRSF ───────────────────────────────────────────
function pack11(values: number[]) {
  const out = new Array<number>(22).fill(0);
  let bit = 0;
  for (const v of values) {
    for (let b = 0; b < 11; b++, bit++) if ((v >> b) & 1) out[bit >> 3] |= 1 << (bit & 7);
  }
  return out;
}
/** 1000–2000 µs ↔ 192–1792 (SBUS / CRSF: µs = 0.625 · value + 880). */
const usToRaw = (us: number) => clamp(Math.round((us - 880) * 1.6), 0, 2047);
export function crc8DvbS2(bytes: number[]) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0xd5) & 0xff : (crc << 1) & 0xff;
  }
  return crc;
}

type SerialKind = { pin: string; kind: 'sbus' | 'crsf'; inverted: boolean; period: number };
class RcRx extends PinDevice implements UARTTarget {
  private hw: ((bytes: number[]) => void) | null = null;
  private txUntil = 0;
  linked = false;
  constructor(
    n: N,
    readonly protocol: string,
    readonly bind: number,
    readonly fallback: number[] | null,
    readonly pwm: string[],
    readonly serial: SerialKind | null,
  ) {
    super(n, n['+'], n['-'], { outputs: [...pwm, ...(serial ? [serial.pin] : [])], vmin: 3.5, rout: 100 });
    if (serial) {
      this.uart = this;
      this.bus = { uart: { rx: -2, tx: n[serial.pin] } };
    }
  }
  uartReceive() {}
  uartAttach(send: ((bytes: number[]) => void) | null) {
    this.hw = send;
  }
  /** Channel pulse widths from the bound handset, else the inspector sticks; null = no signal. */
  channels(): number[] | null {
    const tx = findTx(this.protocol, this.bind);
    return tx ? tx.channels : this.fallback;
  }
  protected onPower(on: boolean) {
    if (!on) return;
    if (this.serial) this.drive(this.serial.pin, this.serial.inverted ? false : true);
    this.flush();
    this.pwmFrame();
    if (this.serial) this.serialFrame();
  }
  private pwmFrame() {
    if (!this.powered) return;
    const ch = this.channels();
    this.linked = ch !== null;
    if (ch) {
      let t = 0;
      this.pwm.forEach((pin, i) => {
        const w = (ch[i] ?? 1500) * 1e-6;
        this.after(t, () => {
          this.drive(pin, true);
          this.flush();
        });
        this.after(t + w, () => {
          this.drive(pin, false);
          this.flush();
        });
        t += 0.0022;
      });
    }
    this.after(0.02, () => this.pwmFrame());
  }
  private serialFrame() {
    if (!this.powered || !this.serial) return;
    const ch = this.channels();
    const s = this.serial;
    if (s.kind === 'sbus') {
      // Failsafe holds the last frame with the failsafe flag set.
      const values = Array.from({ length: 16 }, (_, i) => usToRaw(ch?.[i] ?? 1500));
      this.sendBytes([0x0f, ...pack11(values), ch ? 0 : 0x0c, 0x00], 100_000, true, 2);
    } else if (ch) {
      const payload = [0x16, ...pack11(Array.from({ length: 16 }, (_, i) => usToRaw(ch[i] ?? 1500)))];
      this.sendBytes([0xc8, payload.length + 1, ...payload, crc8DvbS2(payload)], 420_000, false, 1);
    }
    this.after(s.period, () => this.serialFrame());
  }
  private sendBytes(bytes: number[], baud: number, parity: boolean, stops: number) {
    const s = this.serial!;
    // A UART wired straight to the output only makes sense of a non-inverted signal.
    if (this.hw) {
      if (!s.inverted) this.hw(bytes);
      return;
    }
    const bit = 1 / baud;
    const now = this.host.now();
    let t = Math.max(0, this.txUntil - now);
    let last: boolean | null = null;
    for (const b of bytes) {
      const data = Array.from({ length: 8 }, (_, i) => ((b >> i) & 1) === 1);
      const levels = [false, ...data, ...(parity ? [data.filter(Boolean).length % 2 === 1] : []), ...Array<boolean>(stops).fill(true)];
      for (const lvl of levels) {
        const out = s.inverted ? !lvl : lvl;
        if (out !== last) {
          this.after(t, () => {
            this.drive(s.pin, out);
            this.flush();
          });
          last = out;
        }
        t += bit;
      }
    }
    this.txUntil = now + t;
  }
}

function receiver(o: { type: string; name: string; description: string; protocol: string; pwm: number; serial: Omit<SerialKind, 'inverted'> | null; invertible?: boolean; sticks: number; color: string; title: string; w?: number }): ComponentDef {
  const pwm = Array.from({ length: o.pwm }, (_, i) => `CH${i + 1}`);
  const right = [...(o.serial ? [o.serial.pin] : []), ...pwm];
  const left = ['+', '-', ...(o.serial?.kind === 'crsf' ? ['RX'] : [])];
  const h = Math.max(left.length, right.length) * 10 + 20;
  const w = o.w ?? 90;
  return {
    type: o.type,
    name: o.name,
    category: 'RC',
    description: `${o.description} With no handset of the same protocol and bind number in the circuit, the inspector sticks below act as the transmitter.`,
    width: w,
    height: h,
    pins: [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...right.map((id, i) => ({ id, x: w, y: 10 + i * 10 }))],
    props: {
      bind: { type: 'range', label: 'Bind / model number', default: 1, min: 1, max: 20, step: 1, unit: '' },
      ...(o.invertible ? { sbus: { type: 'select', label: 'SBUS output', default: 'inverted', options: [option('inverted', 'Inverted (standard SBUS)'), option('normal', 'Non-inverted pad')] } } : {}),
      ...Object.fromEntries(Array.from({ length: o.sticks }, (_, i) => [`ch${i + 1}`, pos(i < 4 ? `${AETR[i]} (CH${i + 1})` : `CH${i + 1}`, i === 2 ? -100 : 0)])),
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, [...left, ...right]);
      ctx.add(new Resistor(n['+'], n['-'], 100));
      const fallback = Array.from({ length: o.sticks }, (_, i) => toUs(part.props[`ch${i + 1}`]));
      const serial = o.serial ? { ...o.serial, inverted: o.serial.kind === 'sbus' && part.props.sbus !== 'normal' } : null;
      const rx = new RcRx(n, o.protocol, Number(part.props.bind), fallback, pwm, serial);
      ctx.add(rx);
      ctx.probe('link', () => (rx.linked ? 1 : 0));
    },
    Render: () => <Panel w={w} h={h} color={o.color} title={o.title} left={left.map((p) => (p === '-' ? '−' : p))} right={right} />,
  };
}

const elrsRx = receiver({
  type: 'elrs-receiver',
  name: 'ExpressLRS receiver (RadioMaster RP1/RP3/RP4TD/R86, GEPRC, SpeedyBee)',
  description: 'ELRS 2.4 GHz / 915 MHz receiver: CRSF at 420 000 baud (8N1, not inverted) from TX, 16 channels per RC frame (0x16, CRC-8 DVB-S2), here at the 50 Hz packet rate. Wire TX to a UART RX on the flight controller or MCU.',
  protocol: 'elrs',
  pwm: 0,
  serial: { pin: 'TX', kind: 'crsf', period: 0.02 },
  sticks: 8,
  color: '#212121',
  title: 'ELRS RX',
  w: 70,
});
const r12ds = receiver({
  type: 'radiolink-r12ds',
  name: 'Radiolink R12DS receiver (SBUS + PWM)',
  description: '12-channel 2.4 GHz receiver for the AT9S/AT10: SBUS (100 000 baud, 8E2, inverted unless you use a non-inverted pad) every 14 ms plus 50 Hz PWM on CH1–CH8.',
  protocol: 'radiolink',
  pwm: 8,
  serial: { pin: 'SBUS', kind: 'sbus', period: 0.014 },
  invertible: true,
  sticks: 12,
  color: '#1b1b1b',
  title: 'R12DS',
});
const skydroidRx = receiver({
  type: 'skydroid-receiver',
  name: 'Skydroid T10 / T12 / H12 air unit (SBUS + PWM, with video link)',
  description: 'Air-side receiver of the Skydroid long-range RC + video kits (incl. G12): SBUS every 14 ms and PWM on CH1–CH8 (the video and telemetry links are not simulated).',
  protocol: 'skydroid',
  pwm: 8,
  serial: { pin: 'SBUS', kind: 'sbus', period: 0.014 },
  invertible: true,
  sticks: 12,
  color: '#37474f',
  title: 'SKYDROID RX',
});
const fsIa6b = receiver({
  type: 'flysky-fs-ia6b',
  name: 'FlySky FS-iA6B receiver (bindable, PWM)',
  description: 'AFHDS 2A receiver for the FS-i6 family: 50 Hz servo pulses on CH1–CH6.',
  protocol: 'afhds2a',
  pwm: 6,
  serial: null,
  sticks: 6,
  color: '#212121',
  title: 'FS-iA6B',
});

// ── SiK telemetry radio ────────────────────────────────────────────────────
const SIK = new Set<SikRadio>();
class SikRadio extends UartDevice {
  constructor(n: N, readonly netid: number) {
    super(n, n['5V'], n.GND, 'RX', 'TX', 57_600, { vmin: 3.3 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) SIK.add(this);
    else SIK.delete(this);
  }
  detach() {
    SIK.delete(this);
    super.detach();
  }
  protected onByte(b: number) {
    for (const o of SIK) if (o !== this && o.netid === this.netid) o.relay(b);
  }
  relay(b: number) {
    if (this.powered) this.send([b]);
  }
}
const sik = simpleDef({
  type: 'sik-radio',
  name: 'SiK telemetry radio (433 / 915 MHz, 100 mW–1 W)',
  category: 'Communication',
  description: 'Ground-station MAVLink link (3DR / Holybro SiK): a transparent serial pipe at 57 600 baud between every powered radio with the same NETID — air side on the autopilot\'s TELEM port, ground side on the PC or a second board.',
  pins: ['5V', 'GND', 'TX', 'RX'],
  color: '#1d5aa8',
  props: { netid: { type: 'range', label: 'NETID', default: 25, min: 0, max: 499, step: 1, unit: '' } },
  summary: (p) => `SiK · NET ${p.netid}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n['5V'], n.GND, 50));
    ctx.add(new SikRadio(n, Number(p.netid)));
  },
});

// ── NX4 Pro gyro stabiliser ────────────────────────────────────────────────
const GYRO_AXES = ['AIL', 'ELE', 'RUD'];
class Nx4 extends PinDevice {
  private rise: Record<string, number> = {};
  constructor(n: N, readonly correction: Record<string, number>) {
    super(n, n['+'], n['-'], { inputs: GYRO_AXES.map((a) => `${a}-IN`), outputs: GYRO_AXES.map((a) => `${a}-OUT`), vmin: 3.5, thresholds: [1, 2], rout: 100 });
  }
  protected onEdge(pin: string, high: boolean) {
    const axis = pin.replace('-IN', '');
    const t = this.host.now();
    if (high) {
      this.rise[axis] = t;
      return;
    }
    const w = t - (this.rise[axis] ?? t);
    if (w < 0.0008 || w > 0.0022) return;
    // Re-emit the pulse with the gyro's counter-steer added (servo travel limited to 1–2 ms).
    const out = clamp(w + this.correction[axis], 0.0009, 0.0021);
    this.drive(`${axis}-OUT`, true);
    this.flush();
    this.after(out, () => {
      this.drive(`${axis}-OUT`, false);
      this.flush();
    });
  }
}
const nx4: ComponentDef = (() => {
  const left = ['+', '-', 'AIL-IN', 'ELE-IN', 'RUD-IN'];
  const right = ['AIL-OUT', 'ELE-OUT', 'RUD-OUT'];
  return {
    type: 'nx4-gyro',
    name: 'NX4 Pro airplane gyro stabiliser',
    category: 'RC',
    description: 'Fixed-wing 3-axis stabiliser between receiver and servos: each output repeats its input pulse plus a counter-steer of gain × rotation rate (≈ 2 µs per °/s at 100 % gain). Set the airframe\'s disturbance rates in the inspector to see the correction; mode Off passes pulses straight through.',
    width: 90,
    height: 70,
    pins: [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...right.map((id, i) => ({ id, x: 90, y: 20 + i * 10 }))],
    props: {
      mode: { type: 'select', label: 'Mode', default: 'normal', options: [option('off', 'Off (pass-through)'), option('normal', 'Stabilise')] },
      gain: { type: 'range', label: 'Gain', default: 50, min: 0, max: 100, step: 1, unit: '%' },
      roll: { type: 'range', label: 'Roll rate (disturbance)', default: 0, min: -200, max: 200, step: 1, unit: '°/s' },
      pitch: { type: 'range', label: 'Pitch rate (disturbance)', default: 0, min: -200, max: 200, step: 1, unit: '°/s' },
      yaw: { type: 'range', label: 'Yaw rate (disturbance)', default: 0, min: -200, max: 200, step: 1, unit: '°/s' },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, [...left, ...right]);
      ctx.add(new Resistor(n['+'], n['-'], 300));
      const k = part.props.mode === 'off' ? 0 : (part.props.gain / 100) * 2e-6;
      ctx.add(new Nx4(n, { AIL: -k * part.props.roll, ELE: -k * part.props.pitch, RUD: -k * part.props.yaw }));
    },
    // Outputs sit one row lower than the inputs, so their labels are drawn here at the pin rows.
    Render: () => (
      <g>
        <Panel w={90} h={70} color="#1b1b1b" title="NX4 PRO" left={left} />
        {right.map((p, i) => (
          <text key={p} x={86} y={21.5 + i * 10} fontSize={3.8} fill="#fff" textAnchor="end">
            {p}
          </text>
        ))}
      </g>
    ),
  };
})();

// ── ASR-PRO offline speech recognition ─────────────────────────────────────
class AsrPro extends UartDevice {
  out = false;
  constructor(n: N, readonly st: { heard: number }, readonly spoken: number, readonly message: number[]) {
    super(n, n.VCC, n.GND, 'RX', 'TX', 115_200, { outputs: ['OUT'], vmin: 3 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.drive('OUT', false);
    if (!on || this.spoken <= this.st.heard) return;
    const times = this.spoken - this.st.heard;
    this.st.heard = this.spoken;
    for (let i = 0; i < times; i++) {
      this.after(0.2 + i * 1.2, () => {
        this.send(this.message);
        this.drive('OUT', true);
        this.flush();
        this.after(1, () => {
          this.drive('OUT', false);
          this.flush();
        });
      });
    }
  }
}
const parseMessage = (text: string, format: string) =>
  format === 'hex'
    ? text
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((h) => parseInt(h, 16) & 0xff)
    : Array.from(new TextEncoder().encode(`${text}\r\n`));
const asrPro = simpleDef({
  type: 'asr-pro',
  name: 'ASR-PRO offline speech recognition board',
  description: 'Programmable offline ASR (Tianwen block programming): when the phrase is heard it sends your configured message on TX at 115 200 baud (text with CR LF, or raw hex bytes) and raises OUT for one second. Raise "Times spoken" to say the phrase.',
  pins: ['VCC', 'GND', 'TX', 'RX', 'OUT'],
  color: '#0d47a1',
  props: {
    phrase: { type: 'text', label: 'Phrase', default: 'turn on the fan' },
    message: { type: 'text', label: 'Message sent', default: 'FAN_ON' },
    format: { type: 'select', label: 'Message format', default: 'text', options: [option('text', 'Text + CR LF'), option('hex', 'Hex bytes (e.g. A5 01 FA)')] },
    spoken: { type: 'range', label: 'Times spoken', default: 0, min: 0, max: 100, step: 1, unit: '' },
  },
  summary: (p) => `“${p.phrase}”`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 150));
    const st = ctx.state('asr', () => ({ heard: 0 }));
    ctx.add(new AsrPro(n, st, Math.round(p.spoken), parseMessage(String(p.message), p.format)));
  },
});

// ── ZK-502L Bluetooth amplifier ────────────────────────────────────────────
const ZK_LEFT = ['VCC', 'GND', 'INL', 'INR'];
const ZK_RIGHT = ['L+', 'L-', 'R+', 'R-'];
const zk502l: ComponentDef = {
  type: 'zk-502l',
  name: 'ZK-502L Bluetooth amplifier (TPA3116, 2×50 W)',
  category: 'Audio',
  description: 'TPA3116D2 class-D stereo board with Bluetooth 5.0 and AUX (8–26 V): voltage gain ≈ 20 (26 dB), bridged outputs — connect each speaker between + and −. In Bluetooth mode the paired phone\'s audio is represented by a test tone.',
  width: 90,
  height: 60,
  pins: [...ZK_LEFT.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...ZK_RIGHT.map((id, i) => ({ id, x: 90, y: 10 + i * 10 }))],
  props: {
    source: { type: 'select', label: 'Input', default: 'bluetooth', options: [option('bluetooth', 'Bluetooth'), option('aux', 'AUX (INL/INR)')] },
    playing: { type: 'boolean', label: 'Phone playing', default: true },
    frequency: { type: 'range', label: 'Tone', default: 440, min: 50, max: 4000, step: 1, unit: 'Hz' },
    level: { type: 'range', label: 'Level', default: 0.2, min: 0, max: 1, step: 0.01, unit: 'V' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, [...ZK_LEFT, ...ZK_RIGHT]);
    ctx.add(new Resistor(n.VCC, n.GND, 600));
    (['L', 'R'] as const).forEach((c, k) => {
      let src = n[k ? 'INR' : 'INL'];
      if (part.props.source === 'bluetooth') {
        src = ctx.internal();
        ctx.add(new ToneOut(src, n.GND, part.props.frequency, part.props.level, !!part.props.playing));
      }
      const x = ctx.internal();
      // The Bluetooth DAC's 1.25 V bias is already across the coupling capacitor at power-up.
      ctx.add(new Capacitor(src, x, 1e-6, ctx.state(`cin${k}`, () => ({ v: part.props.source === 'bluetooth' ? 1.25 : 0 }))));
      ctx.add(new Resistor(x, n.GND, 20_000));
      ctx.add(new AmpOut(n[`${c}+`], x, n.GND, n.VCC, n.GND, 10, 0.1));
      ctx.add(new AmpOut(n[`${c}-`], n.GND, x, n.VCC, n.GND, 10, 0.1));
    });
  },
  Render: ({ part }) => (
    <g>
      <Panel w={90} h={60} color="#0d47a1" title="ZK-502L" left={ZK_LEFT} right={ZK_RIGHT} />
      <text x={45} y={40} fontSize={6} textAnchor="middle" fill={part.props.source === 'bluetooth' ? '#4fc3f7' : '#bbb'}>
        {part.props.source === 'bluetooth' ? 'ᛒ BT' : 'AUX'}
      </text>
    </g>
  ),
};

// ── High-voltage arc generator ─────────────────────────────────────────────
const hvGen: ComponentDef = {
  type: 'hv-generator',
  name: 'High-voltage generator module (400 kV–1000 kV booster)',
  category: 'Power',
  description: 'Hazardous! A ZVS-style booster coil that throws an arc across its two output leads from a 3–6 V input, drawing ≈ 2–4 A. Only the input current and the arc are simulated; never touch the output or leave it near electronics.',
  width: 90,
  height: 50,
  pins: [{ id: 'IN+', x: 0, y: 15 }, { id: 'IN-', x: 0, y: 35 }],
  electrical(ctx) {
    const p = ctx.node('IN+');
    const m = ctx.node('IN-');
    ctx.add(new Resistor(p, m, 1.5));
    ctx.probe('arc', (v) => (at(v, p) - at(v, m) > 3 ? 1 : 0));
    ctx.probe('vin', (v) => at(v, p) - at(v, m));
  },
  Render: ({ state }) => (
    <g>
      <path d="M0 15 H8" stroke="#d32f2f" strokeWidth={1.6} />
      <path d="M0 35 H8" stroke="#212121" strokeWidth={1.6} />
      <rect x={4} y={8} width={52} height={34} rx={6} fill="#1b1b1b" stroke="#000" />
      <text x={8} y={16.3} fontSize={3.6} fill="#fff" fontFamily={FONT} fontWeight={700}>
        IN+
      </text>
      <text x={8} y={36.3} fontSize={3.6} fill="#fff" fontFamily={FONT} fontWeight={700}>
        IN−
      </text>
      <text x={32} y={28} fontSize={6} fill="#ffeb3b" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        ⚡ HV
      </text>
      <path d="M56 18 L74 14 M56 32 L74 36" stroke="#d32f2f" strokeWidth={2} />
      {(state.arc ?? 0) > 0.5 && (
        <>
          <Glow cx={79} cy={25} r={10} color="#b3e5fc" intensity={state.arc} />
          <path d="M76 14 L80 20 L77 24 L82 30 L78 36" stroke="#e1f5fe" strokeWidth={1.6} fill="none" />
        </>
      )}
    </g>
  ),
};

// ── IR illuminator board ───────────────────────────────────────────────────
const irIlluminator: ComponentDef = {
  type: 'ir-illuminator',
  name: 'IR illuminator LED board (36-LED, 850 nm)',
  category: 'Modules',
  description: '12 V night-vision illuminator for (NoIR) cameras: 36 IR LEDs switched by a light sensor, ≈ 3 W when it is dark (below ≈ 10 lx), off in daylight. 850 nm shows a faint red glow; the light is otherwise invisible.',
  width: 70,
  height: 70,
  pins: [{ id: '+12V', x: 0, y: 25 }, { id: 'GND', x: 0, y: 45 }],
  props: { ambient: { type: 'range', label: 'Ambient light', default: 2, min: 0, max: 1000, step: 1, unit: 'lx' } },
  electrical(ctx, part) {
    const p = ctx.node('+12V');
    const m = ctx.node('GND');
    const dark = part.props.ambient < 10;
    ctx.add(new Resistor(p, m, dark ? 48 : 12_000));
    ctx.probe('on', (v) => (dark && at(v, p) - at(v, m) > 9 ? 1 : 0));
  },
  Render: ({ state }) => (
    <g>
      <path d="M0 25 H12" stroke="#d32f2f" strokeWidth={1.6} />
      <path d="M0 45 H12" stroke="#212121" strokeWidth={1.6} />
      <circle cx={38} cy={35} r={32} fill="#212121" stroke="#000" />
      <text x={1} y={22.5} fontSize={3} fill="#333" fontFamily={FONT} fontWeight={700}>
        +12V
      </text>
      <text x={1} y={50.5} fontSize={3} fill="#333" fontFamily={FONT} fontWeight={700}>
        GND
      </text>
      {Array.from({ length: 36 }, (_, i) => {
        const ring = i < 12 ? 12 : 24;
        const k = i < 12 ? i : i - 12;
        const count = i < 12 ? 12 : 24;
        const a = (k / count) * Math.PI * 2;
        return <circle key={i} cx={38 + ring * Math.cos(a)} cy={35 + ring * Math.sin(a)} r={2.4} fill={(state.on ?? 0) > 0.5 ? '#7f1d1d' : '#444'} />;
      })}
      <circle cx={38} cy={35} r={4} fill="#ffeb3b" opacity={0.7} />
    </g>
  ),
};

// ── USB connector breakouts ────────────────────────────────────────────────
const USB_SOURCES: Record<string, { label: string; amps: number }> = {
  usb2: { label: 'PC USB 2.0 port (500 mA)', amps: 0.5 },
  usb3: { label: 'PC USB 3.0 port (900 mA)', amps: 0.9 },
  charger: { label: '5 V 2 A charger', amps: 2 },
  none: { label: 'Nothing plugged in', amps: 0 },
};
const usbBreakout: ComponentDef = {
  ...simpleDef({
    type: 'usb-breakout',
    name: 'USB breakout board (Type-C / Micro / Mini / Type-A / Type-B)',
    category: 'Power',
    description: 'Connector-to-2.54 mm breakout that brings VBUS, GND, D+ and D− (and CC1/CC2 on Type-C) to header pins, powered from what is plugged in. A Type-C board only gets VBUS from a C-to-C cable when 5.1 kΩ pull-downs are fitted on CC.',
    pins: ['VBUS', 'GND', 'D+', 'D-', 'CC1', 'CC2'],
    color: '#37474f',
    props: {
      connector: { type: 'select', label: 'Connector', default: 'c', options: [option('c', 'USB Type-C'), option('micro', 'Micro-B'), option('mini', 'Mini-B'), option('a', 'Type-A'), option('b', 'Type-B')] },
      source: { type: 'select', label: 'Plugged into', default: 'usb2', options: Object.entries(USB_SOURCES).map(([v, s]) => option(v, s.label)) },
      cable: { type: 'select', label: 'Cable (Type-C)', default: 'a-c', options: [option('a-c', 'USB-A to C'), option('c-c', 'USB-C to C')] },
      rd: { type: 'boolean', label: '5.1 kΩ CC resistors fitted', default: true },
    },
    summary: (p) => `USB ${String(p.connector).toUpperCase()} · ${USB_SOURCES[p.source]?.amps ?? 0} A`,
    build: (ctx, n, p) => {
      if (p.connector === 'c' && p.rd) {
        ctx.add(new Resistor(n.CC1, n.GND, 5100));
        ctx.add(new Resistor(n.CC2, n.GND, 5100));
      }
      const src = USB_SOURCES[p.source] ?? USB_SOURCES.none;
      // A Type-C source keeps VBUS off until it sees a sink's Rd on CC.
      const live = src.amps > 0 && !(p.connector === 'c' && p.cable === 'c-c' && !p.rd);
      ctx.add(live ? new BenchSupply(n.VBUS, n.GND, 5.0, src.amps) : new Resistor(n.VBUS, n.GND, 1e9));
      ctx.add(new Resistor(n['D+'], n.GND, 1e6));
      ctx.add(new Resistor(n['D-'], n.GND, 1e6));
    },
  }),
};

export const BATCH_11: ComponentDef[] = [fsI6, elrsTx, skydroidTx, fsIa6b, elrsRx, r12ds, skydroidRx, sik, nx4, asrPro, zk502l, hvGen, irIlluminator, usbBreakout];
