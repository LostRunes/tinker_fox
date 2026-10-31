// Fourth I²C sensor wave, each model shaped by what its usual library reads, polls and computes:
// SHT4x, MPL3115A2, MMA8452Q, LSM303DLHC, L3G4200D, ITG3205, INA3221, MAX30100, VL6180X, BMI160,
// LSM6DS3(TR-C), MLX90393, ENS160 (+AHT21), and the GY-85 / GY-87 / HMC5983 combination boards.
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { Board, FONT, MPU6050, headerPins, nodesOf } from './sensors';
import { ADXL345, AHT20, CommandDevice, HMC5883L, clamp, crc8, i2cSensor, range } from './sensors-i2c';
import { Regs } from './sensors-i2c3';
import { BMP180 } from './bus-devices';

const s16 = (v: number) => clamp(Math.round(v), -32768, 32767) & 0xffff;
const putBE = (r: Uint8Array, reg: number, v: number) => ((r[reg] = (v >> 8) & 0xff), (r[reg + 1] = v & 0xff));
const putLE = (r: Uint8Array, reg: number, v: number) => ((r[reg] = v & 0xff), (r[reg + 1] = (v >> 8) & 0xff));
type N = Record<string, number>;

// ── SHT4x ───────────────────────────────────────────────────────────────────
class SHT4x extends CommandDevice {
  constructor(n: N, vcc: number, gnd: number, readonly temp: number, readonly hum: number) {
    super(n, vcc, gnd, 0x44);
  }
  protected command(bytes: number[]) {
    const c = bytes[0];
    const word = (w: number) => [w >> 8, w & 0xff, crc8([w >> 8, w & 0xff])];
    if ([0xfd, 0xf6, 0xe0, 0x39, 0x32, 0x2f, 0x24, 0x1e, 0x15].includes(c)) {
      const t = Math.round(((clamp(this.temp, -45, 130) + 45) * 65535) / 175);
      const rh = clamp(Math.round(((clamp(this.hum, 0, 100) + 6) * 65535) / 125), 0, 65535);
      this.out = [...word(t), ...word(rh)];
    } else if (c === 0x89) this.out = [...word(0x1234), ...word(0x5678)];
  }
}

// ── MPL3115A2 ───────────────────────────────────────────────────────────────
class MPL3115A2 extends Regs {
  constructor(n: N, vcc: number, gnd: number, readonly tempC: number, readonly hPa: number) {
    super(n, vcc, gnd, 0x60);
    this.regs[0x0c] = 0xc4;
    putBE(this.regs, 0x14, 50663); // BAR_IN: 101 326 Pa / 2
  }
  protected writeReg(r: number, v: number) {
    if (r !== 0x26) return void (this.regs[r] = v);
    if (v & 0x02) this.sample(v);
    this.regs[0x26] = v & ~0x06; // RST and OST clear themselves
  }
  private sample(ctrl: number) {
    const pa = this.hPa * 100;
    if (ctrl & 0x80) {
      const p0 = ((this.regs[0x14] << 8) | this.regs[0x15]) * 2;
      const off = (this.regs[0x2d] << 24) >> 24;
      const alt = 44330.77 * (1 - Math.pow(pa / p0, 0.1902632)) + off;
      const a = (Math.round(alt * 16) << 12) | 0;
      this.regs.set([(a >>> 24) & 0xff, (a >>> 16) & 0xff, (a >>> 8) & 0xff], 0x01);
    } else {
      const u = Math.round(pa * 4) << 4;
      this.regs.set([(u >> 16) & 0xff, (u >> 8) & 0xff, u & 0xff], 0x01);
    }
    putBE(this.regs, 0x04, s16(this.tempC * 16) << 4);
    this.regs[0x00] = 0x0e; // TDR, PDR, PTDR
  }
}

// ── MMA8452Q ────────────────────────────────────────────────────────────────
class MMA8452Q extends Regs {
  constructor(n: N, vcc: number, gnd: number, address: number, readonly g: number[]) {
    super(n, vcc, gnd, address);
    this.regs[0x0d] = 0x2a;
    this.regs[0x00] = 0x08;
  }
  protected writeReg(r: number, v: number) {
    this.regs[r] = v;
    if (r === 0x2a) this.regs[0x0b] = v & 1 ? 0x01 : 0x00; // SYSMOD follows ACTIVE
  }
  protected beforeRead() {
    const scale = [2, 4, 8, 8][this.regs[0x0e] & 3];
    this.g.forEach((a, i) => {
      const raw = clamp(Math.round((a * 2048) / scale), -2048, 2047) & 0xfff;
      this.regs[0x01 + i * 2] = raw >> 4;
      this.regs[0x02 + i * 2] = (raw & 0xf) << 4;
    });
    this.regs[0x00] = 0x0f;
  }
}

