// Batch 12: Waveshare TOFSense laser ranger, YDLIDAR X2, PMW3901 optical flow, AS7262/AS7263
// spectral sensor, VS1053 codec, USB↔RS485 adapter, RepRap Discount Smart Controller and the
// bare 40 kHz ultrasonic transducer pair.
import type { ComponentDef } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { type Element, Resistor, type Stamper, at } from '../../sim/solver';
import { HD44780 } from '../../sim/hd44780';
import { FONT, nodesOf } from './sensors';
import { simpleDef } from './batch9';
import { Terminal, TerminalView, Transcript, UartDevice, sendFromProp } from './uart';
import { Encoder } from './sensors5';
import { LcdParallel, LcdScreen } from './displays';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const range = (label: string, def: number, min: number, max: number, step: number, unit: string) => ({ type: 'range' as const, label, default: def, min, max, step, unit });

// ── Waveshare TOFSense laser range sensor ──────────────────────────────────
class TofSense extends UartDevice {
  constructor(n: N, readonly mm: number, readonly maxMm: number, readonly id: number) {
    super(n, n.VCC, n.GND, 'RX', 'TX', 921_600, { vmin: 3.7 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.05, () => this.frame());
  }
  private frame() {
    if (!this.powered) return;
    const t = Math.round(this.host.now() * 1000) >>> 0;
    const ok = this.mm <= this.maxMm;
    const d = ok ? Math.round(this.mm) : 0;
    const sig = ok ? clamp(Math.round(40_000 / Math.max(0.1, this.mm / 1000)), 0, 65_535) : 0;
    const f = [0x57, 0x00, 0xff, this.id, t & 0xff, (t >> 8) & 0xff, (t >> 16) & 0xff, (t >>> 24) & 0xff, d & 0xff, (d >> 8) & 0xff, (d >> 16) & 0xff, ok ? 0 : 1, sig & 0xff, sig >> 8, 0xff];
    f.push(f.reduce((a, b) => a + b, 0) & 0xff);
    this.send(f);
    this.after(0.1, () => this.frame());
  }
}
const tofSense = simpleDef({
  type: 'tofsense',
  name: 'Waveshare TOFSense laser range sensor (UART)',
  description: 'Laser time-of-flight ranger streaming 16-byte frames at 921 600 baud, 10 Hz: 57 00 FF id, uptime ms (u32), distance in mm (u24), status (0 = valid), signal strength (u16), 0xFF, checksum (sum of the first 15 bytes). Use a hardware UART (Mega Serial1, ESP32).',
  pins: ['VCC', 'GND', 'TX', 'RX'],
  color: '#212121',
  props: {
    distance: range('Distance', 1500, 10, 25_000, 1, 'mm'),
    model: { type: 'select', label: 'Range', default: '5000', options: [option('5000', 'TOFSense (5 m)'), option('15000', 'TOFSense-F (15 m)'), option('25000', 'TOFSense-F2 (25 m)')] },
    id: range('Module id', 0, 0, 255, 1, ''),
  },
  summary: (p) => `${(p.distance / 1000).toFixed(2)} m`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 50));
    ctx.add(new TofSense(n, p.distance, Number(p.model), Number(p.id)));
  },
});

