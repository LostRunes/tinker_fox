// Bus-level devices: PCA9685 PWM driver, ADS1115 ADC, BMP280, HX711, DS18B20, MQ gas sensors.
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { Resistor, at } from '../../sim/solver';
import { LEG } from '../common';
import { RegisterDevice, sensorModule } from './sensors';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

function ModuleBoard({ w, h, color, title, pins, pinY, sub }: { w: number; h: number; color: string; title: string; pins: string[]; pinY: number; sub?: string }) {
  return (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={3} fill={color} stroke="#0004" />
      {pins.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} ${h} V${pinY}`} stroke={LEG} strokeWidth={1.4} />
          <circle cx={10 + i * 10} cy={h - 5} r={2.3} fill="#d4af37" />
          <text x={10 + i * 10} y={h - 10} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            {p}
          </text>
        </g>
      ))}
      <text x={w / 2} y={10} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        {title}
      </text>
      {sub && (
        <text x={w / 2} y={17} fontSize={3.8} fill="#ffffffbb" textAnchor="middle" fontFamily={FONT}>
          {sub}
        </text>
      )}
    </g>
  );
}

// ── PCA9685 16-channel PWM / servo driver ───────────────────────────────────
export class PCA9685 extends RegisterDevice {
  private cycling = false;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number) {
    super(nodes, vcc, gnd, address);
    Object.assign(this.opts, { outputs: Array.from({ length: 16 }, (_, i) => `PWM${i}`), rout: 30 });
    this.regs[0x00] = 0x11; // SLEEP | ALLCALL
    this.regs[0x01] = 0x04;
    this.regs[0xfe] = 0x1e;
  }
  protected writeReg(r: number, v: number) {
    super.writeReg(r, v);
    if (r >= 0xfa && r <= 0xfd) for (let ch = 0; ch < 16; ch++) this.regs[0x06 + ch * 4 + (r - 0xfa)] = v;
    if (r === 0x00 && v & 0x80) this.regs[0x00] &= 0x7f; // RESTART completes instantly
    if (!(this.regs[0x00] & 0x10) && !this.cycling) this.cycle();
  }
  private period() {
    return ((this.regs[0xfe] + 1) * 4096) / 25e6;
  }
  /** Emits one PWM period on every channel, then reschedules itself. */
  private cycle() {
    if (this.regs[0x00] & 0x10 || !this.powered) {
      this.cycling = false;
      for (let ch = 0; ch < 16; ch++) this.drive(`PWM${ch}`, false);
      this.flush();
      return;
    }
    this.cycling = true;
    const T = this.period();
    for (let ch = 0; ch < 16; ch++) {
      const base = 0x06 + ch * 4;
      const on = this.regs[base] | ((this.regs[base + 1] & 0x0f) << 8);
      const off = this.regs[base + 2] | ((this.regs[base + 3] & 0x0f) << 8);
      const fullOn = (this.regs[base + 1] & 0x10) !== 0;
      const fullOff = (this.regs[base + 3] & 0x10) !== 0;
      const pin = `PWM${ch}`;
      if (fullOff) this.drive(pin, false);
      else if (fullOn) this.drive(pin, true);
      else if (on === off) this.drive(pin, false);
      else {
        this.drive(pin, on > off);
        this.after((on / 4096) * T, () => {
          this.drive(pin, true);
          this.flush();
        });
        this.after((off / 4096) * T, () => {
          this.drive(pin, false);
          this.flush();
        });
      }
    }
    this.flush();
    this.after(T, () => this.cycle());
  }
}

const PCA_LEFT = ['GND', 'OE', 'SCL', 'SDA', 'VCC', 'V+'];
export const pca9685: ComponentDef = {
  type: 'pca9685',
  name: 'PCA9685 16-channel PWM / servo driver',
  category: 'Actuators',
  description: 'I²C (0x40) 12-bit PWM for up to 16 servos or LEDs. Works with Adafruit_PWMServoDriver. Outputs swing to VCC.',
  width: 190,
  height: 80,
  pins: [
    ...PCA_LEFT.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })),
    ...Array.from({ length: 16 }, (_, i) => ({ id: `PWM${i}`, x: 30 + i * 10, y: 0, label: `Channel ${i} signal` })),
  ],
  props: { address: { type: 'select', label: 'I²C address', default: '64', options: [option('64', '0x40'), option('65', '0x41'), option('66', '0x42')] } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, [...PCA_LEFT, ...Array.from({ length: 16 }, (_, i) => `PWM${i}`)]);
    ctx.add(new Resistor(n.VCC, n.GND, 2000));
    ctx.add(new PCA9685(n, n.VCC, n.GND, parseInt(part.props.address, 10)));
  },
  Render: () => (
    <g>
      <rect x={4} y={4} width={186} height={72} rx={3} fill="#1f4fa0" />
      {PCA_LEFT.map((p, i) => (
        <text key={p} x={8} y={12 + i * 10} fontSize={4} fill="#fff">{p}</text>
      ))}
      {Array.from({ length: 16 }, (_, i) => (
        <g key={i}>
          <path d={`M${30 + i * 10} 0 V8`} stroke={LEG} strokeWidth={1.4} />
          <rect x={27 + i * 10} y={8} width={6} height={20} fill="#222" />
          <rect x={27.5 + i * 10} y={9} width={5} height={5} fill="#f2c218" />
          <rect x={27.5 + i * 10} y={15} width={5} height={5} fill="#d32f2f" />
          <rect x={27.5 + i * 10} y={21} width={5} height={5} fill="#333" />
          <text x={30 + i * 10} y={34} fontSize={3.4} fill="#fff" textAnchor="middle">{i}</text>
        </g>
      ))}
      <rect x={90} y={44} width={22} height={18} fill="#111" />
      <text x={101} y={55} fontSize={3.6} fill="#ccc" textAnchor="middle">PCA9685</text>
    </g>
  ),
};

// ── ADS1115 16-bit ADC ──────────────────────────────────────────────────────
const FSR = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256];
class ADS1115 extends PinDevice implements I2CTarget {
  private pointer = 0;
  private config = 0x8583;
  private written: number[] = [];
  private readHigh = true;
  private volts = [0, 0, 0, 0];
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(nodes, vcc, gnd, { vmin: 2 });
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  update(v: Float64Array) {
    const g = at(v, this.gnd);
    for (let i = 0; i < 4; i++) this.volts[i] = at(v, this.nodes[`A${i}`]) - g;
    return super.update(v);
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    this.written = [];
    this.readHigh = true;
    void write;
  }
  i2cWrite(b: number) {
    this.written.push(b);
    if (this.written.length === 1) this.pointer = b & 3;
    else if (this.written.length === 3 && this.pointer === 1) this.config = (this.written[1] << 8) | this.written[2];
    return true;
  }
  private conversion() {
    const mux = (this.config >> 12) & 7;
    const pairs: [number, number | null][] = [
      [0, 1],
      [0, 3],
      [1, 3],
      [2, 3],
      [0, null],
      [1, null],
      [2, null],
      [3, null],
    ];
    const [p, n] = pairs[mux];
    const volts = this.volts[p] - (n === null ? 0 : this.volts[n]);
    const fsr = FSR[(this.config >> 9) & 7];
    return Math.max(-32768, Math.min(32767, Math.round((volts / fsr) * 32768))) & 0xffff;
  }
  i2cRead() {
    const value = this.pointer === 0 ? this.conversion() : this.pointer === 1 ? this.config | 0x8000 : 0;
    const out = this.readHigh ? value >> 8 : value & 0xff;
    this.readHigh = !this.readHigh;
    return out;
  }
}

const ADS_PINS = ['VDD', 'GND', 'SCL', 'SDA', 'ADDR', 'ALRT', 'A0', 'A1', 'A2', 'A3'];
export const ads1115: ComponentDef = {
  type: 'ads1115',
  name: 'ADS1115 16-bit ADC (4-channel)',
  category: 'Sensors',
  description: 'I²C (0x48) precision ADC with programmable gain. Works with Adafruit_ADS1X15.',
  width: 110,
  height: 50,
  pins: ADS_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: { address: { type: 'select', label: 'I²C address (ADDR)', default: '72', options: [option('72', '0x48 (GND)'), option('73', '0x49 (VDD)'), option('74', '0x4A (SDA)'), option('75', '0x4B (SCL)')] } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ADS_PINS);
    ctx.add(new Resistor(n.VDD, n.GND, 20000));
    for (const a of ['A0', 'A1', 'A2', 'A3']) ctx.add(new Resistor(n[a], n.GND, 10e6));
    ctx.add(new ADS1115(n, n.VDD, n.GND, parseInt(part.props.address, 10)));
  },
  Render: () => <ModuleBoard w={110} h={50} color="#1f4fa0" title="ADS1115" sub="16-bit ADC" pins={ADS_PINS} pinY={50} />,
};

// ── BMP280 pressure / temperature ───────────────────────────────────────────
const CAL = { T1: 27504, T2: 26435, T3: -1000, P1: 36477, P2: -10685, P3: 3024, P4: 2855, P5: 140, P6: -7, P7: 15500, P8: -14600, P9: 6000 };

function compT(adc: number) {
  const v1 = (adc / 16384 - CAL.T1 / 1024) * CAL.T2;
  const v2 = (adc / 131072 - CAL.T1 / 8192) ** 2 * CAL.T3;
  return { fine: v1 + v2, t: (v1 + v2) / 5120 };
}
function compP(adc: number, fine: number) {
  let v1 = fine / 2 - 64000;
  let v2 = (v1 * v1 * CAL.P6) / 32768;
  v2 += v1 * CAL.P5 * 2;
  v2 = v2 / 4 + CAL.P4 * 65536;
  v1 = ((CAL.P3 * v1 * v1) / 524288 + CAL.P2 * v1) / 524288;
  v1 = (1 + v1 / 32768) * CAL.P1;
  let p = 1048576 - adc;
  p = ((p - v2 / 4096) * 6250) / v1;
  v1 = (CAL.P9 * p * p) / 2147483648;
  v2 = (p * CAL.P8) / 32768;
  return p + (v1 + v2 + CAL.P7) / 16;
}
/** Smallest/largest raw reading that compensates to the target (binary search; T rises, P falls with adc). */
function rawFor(target: number, f: (adc: number) => number, rising: boolean) {
  let lo = 0;
  let hi = (1 << 20) - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rising ? f(mid) < target : f(mid) > target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

class BMP280 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, tempC: number, hPa: number) {
    super(nodes, vcc, gnd, address);
    this.regs[0xd0] = 0x58;
    const cal = [CAL.T1, CAL.T2, CAL.T3, CAL.P1, CAL.P2, CAL.P3, CAL.P4, CAL.P5, CAL.P6, CAL.P7, CAL.P8, CAL.P9];
    cal.forEach((c, i) => {
      const u = c & 0xffff;
      this.regs[0x88 + i * 2] = u & 0xff;
      this.regs[0x89 + i * 2] = u >> 8;
    });
    const adcT = rawFor(tempC, (a) => compT(a).t, true);
    const fine = compT(adcT).fine;
    const adcP = rawFor(hPa * 100, (a) => compP(a, fine), false);
    const put = (reg: number, adc: number) => {
      this.regs[reg] = (adc >> 12) & 0xff;
      this.regs[reg + 1] = (adc >> 4) & 0xff;
      this.regs[reg + 2] = (adc & 0xf) << 4;
    };
    put(0xf7, adcP);
    put(0xfa, adcT);
  }
}

// ── BME280: the BMP280 plus humidity ────────────────────────────────────────
const HCAL = { H1: 75, H2: 362, H3: 0, H4: 313, H5: 50, H6: 30 };
/** Bosch's integer humidity compensation (datasheet 4.2.3): %RH × 1024. */
function compH(adc: number, fine: number) {
  let v = Math.round(fine) - 76800;
  v =
    ((((adc << 14) - (HCAL.H4 << 20) - HCAL.H5 * v + 16384) >> 15) *
      (((((((v * HCAL.H6) >> 10) * (((v * HCAL.H3) >> 11) + 32768)) >> 10) + 2097152) * HCAL.H2 + 8192) >> 14));
  v = v - (((((v >> 15) * (v >> 15)) >> 7) * HCAL.H1) >> 4);
  v = Math.max(0, Math.min(419430400, v));
  return (v >> 12) / 1024;
}

export class BME280 extends BMP280 {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, address: number, tempC: number, hPa: number, rh: number) {
    super(nodes, vcc, gnd, address, tempC, hPa);
    this.regs[0xd0] = 0x60;
    this.regs[0xa1] = HCAL.H1;
    this.regs[0xe1] = HCAL.H2 & 0xff;
    this.regs[0xe2] = (HCAL.H2 >> 8) & 0xff;
    this.regs[0xe3] = HCAL.H3;
    this.regs[0xe4] = (HCAL.H4 >> 4) & 0xff;
    this.regs[0xe5] = ((HCAL.H5 & 0x0f) << 4) | (HCAL.H4 & 0x0f);
    this.regs[0xe6] = (HCAL.H5 >> 4) & 0xff;
    this.regs[0xe7] = HCAL.H6 & 0xff;
    const fine = compT(rawFor(tempC, (a) => compT(a).t, true)).fine;
    let lo = 0;
    let hi = 65535;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compH(mid, fine) < rh) lo = mid + 1;
      else hi = mid;
    }
    this.regs[0xfd] = lo >> 8;
    this.regs[0xfe] = lo & 0xff;
  }
}

// ── BMP180 / BMP085 ─────────────────────────────────────────────────────────
// Datasheet example calibration; the integer algorithm below is the datasheet's (and the libraries').
const B180 = { AC1: 408, AC2: -72, AC3: -14383, AC4: 32741, AC5: 32757, AC6: 23153, B1: 6190, B2: 4, MB: -32768, MC: -8711, MD: 2868 };
const tdiv = (a: number, b: number) => Math.trunc(a / b);
function bmp180B5(ut: number) {
  const x1 = tdiv((ut - B180.AC6) * B180.AC5, 32768);
  const x2 = tdiv(B180.MC * 2048, x1 + B180.MD);
  return x1 + x2;
}
function bmp180P(up: number, b5: number, oss: number) {
  const b6 = b5 - 4000;
  let x1 = tdiv(B180.B2 * tdiv(b6 * b6, 4096), 2048);
  let x2 = tdiv(B180.AC2 * b6, 2048);
  let x3 = x1 + x2;
  const b3 = tdiv((B180.AC1 * 4 + x3) * (1 << oss) + 2, 4);
  x1 = tdiv(B180.AC3 * b6, 8192);
  x2 = tdiv(B180.B1 * tdiv(b6 * b6, 4096), 65536);
  x3 = tdiv(x1 + x2 + 2, 4);
  const b4 = tdiv(B180.AC4 * (x3 + 32768), 32768);
  const b7 = (up - b3) * (50000 >> oss);
  let p = b7 < 0x80000000 ? tdiv(b7 * 2, b4) : tdiv(b7, b4) * 2;
  x1 = tdiv(p, 256) * tdiv(p, 256);
  x1 = tdiv(x1 * 3038, 65536);
  x2 = tdiv(-7357 * p, 65536);
  p += tdiv(x1 + x2 + 3791, 16);
  return p;
}

export class BMP180 extends RegisterDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly tempC: number, readonly hPa: number) {
    super(nodes, vcc, gnd, 0x77);
    this.regs[0xd0] = 0x55;
    Object.values(B180).forEach((c, i) => {
      const u = c & 0xffff;
      this.regs[0xaa + i * 2] = u >> 8;
      this.regs[0xab + i * 2] = u & 0xff;
    });
  }
  protected writeReg(r: number, v: number) {
    super.writeReg(r, v);
    if (r !== 0xf4) return;
    // UT for the temperature that compensates to tempC (0.1 °C steps).
    let lo = 0;
    let hi = 65535;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((bmp180B5(mid) + 8) / 16 < this.tempC * 10) lo = mid + 1;
      else hi = mid;
    }
    const ut = lo;
    if (v === 0x2e) {
      this.regs[0xf6] = ut >> 8;
      this.regs[0xf7] = ut & 0xff;
      return;
    }
    const oss = (v >> 6) & 3;
    const b5 = bmp180B5(ut);
    lo = 0;
    hi = (1 << (16 + oss)) - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bmp180P(mid, b5, oss) < this.hPa * 100) lo = mid + 1;
      else hi = mid;
    }
    const up = lo << (8 - oss);
    this.regs[0xf6] = (up >> 16) & 0xff;
    this.regs[0xf7] = (up >> 8) & 0xff;
    this.regs[0xf8] = up & 0xff;
  }
}

export const bmp180: ComponentDef = {
  type: 'bmp180',
  name: 'BMP180 barometer (GY-68)',
  category: 'Sensors',
  description: 'Pressure/altitude and temperature on I²C (0x77). Works with Adafruit_BMP085 (bmp.begin(), readPressure(), readAltitude()).',
  width: 60,
  height: 50,
  pins: ['VCC', 'GND', 'SCL', 'SDA'].map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: {
    temperature: { type: 'range', label: 'Temperature', default: 25, min: -40, max: 85, step: 0.1, unit: '°C' },
    pressure: { type: 'range', label: 'Pressure', default: 1013.25, min: 300, max: 1100, step: 0.25, unit: 'hPa' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['VCC', 'GND', 'SCL', 'SDA']);
    ctx.add(new Resistor(n.VCC, n.GND, 20000));
    ctx.add(new BMP180(n, n.VCC, n.GND, part.props.temperature, part.props.pressure));
  },
  Render: ({ part }) => (
    <ModuleBoard w={60} h={50} color="#5e35b1" title="BMP180" sub={`${part.props.temperature}°C ${part.props.pressure}hPa`} pins={['VCC', 'GND', 'SCL', 'SDA']} pinY={50} />
  ),
};

const BMP_PINS = ['VCC', 'GND', 'SCL', 'SDA', 'CSB', 'SDO'];
export const bmp280: ComponentDef = {
  type: 'bmp280',
  name: 'BMP280 pressure & temperature',
  category: 'Sensors',
  description: 'Barometric sensor on I²C (0x76; 0x77 with SDO high). Works with Adafruit_BMP280 — call bmp.begin(0x76).',
  width: 70,
  height: 50,
  pins: BMP_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: {
    address: { type: 'select', label: 'I²C address', default: '118', options: [option('118', '0x76'), option('119', '0x77')] },
    temperature: { type: 'range', label: 'Temperature', default: 25, min: -40, max: 85, step: 0.1, unit: '°C' },
    pressure: { type: 'range', label: 'Pressure', default: 1013.25, min: 300, max: 1100, step: 0.25, unit: 'hPa' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, BMP_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 20000));
    ctx.add(new BMP280(n, n.VCC, n.GND, parseInt(part.props.address, 10), part.props.temperature, part.props.pressure));
  },
  Render: ({ part }) => (
    <ModuleBoard w={70} h={50} color="#5e35b1" title="BMP280" sub={`${part.props.temperature}°C ${part.props.pressure} hPa`} pins={BMP_PINS} pinY={50} />
  ),
};

export const bme280: ComponentDef = {
  type: 'bme280',
  name: 'BME280 pressure, humidity & temperature',
  category: 'Sensors',
  description: 'Environmental sensor on I²C (0x76; 0x77 with SDO high). Works with Adafruit_BME280 — call bme.begin(0x76).',
  width: 70,
  height: 50,
  pins: BMP_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: {
    address: { type: 'select', label: 'I²C address', default: '118', options: [option('118', '0x76'), option('119', '0x77')] },
    temperature: { type: 'range', label: 'Temperature', default: 25, min: -40, max: 85, step: 0.1, unit: '°C' },
    pressure: { type: 'range', label: 'Pressure', default: 1013.25, min: 300, max: 1100, step: 0.25, unit: 'hPa' },
    humidity: { type: 'range', label: 'Humidity', default: 50, min: 0, max: 100, step: 0.1, unit: '%' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, BMP_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 20000));
    ctx.add(new BME280(n, n.VCC, n.GND, parseInt(part.props.address, 10), part.props.temperature, part.props.pressure, part.props.humidity));
  },
  Render: ({ part }) => (
    <ModuleBoard w={70} h={50} color="#7b1fa2" title="BME280" sub={`${part.props.temperature}°C ${part.props.humidity}% ${part.props.pressure}hPa`} pins={BMP_PINS} pinY={50} />
  ),
};

// ── HX711 load-cell amplifier ───────────────────────────────────────────────
class HX711 extends PinDevice {
  private count = 0;
  private value = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly raw: number) {
    super(nodes, vcc, gnd, { inputs: ['SCK'], outputs: ['DT'], vmin: 2.6 });
  }
  protected onPower(on: boolean) {
    if (on) this.ready();
  }
  private ready() {
    this.count = 0;
    this.value = this.raw & 0xffffff;
    this.drive('DT', false);
  }
  protected onEdge(_pin: string, level: boolean) {
    if (!level) return;
    this.count++;
    if (this.count <= 24) this.drive('DT', ((this.value >> (24 - this.count)) & 1) === 1);
    else if (this.count === 25) {
      this.drive('DT', true);
      this.after(1e-3, () => {
        this.ready();
        this.flush();
      });
    }
  }
}

const HX_PINS = ['GND', 'DT', 'SCK', 'VCC'];
export const hx711: ComponentDef = {
  type: 'hx711',
  name: 'HX711 load cell amplifier + load cell',
  category: 'Sensors',
  description: '24-bit bridge ADC with a load cell attached. Set the weight in the inspector; the HX711 library reads raw = offset + weight × scale.',
  width: 120,
  height: 60,
  pins: HX_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 60 })),
  props: {
    weight: { type: 'range', label: 'Weight on cell', default: 0, min: 0, max: 5000, step: 1, unit: 'g' },
    scale: { type: 'number', label: 'Counts per gram', default: 420, min: 1, max: 100000 },
    offset: { type: 'number', label: 'Zero offset (counts)', default: 8400, min: -1000000, max: 1000000 },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, HX_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 3000));
    const raw = Math.round(part.props.offset + part.props.weight * part.props.scale);
    ctx.add(new HX711(n, n.VCC, n.GND, Math.max(-0x800000, Math.min(0x7fffff, raw))));
  },
  Render: ({ part }) => (
    <g>
      <ModuleBoard w={50} h={60} color="#2e7d32" title="HX711" pins={HX_PINS} pinY={60} />
      <rect x={58} y={20} width={60} height={14} rx={2} fill="#c0c4c8" stroke="#888" />
      <circle cx={70} cy={27} r={2.5} fill="#888" />
      <circle cx={106} cy={27} r={2.5} fill="#888" />
      <text x={88} y={45} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={800}>{part.props.weight} g</text>
      <path d="M50 20 C54 20 54 24 58 24" stroke="#d32f2f" fill="none" />
    </g>
  ),
};

// ── DS18B20 one-wire temperature sensor ─────────────────────────────────────
function crc8(bytes: number[]) {
  let crc = 0;
  for (let b of bytes) {
    for (let i = 0; i < 8; i++) {
      const mix = (crc ^ b) & 1;
      crc >>= 1;
      if (mix) crc ^= 0x8c;
      b >>= 1;
    }
  }
  return crc;
}

type OWMode = 'idle' | 'rom' | 'match' | 'func' | 'send' | 'recv' | 'search-send' | 'search-recv';

class DS18B20 extends PinDevice {
  private mode: OWMode = 'idle';
  private fallT = 0;
  private driving = false;
  private ignoreUntil = 0;
  private tx: number[] = [];
  private lastSlot = false;
  private onSent: (() => void) | null = null;
  private rxByte = 0;
  private rxCount = 0;
  private rxBytes: number[] = [];
  private rxNeed = 0;
  private onReceived: ((bytes: number[]) => void) | null = null;
  private searchBit = 0;
  readonly rom: number[];
  private config = 0x7f;
  private th = 0x4b;
  private tl = 0x46;

  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly tempC: number, serial: number) {
    super(nodes, vcc, gnd, { inputs: ['DQ'], outputs: ['DQ'], openDrain: ['DQ'], vmin: 2.8 });
    const id = [0x28, serial & 0xff, (serial >> 8) & 0xff, (serial >> 16) & 0xff, 0x00, 0x00, 0x00];
    this.rom = [...id, crc8(id)];
  }

  private bitsOf(bytes: number[]) {
    return bytes.flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> i) & 1));
  }
  private romBit(i: number) {
    return (this.rom[i >> 3] >> (i & 7)) & 1;
  }
  private send(bits: number[], then: () => void) {
    this.tx = bits;
    this.mode = 'send';
    this.onSent = then;
  }
  private receive(count: number, then: (bytes: number[]) => void) {
    this.mode = 'recv';
    this.rxBytes = [];
    this.rxNeed = count;
    this.onReceived = then;
  }
  private scratchpad() {
    const bits = 9 + ((this.config >> 5) & 3);
    const raw = Math.round(this.tempC * 16) & ~((1 << (12 - bits)) - 1);
    const t = raw & 0xffff;
    const bytes = [t & 0xff, t >> 8, this.th, this.tl, this.config, 0xff, 0x0c, 0x10];
    return [...bytes, crc8(bytes)];
  }

  private slotEnded() {
    if (!this.lastSlot) return;
    this.lastSlot = false;
    const done = this.onSent;
    this.onSent = null;
    done?.();
  }

  protected onEdge(_pin: string, level: boolean) {
    const t = this.host.now();
    if (this.driving) return;
    if (level && t < this.ignoreUntil) return;
    if (!level) {
      this.fallT = t;
      const sending = this.mode === 'send' || this.mode === 'search-send';
      if (sending && this.tx.length) {
        const bit = this.tx.shift()!;
        if (!this.tx.length) this.lastSlot = true;
        if (bit === 0) {
          this.driving = true;
          this.drive('DQ', false);
          this.after(30e-6, () => {
            this.driving = false;
            this.ignoreUntil = this.host.now() + 2e-6;
            this.drive('DQ', 'z');
            this.flush();
            this.slotEnded();
          });
        }
      }
      return;
    }
    const width = t - this.fallT;
    if (width > 400e-6) {
      this.reset();
      return;
    }
    if (this.mode === 'send' || this.mode === 'search-send') {
      this.slotEnded();
      return;
    }
    this.bit(width < 30e-6 ? 1 : 0);
  }

  private reset() {
    this.mode = 'rom';
    this.tx = [];
    this.rxByte = this.rxCount = 0;
    this.lastSlot = false;
    this.after(30e-6, () => {
      this.driving = true;
      this.drive('DQ', false);
      this.flush();
      this.after(120e-6, () => {
        this.driving = false;
        this.ignoreUntil = this.host.now() + 2e-6;
        this.drive('DQ', 'z');
        this.flush();
      });
    });
  }

  private bit(b: number) {
    if (this.mode === 'search-recv') {
      if (b !== this.romBit(this.searchBit)) {
        this.mode = 'idle';
        return;
      }
      this.searchBit++;
      if (this.searchBit === 64) this.mode = 'func';
      else this.searchNext();
      return;
    }
    if (this.mode === 'idle') return;
    this.rxByte |= b << this.rxCount++;
    if (this.rxCount < 8) return;
    const byte = this.rxByte;
    this.rxByte = this.rxCount = 0;
    if (this.mode === 'recv') {
      this.rxBytes.push(byte);
      if (this.rxBytes.length === this.rxNeed) {
        const cb = this.onReceived;
        this.mode = 'idle';
        cb?.(this.rxBytes);
      }
      return;
    }
    if (this.mode === 'rom') this.romCommand(byte);
    else if (this.mode === 'func') this.function(byte);
  }

  private searchNext() {
    const b = this.romBit(this.searchBit);
    this.tx = [b, b ^ 1];
    this.mode = 'search-send';
    this.onSent = () => (this.mode = 'search-recv');
  }

  private romCommand(cmd: number) {
    if (cmd === 0x33) this.send(this.bitsOf(this.rom), () => (this.mode = 'func'));
    else if (cmd === 0x55) this.receive(8, (bytes) => (this.mode = bytes.every((b, i) => b === this.rom[i]) ? 'func' : 'idle'));
    else if (cmd === 0xcc) this.mode = 'func';
    else if (cmd === 0xf0) {
      this.searchBit = 0;
      this.searchNext();
    } else this.mode = 'idle';
  }

  private function(cmd: number) {
    if (cmd === 0xbe) this.send(this.bitsOf(this.scratchpad()), () => (this.mode = 'idle'));
    else if (cmd === 0x4e)
      this.receive(3, ([th, tl, cfg]) => {
        this.th = th;
        this.tl = tl;
        this.config = (cfg & 0x60) | 0x1f;
      });
    else if (cmd === 0xb4) this.send([1], () => (this.mode = 'idle'));
    else this.mode = 'idle'; // 0x44 convert completes instantly: read slots return 1
  }
}

const DS_PINS = ['GND', 'DQ', 'VDD'];
export const ds18b20: ComponentDef = {
  type: 'ds18b20',
  name: 'DS18B20 temperature sensor (1-Wire)',
  category: 'Sensors',
  description: 'Digital thermometer on a 1-Wire bus (needs a 4.7 kΩ pull-up on DQ, included on modules). Works with OneWire + DallasTemperature.',
  width: 40,
  height: 50,
  pins: DS_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: {
    temperature: { type: 'range', label: 'Temperature', default: 23.5, min: -55, max: 125, step: 0.0625, unit: '°C' },
    pullup: { type: 'boolean', label: 'Built-in 4.7 kΩ pull-up (module)', default: true },
    serial: { type: 'number', label: 'Serial number (ROM id)', default: 4660, min: 0, max: 16777215 },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, DS_PINS);
    ctx.add(new Resistor(n.VDD, n.GND, 50000));
    if (part.props.pullup) ctx.add(new Resistor(n.DQ, n.VDD, 4700));
    ctx.add(new DS18B20(n, n.VDD, n.GND, part.props.temperature, part.props.serial));
  },
  Render: ({ part }) => (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 32 V50`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <path d="M6 33 V16 Q6 4 20 4 Q34 4 34 16 V33 Z" fill="#232323" />
      <text x={20} y={18} fontSize={4.5} fill="#ddd" textAnchor="middle">DS18B20</text>
      <text x={20} y={27} fontSize={4.5} fill="#9fd0ff" textAnchor="middle">{part.props.temperature}°C</text>
    </g>
  ),
};

