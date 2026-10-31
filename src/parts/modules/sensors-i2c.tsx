// I²C (and bit-banged SPI) sensors modelled at the register/command level, matching what their
// usual Arduino libraries do: BH1750, AHT20/AHT25, SHT31, MCP9808, LM75, MLX90614, ADXL345,
// HMC5883L, QMC5883L, INA226 and the MAX6675 thermocouple converter.
import type { ComponentDef, PropSpec } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { Board, FONT, RegisterDevice, nodesOf } from './sensors';

const option = (value: string, label = value) => ({ value, label });
const I2C_PINS = ['VCC', 'GND', 'SCL', 'SDA'];
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A command-driven I²C device: writes are commands, reads return the current response bytes. */
export abstract class CommandDevice extends PinDevice implements I2CTarget {
  protected cmd: number[] = [];
  protected out: number[] = [];
  private pos = 0;
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly address: number,
  ) {
    super(nodes, vcc, gnd, { vmin: 2.0 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_addr: number, write: boolean) {
    if (write) this.cmd = [];
    else this.pos = 0;
  }
  i2cWrite(b: number) {
    this.cmd.push(b);
    this.command(this.cmd);
    return true;
  }
  i2cRead() {
    return this.out[this.pos++] ?? 0xff;
  }
  /** Called after each written byte with the bytes so far in this transaction. */
  protected abstract command(bytes: number[]): void;
}

/** Sensirion CRC-8 (poly 0x31, init 0xFF). */
export function crc8(bytes: number[]) {
  let crc = 0xff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x31) & 0xff : (crc << 1) & 0xff;
  }
  return crc;
}

export class BH1750 extends CommandDevice {
  private mode = 0x10;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly lux: number) {
    super(nodes, vcc, gnd, address);
    this.refresh();
  }
  protected command(bytes: number[]) {
    const b = bytes[bytes.length - 1];
    if ((b & 0xf0) === 0x10 || (b & 0xf0) === 0x20) this.mode = b;
    this.refresh();
  }
  private refresh() {
    // H-resolution mode 2 (0x11/0x21) reports half-lux steps.
    const raw = clamp(Math.round(this.lux * 1.2 * ((this.mode & 0x0f) === 1 ? 2 : 1)), 0, 65535);
    this.out = [raw >> 8, raw & 0xff];
  }
}

export class AHT20 extends CommandDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly temp: number, readonly hum: number) {
    super(nodes, vcc, gnd, 0x38);
    this.status();
  }
  /** Status byte: calibrated (bit 3), not busy. */
  private status() {
    this.out = [0x18];
  }
  protected command(bytes: number[]) {
    if (bytes[0] === 0xac) {
      const h = Math.round((clamp(this.hum, 0, 100) / 100) * 0x100000) & 0xfffff;
      const t = Math.round(((clamp(this.temp, -50, 150) + 50) / 200) * 0x100000) & 0xfffff;
      const data = [0x18, h >> 12, (h >> 4) & 0xff, ((h & 0xf) << 4) | (t >> 16), (t >> 8) & 0xff, t & 0xff];
      this.out = [...data, crc8(data)];
    } else if (bytes[0] === 0xba || bytes[0] === 0xbe || bytes[0] === 0x71) this.status();
  }
}

class SHT31 extends CommandDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly temp: number, readonly hum: number) {
    super(nodes, vcc, gnd, address);
  }
  protected command(bytes: number[]) {
    if (bytes.length < 2) return;
    const c = (bytes[0] << 8) | bytes[1];
    const word = (w: number) => [w >> 8, w & 0xff, crc8([w >> 8, w & 0xff])];
    if (c === 0xf32d) this.out = word(0x8010); // status
    else if ((c & 0xff00) === 0x2400 || (c & 0xff00) === 0x2c00 || c === 0xe000) {
      const st = Math.round(((clamp(this.temp, -45, 130) + 45) / 175) * 65535);
      const srh = Math.round((clamp(this.hum, 0, 100) / 100) * 65535);
      this.out = [...word(st), ...word(srh)];
    }
  }
}

