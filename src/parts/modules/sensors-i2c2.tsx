// More I²C sensors: VL53L0X time-of-flight ranger (Pololu library), TSL2561 and VEML7700 light
// sensors (Adafruit libraries). Behaviour follows what those libraries poll and compute.
import type { ComponentDef } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { clamp, i2cSensor, range } from './sensors-i2c';

/** VL53L0X: paged registers, SPAD-info and calibration polls, single-shot and continuous ranging. */
class VL53L0X extends PinDevice implements I2CTarget {
  private readonly regs = new Map<number, number>();
  private page = 0;
  private ptr = 0;
  private first = true;
  private continuous = false;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly mm: number) {
    super(nodes, vcc, gnd, { vmin: 2.6 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    this.set(0, 0xc0, 0xee); // model ID
    this.set(1, 0x91, 0x3c); // stop variable
    this.set(7, 0x92, 0x85); // SPAD info: 5 aperture SPADs
  }
  /** Register 0xFF (page select) is unpaged; everything else is keyed by page. */
  private key = (page: number, reg: number) => (reg === 0xff ? 0xff : page * 256 + reg);
  private set(page: number, reg: number, v: number) {
    this.regs.set(this.key(page, reg), v & 0xff);
  }
  private get(reg: number) {
    return this.regs.get(this.key(this.page, reg)) ?? 0;
  }
  addresses() {
    return [0x29];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.first = true;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
      return true;
    }
    this.write(this.ptr, b);
    this.ptr = (this.ptr + 1) & 0xff;
    return true;
  }
  i2cRead() {
    const v = this.get(this.ptr);
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
  private sample() {
    const mm = clamp(Math.round(this.mm), 0, 8190);
    this.set(0, 0x1e, mm >> 8);
    this.set(0, 0x1f, mm & 0xff);
    this.set(0, 0x14, 0x0b << 3); // range valid
    this.set(0, 0x13, 0x04); // new sample ready
    this.flush();
  }
  private write(reg: number, v: number) {
    if (reg === 0xff) {
      this.page = v;
      this.set(0, 0xff, v);
      return;
    }
    // SPAD info: the busy register reads non-zero once ready (the library polls until it does).
    if (this.page === 7 && reg === 0x83) return this.set(7, 0x83, v === 0 ? 0x10 : v);
    if (this.page === 0 && reg === 0x0b) {
      if (v & 1) {
        this.set(0, 0x13, 0);
        if (this.continuous) this.after(0.033, () => this.continuous && this.sample());
      }
      return;
    }
    if (this.page === 0 && reg === 0x00) {
      if (v & 0x06) {
        this.continuous = true;
        this.set(0, 0x00, v);
        this.after(0.033, () => this.sample());
      } else if (v & 0x01) {
        // Single shot or reference calibration: bit 0 reads back clear at once; result follows.
        this.continuous = false;
        this.set(0, 0x00, v & ~1);
        this.after(v & 0x40 ? 0.002 : 0.033, () => this.sample());
      } else {
        this.continuous = false;
        this.set(0, 0x00, v);
      }
      return;
    }
    this.set(this.page, reg, v);
  }
}

/** TSL2561: raw channels follow the current gain and integration time, so auto-ranging works. */
class TSL2561 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(16);
  private ptr = 0;
  private first = true;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number, readonly lux: number) {
    super(nodes, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    this.regs[0x0a] = 0x50; // TSL2561T rev 0
    this.regs[0x01] = 0x02;
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.first = true;
    else this.refresh();
  }
  i2cWrite(b: number) {
    if (this.first) {
      // Command byte (0x80 | flags | register); the ID read is sent without the command bit.
      this.first = false;
      this.ptr = b & 0x0f;
      return true;
    }
    if (this.ptr <= 1) this.regs[this.ptr] = b;
    this.ptr = (this.ptr + 1) & 0x0f;
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0x0f;
    return v;
  }
  /** The library's integer lux formula (T/FN/CL package). */
  private static luxOf(bb: number, ir: number, timing: number) {
    const it = timing & 3;
    let chScale = it === 0 ? 0x7517 : it === 1 ? 0x0fe7 : 1024;
    if (!(timing & 0x10)) chScale <<= 4;
    const ch0 = Math.floor((bb * chScale) / 1024);
    const ch1 = Math.floor((ir * chScale) / 1024);
    const ratio1 = ch0 ? Math.floor((ch1 * 1024) / ch0) : 0;
    const ratio = (ratio1 + 1) >> 1;
    const table: [number, number, number][] = [
      [0x040, 0x1f2, 0x1be],
      [0x080, 0x214, 0x2d1],
      [0x0c0, 0x23f, 0x37b],
      [0x100, 0x270, 0x3fe],
      [0x138, 0x16f, 0x1fc],
      [0x19a, 0x0d2, 0x0fb],
      [0x29a, 0x018, 0x012],
    ];
    const [, b, m] = table.find(([max]) => ratio <= max) ?? [0, 0, 0];
    return (Math.max(0, ch0 * b - ch1 * m) + 8192) >> 14;
  }
  private refresh() {
    const timing = this.regs[0x01];
    const max = [5047, 37177, 65535][timing & 3] ?? 65535;
    const ratio = 0.25;
    let lo = 0;
    let hi = max;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (TSL2561.luxOf(mid, Math.round(mid * ratio), timing) < this.lux) lo = mid + 1;
      else hi = mid;
    }
    const ir = Math.round(lo * ratio);
    this.regs[0x0c] = lo & 0xff;
    this.regs[0x0d] = lo >> 8;
    this.regs[0x0e] = ir & 0xff;
    this.regs[0x0f] = ir >> 8;
  }
}