// ── MQ gas sensor family ────────────────────────────────────────────────────
const mq = (model: string, gas: string) =>
  sensorModule({
    type: `mq${model}`,
    name: `MQ-${model} ${gas} sensor`,
    description: `Heated gas sensor module for ${gas}: AO rises with concentration; DO goes low above the threshold.`,
    quantity: { label: 'Concentration', unit: ' ppm', min: 10, max: 10000, default: 100, step: 10 },
    analog: (ppm) => 0.1 + 0.85 * Math.log10(ppm / 10) / 3,
    digital: (ppm, th) => ppm > th,
    activeLow: true,
    color: '#455a64',
  });

export const MQ_SENSORS: ComponentDef[] = [
  mq('3', 'alcohol'),
  mq('4', 'methane / CNG'),
  mq('5', 'LPG / natural gas'),
  mq('6', 'LPG / butane'),
  mq('7', 'carbon monoxide'),
  mq('8', 'hydrogen'),
  mq('9', 'CO / flammable gas'),
  mq('135', 'air quality (NH₃, NOx, CO₂, benzene)'),
];

export const lm393Proximity = sensorModule({
  type: 'ir-proximity-lm393',
  name: 'IR proximity sensor (LM393)',
  description: 'Reflective IR sensor with LM393 comparator: DO goes low when an object is within range (set by the trimmer).',
  quantity: { label: 'Object distance', unit: ' cm', min: 0, max: 30, default: 20 },
  digital: (d, th) => d < th,
  activeLow: true,
  color: '#263238',
});

export const BUS_DEVICES: ComponentDef[] = [pca9685, ads1115, bmp280, bme280, bmp180, hx711, ds18b20, ...MQ_SENSORS, lm393Proximity];