class MCP9808 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly temp: number) {
    super(nodes, vcc, gnd, address);
  }
  // 16-bit registers, big-endian: reading register r returns its two bytes.
  private words = new Map<number, number>();
  protected beforeRead(ptr: number) {
    const t = Math.round(clamp(this.temp, -40, 125) * 16) & 0x1fff;
    this.words.set(0x05, t);
    this.words.set(0x06, 0x0054);
    this.words.set(0x07, 0x0400);
    this.words.set(0x08, 0x03);
    const w = this.words.get(ptr) ?? (this.regs[ptr] << 8) | this.regs[(ptr + 1) & 0xff];
    this.regs[ptr] = w >> 8;
    this.regs[(ptr + 1) & 0xff] = w & 0xff;
  }
}

class LM75 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly temp: number) {
    super(nodes, vcc, gnd, address);
  }
  protected beforeRead(ptr: number) {
    if (ptr !== 0) return;
    const v = Math.round(clamp(this.temp, -55, 125) * 2) * 128;
    const w = v & 0xffff;
    this.regs[0] = w >> 8;
    this.regs[1] = w & 0xff;
  }
}

class MLX90614 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly object: number, readonly ambient: number) {
    super(nodes, vcc, gnd, address);
  }
  protected beforeRead(ptr: number) {
    // SMBus word reads: LSB, MSB, PEC.
    const raw = (c: number) => Math.round((c + 273.15) / 0.02) & 0x7fff;
    const v = ptr === 0x06 ? raw(this.ambient) : ptr === 0x07 ? raw(this.object) : 0;
    this.regs[ptr] = v & 0xff;
    this.regs[(ptr + 1) & 0xff] = v >> 8;
    this.regs[(ptr + 2) & 0xff] = 0;
  }
}

export class ADXL345 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly g: [number, number, number]) {
    super(nodes, vcc, gnd, address);
    this.regs[0x00] = 0xe5;
  }
  protected beforeRead() {
    // Full-resolution mode: 3.9 mg/LSB at every range (the library's default scale).
    this.g.forEach((axis, i) => {
      const v = Math.round(axis / 0.004) & 0xffff;
      this.regs[0x32 + i * 2] = v & 0xff;
      this.regs[0x33 + i * 2] = v >> 8;
    });
  }
}

export class HMC5883L extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly field: [number, number, number]) {
    super(nodes, vcc, gnd, 0x1e);
    this.regs[0x0a] = 0x48; // 'H'
    this.regs[0x0b] = 0x34; // '4'
    this.regs[0x0c] = 0x33; // '3'
    this.regs[0x01] = 0x20;
  }
  protected beforeRead() {
    // Gain from CRB bits 7:5 (1090 LSB/G at the default ±1.3 Ga), data order X, Z, Y, MSB first.
    const lsbPerGauss = [1370, 1090, 820, 660, 440, 390, 330, 230][(this.regs[0x01] >> 5) & 7];
    const [x, y, z] = this.field.map((uT) => clamp(Math.round((uT / 100) * lsbPerGauss), -2048, 2047) & 0xffff);
    [x, z, y].forEach((v, i) => {
      this.regs[0x03 + i * 2] = v >> 8;
      this.regs[0x04 + i * 2] = v & 0xff;
    });
    this.regs[0x09] = 0x01; // data ready
  }
}

class QMC5883L extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly field: [number, number, number]) {
    super(nodes, vcc, gnd, 0x0d);
    this.regs[0x0d] = 0xff; // chip ID
  }
  protected beforeRead() {
    // ±2 G range: 12000 LSB/G, X/Y/Z LSB first.
    this.field.forEach((uT, i) => {
      const v = clamp(Math.round((uT / 100) * 12000), -32768, 32767) & 0xffff;
      this.regs[i * 2] = v & 0xff;
      this.regs[i * 2 + 1] = v >> 8;
    });
    this.regs[0x06] = 0x01; // data ready
  }
}