// ── YDLIDAR X2 ─────────────────────────────────────────────────────────────
class YdLidarX2 extends UartDevice {
  private angle = 0;
  constructor(n: N, readonly room: (deg: number) => number, readonly hz: number) {
    super(n, n.VCC, n.GND, 'RX', 'TX', 115_200, { inputs: ['M_SCTR'], vmin: 4.5, pullUps: { M_SCTR: 10_000 } });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.02, () => this.packet(true));
  }
  private packet(start: boolean) {
    if (!this.powered) return;
    const perRev = Math.round(3000 / this.hz);
    const step = 360 / perRev;
    const count = start ? 1 : 40;
    const angles = Array.from({ length: count }, (_, i) => (this.angle + i * step) % 360);
    const samples = angles.map((a) => clamp(Math.round(this.room(a) * 4), 0, 0xffff));
    const enc = (a: number) => ((Math.round(a * 64) << 1) | 1) & 0xffff;
    const fsa = enc(angles[0]);
    const lsa = enc(angles[count - 1]);
    const ctLsn = (start ? 1 : 0) | (count << 8);
    let cs = 0x55aa ^ fsa ^ lsa ^ ctLsn;
    for (const s of samples) cs ^= s;
    const bytes = [0xaa, 0x55, start ? 1 : 0, count, fsa & 0xff, fsa >> 8, lsa & 0xff, lsa >> 8, cs & 0xff, cs >> 8, ...samples.flatMap((s) => [s & 0xff, s >> 8])];
    // The motor stops (and the stream with it) while M_SCTR is held low.
    if (this.level('M_SCTR') || !this.levels.has('M_SCTR')) this.send(bytes);
    const before = this.angle;
    this.angle = (this.angle + (start ? 0 : count * step)) % 360;
    const wrapped = !start && this.angle < before;
    this.after(count / 3000, () => this.packet(wrapped));
  }
}
const ydlidar = simpleDef({
  type: 'ydlidar-x2',
  name: 'YDLIDAR X2 360° LiDAR',
  description: 'Triangulation 2D LiDAR for ROS (8 m, 3000 samples/s, ~7 Hz): 115 200 baud packets AA 55 CT LSN FSA LSA CS + LSN samples, distance = Si / 4 mm, angle = FSA / 128 ° (bit 0 set), XOR checksum; CT = 1 marks the start of a revolution. The room is a ring of walls with one obstacle. Angles are the raw ones (no near-range correction).',
  pins: ['VCC', 'GND', 'TX', 'M_SCTR'],
  color: '#212121',
  props: {
    wall: range('Distance to walls', 2000, 120, 8000, 10, 'mm'),
    objAngle: range('Obstacle bearing', 90, 0, 359, 1, '°'),
    objWidth: range('Obstacle width', 10, 0, 90, 1, '°'),
    objDistance: range('Obstacle distance', 500, 120, 8000, 10, 'mm'),
    hz: range('Scan frequency', 7, 5, 8, 0.5, 'Hz'),
  },
  summary: (p) => `X2 · ${p.hz} Hz`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 15));
    const room = (deg: number) => {
      const d = Math.abs(((deg - p.objAngle + 540) % 360) - 180);
      return d <= p.objWidth / 2 ? p.objDistance : p.wall;
    };
    ctx.add(new YdLidarX2(n, room, p.hz));
  },
});