/** VEML7700: 16-bit little-endian registers; the ALS count follows gain and integration time. */
class VEML7700 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint16Array(8);
  private ptr = 0;
  private bytes: number[] = [];
  private readPos = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly lux: number) {
    super(nodes, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    // A valid integration-time code: the library delays by it (an invalid one would be -1 ms).
    this.regs[0] = 0x0001;
  }
  addresses() {
    return [0x10];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.bytes = [];
    else {
      this.readPos = 0;
      this.refresh();
    }
  }
  i2cWrite(b: number) {
    this.bytes.push(b);
    if (this.bytes.length === 1) this.ptr = b & 7;
    if (this.bytes.length === 3) this.regs[this.ptr] = this.bytes[1] | (this.bytes[2] << 8);
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    return this.readPos++ === 0 ? v & 0xff : v >> 8;
  }
  private refresh() {
    const conf = this.regs[0];
    const itMs = ({ 0x0c: 25, 0x08: 50, 0x00: 100, 0x01: 200, 0x02: 400, 0x03: 800 } as Record<number, number>)[(conf >> 6) & 0x0f] ?? 100;
    const gain = [1, 2, 0.125, 0.25][(conf >> 11) & 3];
    const resolution = 0.0036 * (800 / itMs) * (2 / gain);
    const raw = clamp(Math.round(this.lux / resolution), 0, 65535);
    this.regs[4] = raw;
    this.regs[5] = raw;
  }
}

export const I2C_SENSORS_2: ComponentDef[] = [
  i2cSensor({
    type: 'vl53l0x',
    name: 'VL53L0X laser distance sensor (ToF)',
    description:
      'Time-of-flight ranger on I²C (0x29), up to 2 m. Works with the Pololu VL53L0X library (init(), readRangeSingleMillimeters(), or startContinuous() + readRangeContinuousMillimeters()).',
    props: { distance: range('Distance', 250, 30, 2000, 1, 'mm') },
    addresses: [[0x29, '0x29']],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'GPIO1', 'XSHUT'],
    color: '#5e35b1',
    make: (n, _a, p) => new VL53L0X(n, n.VCC, n.GND, p.distance),
    summary: (p) => `${p.distance} mm`,
  }),
  i2cSensor({
    type: 'tsl2561',
    name: 'TSL2561 light sensor',
    description: 'Broadband + IR lux sensor on I²C (0x39; 0x29/0x49 via ADDR). Works with Adafruit_TSL2561_Unified (getEvent → event.light), including auto-range.',
    props: { lux: range('Illuminance', 300, 0, 40000, 1, 'lx') },
    addresses: [
      [0x39, '0x39 (ADDR float)'],
      [0x29, '0x29 (ADDR low)'],
      [0x49, '0x49 (ADDR high)'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'ADDR', 'INT'],
    color: '#1d5aa8',
    make: (n, a, p) => new TSL2561(n, n.VCC, n.GND, a, p.lux),
    summary: (p) => `${p.lux} lx`,
  }),
  i2cSensor({
    type: 'veml7700',
    name: 'VEML7700 lux sensor',
    description: 'High-dynamic-range ambient light sensor on I²C (0x10). Works with Adafruit_VEML7700 (readLux()).',
    props: { lux: range('Illuminance', 300, 0, 30000, 1, 'lx') },
    addresses: [[0x10, '0x10']],
    color: '#1d5aa8',
    make: (n, _a, p) => new VEML7700(n, n.VCC, n.GND, p.lux),
    summary: (p) => `${p.lux} lx`,
  }),
];