class INA226 extends RegisterDevice {
  private words = new Map<number, number>();
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly volts: number, readonly amps: number, readonly shunt: number) {
    super(nodes, vcc, gnd, address);
    this.words.set(0x00, 0x4127);
    this.words.set(0x05, 0);
    this.words.set(0xfe, 0x5449);
    this.words.set(0xff, 0x2260);
  }
  protected writeReg(r: number, v: number) {
    super.writeReg(r, v);
    // Registers are written as MSB then LSB; keep the 16-bit value once both arrive.
    if (r === 0x00 || r === 0x05) this.pendingMsb = [r, v];
    else if (this.pendingMsb && r === ((this.pendingMsb[0] + 1) & 0xff)) {
      this.words.set(this.pendingMsb[0], (this.pendingMsb[1] << 8) | v);
      this.pendingMsb = null;
    }
  }
  private pendingMsb: [number, number] | null = null;
  protected beforeRead(ptr: number) {
    const shuntV = this.amps * this.shunt;
    const cal = this.words.get(0x05) ?? 0;
    const shuntRaw = Math.round(shuntV / 2.5e-6);
    this.words.set(0x01, shuntRaw & 0xffff);
    this.words.set(0x02, Math.round(this.volts / 1.25e-3) & 0xffff);
    const current = Math.round((shuntRaw * cal) / 2048);
    this.words.set(0x04, current & 0xffff);
    this.words.set(0x03, Math.round((Math.abs(current) * ((this.words.get(0x02) ?? 0) )) / 20000) & 0xffff);
    this.words.set(0x06, 0x0008); // conversion ready
    const w = this.words.get(ptr) ?? 0;
    this.regs[ptr] = w >> 8;
    this.regs[(ptr + 1) & 0xff] = w & 0xff;
  }
}

/** MAX6675: 16-bit word shifted out on SO while CS is low; bit-banged by its library. */
class MAX6675 extends PinDevice {
  private word = 0;
  private bit = 15;
  private first = true;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly temp: number, readonly open: boolean) {
    super(nodes, vcc, gnd, { inputs: ['CS', 'SCK'], outputs: ['SO'], vmin: 3 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CS') {
      if (!level) {
        const t = Math.round(clamp(this.temp, 0, 1023.75) / 0.25);
        this.word = (t << 3) | (this.open ? 0x4 : 0);
        this.bit = 15;
        this.first = true;
        this.drive('SO', !!((this.word >> 15) & 1));
      } else this.drive('SO', 'z');
      this.flush();
      return;
    }
    // Data changes on SCK falling edges (the first bit is out as soon as CS falls).
    if (pin === 'SCK' && !level && this.levels.get('CS') === false) {
      if (this.first) this.first = false;
      else this.bit--;
      this.drive('SO', this.bit >= 0 && !!((this.word >> this.bit) & 1));
      this.flush();
    }
  }
}

/** A plain register-file I²C device whose register pointer comes from a masked command byte. */
class TCS34725 extends PinDevice implements I2CTarget {
  private readonly regs = new Uint8Array(32);
  private ptr = 0;
  private first = true;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly rgbc: [number, number, number, number]) {
    super(nodes, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    this.regs[0x12] = 0x44;
    const [r, g, b, c] = rgbc.map((v) => clamp(Math.round(v), 0, 65535));
    [[0x14, c], [0x16, r], [0x18, g], [0x1a, b]].forEach(([reg, v]) => {
      this.regs[reg] = v & 0xff;
      this.regs[reg + 1] = v >> 8;
    });
    this.regs[0x13] = 0x01; // AVALID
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
      // 0xE6: special function "clear interrupt"; otherwise the low 5 bits address a register.
      if ((b & 0x60) === 0x60) return true;
      this.ptr = b & 0x1f;
    } else {
      if (this.ptr !== 0x12 && this.ptr < 0x13) this.regs[this.ptr] = b;
      this.ptr = (this.ptr + 1) & 0x1f;
    }
    return true;
  }
  i2cRead() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0x1f;
    return v;
  }
}

