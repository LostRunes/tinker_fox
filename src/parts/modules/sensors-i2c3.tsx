// Third I²C/SPI sensor wave, modelled from what their usual libraries read and compute:
// LIS3DH (Adafruit), MPU9250 + AK8963 (hideakitai MPU9250), MS5611 (Rob Tillaart), BMP388
// (Adafruit BMP3XX / Bosch API) and the MAX31865 RTD converter (Adafruit, SPI mode 1).
import type { ComponentDef } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { Board, FONT, nodesOf } from './sensors';
import { clamp, i2cSensor, range } from './sensors-i2c';

const option = (value: string, label = value) => ({ value, label });

/** Byte-register I²C device with an auto-incrementing pointer (pointer bits masked by `mask`). */
export abstract class Regs extends PinDevice implements I2CTarget {
  protected readonly regs = new Uint8Array(256);
  protected ptr = 0;
  protected first = true;
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly address: number,
    readonly mask = 0xff,
  ) {
    super(nodes, vcc, gnd, { vmin: 2.4 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.first = true;
    else this.beforeRead();
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b & this.mask;
    } else {
      this.writeReg(this.ptr, b);
      this.ptr = (this.ptr + 1) & 0xff;
    }
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
  protected writeReg(r: number, v: number) {
    this.regs[r] = v;
  }
  protected beforeRead() {}
}

// ── LIS3DH ──────────────────────────────────────────────────────────────────
export class LIS3DH extends Regs {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly g: [number, number, number]) {
    super(nodes, vcc, gnd, address, 0x7f);
    this.regs[0x0f] = 0x33;
    this.regs[0x27] = 0x08; // ZYXDA
  }
  protected beforeRead() {
    // In every mode the library's scaling works out to 16000 counts per g at ±2 g.
    const perG = 16000 / [1, 2, 4, 12][(this.regs[0x23] >> 4) & 3];
    this.g.forEach((a, i) => {
      const v = clamp(Math.round(a * perG), -32768, 32767) & 0xffff;
      this.regs[0x28 + i * 2] = v & 0xff;
      this.regs[0x29 + i * 2] = v >> 8;
    });
  }
}