// ── PMW3901 optical flow ───────────────────────────────────────────────────
class Pmw3901 extends PinDevice implements SPITarget {
  private readonly reg = new Uint8Array(128);
  private addr = -1;
  private write = false;
  private last = 0;
  private acc = [0, 0];
  private latched = [0, 0];
  constructor(n: N, readonly vx: number, readonly vy: number) {
    super(n, n.VCC, n.GND, { inputs: ['CS'], vmin: 3 });
    this.spi = this;
    this.bus = { spi: { mosi: n.MOSI, sck: n.SCK, miso: n.MISO } };
  }
  protected onPower(on: boolean) {
    if (on) this.last = this.host.now();
  }
  protected onEdge(pin: string) {
    if (pin === 'CS') this.addr = -1;
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  private read(a: number) {
    if (a === 0x00) return 0x49;
    if (a === 0x5f) return 0xb6;
    if (a === 0x02) {
      const now = this.host.now();
      const dt = now - this.last;
      this.last = now;
      this.acc[0] += this.vx * dt;
      this.acc[1] += this.vy * dt;
      this.latched = this.acc.map((v) => clamp(Math.trunc(v), -32768, 32767));
      this.acc = this.acc.map((v, i) => v - this.latched[i]);
      return this.latched[0] || this.latched[1] ? 0x80 : 0x00;
    }
    if (a >= 0x03 && a <= 0x06) {
      const v = this.latched[(a - 0x03) >> 1] & 0xffff;
      return a & 1 ? v & 0xff : v >> 8;
    }
    return this.reg[a];
  }
  spiTransfer(b: number) {
    if (this.addr < 0) {
      this.addr = b & 0x7f;
      this.write = (b & 0x80) !== 0;
      return 0;
    }
    if (this.write) {
      this.reg[this.addr] = b;
      if (this.addr === 0x3a && b === 0x5a) this.acc = [0, 0];
      return 0;
    }
    return this.read(this.addr);
  }
}
const pmw3901 = simpleDef({
  type: 'pmw3901',
  name: 'Optical flow sensor V1.0 (PMW3901)',
  description: 'Drone position-hold sensor (SPI mode 3): reading MOTION (0x02) latches the X/Y counts accumulated since the previous read into DELTA_X/Y (0x03–0x06). Product id 0x49. Set the apparent motion in counts per second. Works with the Bitcraze PMW3901 library (readMotionCount).',
  pins: ['VCC', 'GND', 'SCK', 'MOSI', 'MISO', 'CS'],
  color: '#6a1b9a',
  props: { vx: range('Motion X', 200, -5000, 5000, 1, 'counts/s'), vy: range('Motion Y', -100, -5000, 5000, 1, 'counts/s') },
  summary: (p) => `flow ${p.vx}, ${p.vy}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 300));
    ctx.add(new Pmw3901(n, p.vx, p.vy));
  },
});

// ── AS7262 / AS7263 spectral sensor ────────────────────────────────────────
const SPECTRA: Record<string, { id: number; bands: string[] }> = {
  AS7262: { id: 0x3e, bands: ['450 nm violet', '500 nm blue', '550 nm green', '570 nm yellow', '600 nm orange', '650 nm red'] },
  AS7263: { id: 0x3f, bands: ['610 nm (R)', '680 nm (S)', '730 nm (T)', '760 nm (U)', '810 nm (V)', '860 nm (W)'] },
};
class As726x extends PinDevice implements I2CTarget {
  private readonly v = new Uint8Array(0x40);
  private ptr = 0;
  private first = false;
  private rxValid = false;
  private readBuf = 0;
  private pending = -1;
  private token = 0;
  constructor(n: N, readonly id: number, readonly cal: number[], readonly temp: number) {
    super(n, n.VCC, n.GND, { vmin: 2.7 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.defaults();
  }
  private defaults() {
    this.v.fill(0);
    this.v[0x00] = 0x40; // DEVICE_TYPE
    this.v[0x01] = this.id; // HW_VERSION: 0x3E AS7262, 0x3F AS7263
    this.v[0x04] = 0x08;
    this.v[0x05] = 0xff;
    this.v[0x06] = clamp(Math.round(this.temp), 0, 255);
  }
  addresses() {
    return [0x49];
  }
  i2cStart(_a: number, write: boolean) {
    this.first = write;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      this.ptr = b;
      return true;
    }
    if (this.ptr === 0x01) this.virtualWrite(b);
    return true;
  }
  i2cRead() {
    if (this.ptr === 0x00) return this.rxValid ? 0x01 : 0x00; // TX_VALID stays clear: writes are taken at once
    if (this.ptr === 0x02) {
      this.rxValid = false;
      return this.readBuf;
    }
    return 0;
  }
  private virtualWrite(b: number) {
    if (this.pending >= 0) {
      this.setVirtual(this.pending, b);
      this.pending = -1;
    } else if (b & 0x80) this.pending = b & 0x7f;
    else {
      this.readBuf = this.v[b & 0x3f];
      this.rxValid = true;
    }
  }
  private setVirtual(a: number, b: number) {
    if (a === 0x04) {
      if (b & 0x80) {
        this.defaults();
        return;
      }
      this.v[0x04] = b;
      const mode = (b >> 2) & 3;
      const tok = ++this.token;
      if (mode >= 2) {
        // Mode 2 (continuous) and 3 (one-shot) need two integration periods for all six channels.
        const period = Math.max(1, this.v[0x05]) * 2.8e-3 * 2;
        const tick = () => {
          if (tok !== this.token) return;
          this.latch();
          this.v[0x04] |= 0x02;
          if (mode === 2) this.after(period, tick);
        };
        this.after(period, tick);
      }
      return;
    }
    if (a < 0x08) this.v[a] = b;
  }
  private latch() {
    const gain = [1, 3.7, 16, 64][(this.v[0x04] >> 4) & 3];
    const ms = Math.max(1, this.v[0x05]) * 2.8;
    const dv = new DataView(this.v.buffer);
    this.cal.forEach((c, i) => {
      const raw = clamp(Math.round((c * gain * ms) / 22), 0, 65_535);
      this.v[0x08 + 2 * i] = raw >> 8;
      this.v[0x09 + 2 * i] = raw & 0xff;
      dv.setFloat32(0x14 + 4 * i, c, false);
    });
  }
}
const as726x = simpleDef({
  type: 'as726x',
  name: 'AS726X spectral sensor (SparkFun AS7262 / AS7263)',
  description: '6-channel spectral sensor (visible AS7262 or near-IR AS7263) on I²C 0x49 behind a virtual-register interface (STATUS / WRITE / READ). Measurements: gain, integration time × 2.8 ms, one-shot or continuous, raw counts and calibrated µW/cm² floats. Works with the SparkFun AS726X library (takeMeasurements, getCalibrated…).',
  pins: ['3V3', 'GND', 'SDA', 'SCL', 'INT'],
  color: '#c62828',
  props: {
    chip: { type: 'select', label: 'Sensor', default: 'AS7262', options: [option('AS7262', 'AS7262 (visible)'), option('AS7263', 'AS7263 (near-IR)')] },
    ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`ch${i}`, range(`Channel ${i + 1} irradiance`, 10 + 5 * i, 0, 1000, 0.1, 'µW/cm²')])),
    temperature: range('Die temperature', 28, 0, 85, 1, '°C'),
  },
  summary: (p) => String(p.chip),
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n['3V3'], n.GND, 300));
    const spec = SPECTRA[p.chip] ?? SPECTRA.AS7262;
    ctx.add(new As726x({ ...n, VCC: n['3V3'] }, spec.id, Array.from({ length: 6 }, (_, i) => p[`ch${i}`]), p.temperature));
  },
});

// ── VS1053 MP3 codec ────────────────────────────────────────────────────────
const SINE_FS = [44_100, 48_000, 32_000, 22_050, 24_000, 16_000, 11_025, 12_000];
class Vs1053 extends PinDevice implements SPITarget {
  readonly sci = new Uint16Array(16);
  private step = 0;
  private op = 0;
  private addr = 0;
  private val = 0;
  private sdi: number[] = [];
  private token = 0;
  level0 = 1.23;
  freq = 0;
  streamed = 0;
  constructor(n: N) {
    super(n, n.VCC, n.GND, { inputs: ['XCS', 'XDCS', 'XRESET'], outputs: ['DREQ'], vmin: 3, pullUps: { XRESET: 100_000 } });
    this.spi = this;
    this.bus = { spi: { mosi: n.SI, sck: n.SCLK, miso: n.SO } };
  }
  private reset() {
    this.sci.fill(0);
    this.sci[0x00] = 0x0800;
    this.sci[0x01] = 0x40; // SS_VER = 4 (VS1053)
    this.stopSine();
    this.drive('DREQ', false);
    this.after(1e-3, () => {
      this.drive('DREQ', true);
      this.flush();
    });
  }
  protected onPower(on: boolean) {
    if (on) this.reset();
  }
  protected stateKey() {
    return this.level0.toFixed(3);
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'XRESET') {
      if (high) this.reset();
      else {
        this.stopSine();
        this.drive('DREQ', false);
      }
      this.flush();
    } else if (pin === 'XCS') this.step = 0;
  }
  spiSelected() {
    return this.powered && (!this.levels.has('XRESET') || this.level('XRESET')) && (!this.level('XCS') || !this.level('XDCS'));
  }
  spiTransfer(b: number) {
    if (!this.level('XCS')) return this.sciByte(b);
    this.sdiByte(b);
    return 0;
  }
  private sciByte(b: number) {
    const s = this.step++;
    if (s === 0) this.op = b;
    else if (s === 1) this.addr = b & 15;
    else if (this.op === 0x03) return s === 2 ? this.sci[this.addr] >> 8 : this.sci[this.addr] & 0xff;
    else if (this.op === 0x02) {
      if (s === 2) this.val = b << 8;
      else if (s === 3) this.writeSci(this.addr, this.val | b);
    }
    return 0;
  }
  private writeSci(a: number, v: number) {
    if (a === 0x00 && v & 0x0004) {
      // SM_RESET: software reset, DREQ drops briefly.
      this.sci[0x00] = v & ~0x0004;
      this.stopSine();
      this.drive('DREQ', false);
      this.flush();
      this.after(1e-3, () => {
        this.drive('DREQ', true);
        this.flush();
      });
      return;
    }
    if (a !== 0x01) this.sci[a] = v;
  }
  private sdiByte(b: number) {
    this.sdi.push(b);
    if (this.sdi.length > 8) this.sdi.shift();
    const f = this.sdi;
    if (this.sci[0] & 0x0020 && f.length === 8 && f[4] === 0 && f[5] === 0 && f[6] === 0 && f[7] === 0) {
      if (f[0] === 0x53 && f[1] === 0xef && f[2] === 0x6e) {
        const n = f[3];
        this.startSine((SINE_FS[n >> 5] * (n & 31)) / 128);
        this.sdi = [];
        return;
      }
      if (f[0] === 0x45 && f[1] === 0x78 && f[2] === 0x69 && f[3] === 0x74) {
        this.stopSine();
        this.sdi = [];
        return;
      }
    }
    if (!(this.sci[0] & 0x0020)) this.streamed++;
  }
  private amplitude() {
    // SCI_VOL: 0.5 dB attenuation steps (left channel in the high byte) from ≈ 1 V peak.
    return Math.pow(10, -((this.sci[0x0b] >> 8) * 0.5) / 20);
  }
  private startSine(freq: number) {
    const tok = ++this.token;
    this.freq = freq;
    if (freq <= 0) return;
    // A DAC: 16 samples per cycle.
    let i = 0;
    const tick = () => {
      if (tok !== this.token) return;
      this.level0 = 1.23 + this.amplitude() * Math.sin((2 * Math.PI * i++) / 16);
      this.markChanged();
      this.flush();
      this.after(1 / (16 * freq), tick);
    };
    tick();
  }
  private stopSine() {
    this.token++;
    this.freq = 0;
    if (this.level0 !== 1.23) {
      this.level0 = 1.23;
      this.markChanged();
    }
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    s.source(this.nodes.GBUF, this.gnd, 1.23, 5);
    s.source(this.nodes.LOUT, this.gnd, this.level0, 30);
    s.source(this.nodes.ROUT, this.gnd, this.level0, 30);
  }
}
const vs1053 = simpleDef({
  type: 'vs1053',
  name: 'VS1053 MP3 decoder / recorder',
  category: 'Audio',
  description: 'Audio codec on SPI with two selects: XCS for the command registers (SCI: 02 addr hi lo / 03 addr), XDCS for the data stream (SDI); DREQ high = ready. The built-in sine test (SM_TESTS, 53 EF 6E n) plays Fs × (n & 31) / 128 on LOUT/ROUT around GBUF (1.23 V) at the SCI_VOL level. Compressed streams are accepted but not decoded. Works with Adafruit_VS1053 (begin, sineTest, setVolume).',
  pins: ['5V', 'GND', 'SCLK', 'SI', 'SO', 'XCS', 'XDCS', 'XRESET', 'DREQ', 'LOUT', 'ROUT', 'GBUF'],
  color: '#1d5aa8',
  summary: () => 'VS1053',
  build: (ctx, n) => {
    ctx.add(new Resistor(n['5V'], n.GND, 200));
    const dev = new Vs1053({ ...n, VCC: n['5V'] });
    ctx.add(dev);
    ctx.probe('sine', () => dev.freq);
    ctx.probe('streamed', () => dev.streamed);
  },
});

// ── USB ↔ RS485 adapter ────────────────────────────────────────────────────
/** Auto-direction RS-485 stage for a USB adapter: a 0 bit drives the pair; the receiver is muted while sending. */
class AutoRs485 extends PinDevice {
  private lastTx = -1;
  private last = '';
  constructor(n: N, vcc: number, gnd: number, readonly bit: number) {
    super(n, vcc, gnd, { inputs: ['TXD'], outputs: ['A', 'B', 'RXD'], vmin: 4, rout: 20, pullUps: { A: 4700 } });
  }
  protected onEdge(pin: string) {
    if (pin === 'TXD') this.lastTx = this.host.now();
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    if (this.powered) {
      const space = !this.level('TXD');
      this.drive('A', space ? false : 'z');
      this.drive('B', space ? true : 'z');
      const sending = this.lastTx >= 0 && this.host.now() - this.lastTx < 12 * this.bit;
      this.drive('RXD', sending ? true : at(v, this.nodes.A) - at(v, this.nodes.B) > 0.2);
    }
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    s.conductance(this.nodes.B, this.gnd, 1 / 4700);
  }
}
const BAUDS = ['1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200'];
const usbRs485: ComponentDef = {
  type: 'usb-rs485',
  name: 'USB ↔ RS485 adapter (PC terminal, FT232 / CH340)',
  category: 'Communication',
  description: 'PC-side RS-485 bus master: a serial terminal on your PC behind an auto-direction transceiver (screw terminals A, B, GND). Type in the inspector to send; replies from the bus appear on its screen. Use it to talk Modbus to RS-485 sensors or a MAX485 board.',
  width: 120,
  height: 70,
  pins: [{ id: 'A', x: 120, y: 20 }, { id: 'B', x: 120, y: 35 }, { id: 'GND', x: 120, y: 50 }],
  props: {
    baud: { type: 'select', label: 'Baud rate', default: '9600', options: BAUDS.map((b) => option(b)) },
    send: { type: 'send', label: 'Send to the bus', default: null },
    ending: { type: 'select', label: 'Line ending', default: '\n', options: [option('\n', 'Newline'), option('', 'None'), option('\r\n', 'CR+LF')] },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['A', 'B', 'GND']);
    const v5 = ctx.internal();
    const txd = ctx.internal();
    const rxd = ctx.internal();
    ctx.add({ stamp: (s: Stamper) => s.source(v5, n.GND, 5, 0.1) } as Element);
    const baud = parseInt(part.props.baud, 10);
    const st = ctx.state('term', () => ({ log: new Transcript(), lastId: 0 }));
    const term = new Terminal({ RXD: rxd, TXD: txd }, v5, n.GND, baud, st.log);
    ctx.add(term);
    ctx.add(new AutoRs485({ TXD: txd, RXD: rxd, A: n.A, B: n.B }, v5, n.GND, 1 / baud));
    sendFromProp(term, part.props.send, st, part.props.ending);
    ctx.view(() => ({ version: st.log.version, text: st.log.text }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={112} height={70} rx={4} fill="#37474f" />
      <rect x={-12} y={24} width={16} height={22} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <TerminalView id={part.id} x={8} y={6} w={96} h={50} lines={7} />
      <rect x={104} y={12} width={16} height={46} rx={2} fill="#2e7d32" />
      {['A', 'B', 'G'].map((p, i) => (
        <text key={p} x={112} y={22 + i * 15} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {p}
        </text>
      ))}
    </g>
  ),
};

// ── RepRap Discount Smart Controller ──────────────────────────────────────
const RRD_PINS = ['5V', 'GND', 'LCD_RS', 'LCD_EN', 'LCD_D4', 'LCD_D5', 'LCD_D6', 'LCD_D7', 'BTN_EN1', 'BTN_EN2', 'BTN_ENC', 'BEEPER', 'KILL'];
const reprapController: ComponentDef = {
  type: 'reprap-smart-controller',
  name: 'RepRap Discount Smart Controller (2004 LCD + encoder)',
  category: 'Displays',
  description: 'The classic RAMPS display (EXP1/EXP2 flattened to single pins): HD44780 20×4 LCD in 4-bit mode, a click encoder (EN1/EN2 quadrature with 10 kΩ pull-ups, ENC low while pressed), a piezo beeper and a kill button (KILL low while pressed). Its SD socket is not simulated. Works with LiquidCrystal and Marlin pin maps.',
  width: 200,
  height: 110,
  pins: RRD_PINS.map((id, i) => ({ id, x: 10 + i * 14, y: 110 })),
  props: {
    position: { type: 'range', label: 'Encoder position (detents)', default: 0, min: -100, max: 100, step: 1 },
    pressed: { type: 'boolean', label: 'Encoder pressed', default: false },
    kill: { type: 'boolean', label: 'Kill button pressed', default: false },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, RRD_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 400));
    const st = ctx.state('lcd', () => ({ lcd: null as HD44780 | null, enc: { position: part.props.position as number } }));
    const lcd = new LcdParallel({ RS: n.LCD_RS, E: n.LCD_EN, D0: n.GND, D1: n.GND, D2: n.GND, D3: n.GND, D4: n.LCD_D4, D5: n.LCD_D5, D6: n.LCD_D6, D7: n.LCD_D7 }, n['5V'], n.GND, 20, 4, st.lcd);
    st.lcd = lcd.lcd;
    ctx.add(lcd);
    ctx.add(new Encoder({ CLK: n.BTN_EN1, DT: n.BTN_EN2, SW: n.BTN_ENC }, n['5V'], n.GND, st.enc, part.props.position as number, !!part.props.pressed));
    ctx.add(new Resistor(n.KILL, n.GND, part.props.kill ? 10 : 1e9));
    ctx.add(new Resistor(n.BEEPER, n.GND, 2000));
    ctx.probe('beeper', (v) => (at(v, n.BEEPER) - at(v, n.GND) > 2.5 ? 1 : 0));
    ctx.view(() => ({ ...lcd.snapshot() }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={200} height={102} rx={4} fill="#1b1b1b" stroke="#000" />
      <rect x={8} y={8} width={150} height={60} rx={3} fill="#222" />
      <LcdScreen id={part.id} x={12} y={12} cols={20} rows={4} backlight="#4fc3f7" />
      <circle cx={180} cy={40} r={14} fill="#9e9e9e" stroke="#555" />
      <g transform={`rotate(${(part.props.position as number) * 18} 180 40)`}>
        <rect x={178.5} y={28} width={3} height={8} fill="#333" />
      </g>
      <circle cx={180} cy={80} r={6} fill={part.props.kill ? '#b71c1c' : '#e53935'} stroke="#7f0000" />
      <text x={180} y={96} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
        KILL
      </text>
      {RRD_PINS.map((p, i) => (
        <text key={p} x={10 + i * 14} y={104} fontSize={3.2} fill="#ccc" textAnchor="middle" fontFamily={FONT}>
          {p.replace('LCD_', '').replace('BTN_', '')}
        </text>
      ))}
    </g>
  ),
};

// ── 40 kHz ultrasonic transducers ──────────────────────────────────────────
const ULTRA_TX = new Set<UltraTx>();
/** Bare transmitter: remembers its drive voltage so receivers can hear it after the flight time. */
class UltraTx extends PinDevice {
  private readonly t = new Float64Array(1 << 16);
  private readonly v = new Float64Array(1 << 16);
  private head = 0;
  private count = 0;
  constructor(n: N) {
    super(n, n['+'], n['-'], {});
    ULTRA_TX.add(this);
  }
  detach() {
    super.detach();
    ULTRA_TX.delete(this);
  }
  update(v: Float64Array) {
    const now = this.host.now();
    const last = this.count ? this.t[(this.head - 1) & 0xffff] : -1;
    if (now > last) {
      this.t[this.head] = now;
      this.v[this.head] = at(v, this.nodes['+']) - at(v, this.nodes['-']);
      this.head = (this.head + 1) & 0xffff;
      this.count = Math.min(this.count + 1, 1 << 16);
    }
    return false;
  }
  /** Drive voltage at an earlier time (linear interpolation; 0 before the record starts). */
  valueAt(time: number) {
    if (!this.count) return 0;
    let lo = 0;
    let hi = this.count - 1;
    const idx = (k: number) => (this.head - this.count + k) & 0xffff;
    if (time < this.t[idx(0)]) return 0;
    if (time >= this.t[idx(hi)]) return this.v[idx(hi)];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.t[idx(mid)] <= time) lo = mid;
      else hi = mid;
    }
    const a = idx(lo);
    const b = idx(hi);
    const f = (time - this.t[a]) / (this.t[b] - this.t[a] || 1);
    return this.v[a] + f * (this.v[b] - this.v[a]);
  }
  stamp(s: Stamper) {
    s.conductance(this.nodes['+'], this.nodes['-'], 1 / 2000);
  }
}
class UltraRx implements Element {
  dynamic = true;
  maxDt = 1 / (40_000 * 20);
  constructor(readonly p: number, readonly m: number, readonly metres: number) {}
  stamp(s: Stamper) {
    const delay = this.metres / 343;
    const gain = 0.004 * (0.3 / Math.max(0.02, this.metres));
    let v = 0;
    for (const tx of ULTRA_TX) v += gain * tx.valueAt(s.t - delay);
    s.source(this.p, this.m, v, 1000);
  }
}
const ultraTx = simpleDef({
  type: 'ultrasonic-tx40',
  name: '40 kHz ultrasonic transmitter (bare, 10/16 mm)',
  description: 'Piezo transmitter (T40, open or sealed): drive it with a 40 kHz square wave (≈ 2 kΩ at resonance, up to 20 Vpp). Every bare receiver in the circuit hears it after the flight time.',
  pins: ['+', '-'],
  color: '#9e9e9e',
  summary: () => 'T40',
  build: (ctx, n) => {
    ctx.add(new UltraTx(n));
  },
});
const ultraRx = simpleDef({
  type: 'ultrasonic-rx40',
  name: '40 kHz ultrasonic receiver (bare, 10/16 mm)',
  description: 'Piezo receiver (R40): outputs the transmitter\'s waveform after distance / 343 m/s, at a few millivolts (≈ 1.2 mV per volt of drive at 30 cm, falling as 1/distance) and 1 kΩ source impedance — amplify it (op-amp or LM386) before a comparator. The path is direct or an echo (use the round-trip length).',
  pins: ['+', '-'],
  color: '#9e9e9e',
  props: { distance: range('Acoustic path length', 0.3, 0.02, 10, 0.01, 'm') },
  summary: (p) => `R40 · ${p.distance} m`,
  build: (ctx, n, p) => {
    ctx.add(new UltraRx(n['+'], n['-'], p.distance));
  },
});

export const BATCH_12: ComponentDef[] = [tofSense, ydlidar, pmw3901, as726x, vs1053, usbRs485, reprapController, ultraTx, ultraRx];