class MPR121 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, readonly touched: number) {
    super(nodes, vcc, gnd, address);
    this.reset();
  }
  private reset() {
    this.regs.fill(0);
    this.regs[0x5c] = 0x10;
    this.regs[0x5d] = 0x24;
  }
  protected writeReg(r: number, v: number) {
    if (r === 0x80 && v === 0x63) return this.reset();
    super.writeReg(r, v);
  }
  protected beforeRead() {
    const mask = this.touched & 0x0fff;
    this.regs[0x00] = mask & 0xff;
    this.regs[0x01] = mask >> 8;
    for (let t = 0; t < 13; t++) {
      const baseline = 200;
      const filtered = mask & (1 << t) ? baseline - 60 : baseline;
      this.regs[0x04 + 2 * t] = filtered & 0xff;
      this.regs[0x05 + 2 * t] = filtered >> 8;
      this.regs[0x1e + t] = baseline >> 2;
    }
  }
}

class SGP30 extends CommandDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly eco2: number, readonly tvoc: number) {
    super(nodes, vcc, gnd, 0x58);
  }
  protected command(bytes: number[]) {
    if (bytes.length !== 2) return;
    const words = (...ws: number[]) => ws.flatMap((w) => [w >> 8, w & 0xff, crc8([w >> 8, w & 0xff])]);
    switch ((bytes[0] << 8) | bytes[1]) {
      case 0x3682:
        this.out = words(0x0000, 0x0123, 0xbeef);
        break;
      case 0x202f:
        this.out = words(0x0020);
        break;
      case 0x2008:
        this.out = words(clamp(Math.round(this.eco2), 400, 60000), clamp(Math.round(this.tvoc), 0, 60000));
        break;
      case 0x2050:
        this.out = words(13600, 18800);
        break;
      case 0x2015:
        this.out = words(0x8a5b, 0x8b4e);
        break;
      default:
        this.out = [];
    }
  }
}

// ── Parts ───────────────────────────────────────────────────────────────────
export function i2cSensor(o: {
  type: string;
  name: string;
  description: string;
  props: Record<string, PropSpec>;
  addresses?: [number, string][];
  color: string;
  make: (n: Record<string, number>, address: number, p: Record<string, any>, partId: string) => PinDevice;
  summary: (p: Record<string, any>) => string;
  pins?: string[];
}): ComponentDef {
  const pins = o.pins ?? I2C_PINS;
  const width = Math.max(60, pins.length * 10 + 20);
  const props: Record<string, PropSpec> = { ...o.props };
  if (o.addresses && o.addresses.length > 1)
    props.address = { type: 'select', label: 'I²C address', default: String(o.addresses[0][0]), options: o.addresses.map(([a, l]) => option(String(a), l)) };
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: pins.map((id, i) => ({ id, x: 10 + i * 10, y: 50, label: id })),
    props,
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 20_000));
      const address = props.address ? parseInt(part.props.address, 10) : (o.addresses?.[0][0] ?? 0);
      ctx.add(o.make(n, address, part.props, part.id));
    },
    Render: ({ part }) => (
      <g>
        <Board w={width} h={40} color={o.color} label={o.name.split(' (')[0]} pins={pins} y={50} />
        <text x={width / 2} y={24} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {o.summary(part.props)}
        </text>
      </g>
    ),
  };
}

export const range = (label: string, def: number, min: number, max: number, step: number, unit: string): PropSpec => ({ type: 'range', label, default: def, min, max, step, unit });