// ── MPU9250 with its AK8963 magnetometer (bypass mode) ──────────────────────
class MPU9250 extends PinDevice implements I2CTarget {
  private readonly mpu = new Uint8Array(256);
  private readonly mag = new Uint8Array(256);
  private target = 0x68;
  private ptr = 0;
  private first = true;
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly address: number,
    readonly m: { ax: number; ay: number; az: number; gx: number; gy: number; gz: number; mx: number; my: number; mz: number; temp: number },
  ) {
    super(nodes, vcc, gnd, { vmin: 2.4 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    this.mpu[0x75] = 0x71;
    this.mag[0x00] = 0x48;
    this.mag[0x10] = this.mag[0x11] = this.mag[0x12] = 128; // sensitivity adjustment 1.0
  }
  addresses() {
    return [this.address, 0x0c];
  }
  private regs() {
    return this.target === 0x0c ? this.mag : this.mpu;
  }
  i2cStart(addr: number, write: boolean) {
    this.target = addr;
    if (write) this.first = true;
    else this.refresh();
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
    } else {
      this.regs()[this.ptr] = b;
      this.ptr = (this.ptr + 1) & 0xff;
    }
    return true;
  }
  i2cRead() {
    const v = this.regs()[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
  private refresh() {
    const m = this.m;
    const be = (reg: number, value: number) => {
      const v = clamp(Math.round(value), -32768, 32767) & 0xffff;
      this.mpu[reg] = v >> 8;
      this.mpu[reg + 1] = v & 0xff;
    };
    const aPerG = 16384 / (1 << ((this.mpu[0x1c] >> 3) & 3));
    const gPerDps = 131 / (1 << ((this.mpu[0x1b] >> 3) & 3));
    be(0x3b, m.ax * aPerG);
    be(0x3d, m.ay * aPerG);
    be(0x3f, m.az * aPerG);
    be(0x41, (m.temp - 21) * 333.87);
    be(0x43, m.gx * gPerDps);
    be(0x45, m.gy * gPerDps);
    be(0x47, m.gz * gPerDps);
    this.mpu[0x3a] = 0x01; // raw data ready
    // AK8963, 16-bit output: 0.15 µT (1.5 mG) per count, little-endian.
    [m.mx, m.my, m.mz].forEach((uT, i) => {
      const v = clamp(Math.round((uT * 10) / 1.49939), -32760, 32760) & 0xffff;
      this.mag[0x03 + i * 2] = v & 0xff;
      this.mag[0x04 + i * 2] = v >> 8;
    });
    this.mag[0x02] = 0x01; // ST1: data ready
    this.mag[0x09] = 0x10; // ST2: 16-bit, no overflow
  }
}

// ── MS5611 barometer ────────────────────────────────────────────────────────
const MS_PROM = [0, 40127, 36924, 23317, 23282, 33464, 28312, 0];
/** The library's compensation (Rob Tillaart MS5611, second order on): [temp ×100 (int), pressure Pa (int)]. */
function ms5611(D1: number, D2: number): [number, number] {
  const [, C1, C2, C3, C4, C5, C6] = MS_PROM;
  const dT = D2 - C5 * 256;
  let temp = Math.trunc(2000 + (dT * C6) / 2 ** 23);
  let off = C2 * 65536 + (dT * C4) / 128;
  let sens = C1 * 32768 + (dT * C3) / 256;
  if (temp < 2000) {
    const t2 = (dT * dT) / 2 ** 31;
    const t = (temp - 2000) ** 2;
    let off2 = 2.5 * t;
    let sens2 = 1.25 * t;
    if (temp < -1500) {
      const u = (temp + 1500) ** 2;
      off2 += 7 * u;
      sens2 += 5.5 * u;
    }
    temp = Math.trunc(temp - t2);
    off -= off2;
    sens -= sens2;
  }
  return [temp, Math.trunc(((D1 * sens) / 2 ** 21 - off) / 32768)];
}

class MS5611 extends PinDevice implements I2CTarget {
  private out: number[] = [];
  private pos = 0;
  private last = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number, readonly tempC: number, readonly hPa: number) {
    super(nodes, vcc, gnd, { vmin: 1.8 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_addr: number, write: boolean) {
    if (!write) this.pos = 0;
  }
  private d2() {
    let lo = 0;
    let hi = (1 << 24) - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (ms5611(0, mid)[0] < Math.round(this.tempC * 100)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  private d1(D2: number) {
    let lo = 0;
    let hi = (1 << 24) - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (ms5611(mid, D2)[1] < Math.round(this.hPa * 100)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  i2cWrite(b: number) {
    if (b >= 0xa0 && b <= 0xae) {
      const w = MS_PROM[(b - 0xa0) >> 1];
      this.out = [w >> 8, w & 0xff];
    } else if (b >= 0x50 && b <= 0x58) this.last = this.d2();
    else if (b >= 0x40 && b <= 0x48) this.last = this.d1(this.d2());
    else if (b === 0x00) this.out = [(this.last >> 16) & 0xff, (this.last >> 8) & 0xff, this.last & 0xff];
    return true;
  }
  i2cRead() {
    return this.out[this.pos++] ?? 0;
  }
}

// ── BMP388 ──────────────────────────────────────────────────────────────────
// Calibration chosen to be invertible: T = (uT − 2621440) / 65536 °C, P = uP / 128 Pa.
const BMP3_CAL = (() => {
  const c = new Uint8Array(21);
  const u16 = (i: number, v: number) => ((c[i] = v & 0xff), (c[i + 1] = (v >> 8) & 0xff));
  u16(0, 10240); // T1: × 256 = 2621440
  u16(2, 16384); // T2: / 2^30 = 2^-16
  u16(5, 24576); // P1: (P1 − 16384) / 2^20 = 2^-7
  u16(7, 16384); // P2: zero
  return c;
})();
/** The library's trimming-parameter check: CRC over the 21 bytes, stored at 0x30. */
function bmp3Crc(bytes: Uint8Array) {
  let crc = 0xff;
  for (let b of bytes) {
    for (let i = 0; i < 8; i++) {
      const top = (crc ^ b) & 0x80;
      crc = (crc << 1) & 0xff;
      if (top) crc ^= 0x1d;
      b = (b << 1) & 0xff;
    }
  }
  return crc ^ 0xff;
}

class BMP388 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(256);
  private ptr = 0;
  private written: number[] = [];
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number, readonly tempC: number, readonly hPa: number) {
    super(nodes, vcc, gnd, { vmin: 1.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    this.regs[0x00] = 0x50; // chip ID
    this.regs[0x03] = 0x70; // command ready, pressure and temperature data ready
    this.regs[0x11] = 0x08; // data-ready interrupt
    this.regs.set(BMP3_CAL, 0x31);
    this.regs[0x30] = bmp3Crc(BMP3_CAL);
    this.load();
  }
  private load() {
    const put = (reg: number, v: number) => {
      v = clamp(Math.round(v), 0, 0xffffff);
      this.regs[reg] = v & 0xff;
      this.regs[reg + 1] = (v >> 8) & 0xff;
      this.regs[reg + 2] = (v >> 16) & 0xff;
    };
    put(0x04, this.hPa * 100 * 128);
    put(0x07, this.tempC * 65536 + 2621440);
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.written = [];
  }
  i2cWrite(b: number) {
    // Bursts arrive as register/data pairs (Bosch API); a lone byte sets the read pointer.
    this.written.push(b);
    const n = this.written.length;
    if (n % 2 === 1) this.ptr = b;
    else {
      const reg = this.written[n - 2];
      if (reg !== 0x7e) this.regs[reg] = b; // 0x7E = command (soft reset)
      if (reg === 0x1b && (b & 0x30) === 0x10) this.load(); // forced conversion
    }
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
}

// ── MAX31865 RTD converter (SPI mode 1, bit-banged or hardware) ─────────────
const RTD_A = 3.9083e-3;
const RTD_B = -5.775e-7;
const RTD_C = -4.183e-12;

class MAX31865 extends PinDevice implements SPITarget {
  private readonly regs = new Uint8Array(8);
  private addr = 0;
  private write = false;
  private first = true;
  private inByte = 0;
  private outByte = 0;
  private bits = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly tempC: number, readonly r0: number, readonly rref: number) {
    super(nodes, vcc, gnd, { inputs: ['CS', 'SDI', 'CLK'], outputs: ['SDO'], vmin: 3 });
    this.spi = this;
    this.bus = { spi: { mosi: nodes.SDI, sck: nodes.CLK, miso: nodes.SDO } };
    this.regs[0x03] = 0xff;
    this.regs[0x04] = 0xff;
  }
  private rtd() {
    const t = this.tempC;
    // Callendar–Van Dusen (C term below 0 °C).
    const rt = this.r0 * (1 + RTD_A * t + RTD_B * t * t + (t < 0 ? RTD_C * (t - 100) * t ** 3 : 0));
    const raw = clamp(Math.round((rt / this.rref) * 32768), 0, 32767) << 1;
    this.regs[0x01] = raw >> 8;
    this.regs[0x02] = raw & 0xff;
  }
  private begin() {
    this.first = true;
    this.bits = 0;
    this.inByte = 0;
  }
  /** One byte of a transaction: the address first, then data in or out. */
  private byte(b: number): number {
    if (this.first) {
      this.first = false;
      this.write = !!(b & 0x80);
      this.addr = b & 0x07;
      this.rtd();
      return 0xff;
    }
    const a = this.addr;
    this.addr = (this.addr + 1) & 7;
    if (this.write) {
      if (a === 0x00) this.regs[0] = b & ~0x22; // 1-shot and fault-clear self-clear
      else if (a >= 0x03) this.regs[a] = b;
      return 0xff;
    }
    return this.regs[a];
  }
  // Hardware SPI.
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer(b: number) {
    // CS falling (seen in onEdge) starts the transaction.
    return this.byte(b);
  }
  // Bit-banged SPI (mode 1): drive SDO on rising CLK, latch SDI on falling CLK.
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CS') {
      if (!level) {
        this.begin();
        this.outByte = 0xff;
      } else this.drive('SDO', 'z');
      this.flush();
      return;
    }
    if (pin !== 'CLK' || this.levels.get('CS') !== false) return;
    if (level) {
      if (this.bits === 0 && !this.first && !this.write) this.outByte = this.regs[this.addr];
      this.drive('SDO', !!((this.outByte >> (7 - this.bits)) & 1));
      this.flush();
      return;
    }
    this.inByte = (this.inByte << 1) | (this.levels.get('SDI') ? 1 : 0);
    if (++this.bits === 8) {
      this.byte(this.inByte & 0xff);
      this.bits = 0;
      this.inByte = 0;
    }
  }
}

export const I2C_SENSORS_3: ComponentDef[] = [
  i2cSensor({
    type: 'lis3dh',
    name: 'LIS3DH accelerometer',
    description: '3-axis ±2/4/8/16 g accelerometer on I²C (0x18; 0x19 with SDO high). Works with Adafruit_LIS3DH.',
    props: { ax: range('Accel X', 0, -16, 16, 0.01, 'g'), ay: range('Accel Y', 0, -16, 16, 0.01, 'g'), az: range('Accel Z', 1, -16, 16, 0.01, 'g') },
    addresses: [
      [0x18, '0x18 (SDO low)'],
      [0x19, '0x19 (SDO high)'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'SDO', 'CS'],
    color: '#1b1b1b',
    make: (n, a, p) => new LIS3DH(n, n.VCC, n.GND, a, [p.ax, p.ay, p.az]),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'mpu9250',
    name: 'MPU9250 9-axis IMU',
    description:
      'Accelerometer + gyroscope (0x68) with an AK8963 compass (0x0C, through bypass). Works with the MPU9250 library (mpu.setup(0x68); mpu.update(); getAccX(), getGyroX(), getMagX()).',
    props: {
      ax: range('Accel X', 0, -16, 16, 0.01, 'g'),
      ay: range('Accel Y', 0, -16, 16, 0.01, 'g'),
      az: range('Accel Z', 1, -16, 16, 0.01, 'g'),
      gx: range('Gyro X', 0, -2000, 2000, 1, '°/s'),
      gy: range('Gyro Y', 0, -2000, 2000, 1, '°/s'),
      gz: range('Gyro Z', 0, -2000, 2000, 1, '°/s'),
      mx: range('Field X', 20, -400, 400, 0.5, 'µT'),
      my: range('Field Y', 0, -400, 400, 0.5, 'µT'),
      mz: range('Field Z', -40, -400, 400, 0.5, 'µT'),
      temp: range('Temperature', 25, -40, 85, 0.5, '°C'),
    },
    addresses: [
      [0x68, '0x68 (AD0 low)'],
      [0x69, '0x69 (AD0 high)'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'AD0', 'INT'],
    color: '#1d5aa8',
    make: (n, a, p) => new MPU9250(n, n.VCC, n.GND, a, p as never),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'ms5611',
    name: 'MS5611 barometer (GY-63)',
    description: 'High-resolution (10 cm) altimeter/barometer on I²C (0x77; 0x76 with CSB high). Works with the MS5611 library (begin(), read(), getPressure() in mbar).',
    props: { temperature: range('Temperature', 20, -40, 85, 0.01, '°C'), pressure: range('Pressure', 1000, 10, 1200, 0.01, 'hPa') },
    addresses: [
      [0x77, '0x77 (CSB low)'],
      [0x76, '0x76 (CSB high)'],
    ],
    color: '#5e35b1',
    make: (n, a, p) => new MS5611(n, n.VCC, n.GND, a, p.temperature, p.pressure),
    summary: (p) => `${p.temperature}°C ${p.pressure}hPa`,
  }),
  i2cSensor({
    type: 'bmp388',
    name: 'BMP388 barometer',
    description: 'Low-noise 24-bit barometer on I²C (0x77; 0x76 with SDO low). Works with Adafruit_BMP3XX (begin_I2C(), performReading()).',
    props: { temperature: range('Temperature', 25, -40, 85, 0.01, '°C'), pressure: range('Pressure', 1013.25, 300, 1250, 0.01, 'hPa') },
    addresses: [
      [0x77, '0x77'],
      [0x76, '0x76'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'SDO', 'CS'],
    color: '#5e35b1',
    make: (n, a, p) => new BMP388(n, n.VCC, n.GND, a, p.temperature, p.pressure),
    summary: (p) => `${p.temperature}°C ${p.pressure}hPa`,
  }),
];

const MAX_PINS = ['VIN', 'GND', 'CLK', 'SDO', 'SDI', 'CS'];
export const max31865: ComponentDef = {
  type: 'max31865',
  name: 'MAX31865 RTD amplifier (PT100 / PT1000)',
  category: 'Sensors',
  description:
    'Platinum RTD converter read over SPI (mode 1). Works with Adafruit_MAX31865 using software SPI (cs, sdi, sdo, clk) or hardware SPI; use RREF 430 for PT100 or 4300 for PT1000.',
  width: 80,
  height: 50,
  pins: MAX_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50, label: id })),
  props: {
    temperature: range('Temperature', 25, -200, 600, 0.1, '°C'),
    probe: { type: 'select', label: 'Probe', default: 'pt100', options: [option('pt100', 'PT100 (RREF 430 Ω)'), option('pt1000', 'PT1000 (RREF 4300 Ω)')] },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, MAX_PINS);
    ctx.add(new Resistor(n.VIN, n.GND, 20_000));
    const pt1000 = part.props.probe === 'pt1000';
    ctx.add(new MAX31865({ ...n, CS: n.CS, SDI: n.SDI, CLK: n.CLK, SDO: n.SDO }, n.VIN, n.GND, part.props.temperature, pt1000 ? 1000 : 100, pt1000 ? 4300 : 430));
  },
  Render: ({ part }) => (
    <g>
      <Board w={80} h={40} color="#c62828" label="MAX31865" pins={MAX_PINS} y={50} />
      <text x={40} y={24} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {part.props.temperature}°C {String(part.props.probe).toUpperCase()}
      </text>
    </g>
  ),
};
