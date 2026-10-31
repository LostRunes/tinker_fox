// Sensor wave 7: US-100 (pulse or UART), TOF10120 (UART + I²C), Benewake TF-Luna / TFMini-S
// LiDARs, LD2410 / LD2420 presence radars, HB100 / CDM324 Doppler radars, Sharp GP2Y0E03,
// MP-4 methane, TCS3200 colour-to-frequency, GY-25 tilt module and a pulse coin acceptor.
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice } from '../../sim/device';
import { Ratiometric } from '../../sim/devices';
import { type Element, Resistor, type Stamper } from '../../sim/solver';
import { Board, FONT, Ultrasonic, headerPins, nodesOf, sensorModule } from './sensors';
import { clamp, range } from './sensors-i2c';
import { UartDevice } from './uart';
import { LEG } from '../common';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

function simpleDef(o: { type: string; name: string; description: string; pins: string[]; labels?: Record<string, string>; props?: ComponentDef['props']; color: string; summary: (p: Record<string, any>) => string; build: (ctx: ElecContext, n: N, p: Record<string, any>) => void }): ComponentDef {
  const width = Math.max(60, o.pins.length * 10 + 20);
  return {
    type: o.type,
    name: o.name,
    category: 'Sensors',
    description: o.description,
    width,
    height: 50,
    pins: headerPins(o.pins, 10, 50, o.labels),
    props: o.props,
    electrical(ctx, part) {
      o.build(ctx, nodesOf(ctx, o.pins), part.props);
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

// ── US-100 (UART mode) ──────────────────────────────────────────────────────
class US100Uart extends UartDevice {
  constructor(n: N, vcc: number, gnd: number, readonly cm: number, readonly temp: number) {
    super(n, vcc, gnd, 'ECHO', 'TRIG', 9600);
  }
  protected onByte(b: number) {
    if (b === 0x55) {
      const mm = clamp(Math.round(this.cm * 10), 0, 0xffff);
      this.after(0.03, () => this.send([mm >> 8, mm & 0xff]));
    } else if (b === 0x50) this.after(0.005, () => this.send([clamp(Math.round(this.temp + 45), 0, 255)]));
  }
}

// ── TOF10120 (UART ASCII stream + I²C) ──────────────────────────────────────
class TOF10120 extends UartDevice implements I2CTarget {
  private ptr = 0;
  private pos = 0;
  constructor(n: N, vcc: number, gnd: number, readonly mm: number) {
    super(n, vcc, gnd, 'RXD', 'TXD', 9600);
    this.i2c = this;
    this.bus = { ...this.bus, i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [0x52];
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.1, () => this.stream());
  }
  private stream() {
    if (!this.powered) return;
    this.send(`${Math.round(this.mm)}mm\r\n`);
    this.after(0.1, () => this.stream());
  }
  i2cStart(_a: number, write: boolean) {
    if (!write) this.pos = 0;
  }
  i2cWrite(b: number) {
    this.ptr = b;
    return true;
  }
  i2cRead() {
    const mm = clamp(Math.round(this.mm), 0, 0xffff);
    const v = this.ptr === 0x00 ? [mm >> 8, mm & 0xff][this.pos] : 0;
    this.pos++;
    return v ?? 0;
  }
}

// ── Benewake TF-Luna / TFMini-S (9-byte frames at 100 Hz, 115200 baud) ──────
class Benewake extends UartDevice {
  constructor(n: N, vcc: number, gnd: number, readonly cm: number, readonly strength: number, readonly temp: number) {
    super(n, vcc, gnd, 'RXD', 'TXD', 115200);
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.01, () => this.frame());
  }
  private frame() {
    if (!this.powered) return;
    const d = clamp(Math.round(this.cm), 0, 0xffff);
    const s = clamp(Math.round(this.strength), 0, 0xffff);
    const t = clamp(Math.round((this.temp + 256) * 8), 0, 0xffff);
    const bytes = [0x59, 0x59, d & 0xff, d >> 8, s & 0xff, s >> 8, t & 0xff, t >> 8];
    this.send([...bytes, bytes.reduce((a, b) => a + b, 0) & 0xff]);
    this.after(0.01, () => this.frame());
  }
}

// ── Presence radars (digital OUT) ───────────────────────────────────────────
class PresenceOut extends PinDevice {
  constructor(n: N, vcc: number, gnd: number, readonly present: boolean) {
    super(n, vcc, gnd, { outputs: ['OUT'], vmin: 4.5, rout: 100 });
  }
  protected onPower(on: boolean) {
    if (on) {
      this.drive('OUT', this.present);
      this.flush();
    }
  }
}

// ── Doppler radar IF output ─────────────────────────────────────────────────
class DopplerIf implements Element {
  dynamic = true;
  maxDt: number;
  constructor(
    readonly out: number,
    readonly gnd: number,
    readonly hz: number,
    readonly amp: number,
  ) {
    this.maxDt = hz > 0 ? 1 / (hz * 40) : 0.01;
  }
  stamp(s: Stamper) {
    s.source(this.out, this.gnd, this.hz > 0 ? this.amp * Math.sin(2 * Math.PI * this.hz * s.t) : 0, 1000);
  }
}

// ── Sharp GP2Y0E03 (analog + I²C) ───────────────────────────────────────────
class GP2Y0E03 extends PinDevice implements I2CTarget {
  private ptr = 0;
  private first = true;
  constructor(n: N, vcc: number, gnd: number, readonly cm: number) {
    super(n, vcc, gnd, { vmin: 2.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [0x40];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
    }
    return true;
  }
  i2cRead() {
    // Distance (cm) = (hi << 4 | lo) / 16 / 2^shift, shift register 0x35 = 2.
    const v = clamp(Math.round(this.cm * 64), 0, 0xfff);
    const r = this.ptr;
    this.ptr = (this.ptr + 1) & 0xff;
    if (r === 0x5e) return v >> 4;
    if (r === 0x5f) return v & 0x0f;
    if (r === 0x35) return 2;
    return 0;
  }
}

// ── TCS3200 colour-to-frequency ─────────────────────────────────────────────
class TCS3200 extends PinDevice {
  private out = false;
  private running = false;
  constructor(n: N, vcc: number, gnd: number, readonly rgb: [number, number, number], readonly bright: number) {
    super(n, vcc, gnd, { inputs: ['S0', 'S1', 'S2', 'S3', 'OE'], outputs: ['OUT'], vmin: 2.7, rout: 100 });
  }
  /** Output frequency (Hz) for the selected filter and frequency scaling. */
  private freq() {
    const scale = this.level('S0') ? (this.level('S1') ? 1 : 0.2) : this.level('S1') ? 0.02 : 0;
    if (!scale || this.levels.get('OE') === true) return 0;
    const [r, g, b] = this.rgb.map((c) => (c / 255) * this.bright);
    const s2 = this.level('S2');
    const s3 = this.level('S3');
    const x = !s2 && !s3 ? r : !s2 && s3 ? b : s2 && !s3 ? (r + g + b) / 3 + 0.05 : g;
    // ~500 kHz at full scale for a fully lit channel, plus a small dark frequency.
    return scale * (500_000 * clamp(x, 0, 1) + 200);
  }
  protected onPower(on: boolean) {
    if (on && !this.running) {
      this.running = true;
      this.toggle();
    }
  }
  private toggle() {
    if (!this.powered) {
      this.running = false;
      return;
    }
    const f = this.freq();
    if (f <= 0) {
      this.drive('OUT', this.levels.get('OE') === true ? 'z' : false);
      this.flush();
      this.after(0.001, () => this.toggle());
      return;
    }
    this.out = !this.out;
    this.drive('OUT', this.out);
    this.flush();
    this.after(0.5 / f, () => this.toggle());
  }
}

// ── GY-25 tilt module (UART 115200) ─────────────────────────────────────────
class GY25 extends UartDevice {
  private cmd: number[] = [];
  private streaming = false;
  constructor(n: N, vcc: number, gnd: number, readonly ypr: [number, number, number]) {
    super(n, vcc, gnd, 'RX', 'TX', 115200);
  }
  private frame() {
    const w = this.ypr.map((v) => clamp(Math.round(v * 100), -32768, 32767) & 0xffff);
    this.send([0xaa, ...w.flatMap((x) => [x >> 8, x & 0xff]), 0x55]);
  }
  private stream() {
    if (!this.powered || !this.streaming) return;
    this.frame();
    this.after(0.01, () => this.stream());
  }
  protected onByte(b: number) {
    if (b === 0xa5) {
      this.cmd = [b];
      return;
    }
    if (this.cmd[0] !== 0xa5) return;
    this.cmd = [];
    if (b === 0x51) this.frame();
    else if (b === 0x52 && !this.streaming) {
      this.streaming = true;
      this.stream();
    }
  }
}

// ── Coin acceptor (pulse output) ────────────────────────────────────────────
class CoinAcceptor extends PinDevice {
  constructor(n: N, vcc: number, gnd: number, readonly st: { handled: number }, readonly inserted: number, readonly pulses: number) {
    super(n, vcc, gnd, { outputs: ['COIN'], openDrain: ['COIN'], vmin: 9 });
  }
  protected onPower(on: boolean) {
    if (!on || this.inserted <= this.st.handled) return;
    // Each newly inserted coin sends `pulses` 50 ms low pulses on the open-collector COIN line.
    const coins = this.inserted - this.st.handled;
    this.st.handled = this.inserted;
    let t = 0.05;
    for (let c = 0; c < coins; c++) {
      for (let p = 0; p < this.pulses; p++) {
        this.after(t, () => {
          this.drive('COIN', false);
          this.flush();
        });
        this.after(t + 0.05, () => {
          this.drive('COIN', 'z');
          this.flush();
        });
        t += 0.1;
      }
      t += 0.2;
    }
  }
}

// ── Part definitions ────────────────────────────────────────────────────────
export const SENSORS_WAVE7: ComponentDef[] = [
  simpleDef({
    type: 'us-100',
    name: 'US-100 ultrasonic sensor',
    description: 'Temperature-compensated ranger. Jumper off: HC-SR04 timing on TRIG/ECHO. Jumper on: UART at 9600 baud — send 0x55 for distance (2 bytes, mm) or 0x50 for temperature (byte − 45 °C); TRIG is then TX and ECHO is RX.',
    pins: ['VCC', 'TRIG', 'ECHO', 'GND'],
    labels: { TRIG: 'Trig / TX', ECHO: 'Echo / RX' },
    props: {
      distance: range('Distance', 100, 2, 450, 1, 'cm'),
      temperature: range('Temperature', 25, -20, 70, 1, '°C'),
      mode: { type: 'select', label: 'Mode jumper', default: 'pulse', options: [option('pulse', 'Off: pulse (HC-SR04)'), option('uart', 'On: UART')] },
    },
    color: '#1d5aa8',
    summary: (p) => `${p.distance} cm ${p.mode === 'uart' ? 'UART' : ''}`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      if (p.mode === 'uart') ctx.add(new US100Uart(n, n.VCC, n.GND, p.distance, p.temperature));
      else ctx.add(new Ultrasonic(n, n.VCC, n.GND, p.distance, 2.4));
    },
  }),
  simpleDef({
    type: 'tof10120',
    name: 'TOF10120 laser ranger',
    description: '10–180 cm laser time-of-flight sensor: streams "123mm" lines at 9600 baud and also answers on I²C (0x52, register 0x00 = distance in mm, big-endian).',
    pins: ['GND', 'VCC', 'RXD', 'TXD', 'SDA', 'SCL'],
    props: { distance: range('Distance', 250, 100, 1800, 1, 'mm') },
    color: '#212121',
    summary: (p) => `${p.distance} mm`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      ctx.add(new TOF10120(n, n.VCC, n.GND, p.distance));
    },
  }),
  ...(
    [
      ['tf-luna', 'Benewake TF-Luna LiDAR', '0.2–8 m single-point LiDAR'],
      ['tfmini-s', 'Benewake TFMini-S / TFMini Plus LiDAR', '0.1–12 m LiDAR (Plus is IP65)'],
    ] as const
  ).map(([type, name, what]) =>
    simpleDef({
      type,
      name,
      description: `${what}: 9-byte frames (59 59, distance cm, strength, temperature, checksum) at 100 Hz and 115200 baud. Read them with a hardware serial port (e.g. Mega Serial1) or the TFMPlus / TFLI2C libraries' UART examples.`,
      pins: ['VCC', 'RXD', 'TXD', 'GND'],
      props: { distance: range('Distance', 150, 10, 1200, 1, 'cm'), strength: range('Signal strength', 2000, 0, 65535, 1, ''), temperature: range('Chip temperature', 40, -20, 70, 1, '°C') },
      color: '#212121',
      summary: (p) => `${p.distance} cm`,
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 70));
        ctx.add(new Benewake(n, n.VCC, n.GND, p.distance, p.strength, p.temperature));
      },
    }),
  ),
  ...(
    [
      ['ld2410', 'HLK-LD2410 24 GHz presence radar', 'Detects moving and static humans (even sitting still)'],
      ['ld2420', 'HLK-LD2420 24 GHz micro-motion radar', 'Detects micro-motion presence'],
    ] as const
  ).map(([type, name, what]) =>
    simpleDef({
      type,
      name,
      description: `${what}: OUT goes high while someone is present. Its UART engineering frames (256000/115200 baud) are not modelled. Needs 5 V.`,
      pins: ['VCC', 'GND', 'TX', 'RX', 'OUT'],
      props: { present: { type: 'boolean', label: 'Person present', default: false } },
      color: '#1b5e20',
      summary: (p) => (p.present ? 'PRESENT' : 'empty'),
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 70));
        ctx.add(new PresenceOut(n, n.VCC, n.GND, !!p.present));
      },
    }),
  ),
  ...(
    [
      ['hb100', 'HB100 10.525 GHz Doppler radar', 19.49, '10.525 GHz: 19.49 Hz per km/h'],
      ['cdm324', 'CDM324 24 GHz Doppler radar', 44.7, '24.125 GHz: 44.7 Hz per km/h'],
    ] as const
  ).map(([type, name, hzPerKmh, what]) =>
    simpleDef({
      type,
      name,
      description: `Motion/speed radar (${what}): the IF output is a tiny sine (a few mV) at the Doppler frequency — amplify it (op-amp ×100…1000) and count the frequency (FreqMeasure / pulseIn).`,
      pins: ['VCC', 'GND', 'IF'],
      props: { speed: range('Target speed', 10, 0, 200, 0.5, 'km/h'), amplitude: range('IF amplitude', 5, 0, 100, 0.5, 'mV') },
      color: '#c9a74a',
      summary: (p) => `${p.speed} km/h`,
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 125));
        ctx.add(new DopplerIf(n.IF, n.GND, p.speed * hzPerKmh, p.amplitude / 1000));
      },
    }),
  ),
  simpleDef({
    type: 'gp2y0e03',
    name: 'Sharp GP2Y0E03 IR rangefinder (4–50 cm)',
    description: 'Digital IR distance sensor: analog VOUT falls from ≈ 2.2 V at 4 cm to ≈ 0.55 V at 50 cm, and I²C (0x40): distance = ((reg 0x5E << 4) | reg 0x5F) / 16 / 4 cm.',
    pins: ['VCC', 'GND', 'VOUT', 'SDA', 'SCL', 'GPIO1'],
    props: { distance: range('Distance', 20, 4, 50, 0.1, 'cm') },
    color: '#212121',
    summary: (p) => `${p.distance} cm`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 120));
      const d = clamp(p.distance, 4, 50);
      const v = 2.2 - ((d - 4) / 46) * (2.2 - 0.55);
      ctx.add(new Ratiometric(n.VOUT, n.GND, n.VCC, v / 3.3, 200));
      ctx.add(new GP2Y0E03(n, n.VCC, n.GND, d));
    },
  }),
  sensorModule({
    type: 'mp-4',
    name: 'MP-4 methane / combustible gas sensor',
    description: 'Natural-gas (methane) MOX module: AO rises with concentration (300–10 000 ppm); DO goes low above the trimmer threshold.',
    quantity: { label: 'Methane', unit: ' ppm', min: 300, max: 10000, default: 500, step: 10 },
    analog: (ppm) => 0.1 + (0.85 * Math.log10(ppm / 300)) / Math.log10(10000 / 300),
    digital: (ppm, th) => ppm > th,
    activeLow: true,
    color: '#455a64',
  }),
  simpleDef({
    type: 'tcs3200',
    name: 'TCS3200 colour sensor (GY-31)',
    description: 'Colour-to-frequency converter: S2/S3 pick the filter (LL red, LH blue, HL clear, HH green), S0/S1 the output scale (HL 20 %, HH 100 %). OUT is a square wave whose frequency rises with that colour — measure it with pulseIn. OE low enables.',
    pins: ['S0', 'S1', 'S2', 'S3', 'OUT', 'OE', 'VCC', 'GND'],
    props: { red: range('Red', 200, 0, 255, 1, ''), green: range('Green', 60, 0, 255, 1, ''), blue: range('Blue', 30, 0, 255, 1, ''), brightness: range('Light level', 0.5, 0.05, 1, 0.01, '') },
    color: '#1b1b1b',
    summary: (p) => `${p.red}/${p.green}/${p.blue}`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 2000));
      ctx.add(new TCS3200(n, n.VCC, n.GND, [p.red, p.green, p.blue], p.brightness));
    },
  }),
  simpleDef({
    type: 'gy-25',
    name: 'GY-25 tilt module (MPU6050 + MCU)',
    description: 'Outputs fused yaw/pitch/roll over UART (115200 baud): send A5 52 for continuous 8-byte frames (AA, yaw, pitch, roll as int16 ×100, 55) or A5 51 for one frame.',
    pins: ['VCC', 'RX', 'TX', 'GND'],
    props: { yaw: range('Yaw', 0, -180, 180, 0.1, '°'), pitch: range('Pitch', 0, -90, 90, 0.1, '°'), roll: range('Roll', 0, -180, 180, 0.1, '°') },
    color: '#1d5aa8',
    summary: (p) => `${p.yaw}/${p.pitch}/${p.roll}°`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 300));
      ctx.add(new GY25(n, n.VCC, n.GND, [p.yaw, p.pitch, p.roll]));
    },
  }),
  simpleDef({
    type: 'coin-acceptor',
    name: 'Coin acceptor (programmable, pulse output)',
    description: 'Multi-coin validator on 12 V: each accepted coin sends its programmed number of 50 ms low pulses on COIN (open collector — use INPUT_PULLUP). Raise "Coins inserted" to drop coins.',
    pins: ['DC12V', 'COIN', 'GND', 'COUNTER'],
    props: { inserted: range('Coins inserted', 0, 0, 100, 1, ''), pulses: range('Pulses per coin', 1, 1, 20, 1, '') },
    color: '#455a64',
    summary: (p) => `${p.inserted} coins`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.DC12V, n.GND, 200));
      const st = ctx.state('coins', () => ({ handled: 0 }));
      ctx.add(new CoinAcceptor({ ...n, VCC: n.DC12V }, n.DC12V, n.GND, st, Math.round(p.inserted), Math.round(p.pulses)));
    },
  }),
];