export const I2C_SENSORS: ComponentDef[] = [
  i2cSensor({
    type: 'bh1750',
    name: 'BH1750 light sensor (GY-30)',
    description: 'Digital lux meter on I²C (0x23; 0x5C with ADDR high). Works with the BH1750 library: lightMeter.begin(); lightMeter.readLightLevel().',
    props: { lux: range('Illuminance', 300, 0, 65000, 1, 'lx') },
    addresses: [
      [0x23, '0x23 (ADDR low)'],
      [0x5c, '0x5C (ADDR high)'],
    ],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'ADDR'],
    color: '#1d5aa8',
    make: (n, a, p) => new BH1750(n, n.VCC, n.GND, a, p.lux),
    summary: (p) => `${p.lux} lx`,
  }),
  i2cSensor({
    type: 'aht20',
    name: 'AHT20 / AHT25 temperature & humidity',
    description: 'Digital RH/T sensor on I²C (0x38). Works with Adafruit_AHTX0.',
    props: { temperature: range('Temperature', 24, -40, 85, 0.1, '°C'), humidity: range('Humidity', 55, 0, 100, 0.1, '%') },
    addresses: [[0x38, '0x38']],
    color: '#2e7d32',
    make: (n, _a, p) => new AHT20(n, n.VCC, n.GND, p.temperature, p.humidity),
    summary: (p) => `${p.temperature}°C ${p.humidity}%`,
  }),
  i2cSensor({
    type: 'sht31',
    name: 'SHT31-D temperature & humidity',
    description: 'High-accuracy Sensirion RH/T sensor on I²C (0x44; 0x45 with ADDR high). Works with Adafruit_SHT31.',
    props: { temperature: range('Temperature', 24, -40, 125, 0.1, '°C'), humidity: range('Humidity', 55, 0, 100, 0.1, '%') },
    addresses: [
      [0x44, '0x44'],
      [0x45, '0x45'],
    ],
    color: '#1d5aa8',
    make: (n, a, p) => new SHT31(n, n.VCC, n.GND, a, p.temperature, p.humidity),
    summary: (p) => `${p.temperature}°C ${p.humidity}%`,
  }),
  i2cSensor({
    type: 'mcp9808',
    name: 'MCP9808 precision temperature sensor',
    description: '±0.25 °C digital thermometer on I²C (0x18–0x1F). Works with Adafruit_MCP9808.',
    props: { temperature: range('Temperature', 24, -40, 125, 0.0625, '°C') },
    addresses: [0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f].map((a) => [a, `0x${a.toString(16).toUpperCase()}`]),
    color: '#1d5aa8',
    make: (n, a, p) => new MCP9808(n, n.VCC, n.GND, a, p.temperature),
    summary: (p) => `${p.temperature}°C`,
  }),
  i2cSensor({
    type: 'lm75',
    name: 'LM75 temperature sensor (CJMCU-75)',
    description: 'Digital thermometer on I²C (0x48–0x4F), 0.5 °C steps: temperature register 0 (MSB °C, LSB bit 7 = 0.5 °C).',
    props: { temperature: range('Temperature', 24, -55, 125, 0.5, '°C') },
    addresses: [0x48, 0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x4f].map((a) => [a, `0x${a.toString(16).toUpperCase()}`]),
    color: '#5d4037',
    make: (n, a, p) => new LM75(n, n.VCC, n.GND, a, p.temperature),
    summary: (p) => `${p.temperature}°C`,
  }),
  i2cSensor({
    type: 'mlx90614',
    name: 'MLX90614 contactless IR thermometer',
    description: 'Non-contact thermometer on I²C (0x5A): object and ambient temperature. Works with Adafruit_MLX90614.',
    props: { object: range('Object temperature', 36.5, -70, 380, 0.1, '°C'), ambient: range('Ambient temperature', 24, -40, 125, 0.1, '°C') },
    addresses: [[0x5a, '0x5A']],
    color: '#1d5aa8',
    make: (n, a, p) => new MLX90614(n, n.VCC, n.GND, a, p.object, p.ambient),
    summary: (p) => `${p.object}°C obj`,
  }),
  i2cSensor({
    type: 'adxl345',
    name: 'ADXL345 accelerometer (GY-291)',
    description: '3-axis accelerometer on I²C (0x53; 0x1D with SDO high). Works with Adafruit_ADXL345 (begin() checks the 0xE5 device ID).',
    props: { ax: range('Accel X', 0, -16, 16, 0.01, 'g'), ay: range('Accel Y', 0, -16, 16, 0.01, 'g'), az: range('Accel Z', 1, -16, 16, 0.01, 'g') },
    addresses: [
      [0x53, '0x53 (SDO low)'],
      [0x1d, '0x1D (SDO high)'],
    ],
    color: '#1b1b1b',
    make: (n, a, p) => new ADXL345(n, n.VCC, n.GND, a, [p.ax, p.ay, p.az]),
    summary: (p) => `${p.ax}/${p.ay}/${p.az} g`,
  }),
  i2cSensor({
    type: 'hmc5883l',
    name: 'HMC5883L compass (GY-273)',
    description: '3-axis magnetometer on I²C (0x1E). Field in µT (Earth ≈ 25–65 µT). Works with Adafruit_HMC5883_Unified.',
    props: { mx: range('Field X', 20, -200, 200, 0.5, 'µT'), my: range('Field Y', 0, -200, 200, 0.5, 'µT'), mz: range('Field Z', -40, -200, 200, 0.5, 'µT') },
    addresses: [[0x1e, '0x1E']],
    color: '#1d5aa8',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'DRDY'],
    make: (n, _a, p) => new HMC5883L(n, n.VCC, n.GND, [p.mx, p.my, p.mz]),
    summary: (p) => `${Math.round((Math.atan2(p.my, p.mx) * 180) / Math.PI + 360) % 360}°`,
  }),
  i2cSensor({
    type: 'qmc5883l',
    name: 'QMC5883L compass (GY-271)',
    description: 'The common HMC5883L substitute, on I²C (0x0D). Works with the QMC5883LCompass library.',
    props: { mx: range('Field X', 20, -200, 200, 0.5, 'µT'), my: range('Field Y', 0, -200, 200, 0.5, 'µT'), mz: range('Field Z', -40, -200, 200, 0.5, 'µT') },
    addresses: [[0x0d, '0x0D']],
    color: '#1d5aa8',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'DRDY'],
    make: (n, _a, p) => new QMC5883L(n, n.VCC, n.GND, [p.mx, p.my, p.mz]),
    summary: (p) => `${Math.round((Math.atan2(p.my, p.mx) * 180) / Math.PI + 360) % 360}°`,
  }),
  i2cSensor({
    type: 'ina226',
    name: 'INA226 current/power monitor',
    description: 'High-side monitor up to 36 V on I²C (0x40–0x4F) with a 0.1 Ω shunt. Set the bus voltage and load current; works with the INA226 library.',
    props: { volts: range('Bus voltage', 12, 0, 36, 0.01, 'V'), amps: range('Load current', 0.5, -0.8, 0.8, 0.001, 'A') },
    addresses: [0x40, 0x41, 0x44, 0x45].map((a) => [a, `0x${a.toString(16).toUpperCase()}`]),
    color: '#5e35b1',
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'ALE'],
    make: (n, a, p) => new INA226(n, n.VCC, n.GND, a, p.volts, p.amps, 0.1),
    summary: (p) => `${p.volts} V ${p.amps} A`,
  }),
];