// ── LSM303DLHC (accelerometer 0x19 + magnetometer 0x1E) ─────────────────────
const LSM_ACC_LSB = { normal: [0.0039, 0.00782, 0.01563, 0.0469], hr: [0.00098, 0.00195, 0.0039, 0.01172], lp: [0.01563, 0.03126, 0.06252, 0.18758] };
const LSM_MAG_GAIN: [number, number][] = [[1100, 980], [1100, 980], [855, 760], [670, 600], [450, 400], [400, 355], [330, 295], [230, 205]];

/** Several register banks behind one part, one per I²C address (pointer kept per transaction). */
abstract class Banks extends PinDevice implements I2CTarget {
  protected readonly banks = new Map<number, Uint8Array>();
  protected target = 0;
  protected ptr = 0;
  private first = true;
  constructor(n: N, vcc: number, gnd: number, addrs: number[]) {
    super(n, vcc, gnd, { vmin: 2.4 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    for (const a of addrs) this.banks.set(a, new Uint8Array(256));
  }
  addresses() {
    return [...this.banks.keys()];
  }
  protected bank() {
    return this.banks.get(this.target)!;
  }
  i2cStart(addr: number, write: boolean) {
    this.target = addr;
    if (write) this.first = true;
    else this.refresh(addr);
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b & 0x7f;
    } else {
      this.bank()[this.ptr] = b;
      this.ptr = (this.ptr + 1) & 0x7f;
    }
    return true;
  }
  i2cRead() {
    const v = this.bank()[this.ptr];
    this.ptr = (this.ptr + 1) & 0x7f;
    return v;
  }
  protected abstract refresh(addr: number): void;
}

class LSM303DLHC extends Banks {
  constructor(n: N, vcc: number, gnd: number, readonly a: number[], readonly m: number[]) {
    super(n, vcc, gnd, [0x19, 0x1e]);
    const acc = this.banks.get(0x19)!;
    acc[0x0f] = 0x33;
    acc[0x20] = 0x07;
    const mag = this.banks.get(0x1e)!;
    mag.set([0x48, 0x34, 0x33], 0x0a);
    mag[0x01] = 0x20;
    mag[0x09] = 0x01;
  }
  protected refresh(addr: number) {
    if (addr === 0x19) {
      const r = this.banks.get(0x19)!;
      const fs = (r[0x23] >> 4) & 3;
      const [table, shift] = r[0x23] & 0x08 ? [LSM_ACC_LSB.hr, 4] : r[0x20] & 0x08 ? [LSM_ACC_LSB.lp, 8] : [LSM_ACC_LSB.normal, 6];
      this.a.forEach((g, i) => putLE(r, 0x28 + i * 2, (s16(g / table[fs]) << shift) & 0xffff));
      return;
    }
    const r = this.banks.get(0x1e)!;
    const [xy, z] = LSM_MAG_GAIN[(r[0x01] >> 5) & 7];
    const enc = (uT: number, lsb: number) => clamp(Math.round((uT / 100) * lsb), -2048, 2047) & 0xffff;
    putBE(r, 0x03, enc(this.m[0], xy));
    putBE(r, 0x05, enc(this.m[2], z));
    putBE(r, 0x07, enc(this.m[1], xy));
    r[0x09] = 0x01;
  }
}

// ── L3G4200D (auto-increment only with sub-address bit 7) ───────────────────
class L3G4200D extends Regs {
  private inc = false;
  constructor(n: N, vcc: number, gnd: number, address: number, readonly dps: number[]) {
    super(n, vcc, gnd, address, 0x7f);
    this.regs[0x0f] = 0xd3;
  }
  i2cWrite(b: number) {
    if (this.first) this.inc = (b & 0x80) !== 0;
    else this.inc = true;
    return super.i2cWrite(b);
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    if (this.inc) this.ptr = (this.ptr + 1) & 0x7f;
    return v;
  }
  protected beforeRead() {
    const mdps = [8.75, 17.5, 70, 70][(this.regs[0x23] >> 4) & 3];
    this.dps.forEach((d, i) => putLE(this.regs, 0x28 + i * 2, s16((d * 1000) / mdps)));
  }
}

// ── ITG3205 / ITG3200 ───────────────────────────────────────────────────────
class ITG3205 extends Regs {
  constructor(n: N, vcc: number, gnd: number, address: number, readonly dps: number[], readonly temp: number) {
    super(n, vcc, gnd, address);
    this.regs[0x00] = address & 0x7e;
  }
  protected beforeRead() {
    putBE(this.regs, 0x1b, s16((this.temp - 35) * 280 - 13200));
    this.dps.forEach((d, i) => putBE(this.regs, 0x1d + i * 2, s16(d * 14.375)));
  }
}

// ── INA3221 (16-bit big-endian registers) ───────────────────────────────────
class INA3221 extends PinDevice implements I2CTarget {
  private readonly words = new Uint16Array(256);
  private ptr = 0;
  private bytes: number[] = [];
  private pos = 0;
  constructor(n: N, vcc: number, gnd: number, readonly address: number, readonly ch: [number, number][]) {
    super(n, vcc, gnd, { vmin: 2.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.words[0x00] = 0x7127;
    this.words[0xfe] = 0x5449;
    this.words[0xff] = 0x3220;
    ch.forEach(([volts, amps], i) => {
      this.words[0x01 + i * 2] = s16((amps * 0.1) / 40e-6) << 3;
      this.words[0x02 + i * 2] = (clamp(Math.round(volts / 0.008), 0, 4095) << 3) & 0xffff;
    });
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.bytes = [];
    else this.pos = 0;
  }
  i2cWrite(b: number) {
    this.bytes.push(b);
    if (this.bytes.length === 1) this.ptr = b;
    else if (this.bytes.length === 3) {
      let w = (this.bytes[1] << 8) | this.bytes[2];
      if (this.ptr === 0x00 && w & 0x8000) w = 0x7127; // reset
      if (this.ptr === 0x00 || (this.ptr >= 0x07 && this.ptr <= 0x10)) this.words[this.ptr] = w;
    }
    return true;
  }
  i2cRead() {
    const w = this.words[this.ptr];
    return this.pos++ % 2 === 0 ? w >> 8 : w & 0xff;
  }
}

// ── MAX30100 pulse oximeter ─────────────────────────────────────────────────
/** MAX30100lib's SpO2 lookup (index = ratio − 66). */
const SPO2_LUT = [100, 100, 100, 100, 99, 99, 99, 99, 99, 99, 98, 98, 98, 98, 98, 97, 97, 97, 97, 97, 97, 96, 96, 96, 96, 96, 96, 95, 95, 95, 95, 95, 95, 94, 94, 94, 94, 94, 93, 93, 93, 93, 93];

class MAX30100 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(256);
  private ptr = 0;
  private first = true;
  private consumed = 0;
  private byteInSample = 0;
  private readonly irAmp = 400;
  private readonly redAmp: number;
  constructor(n: N, vcc: number, gnd: number, readonly bpm: number, readonly spo2: number, readonly temp: number) {
    super(n, vcc, gnd, { vmin: 1.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.regs[0xff] = 0x11;
    this.regs[0xfe] = 0x05;
    // Pick the red AC amplitude so the library's ratio 100·ln(mean red²)/ln(mean IR²) lands
    // mid-way in the LUT band for the requested SpO2 (both pass the same DC-removal filter).
    const idx = SPO2_LUT.map((v, i) => [v, i]).filter(([v]) => v === clamp(Math.round(spo2), 93, 100)).map(([, i]) => i);
    const ratio = 66 + (idx[0] + idx[idx.length - 1]) / 2 + 0.5;
    const w = (2 * Math.PI * (bpm / 60)) / 100;
    const gain = Math.abs(2 * Math.sin(w / 2)) / Math.sqrt(1 - 1.9 * Math.cos(w) + 0.9025);
    const msIr = (gain * this.irAmp) ** 2 / 2;
    this.redAmp = Math.sqrt(2 * Math.exp((ratio / 100) * Math.log(msIr))) / gain;
  }
  addresses() {
    return [0x57];
  }
  /** Samples produced so far at 100 Hz. */
  private produced() {
    return Math.floor(this.host.now() * 100);
  }
  private sync() {
    const n = this.produced();
    if (n - this.consumed > 15) this.consumed = n - 15;
    this.regs[0x02] = n & 0x0f;
    this.regs[0x04] = this.consumed & 0x0f;
    this.regs[0x03] = Math.max(0, n - this.consumed - 15) & 0x0f;
  }
  private fifoByte() {
    const k = this.consumed;
    const t = k / 100;
    const phase = 2 * Math.PI * (this.bpm / 60) * t;
    const ir = clamp(Math.round(50000 + this.irAmp * Math.sin(phase)), 0, 65535);
    const red = (this.regs[0x06] & 7) === 0x03 ? clamp(Math.round(50000 + this.redAmp * Math.sin(phase)), 0, 65535) : 0;
    const b = [ir >> 8, ir & 0xff, red >> 8, red & 0xff][this.byteInSample];
    if (++this.byteInSample === 4) {
      this.byteInSample = 0;
      if (this.consumed < this.produced()) this.consumed++;
    }
    return b;
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
    else {
      this.sync();
      this.byteInSample = 0;
    }
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
      return true;
    }
    if (this.ptr === 0x06 && b & 0x08) {
      // Temperature conversion completes at once; TEMP_EN clears itself.
      const t = Math.round(this.temp * 16);
      this.regs[0x16] = (t >> 4) & 0xff;
      this.regs[0x17] = t & 0x0f;
      b &= ~0x08;
    }
    if (this.ptr === 0x06 && b & 0x40) b = 0; // reset
    this.regs[this.ptr] = b;
    if (this.ptr !== 0x05) this.ptr = (this.ptr + 1) & 0xff;
    return true;
  }
  i2cRead() {
    if (this.ptr === 0x05) return this.fifoByte();
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
}

// ── VL6180X (16-bit register index) ─────────────────────────────────────────
const VL_GAIN: Record<number, number> = { 6: 1, 5: 1.25, 4: 1.67, 3: 2.5, 2: 5, 1: 10, 0: 20, 7: 40 };
class VL6180X extends PinDevice implements I2CTarget {
  private readonly regs = new Map<number, number>();
  private ptr = 0;
  private count = 0;
  constructor(n: N, vcc: number, gnd: number, readonly mm: number, readonly lux: number) {
    super(n, vcc, gnd, { vmin: 2.6 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.regs.set(0x000, 0xb4);
    this.regs.set(0x016, 0x01);
    this.regs.set(0x04d, 0x01);
    this.regs.set(0x04f, 0x00);
  }
  addresses() {
    return [0x29];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.count = 0;
  }
  i2cWrite(b: number) {
    if (this.count < 2) {
      this.ptr = this.count === 0 ? b << 8 : this.ptr | b;
      this.count++;
      return true;
    }
    this.write(this.ptr, b);
    this.ptr = (this.ptr + 1) & 0xffff;
    return true;
  }
  i2cRead() {
    const v = this.regs.get(this.ptr) ?? 0;
    this.ptr = (this.ptr + 1) & 0xffff;
    return v;
  }
  private write(r: number, v: number) {
    this.regs.set(r, v);
    const status = this.regs.get(0x04f) ?? 0;
    if (r === 0x018 && v & 1) {
      this.regs.set(0x062, clamp(Math.round(this.mm), 0, 255));
      this.regs.set(0x04f, status | 0x04);
    } else if (r === 0x038 && v & 1) {
      const raw = clamp(Math.round((this.lux * (VL_GAIN[(this.regs.get(0x03f) ?? 0x46) & 7] ?? 1)) / 0.32), 0, 65535);
      this.regs.set(0x050, raw >> 8);
      this.regs.set(0x051, raw & 0xff);
      this.regs.set(0x04f, (status & ~0x38) | 0x20);
    } else if (r === 0x015) this.regs.set(0x04f, 0);
  }
}

// ── BMI160 ──────────────────────────────────────────────────────────────────
class BMI160 extends Regs {
  constructor(n: N, vcc: number, gnd: number, address: number, readonly a: number[], readonly g: number[]) {
    super(n, vcc, gnd, address);
    this.regs[0x00] = 0xd1;
    this.regs[0x41] = 0x03;
  }
  protected writeReg(r: number, v: number) {
    if (r === 0x7e) {
      if (v === 0xb6) this.regs[0x41] = 0x03;
      return;
    }
    this.regs[r] = v;
  }
  protected beforeRead() {
    const aLsb = ({ 3: 16384, 5: 8192, 8: 4096, 12: 2048 } as Record<number, number>)[this.regs[0x41] & 0x0f] ?? 16384;
    const gLsb = [16.4, 32.8, 65.6, 131.2, 262.4][this.regs[0x43] & 7] ?? 16.4;
    this.g.forEach((d, i) => putLE(this.regs, 0x0c + i * 2, s16(d * gLsb)));
    this.a.forEach((x, i) => putLE(this.regs, 0x12 + i * 2, s16(x * aLsb)));
    this.regs[0x02] = 0;
  }
}

// ── LSM6DS3 / LSM6DS3TR-C ───────────────────────────────────────────────────
export class LSM6DS3 extends Regs {
  constructor(n: N, vcc: number, gnd: number, address: number, readonly trc: boolean, readonly a: number[], readonly g: number[], readonly temp: number) {
    super(n, vcc, gnd, address);
    this.regs[0x0f] = trc ? 0x6a : 0x69;
    this.regs[0x12] = 0x04;
  }
  protected writeReg(r: number, v: number) {
    this.regs[r] = r === 0x12 && v & 1 ? 0x04 : v; // SW_RESET clears itself
  }
  protected beforeRead() {
    const mg = [0.061, 0.488, 0.122, 0.244][(this.regs[0x10] >> 2) & 3];
    const g2 = this.regs[0x11];
    const mdps = g2 & 0x02 ? 4.375 : [8.75, 17.5, 35, 70][(g2 >> 2) & 3];
    putLE(this.regs, 0x20, s16((this.temp - 25) * (this.trc ? 256 : 16)));
    this.g.forEach((d, i) => putLE(this.regs, 0x22 + i * 2, s16((d * 1000) / mdps)));
    this.a.forEach((x, i) => putLE(this.regs, 0x28 + i * 2, s16((x * 1000) / mg)));
  }
}

// ── MLX90393 (command protocol, status byte + data) ─────────────────────────
const MLX_XY = [0.751, 0.601, 0.451, 0.376, 0.3, 0.25, 0.2, 0.15];
const MLX_Z = [1.21, 0.968, 0.726, 0.605, 0.484, 0.403, 0.323, 0.242];
class MLX90393 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint16Array(64);
  private cmd: number[] = [];
  private out: number[] = [];
  private pos = 0;
  constructor(n: N, vcc: number, gnd: number, readonly address: number, readonly field: number[]) {
    super(n, vcc, gnd, { vmin: 2.2 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.defaults();
  }
  private defaults() {
    this.regs.fill(0);
    this.regs[0] = 0x007c; // GAIN_SEL 7 (1×), HALLCONF 0xC
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.cmd = [];
    else this.pos = 0;
  }
  i2cWrite(b: number) {
    this.cmd.push(b);
    return true;
  }
  i2cStop() {
    const c = this.cmd;
    this.cmd = [];
    if (!c.length) return;
    const op = c[0] & 0xf0;
    if (c[0] === 0xf0) {
      this.defaults();
      this.out = [0x04];
    } else if (c[0] === 0x80) this.out = [0x00];
    else if (op === 0x50 && c.length >= 2) {
      const w = this.regs[(c[1] >> 2) & 0x3f];
      this.out = [0x00, w >> 8, w & 0xff];
    } else if (op === 0x60 && c.length >= 4) {
      this.regs[(c[3] >> 2) & 0x3f] = (c[1] << 8) | c[2];
      this.out = [0x00];
    } else if (op === 0x30) this.out = [0x20];
    else if (op === 0x40) {
      const gain = (this.regs[0] >> 4) & 7;
      const conf3 = this.regs[2];
      const res = [(conf3 >> 5) & 3, (conf3 >> 7) & 3, (conf3 >> 9) & 3];
      const enc = (uT: number, axis: number) => {
        const lsb = (axis === 2 ? MLX_Z : MLX_XY)[gain] * 2 ** res[axis];
        const offset = res[axis] === 2 ? 0x8000 : res[axis] === 3 ? 0x4000 : 0;
        return (Math.round(uT / lsb) + offset) & 0xffff;
      };
      this.out = [0x00];
      this.field.forEach((f, i) => {
        const v = enc(f, i);
        this.out.push(v >> 8, v & 0xff);
      });
    }
  }
  i2cRead() {
    return this.out[this.pos++] ?? 0;
  }
}

// ── ENS160 ──────────────────────────────────────────────────────────────────
class ENS160 extends Regs {
  constructor(n: N, vcc: number, gnd: number, address: number, readonly aqi: number, readonly tvoc: number, readonly eco2: number) {
    super(n, vcc, gnd, address);
    putLE(this.regs, 0x00, 0x0160);
    this.regs[0x20] = 0x82;
    this.regs[0x21] = clamp(Math.round(aqi), 1, 5);
    putLE(this.regs, 0x22, clamp(Math.round(tvoc), 0, 65000));
    putLE(this.regs, 0x24, clamp(Math.round(eco2), 400, 65000));
  }
}

// ── Part definitions ────────────────────────────────────────────────────────
const ACCEL = (lim: number) => ({ ax: range('Accel X', 0, -lim, lim, 0.01, 'g'), ay: range('Accel Y', 0, -lim, lim, 0.01, 'g'), az: range('Accel Z', 1, -lim, lim, 0.01, 'g') });
const GYRO = (lim: number) => ({ gx: range('Gyro X', 0, -lim, lim, 1, '°/s'), gy: range('Gyro Y', 0, -lim, lim, 1, '°/s'), gz: range('Gyro Z', 0, -lim, lim, 1, '°/s') });
const MAG = { mx: range('Field X', 20, -400, 400, 0.5, 'µT'), my: range('Field Y', 0, -400, 400, 0.5, 'µT'), mz: range('Field Z', -40, -400, 400, 0.5, 'µT') };

export const I2C_SENSORS_4: ComponentDef[] = [
  i2cSensor({
    type: 'sht4x',
    name: 'SHT40 / SHT45 temperature & humidity',
    description: 'Newest Sensirion RH/T sensor on I²C (0x44), CRC-checked frames. Works with Adafruit_SHT4x (begin(), getEvent()).',
    props: { temperature: range('Temperature', 24, -40, 125, 0.1, '°C'), humidity: range('Humidity', 50, 0, 100, 0.1, '%') },
    addresses: [[0x44, '0x44']],
    color: '#1d5aa8',
    make: (n, _a, p) => new SHT4x(n, n.VCC, n.GND, p.temperature, p.humidity),
    summary: (p) => `${p.temperature}°C ${p.humidity}%`,
  }),
  i2cSensor({
    type: 'mpl3115a2',
    name: 'MPL3115A2 altimeter / barometer',
    description: 'Pressure, altitude and temperature on I²C (0x60) with one-shot conversions. Works with Adafruit_MPL3115A2 (getPressure() hPa, getAltitude() m, setSeaPressure()).',
    props: { temperature: range('Temperature', 22, -40, 85, 0.1, '°C'), pressure: range('Pressure', 1000, 500, 1100, 0.01, 'hPa') },
    addresses: [[0x60, '0x60']],
    color: '#5e35b1',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT1', 'INT2'],
    make: (n, _a, p) => new MPL3115A2(n, n.VCC, n.GND, p.temperature, p.pressure),
    summary: (p) => `${p.pressure} hPa`,
  }),
  i2cSensor({
    type: 'mma8452q',
    name: 'MMA8452Q accelerometer (GY-45)',
    description: '12-bit ±2/4/8 g accelerometer on I²C (0x1D; 0x1C with SA0 low). Works with SparkFun_MMA8452Q (begin(), available(), getCalculatedX()).',
    props: ACCEL(8),
    addresses: [
      [0x1d, '0x1D (SA0 high)'],
      [0x1c, '0x1C (SA0 low)'],
    ],
    color: '#1b1b1b',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'SA0', 'INT1', 'INT2'],
    make: (n, a, p) => new MMA8452Q(n, n.VCC, n.GND, a, [p.ax, p.ay, p.az]),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'lsm303dlhc',
    name: 'LSM303DLHC accelerometer + compass (GY-511)',
    description: 'E-compass: accelerometer at 0x19 and magnetometer at 0x1E. Works with Adafruit_LSM303_Accel_Unified and Adafruit_LSM303DLH_Mag_Unified.',
    props: { ...ACCEL(16), ...MAG },
    addresses: [[0x19, '0x19 / 0x1E']],
    color: '#5e35b1',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'DRDY', 'INT1', 'INT2'],
    make: (n, _a, p) => new LSM303DLHC(n, n.VCC, n.GND, [p.ax, p.ay, p.az], [p.mx, p.my, p.mz]),
    summary: (p) => `${Math.round((Math.atan2(p.my, p.mx) * 180) / Math.PI + 360) % 360}°`,
  }),
  i2cSensor({
    type: 'l3g4200d',
    name: 'L3G4200D gyroscope (GY-50)',
    description: '3-axis gyro on I²C (0x69; 0x68 with SA0 low). Works with the Pololu L3G library (init(), enableDefault(), read() → g.x × 8.75 mdps at ±250 °/s).',
    props: GYRO(2000),
    addresses: [
      [0x69, '0x69 (SA0 high)'],
      [0x68, '0x68 (SA0 low)'],
    ],
    color: '#1d5aa8',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'SA0', 'CS', 'INT1', 'INT2'],
    make: (n, a, p) => new L3G4200D(n, n.VCC, n.GND, a, [p.gx, p.gy, p.gz]),
    summary: (p) => `${p.gx}/${p.gy}/${p.gz} °/s`,
  }),
  i2cSensor({
    type: 'itg3205',
    name: 'ITG3205 / ITG3200 gyroscope',
    description: '3-axis ±2000 °/s gyro on I²C (0x68; 0x69 with AD0 high), 14.375 LSB per °/s. Works with DFRobot_ITG3200 (readGyro()).',
    props: { ...GYRO(2000), temperature: range('Temperature', 25, -40, 85, 0.5, '°C') },
    addresses: [
      [0x68, '0x68 (AD0 low)'],
      [0x69, '0x69 (AD0 high)'],
    ],
    color: '#1d5aa8',
    make: (n, a, p) => new ITG3205(n, n.VCC, n.GND, a, [p.gx, p.gy, p.gz], p.temperature),
    summary: (p) => `${p.gx}/${p.gy}/${p.gz} °/s`,
  }),
  i2cSensor({
    type: 'ina3221',
    name: 'INA3221 3-channel power monitor',
    description: 'Three bus-voltage / shunt-current channels (0.1 Ω shunts) on I²C (0x40–0x43). Works with INA3221_RT (getBusVoltage(ch), getCurrent_mA(ch)).',
    props: {
      v1: range('CH1 voltage', 5, 0, 26, 0.01, 'V'),
      i1: range('CH1 current', 0.2, -1.6, 1.6, 0.001, 'A'),
      v2: range('CH2 voltage', 3.3, 0, 26, 0.01, 'V'),
      i2: range('CH2 current', 0.05, -1.6, 1.6, 0.001, 'A'),
      v3: range('CH3 voltage', 12, 0, 26, 0.01, 'V'),
      i3: range('CH3 current', 0.5, -1.6, 1.6, 0.001, 'A'),
    },
    addresses: [
      [0x40, '0x40'],
      [0x41, '0x41'],
      [0x42, '0x42'],
      [0x43, '0x43'],
    ],
    color: '#5e35b1',
    make: (n, a, p) =>
      new INA3221(n, n.VCC, n.GND, a, [
        [p.v1, p.i1],
        [p.v2, p.i2],
        [p.v3, p.i3],
      ]),
    summary: (p) => `${p.v1}/${p.v2}/${p.v3} V`,
  }),
  i2cSensor({
    type: 'max30100',
    name: 'MAX30100 pulse oximeter',
    description: 'Red + IR PPG sensor on I²C (0x57) streaming 100 samples/s into a FIFO. Works with MAX30100lib: PulseOximeter computes heart rate and SpO₂ from the waveform (allow a few seconds).',
    props: { bpm: range('Heart rate', 72, 40, 180, 1, 'bpm'), spo2: range('SpO₂', 97, 93, 100, 1, '%'), temperature: range('Die temperature', 30, -40, 85, 0.5, '°C') },
    addresses: [[0x57, '0x57']],
    color: '#6a1b9a',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT'],
    make: (n, _a, p) => new MAX30100(n, n.VCC, n.GND, p.bpm, p.spo2, p.temperature),
    summary: (p) => `${p.bpm} bpm ${p.spo2}%`,
  }),
  i2cSensor({
    type: 'vl6180x',
    name: 'VL6180X ToF ranger + light sensor',
    description: 'Short-range (0–200 mm) time-of-flight distance and ambient light on I²C (0x29). Works with Adafruit_VL6180X (readRange(), readLux(gain)).',
    props: { distance: range('Distance', 80, 0, 255, 1, 'mm'), lux: range('Illuminance', 200, 0, 10000, 1, 'lx') },
    addresses: [[0x29, '0x29']],
    color: '#5e35b1',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'GPIO0', 'GPIO1'],
    make: (n, _a, p) => new VL6180X(n, n.VCC, n.GND, p.distance, p.lux),
    summary: (p) => `${p.distance} mm`,
  }),
  i2cSensor({
    type: 'bmi160',
    name: 'BMI160 6-axis IMU',
    description: 'Low-power accelerometer + gyro on I²C (0x69; 0x68 with SA0 low). Works with DFRobot_BMI160 (I2cInit(), getAccelGyroData(): gyro then accel, raw 16.4 LSB/°/s and 16384 LSB/g).',
    props: { ...ACCEL(16), ...GYRO(2000) },
    addresses: [
      [0x69, '0x69 (SA0 high)'],
      [0x68, '0x68 (SA0 low)'],
    ],
    color: '#1b1b1b',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'SA0', 'CS', 'INT1', 'INT2'],
    make: (n, a, p) => new BMI160(n, n.VCC, n.GND, a, [p.ax, p.ay, p.az], [p.gx, p.gy, p.gz]),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'lsm6ds3',
    name: 'LSM6DS3 / LSM6DS3TR-C 6-axis IMU',
    description: 'Accelerometer + gyro + temperature on I²C (0x6A; 0x6B with SA0 high). Works with Adafruit_LSM6DS (Adafruit_LSM6DS3TRC or Adafruit_LSM6DS3, getEvent()).',
    props: {
      ...ACCEL(16),
      ...GYRO(2000),
      temperature: range('Temperature', 25, -40, 85, 0.5, '°C'),
      chip: { type: 'select', label: 'Chip', default: 'trc', options: [{ value: 'trc', label: 'LSM6DS3TR-C (ID 0x6A)' }, { value: 'ds3', label: 'LSM6DS3 (ID 0x69)' }] },
    },
    addresses: [
      [0x6a, '0x6A (SA0 low)'],
      [0x6b, '0x6B (SA0 high)'],
    ],
    color: '#1b1b1b',
    make: (n, a, p) => new LSM6DS3(n, n.VCC, n.GND, a, p.chip !== 'ds3', [p.ax, p.ay, p.az], [p.gx, p.gy, p.gz], p.temperature),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'mlx90393',
    name: 'MLX90393 3D magnetometer',
    description: 'Wide-range 3-axis Hall sensor on I²C (0x0C–0x0F) with a command protocol. Works with Adafruit_MLX90393 (begin_I2C(), readData()).',
    props: { mx: range('Field X', 20, -5000, 5000, 1, 'µT'), my: range('Field Y', 0, -5000, 5000, 1, 'µT'), mz: range('Field Z', -40, -5000, 5000, 1, 'µT') },
    addresses: [
      [0x0c, '0x0C'],
      [0x0d, '0x0D'],
      [0x0e, '0x0E'],
      [0x0f, '0x0F'],
    ],
    color: '#5e35b1',
    make: (n, a, p) => new MLX90393(n, n.VCC, n.GND, a, [p.mx, p.my, p.mz]),
    summary: (p) => `${p.mx}/${p.my}/${p.mz} µT`,
  }),
  i2cSensor({
    type: 'ens160',
    name: 'ENS160 air-quality sensor',
    description: 'Digital MOX sensor on I²C (0x53; 0x52 with ADDR low): AQI 1–5, TVOC (ppb) and eCO₂ (ppm). Works with DFRobot_ENS160 (getAQI(), getTVOC(), getECO2()).',
    props: { aqi: range('AQI (UBA)', 2, 1, 5, 1, ''), tvoc: range('TVOC', 120, 0, 65000, 1, 'ppb'), eco2: range('eCO₂', 650, 400, 65000, 1, 'ppm') },
    addresses: [
      [0x53, '0x53'],
      [0x52, '0x52'],
    ],
    color: '#2e7d32',
    make: (n, a, p) => new ENS160(n, n.VCC, n.GND, a, p.aqi, p.tvoc, p.eco2),
    summary: (p) => `AQI ${p.aqi} · ${p.eco2} ppm`,
  }),
];

// ── Combination boards ──────────────────────────────────────────────────────
function combo(o: {
  type: string;
  name: string;
  description: string;
  props: ComponentDef['props'];
  color: string;
  summary: (p: Record<string, any>) => string;
  add: (ctx: ElecContext, n: N, p: Record<string, any>) => void;
}): ComponentDef {
  const pins = ['VCC', 'GND', 'SCL', 'SDA'];
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width: 80,
    height: 50,
    pins: headerPins(pins, 10, 50),
    props: o.props,
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 10_000));
      o.add(ctx, n, part.props);
    },
    Render: ({ part }) => (
      <g>
        <Board w={80} h={40} color={o.color} label={o.name.split(' (')[0]} pins={pins} y={50} />
        <text x={40} y={26} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {o.summary(part.props)}
        </text>
      </g>
    ),
  };
}

