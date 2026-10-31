// Sensor and radio wave 6, modelled from their libraries: MAX31855 (thermocouple), AS5600
// (magnetic angle), BME680 (gas/pressure/RH/T), SCD40/41 (CO₂), BNO055 (fusion IMU), ICM-20948
// (9-DoF with AK09916), PN532 (NFC), TEA5767 (FM), MH-Z19B and PMS5003 (UART), HC-12 (radio link).
import { readerCard } from './rfid-tags';
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { Board, FONT, headerPins, nodesOf } from './sensors';
import { CommandDevice, clamp, crc8, i2cSensor, range } from './sensors-i2c';
import { UartDevice } from './uart';
import { LEG } from '../common';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });
const putBE = (r: Uint8Array, reg: number, v: number) => ((r[reg] = (v >> 8) & 0xff), (r[reg + 1] = v & 0xff));
const putLE = (r: Uint8Array, reg: number, v: number) => ((r[reg] = v & 0xff), (r[reg + 1] = (v >> 8) & 0xff));
const s16 = (v: number) => clamp(Math.round(v), -32768, 32767) & 0xffff;

function simpleDef(o: { type: string; name: string; description: string; pins: string[]; props?: ComponentDef['props']; color: string; summary: (p: Record<string, any>) => string; category?: string; build: (ctx: ElecContext, n: N, p: Record<string, any>) => void }): ComponentDef {
  const width = Math.max(60, o.pins.length * 10 + 20);
  return {
    type: o.type,
    name: o.name,
    category: o.category ?? 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(o.pins, 10, 50),
    props: o.props,
    electrical(ctx, part) {
      const n = nodesOf(ctx, o.pins);
      o.build(ctx, n, part.props);
    },
    Render: ({ part }) => (
      <g>
        <Board w={width} h={40} color={o.color} label={o.name.split(' (')[0]} pins={o.pins} y={50} />
        {o.pins.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} 40 V50`} stroke={LEG} strokeWidth={1.4} />
        ))}
        <text x={width / 2} y={26} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {o.summary(part.props)}
        </text>
      </g>
    ),
  };
}

// ── MAX31855 ────────────────────────────────────────────────────────────────
class MAX31855 extends PinDevice implements SPITarget {
  private word = 0;
  private bit = 31;
  private byteIdx = 0;
  constructor(n: N, vcc: number, gnd: number, readonly tc: number, readonly internal: number, readonly fault: number) {
    super(n, vcc, gnd, { inputs: ['CS', 'CLK'], outputs: ['DO'], vmin: 3 });
    this.spi = this;
    this.bus = { spi: { mosi: n.CLK, sck: n.CLK, miso: n.DO } };
  }
  private frame() {
    const t = (Math.round(this.tc / 0.25) & 0x3fff) << 18;
    const i = (Math.round(this.internal / 0.0625) & 0xfff) << 4;
    return (t | i | (this.fault ? 0x10000 | this.fault : 0)) >>> 0;
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer() {
    const w = this.frame();
    return (w >>> (24 - 8 * this.byteIdx++)) & 0xff;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CS') {
      if (!level) {
        this.word = this.frame();
        this.bit = 31;
        this.byteIdx = 0;
        this.drive('DO', !!((this.word >>> 31) & 1));
      } else this.drive('DO', 'z');
      this.flush();
      return;
    }
    // D31 is out when CS falls; each SCK falling edge shifts out the next bit.
    if (pin === 'CLK' && !level && this.level('CS') === false) {
      this.bit--;
      this.drive('DO', this.bit >= 0 && !!((this.word >>> this.bit) & 1));
      this.flush();
    }
  }
}

// ── AS5600 ──────────────────────────────────────────────────────────────────
class AS5600 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(256);
  private ptr = 0;
  private first = true;
  constructor(n: N, vcc: number, gnd: number, readonly deg: number, readonly magnet: string) {
    super(n, vcc, gnd, { vmin: 3 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [0x36];
  }
  private refresh() {
    const raw = Math.round((((this.deg % 360) + 360) % 360) * (4096 / 360)) & 0x0fff;
    const status = this.magnet === 'none' ? 0 : 0x20 | (this.magnet === 'weak' ? 0x10 : this.magnet === 'strong' ? 0x08 : 0);
    this.regs[0x0b] = status;
    putBE(this.regs, 0x0c, raw);
    putBE(this.regs, 0x0e, raw);
    this.regs[0x1a] = this.magnet === 'weak' ? 255 : this.magnet === 'strong' ? 0 : 128;
    putBE(this.regs, 0x1b, this.magnet === 'none' ? 0 : 2000);
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
    else this.refresh();
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
    } else {
      if (this.ptr < 0x0b || this.ptr === 0xff) this.regs[this.ptr] = b;
      this.ptr = (this.ptr + 1) & 0xff;
    }
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
}

// ── BME680 ──────────────────────────────────────────────────────────────────
const BME_K1 = [0, 0, 0, 0, 0, -1, 0, -0.8, 0, 0, -0.2, -0.5, 0, -1, 0, 0];
const BME_K2 = [0, 0, 0, 0, 0.1, 0.7, 0, -0.8, -0.1, 0, 0, 0, 0, 0, 0, 0];

/** BME680 with a calibration chosen so T, P, RH and gas invert in closed form (see the library's float formulas). */
class BME680 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(256);
  private ptr = 0;
  private written: number[] = [];
  private index = 0;
  constructor(n: N, vcc: number, gnd: number, readonly address: number, readonly env: { t: number; p: number; h: number; gas: number }) {
    super(n, vcc, gnd, { vmin: 1.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.reset();
  }
  private reset() {
    this.regs.fill(0);
    this.regs[0xd0] = 0x61;
    this.regs[0xf0] = 0x00;
    this.regs[0x8b] = 0x28; // T2 = 10240
    this.regs[0x8e] = 0x6a; // P1 = 6250
    this.regs[0x8f] = 0x18;
    this.regs[0xe1] = 0x80; // H2 = 2048
    this.regs[0xea] = 0x50; // T1 = 20480
  }
  addresses() {
    return [this.address];
  }
  private measure() {
    const { t, p, h, gas } = this.env;
    const adcT = clamp(Math.round((clamp(t, -40, 85) + 40) * 8192), 0, 0xfffff);
    const adcP = clamp(Math.round(1048576 - p), 0, 0xfffff);
    const adcH = clamp(Math.round(clamp(h, 0, 100) * 128), 0, 0xffff);
    const put20 = (reg: number, v: number) => this.regs.set([(v >> 12) & 0xff, (v >> 4) & 0xff, (v & 0xf) << 4], reg);
    put20(0x1f, adcP);
    put20(0x22, adcT);
    putBE(this.regs, 0x25, adcH);
    let range = 15;
    let adcG = 512;
    for (let r = 0; r < 16; r++) {
      const x = 1 / ((1 + BME_K2[r] / 100) * 1.25e-7 * 2 ** r * Math.max(1, gas));
      const g = Math.round((x - 1) * 1340 * (1 + BME_K1[r] / 100) + 512);
      if (g >= 0 && g <= 1023) {
        range = r;
        adcG = g;
        break;
      }
    }
    const gasOn = ((this.regs[0x71] >> 4) & 3) !== 0;
    this.regs[0x2a] = adcG >> 2;
    this.regs[0x2b] = ((adcG & 3) << 6) | (gasOn ? 0x30 : 0) | range;
    this.regs[0x1d] = 0x80;
    this.regs[0x1e] = this.index++ & 0xff;
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.written = [];
  }
  i2cWrite(b: number) {
    // Register/data pairs (Bosch API); a lone byte sets the read pointer.
    this.written.push(b);
    const k = this.written.length;
    if (k % 2 === 1) {
      this.ptr = b;
      return true;
    }
    const reg = this.written[k - 2];
    if (reg === 0xe0) {
      if (b === 0xb6) this.reset();
      return true;
    }
    if (reg === 0x74) {
      if ((b & 3) === 1) this.measure();
      this.regs[0x74] = b & ~3; // back to sleep at once
      return true;
    }
    this.regs[reg] = b;
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
}

// ── SCD40 / SCD41 ───────────────────────────────────────────────────────────
class SCD4x extends CommandDevice {
  private periodic = false;
  private lastSample = 0;
  private lowPower = false;
  constructor(n: N, vcc: number, gnd: number, readonly co2: number, readonly temp: number, readonly hum: number, readonly variant: number) {
    super(n, vcc, gnd, 0x62);
  }
  private words(ws: number[]) {
    this.out = ws.flatMap((w) => [w >> 8, w & 0xff, crc8([w >> 8, w & 0xff])]);
  }
  private period() {
    return this.lowPower ? 30 : 5;
  }
  private ready() {
    return this.periodic && this.host.now() - this.lastSample >= this.period();
  }
  protected command(bytes: number[]) {
    if (bytes.length !== 2) return;
    const c = (bytes[0] << 8) | bytes[1];
    const now = this.host.now();
    switch (c) {
      case 0x21b1:
      case 0x21ac:
        this.periodic = true;
        this.lowPower = c === 0x21ac;
        this.lastSample = now;
        break;
      case 0x3f86:
        this.periodic = false;
        break;
      case 0xe4b8:
        this.words([this.ready() ? 0x8006 : 0x8000]);
        break;
      case 0xec05: {
        const t = Math.round(((clamp(this.temp, -10, 60) + 45) * 65535) / 175);
        const h = Math.round((clamp(this.hum, 0, 100) * 65535) / 100);
        this.words([clamp(Math.round(this.co2), 0, 40000), t, h]);
        if (this.periodic) this.lastSample = now - ((now - this.lastSample) % this.period());
        break;
      }
      case 0x219d:
      case 0x2196:
        this.lastSample = now - this.period();
        break;
      case 0x3682:
        this.words([0xabcd, 0x1234, 0x5678]);
        break;
      case 0x202f:
        this.words([this.variant << 12]);
        break;
      case 0x3639:
        this.words([0]);
        break;
      case 0x2318:
      case 0x2322:
      case 0xe000:
      case 0x2313:
        this.words([c === 0x2313 ? 1 : 0]);
        break;
      default:
        break;
    }
  }
}

// ── BNO055 ──────────────────────────────────────────────────────────────────
class BNO055 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(256);
  private ptr = 0;
  private first = true;
  constructor(n: N, vcc: number, gnd: number, readonly address: number, readonly o: { heading: number; roll: number; pitch: number; temp: number }) {
    super(n, vcc, gnd, { vmin: 2.4 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.reset();
  }
  private reset() {
    this.regs.fill(0);
    this.regs.set([0xa0, 0xfb, 0x32, 0x0f, 0x11, 0x03, 0x15], 0x00);
  }
  addresses() {
    return [this.address];
  }
  private refresh() {
    const { heading, roll, pitch, temp } = this.o;
    const r = this.regs;
    putLE(r, 0x1a, s16(heading * 16));
    putLE(r, 0x1c, s16(roll * 16));
    putLE(r, 0x1e, s16(pitch * 16));
    const [h, ro, pi] = [heading, roll, pitch].map((d) => (d * Math.PI) / 360);
    // Heading about Z, pitch about X, roll about Y (BNO055 Android orientation).
    const q = [
      Math.cos(h) * Math.cos(pi) * Math.cos(ro) + Math.sin(h) * Math.sin(pi) * Math.sin(ro),
      Math.cos(h) * Math.sin(pi) * Math.cos(ro) + Math.sin(h) * Math.cos(pi) * Math.sin(ro),
      Math.cos(h) * Math.cos(pi) * Math.sin(ro) - Math.sin(h) * Math.sin(pi) * Math.cos(ro),
      Math.sin(h) * Math.cos(pi) * Math.cos(ro) - Math.cos(h) * Math.sin(pi) * Math.sin(ro),
    ];
    q.forEach((v, i) => putLE(r, 0x20 + i * 2, s16(v * 16384)));
    // Gravity seen by a board tilted by roll/pitch; accelerometer = gravity at rest.
    const g = 9.80665;
    const gx = -g * Math.sin((roll * Math.PI) / 180);
    const gy = g * Math.sin((pitch * Math.PI) / 180) * Math.cos((roll * Math.PI) / 180);
    const gz = g * Math.cos((pitch * Math.PI) / 180) * Math.cos((roll * Math.PI) / 180);
    [gx, gy, gz].forEach((v, i) => {
      putLE(r, 0x08 + i * 2, s16(v * 100));
      putLE(r, 0x2e + i * 2, s16(v * 100));
      putLE(r, 0x28 + i * 2, 0);
      putLE(r, 0x14 + i * 2, 0);
    });
    const hr = (heading * Math.PI) / 180;
    [40 * Math.cos(hr), -40 * Math.sin(hr), -30].forEach((v, i) => putLE(r, 0x0e + i * 2, s16(v * 16)));
    r[0x34] = Math.round(temp) & 0xff;
    r[0x35] = 0xff;
    r[0x36] = 0x0f;
    r[0x39] = 5;
    r[0x3a] = 0;
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
    else this.refresh();
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
      return true;
    }
    if (this.ptr === 0x3f && b & 0x20) {
      this.reset(); // system reset; the reset bit clears itself
      b &= ~0x20;
    }
    if (this.ptr >= 0x07) this.regs[this.ptr] = b;
    this.ptr = (this.ptr + 1) & 0xff;
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
}

// ── ICM-20948 with its AK09916 magnetometer behind the I²C master ───────────
class ICM20948 extends PinDevice implements I2CTarget {
  private readonly banks = [0, 1, 2, 3].map(() => new Uint8Array(128));
  private readonly ak = new Uint8Array(256);
  private bank = 0;
  private ptr = 0;
  private first = true;
  constructor(n: N, vcc: number, gnd: number, readonly address: number, readonly m: Record<string, number>) {
    super(n, vcc, gnd, { vmin: 1.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.reset();
  }
  private reset() {
    this.banks.forEach((b) => b.fill(0));
    this.banks[0][0x00] = 0xea;
    this.banks[0][0x06] = 0x41;
    this.ak[0x00] = 0x48;
    this.ak[0x01] = 0x09;
  }
  addresses() {
    return [this.address];
  }
  private refresh() {
    const b0 = this.banks[0];
    const b2 = this.banks[2];
    const m = this.m;
    const aLsb = 16384 / (1 << ((b2[0x14] >> 1) & 3));
    const gLsb = 131 / (1 << ((b2[0x01] >> 1) & 3));
    [m.ax, m.ay, m.az].forEach((v, i) => putBE(b0, 0x2d + i * 2, s16(v * aLsb)));
    [m.gx, m.gy, m.gz].forEach((v, i) => putBE(b0, 0x33 + i * 2, s16(v * gLsb)));
    putBE(b0, 0x39, s16((m.temp - 21) * 333.87 + 21));
    b0[0x1a] = 0x01;
    // AK09916: 0.15 µT per count, little-endian; mirrored into EXT_SLV_SENS_DATA by slave 0.
    this.ak[0x10] = 0x01;
    [m.mx, m.my, m.mz].forEach((v, i) => putLE(this.ak, 0x11 + i * 2, s16(v / 0.15)));
    this.ak[0x18] = 0x00;
    if (b0[0x03] & 0x20) for (let i = 0; i < 9; i++) b0[0x3b + i] = this.ak[0x10 + i];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
    else this.refresh();
  }
  private slave4(ctrl: number) {
    const b3 = this.banks[3];
    const addr = b3[0x13];
    const reg = b3[0x14];
    if ((addr & 0x7f) !== 0x0c) {
      this.banks[0][0x17] |= 0x50;
      return;
    }
    if (addr & 0x80) b3[0x17] = this.ak[reg];
    else if (reg === 0x32) {
      if (b3[0x16] & 1) this.ak.fill(0, 0x30, 0x33); // soft reset clears itself
    } else this.ak[reg] = b3[0x16];
    this.banks[0][0x17] |= 0x40;
    void ctrl;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b & 0x7f;
      return true;
    }
    const r = this.ptr;
    this.ptr = (this.ptr + 1) & 0x7f;
    if (r === 0x7f) {
      this.bank = (b >> 4) & 3;
      return true;
    }
    if (this.bank === 0 && r === 0x06) {
      if (b & 0x80) {
        this.reset();
        return true;
      }
    } else if (this.bank === 0 && r === 0x03) b &= ~0x0e; // reset bits clear themselves
    else if (this.bank === 3 && r === 0x15 && b & 0x80) {
      this.slave4(b);
      b &= ~0x80;
    }
    this.banks[this.bank][r] = b;
    return true;
  }
  i2cRead() {
    const r = this.ptr;
    this.ptr = (this.ptr + 1) & 0x7f;
    if (r === 0x7f) return this.bank << 4;
    const v = this.banks[this.bank][r];
    if (this.bank === 0 && r === 0x17) this.banks[0][0x17] = 0; // clears on read
    return v;
  }
}

// ── PN532 (I²C) ─────────────────────────────────────────────────────────────
const PN_ACK = [0x00, 0x00, 0xff, 0x00, 0xff, 0x00];
function pnFrame(data: number[]) {
  const len = data.length + 1;
  const body = [0xd5, ...data];
  const dcs = (0x100 - (body.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
  return [0x00, 0x00, 0xff, len, (0x100 - len) & 0xff, ...body, dcs, 0x00];
}

class PN532 extends PinDevice implements I2CTarget {
  private cmd: number[] = [];
  private queue: number[][] = [];
  private pos = 0;
  private reading = false;
  constructor(n: N, vcc: number, gnd: number, readonly card: { present: boolean; uid: number[] }) {
    super(n, vcc, gnd, { outputs: ['IRQ'], vmin: 2.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [0x24];
  }
  /** IRQ goes low while a frame (ACK or response) is waiting to be read. */
  private irq() {
    this.drive('IRQ', this.queue.length === 0);
    this.flush();
  }
  protected onPower(on: boolean) {
    if (on) this.irq();
  }
  i2cStart(_a: number, write: boolean) {
    this.reading = !write;
    this.pos = 0;
    if (write) this.cmd = [];
  }
  i2cWrite(b: number) {
    this.cmd.push(b);
    return true;
  }
  i2cStop() {
    if (this.reading) {
      // A status-only read leaves the pending frame; a longer read consumes it.
      if (this.pos > 1 && this.queue.length) this.queue.shift();
      this.reading = false;
      this.irq();
      return;
    }
    const f = this.cmd;
    const start = f.findIndex((b, i) => b === 0x00 && f[i + 1] === 0xff);
    // f[start] = 00, FF, LEN, LCS, D4, command, args…
    if (start < 0 || f.length < start + 7 || f[start + 4] !== 0xd4) return;
    const code = f[start + 5];
    this.queue = [PN_ACK, this.response(code, f.slice(start + 6))];
    this.irq();
  }
  private response(code: number, args: number[]) {
    if (code === 0x02) return pnFrame([0x03, 0x32, 0x01, 0x06, 0x07]);
    if (code === 0x14) return pnFrame([0x15]);
    if (code === 0x4a) {
      if (!this.card.present) return pnFrame([0x4b, 0x00]);
      const uid = this.card.uid;
      const sens = uid.length === 7 ? [0x00, 0x44] : [0x00, 0x04];
      const sel = uid.length === 7 ? 0x00 : 0x08;
      return pnFrame([0x4b, 0x01, 0x01, ...sens, sel, uid.length, ...uid]);
    }
    void args;
    return pnFrame([code + 1]);
  }
  i2cRead() {
    const p = this.pos++;
    if (p === 0) return this.queue.length ? 0x01 : 0x00;
    return this.queue[0]?.[p - 1] ?? 0x00;
  }
}

// ── TEA5767 FM radio ────────────────────────────────────────────────────────
class TEA5767 extends PinDevice implements I2CTarget {
  readonly image = [0, 0, 0xb0, 0x10, 0];
  private written: number[] = [];
  private pos = 0;
  constructor(n: N, vcc: number, gnd: number, readonly signal: number, readonly stereo: boolean, readonly st: { mhz: number }) {
    super(n, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [0x60];
  }
  /** The tuned frequency is part of the state so readouts refresh when it changes. */
  protected stateKey() {
    return this.st.mhz.toFixed(3);
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.written = [];
    else this.pos = 0;
  }
  i2cWrite(b: number) {
    this.written.push(b);
    if (this.written.length <= 5) this.image[this.written.length - 1] = b;
    if (this.written.length === 2) {
      const pll = ((this.image[0] & 0x3f) << 8) | this.image[1];
      const hlsi = this.image[2] & 0x10 ? 1 : -1;
      this.st.mhz = ((pll * 32768) / 4 - hlsi * 225000) / 1e6;
      this.markChanged();
      this.flush();
    }
    return true;
  }
  i2cRead() {
    const out = [0x80 | (this.image[0] & 0x3f), this.image[1], (this.stereo && !(this.image[2] & 0x08) ? 0x80 : 0) | 0x36, (clamp(Math.round(this.signal), 0, 15) << 4) | 0x02, 0];
    return out[this.pos++ % 5];
  }
}

// ── MH-Z19B (UART + PWM) ────────────────────────────────────────────────────
const mhzSum = (b: number[]) => (0x100 - (b.slice(1, 8).reduce((a, x) => a + x, 0) & 0xff)) & 0xff;

class MHZ19B extends UartDevice {
  private buf: number[] = [];
  private last85: number[] = [];
  constructor(n: N, vcc: number, gnd: number, readonly co2: number, readonly temp: number, readonly range: number) {
    super(n, vcc, gnd, 'RX', 'TX', 9600, { outputs: ['PWM'], vmin: 4.5 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.pwm();
  }
  private pwm() {
    if (!this.powered) return;
    const th = 0.002 + (clamp(this.co2, 0, this.range) / this.range) * 1.0;
    this.drive('PWM', true);
    this.flush();
    this.after(th, () => {
      this.drive('PWM', false);
      this.flush();
    });
    this.after(1.004, () => this.pwm());
  }
  protected onByte(b: number) {
    if (!this.buf.length && b !== 0xff) return;
    this.buf.push(b);
    if (this.buf.length < 9) return;
    const f = this.buf;
    this.buf = [];
    if (mhzSum(f) !== f[8]) return;
    const cmd = f[2];
    const co2 = clamp(Math.round(this.co2), 0, 0xffff);
    const t = Math.round(this.temp * 100) & 0xffff;
    let data = [0, 0, 0, 0, 0, 0];
    if (cmd === 0x85) {
      data = [t >> 8, t & 0xff, co2 >> 8, co2 & 0xff, 0, 0];
      this.last85 = data;
    } else if (cmd === 0x86) data = [co2 >> 8, co2 & 0xff, Math.round(this.temp + 40) & 0xff, 0, 0, 0];
    else if (cmd === 0x84) data = [co2 >> 8, co2 & 0xff, 0, 0, 0, 0];
    else if (cmd === 0xa2) data = this.last85.length ? this.last85 : data;
    else if (cmd === 0xa0) data = [0x30, 0x34, 0x34, 0x33, 0, 0];
    else if (cmd === 0x9b) data = [0, 0, this.range >> 8, this.range & 0xff, 0, 0];
    else if (cmd === 0x7d) data = [0, 0, 0, 0, 0, 1];
    const resp = [0xff, cmd, ...data];
    this.send([...resp, mhzSum([...resp, 0])]);
  }
}

// ── PMS5003 (UART) ──────────────────────────────────────────────────────────
class PMS5003 extends UartDevice {
  private passive = false;
  private sleeping = false;
  private buf: number[] = [];
  constructor(n: N, vcc: number, gnd: number, readonly pm: { pm1: number; pm25: number; pm10: number }) {
    super(n, vcc, gnd, 'RX', 'TX', 9600, { vmin: 4.5 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.5, () => this.tick());
  }
  private tick() {
    if (!this.powered) return;
    if (!this.passive && !this.sleeping) this.frame();
    this.after(1, () => this.tick());
  }
  private frame() {
    const { pm1, pm25, pm10 } = this.pm;
    const c = (x: number) => Math.round(x);
    const words = [c(pm1), c(pm25), c(pm10), c(pm1), c(pm25), c(pm10), c(pm25 * 60 + 300), c(pm25 * 20 + 100), c(pm25 * 5 + 20), c(pm25), c(pm10 / 10), c(pm10 / 50), 0];
    const bytes = [0x42, 0x4d, 0x00, 0x1c, ...words.flatMap((w) => [(w >> 8) & 0xff, w & 0xff])];
    const sum = bytes.reduce((a, b) => a + b, 0) & 0xffff;
    this.send([...bytes, sum >> 8, sum & 0xff]);
  }
  protected onByte(b: number) {
    if (!this.buf.length && b !== 0x42) return;
    this.buf.push(b);
    if (this.buf.length < 7) return;
    const [, , cmd, , dl] = this.buf;
    this.buf = [];
    if (cmd === 0xe1) this.passive = dl === 0;
    else if (cmd === 0xe2 && !this.sleeping) this.frame();
    else if (cmd === 0xe4) this.sleeping = dl === 0;
  }
}

// ── HC-12 433 MHz serial radio ──────────────────────────────────────────────
/** Modules on the air in this simulation, so two HC-12s on one channel form a link. */
const AIR = new Set<HC12>();

export class HC12 extends UartDevice {
  channel = 1;
  private at = '';
  private atTimer = 0;
  constructor(n: N, vcc: number, gnd: number, channel: number) {
    super(n, vcc, gnd, 'RXD', 'TXD', 9600, { inputs: ['SET'], vmin: 3.2 });
    this.channel = channel;
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) AIR.add(this);
    else AIR.delete(this);
  }
  detach() {
    AIR.delete(this);
    super.detach();
  }
  private atMode() {
    return this.levels.has('SET') && !this.level('SET');
  }
  /** Bytes arriving over the air from another module. */
  receiveAir(bytes: number[]) {
    if (this.powered && !this.atMode()) this.send(bytes);
  }
  protected onByte(b: number) {
    if (this.atMode()) {
      this.at += String.fromCharCode(b);
      const id = ++this.atTimer;
      this.after(0.02, () => id === this.atTimer && this.command());
      return;
    }
    for (const other of AIR) if (other !== this && other.channel === this.channel) other.receiveAir([b]);
  }
  private command() {
    const c = this.at.trim().toUpperCase();
    this.at = '';
    const reply = (s: string) => this.send(`${s}\r\n`);
    if (c === 'AT') reply('OK');
    else if (c.startsWith('AT+C') && /^\d{3}$/.test(c.slice(4))) {
      this.channel = parseInt(c.slice(4), 10);
      reply(`OK+C${c.slice(4)}`);
    } else if (c === 'AT+RC') reply(`OK+RC${String(this.channel).padStart(3, '0')}`);
    else if (c.startsWith('AT+B')) reply(`OK+B${c.slice(4)}`);
    else if (c === 'AT+RB') reply('OK+B9600');
    else if (c === 'AT+RF') reply('OK+FU3');
    else if (c === 'AT+RP') reply('OK+RP:+20dBm');
    else if (c === 'AT+RX') reply(`OK+B9600\r\nOK+RC${String(this.channel).padStart(3, '0')}\r\nOK+RP:+20dBm\r\nOK+FU3`);
    else if (c === 'AT+V') reply('www.hc01.com  HC-12_V2.4');
    else if (c.startsWith('AT+FU') || c.startsWith('AT+P') || c === 'AT+SLEEP' || c === 'AT+DEFAULT' || c === 'AT+U8N1') reply(`OK${c.slice(2)}`);
    else if (c) reply('ERROR');
  }
}

// ── Part definitions ────────────────────────────────────────────────────────
export const SENSORS_WAVE6: ComponentDef[] = [
  simpleDef({
    type: 'max31855',
    name: 'MAX31855 thermocouple amplifier',
    description: 'K-type thermocouple converter (−200…1350 °C, 0.25 °C) with cold-junction reading and fault bits, read-only SPI. Works with Adafruit_MAX31855 (software or hardware SPI).',
    pins: ['VIN', 'GND', 'DO', 'CS', 'CLK'],
    props: {
      temperature: range('Thermocouple', 250, -200, 1350, 0.25, '°C'),
      internal: range('Board (cold junction)', 25, -40, 125, 0.0625, '°C'),
      fault: { type: 'select', label: 'Fault', default: '0', options: [option('0', 'None'), option('1', 'Open circuit'), option('2', 'Short to GND'), option('4', 'Short to VCC')] },
    },
    color: '#c62828',
    summary: (p) => `${p.temperature}°C`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VIN, n.GND, 20_000));
      ctx.add(new MAX31855(n, n.VIN, n.GND, p.temperature, p.internal, Number(p.fault)));
    },
  }),
  i2cSensor({
    type: 'as5600',
    name: 'AS5600 magnetic rotary encoder',
    description: '12-bit contactless angle sensor over a diametric magnet, on I²C (0x36). Works with the AS5600 library (readAngle(), magnetDetected()).',
    props: {
      angle: range('Magnet angle', 90, 0, 359.9, 0.1, '°'),
      magnet: { type: 'select', label: 'Magnet', default: 'ok', options: [option('ok', 'Detected'), option('weak', 'Too weak'), option('strong', 'Too strong'), option('none', 'Missing')] },
    },
    addresses: [[0x36, '0x36']],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'DIR', 'OUT'],
    color: '#5e35b1',
    make: (n, _a, p) => new AS5600(n, n.VCC, n.GND, p.angle, p.magnet),
    summary: (p) => `${p.angle}°`,
  }),
  i2cSensor({
    type: 'bme680',
    name: 'BME680 environmental sensor (gas + P + RH + T)',
    description: 'Temperature, pressure, humidity and VOC gas resistance on I²C (0x77; 0x76 with SDO low). Works with Adafruit_BME680 (performReading()).',
    props: {
      temperature: range('Temperature', 23.5, -40, 85, 0.01, '°C'),
      pressure: range('Pressure', 1013.25, 300, 1100, 0.01, 'hPa'),
      humidity: range('Humidity', 45, 0, 100, 0.1, '%'),
      gas: range('Gas resistance', 50, 1, 500, 0.1, 'kΩ'),
    },
    addresses: [
      [0x77, '0x77'],
      [0x76, '0x76'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'SDO', 'CS'],
    color: '#5e35b1',
    make: (n, a, p) => new BME680(n, n.VCC, n.GND, a, { t: p.temperature, p: p.pressure * 100, h: p.humidity, gas: p.gas * 1000 }),
    summary: (p) => `${p.temperature}°C ${p.gas}kΩ`,
  }),
  i2cSensor({
    type: 'scd41',
    name: 'Sensirion SCD40 / SCD41 CO₂ sensor',
    description: 'Photoacoustic NDIR CO₂ (plus T/RH) on I²C (0x62), a new reading every 5 s in periodic mode. Works with Sensirion I2C SCD4x.',
    props: {
      co2: range('CO₂', 800, 400, 5000, 1, 'ppm'),
      temperature: range('Temperature', 23.5, -10, 60, 0.1, '°C'),
      humidity: range('Humidity', 45, 0, 100, 0.1, '%'),
      variant: { type: 'select', label: 'Model', default: '1', options: [option('0', 'SCD40'), option('1', 'SCD41')] },
    },
    addresses: [[0x62, '0x62']],
    color: '#2e7d32',
    make: (n, _a, p) => new SCD4x(n, n.VCC, n.GND, p.co2, p.temperature, p.humidity, Number(p.variant)),
    summary: (p) => `${p.co2} ppm`,
  }),
  i2cSensor({
    type: 'bno055',
    name: 'BNO055 absolute orientation IMU',
    description: '9-axis IMU with on-chip sensor fusion (heading/roll/pitch, quaternion) on I²C (0x28; 0x29). Works with Adafruit_BNO055 (getEvent, getQuat, getCalibration).',
    props: {
      heading: range('Heading', 30, 0, 359.9, 0.1, '°'),
      roll: range('Roll', 0, -90, 90, 0.1, '°'),
      pitch: range('Pitch', 0, -180, 180, 0.1, '°'),
      temperature: range('Temperature', 25, -40, 85, 1, '°C'),
    },
    addresses: [
      [0x28, '0x28'],
      [0x29, '0x29'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'ADR', 'INT', 'RST'],
    color: '#1b1b1b',
    make: (n, a, p) => new BNO055(n, n.VCC, n.GND, a, { heading: p.heading, roll: p.roll, pitch: p.pitch, temp: p.temperature }),
    summary: (p) => `${p.heading}° ${p.roll}/${p.pitch}`,
  }),
  i2cSensor({
    type: 'icm20948',
    name: 'ICM-20948 9-DoF IMU',
    description: 'Accelerometer + gyro with an AK09916 compass behind its I²C master (0x69; 0x68 with AD0 low). Works with the SparkFun ICM-20948 library (begin, dataReady, getAGMT) and Adafruit_ICM20X.',
    props: {
      ax: range('Accel X', 0, -16, 16, 0.01, 'g'),
      ay: range('Accel Y', 0, -16, 16, 0.01, 'g'),
      az: range('Accel Z', 1, -16, 16, 0.01, 'g'),
      gx: range('Gyro X', 0, -2000, 2000, 1, '°/s'),
      gy: range('Gyro Y', 0, -2000, 2000, 1, '°/s'),
      gz: range('Gyro Z', 0, -2000, 2000, 1, '°/s'),
      mx: range('Field X', 20, -4900, 4900, 0.5, 'µT'),
      my: range('Field Y', 0, -4900, 4900, 0.5, 'µT'),
      mz: range('Field Z', -40, -4900, 4900, 0.5, 'µT'),
      temp: range('Temperature', 25, -40, 85, 0.5, '°C'),
    },
    addresses: [
      [0x69, '0x69 (AD0 high)'],
      [0x68, '0x68 (AD0 low)'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'AD0', 'INT'],
    color: '#c62828',
    make: (n, a, p) => new ICM20948(n, n.VCC, n.GND, a, p as Record<string, number>),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'pn532',
    name: 'PN532 NFC reader (I²C)',
    description: '13.56 MHz NFC/RFID reader on I²C (0x24; set the DIP switches to I²C). Works with Adafruit_PN532 (getFirmwareVersion, readPassiveTargetID). Present a card and set its UID in the inspector.',
    props: {
      present: { type: 'boolean', label: 'Card on the reader', default: true },
      uid: { type: 'select', label: 'Card UID', default: 'DEADBEEF', options: [option('DEADBEEF', 'MIFARE Classic DE AD BE EF'), option('04A1B2C3D4E580', 'NTAG215 04 A1 B2 C3 D4 E5 80'), option('12345678', 'MIFARE 12 34 56 78')] },
    },
    addresses: [[0x24, '0x24']],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'IRQ', 'RSTO'],
    color: '#1565c0',
    make: (n, _a, p, id) => new PN532(n, n.VCC, n.GND, readerCard(id, ['mifare', 'ntag'], { present: !!p.present, uid: (String(p.uid).match(/../g) ?? []).map((h) => parseInt(h, 16)) })),
    summary: (p) => (p.present ? String(p.uid) : 'no card'),
  }),
  simpleDef({
      type: 'tea5767',
      name: 'TEA5767 FM radio module',
      description: '76–108 MHz FM tuner on I²C (0x60, 5-byte image). Works with the Radio library (TEA5767: setBandFrequency, getFrequency, getRadioInfo). Set the signal level and stereo pilot in the inspector.',
      pins: ['VCC', 'GND', 'SCL', 'SDA', 'ANT', 'L', 'R'],
      props: { level: range('Signal level', 10, 0, 15, 1, ''), stereo: { type: 'boolean', label: 'Stereo pilot', default: true } },
      category: 'Communication',
      color: '#212121',
      summary: () => 'FM',
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 2000));
        const st = ctx.state('fm', () => ({ mhz: 0 }));
        ctx.add(new TEA5767(n, n.VCC, n.GND, p.level, !!p.stereo, st));
        ctx.probe('mhz', () => st.mhz);
      },
    }),
  simpleDef({
    type: 'mh-z19b',
    name: 'MH-Z19B NDIR CO₂ sensor',
    description: 'CO₂ by infrared absorption over UART (9600 baud, 9-byte frames with checksum) and a PWM output (1004 ms period). Works with the MH-Z19 library. Needs 5 V.',
    pins: ['VIN', 'GND', 'TX', 'RX', 'PWM'],
    props: { co2: range('CO₂', 600, 0, 5000, 1, 'ppm'), temperature: range('Temperature', 24, -10, 60, 1, '°C'), range: { type: 'select', label: 'Range', default: '5000', options: [option('2000', '0–2000 ppm'), option('5000', '0–5000 ppm')] } },
    color: '#c9a74a',
    summary: (p) => `${p.co2} ppm`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VIN, n.GND, 300));
      ctx.add(new MHZ19B(n, n.VIN, n.GND, p.co2, p.temperature, Number(p.range)));
    },
  }),
  simpleDef({
    type: 'pms5003',
    name: 'Plantower PMS5003 particulate sensor',
    description: 'Laser PM1.0/PM2.5/PM10 counter streaming 32-byte frames at 9600 baud (active mode, ~1 s) or on request (passive). Works with the PMS library and Adafruit_PM25AQI. 5 V supply, 3.3 V logic.',
    pins: ['VCC', 'GND', 'SET', 'RX', 'TX', 'RESET'],
    props: { pm1: range('PM1.0', 8, 0, 1000, 1, 'µg/m³'), pm25: range('PM2.5', 15, 0, 1000, 1, 'µg/m³'), pm10: range('PM10', 22, 0, 1000, 1, 'µg/m³') },
    color: '#455a64',
    summary: (p) => `PM2.5 ${p.pm25}`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 50));
      ctx.add(new PMS5003(n, n.VCC, n.GND, { pm1: p.pm1, pm25: p.pm25, pm10: p.pm10 }));
    },
  }),
  simpleDef({
    type: 'hc-12',
    name: 'HC-12 433 MHz serial radio (SI4463)',
    description: 'Transparent wireless serial link (9600 baud): bytes sent to one HC-12 come out of every other powered HC-12 on the same channel. Pull SET low for AT commands (AT, AT+Cxxx, AT+RX…).',
    pins: ['VCC', 'GND', 'RXD', 'TXD', 'SET'],
    props: { channel: range('Channel', 1, 1, 127, 1, '') },
    category: 'Communication',
    color: '#1d5aa8',
    summary: (p) => `CH${String(p.channel).padStart(3, '0')}`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 300));
      ctx.add(new HC12(n, n.VCC, n.GND, p.channel));
    },
  }),
];