I2C_SENSORS.push(
  i2cSensor({
    type: 'tcs34725',
    name: 'TCS34725 colour sensor',
    description: 'RGB + clear light sensor on I²C (0x29) with an IR filter. Pick the colour seen and brightness; works with Adafruit_TCS34725 (getRawData, getRGB, calculateLux).',
    props: {
      red: range('Red', 255, 0, 255, 1, ''),
      green: range('Green', 128, 0, 255, 1, ''),
      blue: range('Blue', 64, 0, 255, 1, ''),
      brightness: range('Brightness (clear count)', 600, 0, 760, 1, ''),
    },
    addresses: [[0x29, '0x29']],
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'LED', 'INT'],
    color: '#1d5aa8',
    make: (n, _a, p) => {
      const [r, g, b] = [p.red, p.green, p.blue].map((v) => (v as number) / 255);
      const c = p.brightness as number;
      // R + G + B ≤ C keeps the IR estimate at zero, as with a well-lit, filtered sample.
      const sum = Math.max(r + g + b, 1e-6);
      const k = Math.min(1, 1 / sum);
      return new TCS34725(n, n.VCC, n.GND, [r * c * k, g * c * k, b * c * k, c]);
    },
    summary: (p) => `RGB ${p.red},${p.green},${p.blue}`,
  }),
  i2cSensor({
    type: 'mpr121',
    name: 'MPR121 12-channel capacitive touch',
    description: '12 touch electrodes on I²C (0x5A–0x5D). Tick the touched electrodes in the inspector; works with Adafruit_MPR121 (cap.touched()).',
    props: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`t${i}`, { type: 'boolean', label: `Electrode ${i} touched`, default: false } as PropSpec])),
    addresses: [0x5a, 0x5b, 0x5c, 0x5d].map((a) => [a, `0x${a.toString(16).toUpperCase()}`]),
    pins: ['VCC', 'GND', 'SCL', 'SDA', 'IRQ'],
    color: '#1d5aa8',
    make: (n, a, p) => new MPR121(n, n.VCC, n.GND, a, Array.from({ length: 12 }, (_, i) => (p[`t${i}`] ? 1 << i : 0)).reduce((x, y) => x | y, 0)),
    summary: (p) => Array.from({ length: 12 }, (_, i) => (p[`t${i}`] ? i : null)).filter((x) => x !== null).join(',') || 'no touch',
  }),
  i2cSensor({
    type: 'sgp30',
    name: 'SGP30 air quality (TVOC / eCO₂)',
    description: 'Metal-oxide gas sensor on I²C (0x58) reporting TVOC (ppb) and equivalent CO₂ (ppm). Works with Adafruit_SGP30.',
    props: { eco2: range('eCO₂', 650, 400, 60000, 10, 'ppm'), tvoc: range('TVOC', 120, 0, 60000, 1, 'ppb') },
    addresses: [[0x58, '0x58']],
    color: '#2e7d32',
    make: (n, _a, p) => new SGP30(n, n.VCC, n.GND, p.eco2, p.tvoc),
    summary: (p) => `${p.eco2} ppm ${p.tvoc} ppb`,
  }),
);