export const COMBO_BOARDS: ComponentDef[] = [
  combo({
    type: 'ens160-aht21',
    name: 'ENS160 + AHT21 air-quality board',
    description: 'ENS160 (0x53) and AHT21 (0x38) on one I²C board: AQI/TVOC/eCO₂ plus temperature and humidity. Use DFRobot_ENS160 and Adafruit_AHTX0.',
    props: {
      aqi: range('AQI (UBA)', 2, 1, 5, 1, ''),
      tvoc: range('TVOC', 120, 0, 65000, 1, 'ppb'),
      eco2: range('eCO₂', 650, 400, 65000, 1, 'ppm'),
      temperature: range('Temperature', 24, -40, 85, 0.1, '°C'),
      humidity: range('Humidity', 50, 0, 100, 0.1, '%'),
    },
    color: '#6a1b9a',
    summary: (p) => `AQI ${p.aqi} · ${p.temperature}°C`,
    add: (ctx, n, p) => {
      ctx.add(new ENS160(n, n.VCC, n.GND, 0x53, p.aqi, p.tvoc, p.eco2));
      ctx.add(new AHT20(n, n.VCC, n.GND, p.temperature, p.humidity));
    },
  }),
  combo({
    type: 'gy-85',
    name: 'GY-85 9-DoF IMU (ADXL345 + ITG3205 + HMC5883L)',
    description: 'Accelerometer ADXL345 (0x53), gyro ITG3205 (0x68) and compass HMC5883L (0x1E) on one I²C bus.',
    props: { ...ACCEL(16), ...GYRO(2000), ...MAG },
    color: '#1d5aa8',
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
    add: (ctx, n, p) => {
      ctx.add(new ADXL345(n, n.VCC, n.GND, 0x53, [p.ax, p.ay, p.az]));
      ctx.add(new ITG3205(n, n.VCC, n.GND, 0x68, [p.gx, p.gy, p.gz], 25));
      ctx.add(new HMC5883L(n, n.VCC, n.GND, [p.mx, p.my, p.mz]));
    },
  }),
  combo({
    type: 'gy-87',
    name: 'GY-87 10-DoF IMU (MPU6050 + HMC5883L + BMP180)',
    description: 'MPU6050 (0x68), HMC5883L (0x1E, reached through the MPU6050 bypass on real boards) and BMP180 (0x77) on one I²C bus.',
    props: { ...ACCEL(16), ...GYRO(2000), ...MAG, temperature: range('Temperature', 24, -40, 85, 0.1, '°C'), pressure: range('Pressure', 1013.25, 300, 1100, 0.1, 'hPa') },
    color: '#1d5aa8',
    summary: (p) => `${p.pressure} hPa`,
    add: (ctx, n, p) => {
      ctx.add(new MPU6050(n, n.VCC, n.GND, 0x68, { ...p, temp: p.temperature }));
      ctx.add(new HMC5883L(n, n.VCC, n.GND, [p.mx, p.my, p.mz]));
      ctx.add(new BMP180(n, n.VCC, n.GND, p.temperature, p.pressure));
    },
  }),
  combo({
    type: 'hmc5983',
    name: 'HMC5983 compass (GY-282)',
    description: 'Temperature-compensated HMC5883L successor on I²C (0x1E), same registers and ID. Works with Adafruit_HMC5883_Unified.',
    props: MAG,
    color: '#1d5aa8',
    summary: (p) => `${Math.round((Math.atan2(p.my, p.mx) * 180) / Math.PI + 360) % 360}°`,
    add: (ctx, n, p) => ctx.add(new HMC5883L(n, n.VCC, n.GND, [p.mx, p.my, p.mz])),
  }),
];
