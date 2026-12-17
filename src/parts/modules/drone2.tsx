// More drone parts: the CubePilot Here3+ DroneCAN GNSS (NodeStatus, Fix2, magnetometer, barometer on the CAN
// bus), a 5.8 GHz analog VTX controlled over SmartAudio, and an FPV receiver whose RSSI follows the VTXs on
// its channel.
import type { ComponentDef } from '../types';
import { PinDevice } from '../../sim/device';
import { Resistor, type Stamper, VoltageSource } from '../../sim/solver';
import { FONT, nodesOf } from './sensors';
import { LEG } from '../common';
import { UartDevice } from './uart';
import { clamp } from './sensors-i2c';
import { canBroadcast } from './batch10';
import { crc8DvbS2 } from './batch11';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

// ── DroneCAN (UAVCAN v0) encoding ──────────────────────────────────────────
/** Writes values the way libcanard does: little-endian bytes, bits copied MSB-first at any bit offset. */
class BitWriter {
  readonly bytes: number[] = [];
  bits = 0;
  uint(value: bigint | number, len: number) {
    let v = BigInt.asUintN(len, BigInt(value));
    const src: number[] = [];
    for (let i = 0; i < Math.ceil(len / 8); i++, v >>= 8n) src.push(Number(v & 0xffn));
    const rem = len % 8;
    if (rem) src[src.length - 1] = (src[src.length - 1] << (8 - rem)) & 0xff;
    for (let i = 0; i < len; i++) {
      const bit = (src[i >> 3] >> (7 - (i & 7))) & 1;
      const o = this.bits + i;
      while (this.bytes.length <= o >> 3) this.bytes.push(0);
      this.bytes[o >> 3] |= bit << (7 - (o & 7));
    }
    this.bits += len;
    return this;
  }
  int(value: number, len: number) {
    return this.uint(BigInt.asUintN(len, BigInt(Math.round(value))), len);
  }
  f32(v: number) {
    return this.uint(new Uint32Array(new Float32Array([v]).buffer)[0], 32);
  }
  f16(v: number) {
    return this.uint(toHalf(v), 16);
  }
}
function toHalf(v: number) {
  const f = new Float32Array([v]);
  const x = new Uint32Array(f.buffer)[0];
  const sign = (x >> 16) & 0x8000;
  const exp = ((x >> 23) & 0xff) - 127 + 15;
  const mant = (x >> 13) & 0x3ff;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | mant;
}
function crc16(bytes: number[], crc = 0xffff) {
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
const signatureBytes = (sig: bigint) => Array.from({ length: 8 }, (_, i) => Number((sig >> BigInt(8 * i)) & 0xffn));

/** Splits a broadcast into CAN frames: tail byte SOT/EOT/toggle/transfer-id, transfer CRC on multi-frame. */
export function droneCanFrames(dtid: number, node: number, priority: number, transferId: number, payload: number[], signature: bigint) {
  const id = ((priority & 0x1f) << 24) | ((dtid & 0xffff) << 8) | (node & 0x7f);
  const tid = transferId & 0x1f;
  if (payload.length <= 7) return [{ id, ext: true, rtr: false, data: [...payload, 0xc0 | tid] }];
  const crc = crc16(payload, crc16(signatureBytes(signature)));
  const body = [crc & 0xff, crc >> 8, ...payload];
  const frames = [];
  for (let off = 0, toggle = 0; off < body.length; off += 7, toggle ^= 1) {
    const chunk = body.slice(off, off + 7);
    const tail = (off === 0 ? 0x80 : 0) | (off + 7 >= body.length ? 0x40 : 0) | (toggle << 5) | tid;
    frames.push({ id, ext: true, rtr: false, data: [...chunk, tail] });
  }
  return frames;
}

const DT = {
  nodeStatus: { id: 341, sig: 0x0f0868d0c1a7c6f1n },
  fix2: { id: 1063, sig: 0xca41e7000f37435fn },
  mag2: { id: 1002, sig: 0xb6ac0c442430297en },
  pressure: { id: 1028, sig: 0xcdc7c43412bdc89an },
};

class Here3 extends PinDevice {
  private tids = new Map<number, number>();
  private uptime = 0;
  constructor(
    n: N,
    readonly node: number,
    readonly bitrate: number,
    readonly fix: { lat: number; lon: number; alt: number; sats: number; mode: number; heading: number },
  ) {
    super(n, n['5V'], n.GND, { vmin: 4 });
  }
  protected onPower(on: boolean) {
    if (on) this.loop(0);
  }
  private queue: ReturnType<typeof droneCanFrames> = [];
  private sending = false;
  private send(dt: { id: number; sig: bigint }, priority: number, payload: number[]) {
    const tid = this.tids.get(dt.id) ?? 0;
    this.tids.set(dt.id, (tid + 1) & 0x1f);
    this.queue.push(...droneCanFrames(dt.id, this.node, priority, tid, payload, dt.sig));
    if (!this.sending) this.next();
  }
  /** One frame at a time, with room between frames for a small MCU to empty its receive buffers. */
  private next() {
    const f = this.queue.shift();
    this.sending = !!f && this.powered;
    if (!this.sending) return;
    canBroadcast(this.nodes.CANH, this.nodes.CANL, this.bitrate, f!);
    this.after(0.0005, () => this.next());
  }
  private loop(tick: number) {
    if (!this.powered) return;
    const now = this.host.now();
    const f = this.fix;
    // 10 Hz: compass and barometer; 5 Hz: Fix2; 1 Hz: NodeStatus.
    const rad = (f.heading * Math.PI) / 180;
    this.send(DT.mag2, 20, new BitWriter().uint(0, 8).f16(0.3 * Math.cos(rad)).f16(-0.3 * Math.sin(rad)).f16(0.4).bytes);
    const hpa = 1013.25 * Math.pow(1 - f.alt / 44330, 5.255);
    this.send(DT.pressure, 20, new BitWriter().f32(hpa * 100).f16(1).bytes);
    if (tick % 2 === 0) {
      const us = BigInt(Math.round(now * 1e6));
      const w = new BitWriter()
        .uint(us, 56)
        .uint(BigInt(1767225600) * 1_000_000n + us, 56)
        .uint(2, 3)
        .uint(0, 13)
        .uint(18, 8)
        .int(f.lon * 1e8, 37)
        .int(f.lat * 1e8, 37)
        .int(f.alt * 1000 + 50_000, 27)
        .int(f.alt * 1000, 27)
        .f32(0)
        .f32(0)
        .f32(0)
        .uint(f.sats, 6)
        .uint(f.sats >= 4 ? 3 : 0, 2)
        .uint(f.mode, 4)
        .uint(0, 6)
        .uint(0, 6)
        .f16(1.2);
      this.send(DT.fix2, 16, w.bytes);
    }
    if (tick % 10 === 0) {
      this.send(DT.nodeStatus, 16, new BitWriter().uint(this.uptime++, 32).uint(0, 2).uint(0, 3).uint(0, 3).uint(0, 16).bytes);
    }
    this.after(0.1, () => this.loop(tick + 1));
  }
}

const HERE3_PINS = ['5V', 'CANH', 'CANL', 'GND'];
const here3: ComponentDef = {
  type: 'here3plus',
  name: 'CubePilot Here3+ CAN GNSS',
  category: 'RC',
  description:
    'u-blox M9N GNSS (RTK-capable), compass and barometer on DroneCAN at 1 Mbit/s (node 125): NodeStatus at 1 Hz, uavcan.equipment.gnss.Fix2 (a 50-byte multi-frame transfer) at 5 Hz, MagneticFieldStrength2 and StaticPressure at 10 Hz, all encoded as libcanard does. Wire CANH/CANL to a CAN controller (MCP2515) and power it from 5 V. Set the position in the inspector.',
  width: 70,
  height: 70,
  pins: HERE3_PINS.map((id, i) => ({ id, x: 10 + i * 15, y: 70, ground: id === 'GND' || undefined })),
  props: {
    lat: { type: 'number', label: 'Latitude', default: 20.2961, unit: '°' },
    lon: { type: 'number', label: 'Longitude', default: 85.8245, unit: '°' },
    alt: { type: 'number', label: 'Altitude (MSL)', default: 45, unit: 'm' },
    sats: { type: 'range', label: 'Satellites', default: 18, min: 0, max: 40, step: 1, unit: '' },
    mode: { type: 'select', label: 'Fix mode', default: '0', options: [option('0', 'Single'), option('1', 'DGPS'), option('2', 'RTK')] },
    heading: { type: 'range', label: 'Heading', default: 0, min: 0, max: 359, step: 1, unit: '°' },
    node: { type: 'range', label: 'DroneCAN node id', default: 125, min: 1, max: 127, step: 1, unit: '' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, HERE3_PINS);
    const p = part.props;
    ctx.add(new Resistor(n['5V'], n.GND, 100));
    ctx.add(new Here3(n, Number(p.node), 1_000_000, { lat: p.lat, lon: p.lon, alt: p.alt, sats: p.sats, mode: Number(p.mode), heading: p.heading }));
  },
  Render: () => (
    <g>
      {HERE3_PINS.map((id, i) => (
        <path key={id} d={`M${10 + i * 15} 58 V70`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={6} y={55} width={58} height={7} rx={1} fill="#eeeeee" stroke="#9e9e9e" />
      <circle cx={35} cy={30} r={29} fill="#212121" stroke="#000" />
      <circle cx={35} cy={30} r={22} fill="none" stroke="#4fc3f7" strokeWidth={2} opacity={0.6} />
      <text x={35} y={33} fontSize={8} fill="#fff" textAnchor="middle" fontFamily={FONT}>
        Here3+
      </text>
    </g>
  ),
};

// ── 5.8 GHz VTX (SmartAudio) and FPV receiver ──────────────────────────────
const BANDS: Record<string, number[]> = {
  A: [5865, 5845, 5825, 5805, 5785, 5765, 5745, 5725],
  B: [5733, 5752, 5771, 5790, 5809, 5828, 5847, 5866],
  E: [5705, 5685, 5665, 5645, 5885, 5905, 5925, 5945],
  F: [5740, 5760, 5780, 5800, 5820, 5840, 5860, 5880],
  R: [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917],
};
const BAND_ORDER = ['A', 'B', 'E', 'F', 'R'];
const POWERS = [25, 200, 400, 800];

interface VtxState {
  channel: number;
  power: number;
  pit: boolean;
  freq: number;
}
const VTX_AIR = new Set<Vtx>();

/** SmartAudio v2.1 on the single SA wire (4800 baud): GET_SETTINGS, SET_POWER, SET_CHANNEL, SET_FREQUENCY, SET_MODE. */
class Vtx extends UartDevice {
  private buf: number[] = [];
  constructor(n: N, readonly st: VtxState) {
    // SmartAudio is 3.3 V logic, whatever the VTX's supply.
    super(n, n.VIN, n.GND, 'SA', 'SA', 4800, { vmin: 5, thresholds: [0.8, 2], driveRail: n.V33 });
  }
  transmitting() {
    return this.powered && !this.st.pit;
  }
  protected onPower(on: boolean) {
    if (on) {
      VTX_AIR.add(this);
      this.drive('SA', 'z');
      this.flush();
    } else VTX_AIR.delete(this);
  }
  detach() {
    VTX_AIR.delete(this);
    super.detach();
  }
  private busyUntil = 0;
  protected send(data: string | number[]) {
    super.send(data);
    const n = typeof data === 'string' ? data.length : data.length;
    // One wire: don't parse our own reply.
    this.busyUntil = this.host.now() + (n * 10 + 2) * this.bit;
    this.after((n * 10 + 1) * this.bit, () => {
      this.drive('SA', 'z');
      this.flush();
    });
  }
  protected onByte(b: number) {
    if (this.host.now() < this.busyUntil) return;
    const f = this.buf;
    f.push(b);
    if (f[0] !== 0xaa) f.length = 0;
    // Requests carry (command << 1) | 1.
    if (f.length === 3 && !(f[2] & 1)) f.length = 0;
    if (f.length === 2 && f[1] !== 0x55) f.length = 0;
    if (f.length >= 4 && f.length === 5 + f[3]) {
      const ok = crc8DvbS2(f.slice(0, -1)) === f[f.length - 1];
      const cmd = f[2] >> 1;
      const p = f.slice(4, -1);
      f.length = 0;
      if (ok) this.after(0.01, () => this.command(cmd, p));
    }
  }
  private reply(cmd: number, payload: number[]) {
    const frame = [0xaa, 0x55, cmd, payload.length, ...payload];
    this.send([...frame, crc8DvbS2(frame)]);
  }
  private command(cmd: number, p: number[]) {
    const s = this.st;
    if (cmd === 1) {
      const level = Math.max(0, POWERS.indexOf(s.power));
      this.reply(0x11, [s.channel, level, s.pit ? 0x01 : 0x00, s.freq >> 8, s.freq & 0xff, POWERS.length, ...POWERS.map((m) => Math.round(10 * Math.log10(m)))]);
    } else if (cmd === 2) {
      s.power = POWERS[clamp(p[0] ?? 0, 0, POWERS.length - 1)];
      this.reply(0x02, [p[0] ?? 0, 0x01]);
    } else if (cmd === 3) {
      s.channel = clamp(p[0] ?? 0, 0, 39);
      s.freq = BANDS[BAND_ORDER[Math.floor(s.channel / 8)]][s.channel % 8];
      this.reply(0x03, [s.channel, 0x01]);
    } else if (cmd === 4) {
      s.freq = ((p[0] << 8) | p[1]) & 0x3fff;
      this.reply(0x04, [p[0], p[1], 0x01]);
    } else if (cmd === 5) {
      s.pit = !!((p[0] ?? 0) & 0x01);
      this.reply(0x05, [p[0] ?? 0, 0x01]);
    }
  }
}

const VTX_PINS = ['VIN', 'GND', 'VIDEO', 'SA'];
const vtx: ComponentDef = {
  type: 'vtx-58',
  name: '5.8 GHz analog VTX (TS5823/TS5828, EWRF, GEPRC MATEN, HGLRC Zeus, SpeedyBee TX800)',
  category: 'RC',
  description:
    'Analog FPV video transmitter, 7–26 V: band/channel (A, B, E, F, Raceband) and power (25–800 mW) from the inspector, or over SmartAudio v2.1 on the SA wire (4800 baud, one wire, AA 55 frames with CRC-8/DVB-S2): GET_SETTINGS, SET_POWER, SET_CHANNEL, SET_FREQUENCY and pit mode. FPV receivers tuned to its frequency pick it up.',
  width: 70,
  height: 50,
  pins: VTX_PINS.map((id, i) => ({ id, x: 10 + i * 15, y: 50, ground: id === 'GND' || undefined })),
  props: {
    band: { type: 'select', label: 'Band', default: 'R', options: BAND_ORDER.map((b) => option(b, b === 'R' ? 'Raceband' : `Band ${b}`)) },
    channel: { type: 'range', label: 'Channel', default: 1, min: 1, max: 8, step: 1, unit: '' },
    power: { type: 'select', label: 'Power', default: '200', options: POWERS.map((p) => option(String(p), `${p} mW`)) },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, VTX_PINS);
    ctx.add(new Resistor(n.VIN, n.GND, 60));
    n.V33 = ctx.internal();
    ctx.add(new VoltageSource(n.V33, n.GND, 3.3, 5));
    ctx.add(new Resistor(n.VIDEO, n.GND, 75));
    const band = String(part.props.band);
    const ch = Number(part.props.channel) - 1;
    const key = `${band}${ch}${part.props.power}`;
    const st = ctx.state('vtx', () => ({ key, s: { channel: 0, power: 25, pit: false, freq: 0 } as VtxState }));
    // Inspector changes win; SmartAudio changes persist until then.
    if (st.key !== key || !st.s.freq) Object.assign(st.s, { channel: BAND_ORDER.indexOf(band) * 8 + ch, power: Number(part.props.power), freq: BANDS[band][ch], pit: false });
    st.key = key;
    const dev = new Vtx(n, st.s);
    ctx.add(dev);
    ctx.probe('freq', () => st.s.freq);
    ctx.probe('mw', () => (dev.transmitting() ? st.s.power : 0));
  },
  Render: () => (
    <g>
      {VTX_PINS.map((id, i) => (
        <path key={id} d={`M${10 + i * 15} 40 V50`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={4} y={0} width={62} height={42} rx={3} fill="#263238" />
      <circle cx={52} cy={12} r={6} fill="#d4af37" />
      <text x={28} y={24} fontSize={7} fill="#fff" textAnchor="middle" fontFamily={FONT}>
        VTX 5.8G
      </text>
    </g>
  ),
};

/** Receiver: RSSI from the strongest VTX within ±10 MHz, after free-space loss over the set distance. */
class FpvRx extends PinDevice {
  rssiDbm = -110;
  constructor(n: N, readonly freq: number, readonly distance: number) {
    super(n, n['5V'], n.GND, { vmin: 4 });
  }
  protected onPower(on: boolean) {
    if (on) this.poll();
  }
  /** Follows VTXs being switched, retuned or powered up. */
  private poll() {
    if (!this.powered) return;
    const was = Math.round(this.rssiDbm);
    if (Math.round(this.measure()) !== was) {
      this.markChanged();
      this.flush();
    }
    this.after(0.05, () => this.poll());
  }
  protected stateKey() {
    return String(Math.round(this.rssiDbm));
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    // RSSI pin: 0.5 V at −90 dBm to 3 V at −30 dBm, through 1 kΩ.
    s.source(this.nodes.RSSI, this.gnd, 0.5 + ((clamp(this.rssiDbm, -90, -30) + 90) / 60) * 2.5, 1000);
  }
  measure() {
    let best = -110;
    for (const v of VTX_AIR) {
      if (!v.transmitting() || Math.abs(v.st.freq - this.freq) > 10) continue;
      const fspl = 20 * Math.log10(Math.max(0.1, this.distance)) + 20 * Math.log10(this.freq * 1e6) - 147.55;
      best = Math.max(best, 10 * Math.log10(v.st.power) - fspl);
    }
    this.rssiDbm = best;
    return this.rssiDbm;
  }
}

const FPV_PINS = ['5V', 'GND', 'VIDEO', 'AUDIO', 'RSSI'];
const fpvRx: ComponentDef = {
  type: 'fpv-receiver-58',
  name: '5.8 GHz FPV receiver (RC832, Eachine ROTG01/02 UVC, Skydroid UVC)',
  category: 'RC',
  description:
    'Ground receiver for analog FPV video: tune band and channel; when a VTX on that frequency is in range the screen shows the picture and RSSI (0.5 V at −90 dBm to 3 V at −30 dBm) rises — free-space loss over the distance set in the inspector. UVC versions give the same picture over USB.',
  width: 90,
  height: 70,
  pins: FPV_PINS.map((id, i) => ({ id, x: 10 + i * 15, y: 70, ground: id === 'GND' || undefined })),
  props: {
    band: { type: 'select', label: 'Band', default: 'R', options: BAND_ORDER.map((b) => option(b, b === 'R' ? 'Raceband' : `Band ${b}`)) },
    channel: { type: 'range', label: 'Channel', default: 1, min: 1, max: 8, step: 1, unit: '' },
    distance: { type: 'range', label: 'Distance to the VTX', default: 50, min: 1, max: 5000, step: 1, unit: 'm' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, FPV_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 50));
    const freq = BANDS[String(part.props.band)][Number(part.props.channel) - 1];
    const dev = new FpvRx(n, freq, part.props.distance);
    ctx.add(dev);
    ctx.probe('rssi', () => dev.rssiDbm);
    ctx.probe('locked', () => (dev.rssiDbm > -85 ? 1 : 0));
  },
  Render: ({ state }) => {
    const locked = (state.locked ?? 0) > 0.5;
    return (
      <g>
        {FPV_PINS.map((id, i) => (
          <path key={id} d={`M${10 + i * 15} 60 V70`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <rect x={4} y={0} width={82} height={62} rx={3} fill="#37474f" />
        <rect x={12} y={8} width={46} height={34} fill={locked ? '#1e88e5' : '#9e9e9e'} />
        {locked ? (
          <g>
            <rect x={12} y={30} width={46} height={12} fill="#43a047" />
            <circle cx={48} cy={16} r={4} fill="#fdd835" />
          </g>
        ) : (
          <text x={35} y={28} fontSize={5} fill="#424242" textAnchor="middle" fontFamily={FONT}>
            NO SIGNAL
          </text>
        )}
        <text x={72} y={22} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          RC832
        </text>
      </g>
    );
  },
};

export const DRONE2_PARTS: ComponentDef[] = [here3, vtx, fpvRx];