export const max6675: ComponentDef = {
  type: 'max6675',
  name: 'MAX6675 + K-type thermocouple',
  category: 'Sensors',
  description: 'Thermocouple converter, 0–1024 °C in 0.25 °C steps, read over SPI (SO/SCK/CS). Works with the MAX6675 library (thermocouple.readCelsius()).',
  width: 70,
  height: 50,
  pins: ['GND', 'VCC', 'SCK', 'CS', 'SO'].map((id, i) => ({ id, x: 10 + i * 10, y: 50, label: id })),
  props: {
    temperature: range('Temperature', 150, 0, 1000, 0.25, '°C'),
    open: { type: 'boolean', label: 'Thermocouple disconnected', default: false },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['GND', 'VCC', 'SCK', 'CS', 'SO']);
    ctx.add(new Resistor(n.VCC, n.GND, 20_000));
    ctx.add(new MAX6675(n, n.VCC, n.GND, part.props.temperature, !!part.props.open));
  },
  Render: ({ part }) => (
    <g>
      <Board w={70} h={40} color="#c62828" label="MAX6675" pins={['GND', 'VCC', 'SCK', 'CS', 'SO']} y={50} />
      <text x={35} y={24} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {part.props.open ? 'OPEN' : `${part.props.temperature}°C`}
      </text>
    </g>
  ),
};
