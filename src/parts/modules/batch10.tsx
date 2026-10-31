// Batch 10: TCA9548A I²C multiplexer, 74HC595 module, 0.66" and SSD1309 OLEDs, RS-232 / RS-422 /
// RS-485 transceivers and converters, MCP2515 + TJA1050 CAN, DAC0808, APDS-9930 / TSL2584 light
// sensors, HX710B pressure / CS1238 24-bit ADCs, ISD1820 recorder, DRV2605L haptic driver,
// IR2110, SG3525, ICL8038, LM723, RC lost-model alarm and a PWM motor speed controller.
import type { ComponentDef } from '../types';
import { type DeviceElement, type I2CMux, type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { Regulator } from '../../sim/devices';
import { type Element, Resistor, type Stamper, at } from '../../sim/solver';
import { headerPins, nodesOf } from './sensors';
import { dipPart, simpleDef } from './batch9';
import { OledScreen, SSD1306 } from './displays';
import { ic74595 } from '../logic-ics';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Current `i(v)` injected into `out` (drawn from `ref`), linearised over `ctrl` nodes. */
function stampCurrent(s: Stamper, out: number, ref: number, ctrl: number[], i: number, di: number[]) {
  const nodes = [out, ref, ...ctrl];
  const v0 = nodes.map((n) => s.v(n));
  const row = [0, 0, ...di];
  s.device(nodes, [-i, i, ...ctrl.map(() => 0)], [row.map((x) => -x), row, ...ctrl.map(() => nodes.map(() => 0))], v0);
}

// ── TCA9548A I²C multiplexer ────────────────────────────────────────────────
class TCA9548A extends PinDevice implements I2CTarget, I2CMux {
  ctrl = 0;
  readonly buses: { sda: number; scl: number }[];
  private children: DeviceElement[][] = [];
  private target?: DeviceElement;
  constructor(n: N, readonly address: number) {
    super(n, n.VIN, n.GND, { inputs: ['RST'], vmin: 1.65, pullUps: { RST: 10_000 } });
    this.i2c = this;
    this.mux = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.buses = range(8).map((i) => ({ sda: n[`SD${i}`], scl: n[`SC${i}`] }));
  }
  setChildren(children: DeviceElement[][]) {
    this.children = children;
  }
  private live() {
    return this.children.flatMap((list, i) => ((this.ctrl >> i) & 1 ? list.filter((d) => d.powered !== false) : []));
  }
  protected onPower(on: boolean) {
    if (!on) this.ctrl = 0;
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'RST' && !high) this.ctrl = 0;
  }
  addresses() {
    return this.powered ? [this.address, ...this.live().flatMap((d) => d.i2c!.addresses())] : [];
  }
  i2cStart(addr: number, write: boolean) {
    this.target = addr === this.address ? undefined : this.live().find((d) => d.i2c!.addresses().includes(addr));
    this.target?.i2c!.i2cStart?.(addr, write);
  }
  i2cWrite(b: number) {
    if (this.target) return this.target.i2c!.i2cWrite(b);
    this.ctrl = b;
    return true;
  }
  i2cRead(ack: boolean) {
    return this.target ? this.target.i2c!.i2cRead(ack) : this.ctrl;
  }
  i2cStop() {
    this.target?.i2c!.i2cStop?.();
    this.target = undefined;
  }
}

const TCA_PINS = ['VIN', 'GND', 'SDA', 'SCL', 'RST', 'A0', 'A1', 'A2', ...range(8).flatMap((i) => [`SD${i}`, `SC${i}`])];
const tca9548a = simpleDef({
  type: 'tca9548a',
  name: 'TCA9548A I²C multiplexer',
  category: 'Modules',
  description: 'Eight downstream I²C buses (SDn/SCn) behind one control register at 0x70–0x77: each bit set connects that channel, so several sensors with the same address can share a board. RST low clears the register. Write the channel mask with Wire (1 << n).',
  pins: TCA_PINS,
  color: '#1d5aa8',
  props: { address: { type: 'select', label: 'I²C address', default: String(0x70), options: range(8).map((i) => option(String(0x70 + i), `0x${(0x70 + i).toString(16).toUpperCase()}`)) } },
  summary: (p) => `TCA9548A 0x${Number(p.address).toString(16)}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VIN, n.GND, 50_000));
    const dev = new TCA9548A(n, parseInt(p.address, 10));
    ctx.add(dev);
    ctx.probe('channels', () => dev.ctrl);
  },
});

// ── 74HC595 module ──────────────────────────────────────────────────────────
const HC595_PINS = ['VCC', 'GND', 'SER', '~OE', 'RCLK', 'SRCLK', '~SRCLR', 'QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', "QH'"];
const hc595Module: ComponentDef = {
  ...simpleDef({
    type: '74hc595-module',
    name: '74HC595 I/O expansion module',
    category: 'Modules',
    description: '74HC595 on a breakout: SER shifts in on rising SRCLK, rising RCLK latches QA–QH, ~OE high tri-states them; QH\' cascades into the next module. Works with shiftOut().',
    pins: HC595_PINS,
    color: '#2e7d32',
    summary: () => '74HC595',
    build: () => {},
  }),
  props: { family: { type: 'select', label: 'Logic family', default: 'HC', options: [option('HC', '74HC (2–6 V)'), option('HCT', '74HCT (TTL inputs)')] } },
  electrical: ic74595.electrical,
};

// ── OLEDs: 0.66" 64×48 (I²C) and SSD1309 2.42"/1.54" (SPI) ─────────────────
function oledBoard(o: { type: string; name: string; description: string; pins: string[]; w: number; h: number; sw: number; sh: number; spi: boolean; height: number; width: number; colOffset: number }): ComponentDef {
  return {
    type: o.type,
    name: o.name,
    category: 'Displays',
    description: o.description,
    width: o.w,
    height: o.h,
    pins: headerPins(o.pins, (o.w - (o.pins.length - 1) * 10) / 2, 6),
    props: o.spi
      ? { color: { type: 'select', label: 'Pixel colour', default: '#d8f6ff', options: [option('#d8f6ff', 'White'), option('#5ad1ff', 'Blue'), option('#ffd84a', 'Yellow')] } }
      : { address: { type: 'select', label: 'I²C address', default: '60', options: [option('60', '0x3C'), option('61', '0x3D')] }, color: { type: 'select', label: 'Pixel colour', default: '#d8f6ff', options: [option('#d8f6ff', 'White'), option('#5ad1ff', 'Blue')] } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, o.pins);
      ctx.add(new Resistor(n.VCC, n.GND, 300));
      const bus = o.spi ? { ...n, SDA: n.SDA, SCL: n.SCK } : n;
      const dev = new SSD1306(bus, n.VCC, n.GND, o.spi ? 0 : parseInt(part.props.address, 10), o.height, 128, o.colOffset, o.width, o.spi);
      const st = ctx.state('oled', () => ({ ram: null as Uint8Array | null }));
      if (st.ram && st.ram.length === dev.ram.length) dev.ram.set(st.ram);
      st.ram = dev.ram;
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={0} width={o.w} height={o.h} rx={4} fill="#0c3d78" stroke="#082648" />
        {o.pins.map((p, i) => (
          <g key={p}>
            <circle cx={(o.w - (o.pins.length - 1) * 10) / 2 + i * 10} cy={6} r={2.6} fill="#d4af37" />
            <text x={(o.w - (o.pins.length - 1) * 10) / 2 + i * 10} y={15} fontSize={4} fill="#fff" textAnchor="middle">{p}</text>
          </g>
        ))}
        <rect x={(o.w - o.sw) / 2 - 3} y={19} width={o.sw + 6} height={o.sh + 6} rx={2} fill="#000" />
        <OledScreen id={part.id} x={(o.w - o.sw) / 2} y={22} w={o.sw} h={o.sh} color={part.props.color} />
      </g>
    ),
  };
}
const oled066 = oledBoard({
  type: 'ssd1306-64x48',
  name: 'OLED 0.66" 64×48 (SSD1306, I²C)',
  description: 'Wemos D1 mini-size OLED: an SSD1306 whose 64 visible columns start at RAM column 32 (0x3C / 0x3D). Works with U8g2 (U8G2_SSD1306_64X48_ER) and the Adafruit_SSD1306 Wemos fork.',
  pins: ['GND', 'VCC', 'SCL', 'SDA'],
  w: 64,
  h: 64,
  sw: 48,
  sh: 36,
  spi: false,
  height: 48,
  width: 64,
  colOffset: 32,
});
const ssd1309 = oledBoard({
  type: 'ssd1309-spi',
  name: 'SSD1309 1.54" / 2.42" OLED 128×64 (SPI)',
  description: '7-pin SPI OLED (SSD1306-compatible command set): SCK/SDA to the SPI clock and MOSI, DC low = command, CS low selects, RES low resets. Works with Adafruit_SSD1306 (hardware SPI constructor) and U8g2 (SSD1309_128X64_NONAME0).',
  pins: ['GND', 'VCC', 'SCK', 'SDA', 'RES', 'DC', 'CS'],
  w: 110,
  h: 86,
  sw: 92,
  sh: 52,
  spi: true,
  height: 64,
  width: 128,
  colOffset: 0,
});

// ── RS-232 transceivers (MAX232 / MAX3232) ─────────────────────────────────
/** Charge-pump RS-232 line driver/receiver: TIN high → TOUT at V−, RIN above ~1.4 V → ROUT low. */
class Rs232Xcvr extends PinDevice {
  private last = '';
  constructor(
    n: N,
    vcc: number,
    gnd: number,
    readonly vp: number,
    readonly vn: number,
    readonly rails: number,
    readonly tx: [string, string][],
    readonly rx: [string, string][],
    vmin: number,
  ) {
    super(n, vcc, gnd, {
      inputs: [...tx.map((t) => t[0]), ...rx.map((r) => r[0])],
      outputs: rx.map((r) => r[1]),
      thresholds: [0.8, 2],
      vmin,
      rout: 100,
      pullUps: Object.fromEntries(tx.map((t) => [t[0], 400_000])),
    });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    if (this.powered) for (const [i, o] of this.rx) this.drive(o, !this.level(i));
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
  protected stateKey() {
    return this.tx.map(([i]) => (this.level(i) ? '1' : '0')).join('');
  }
  stamp(s: Stamper) {
    super.stamp(s);
    for (const [i] of this.rx) s.conductance(this.nodes[i], this.gnd, 1 / 5000);
    if (!this.powered) return;
    s.source(this.vp, this.gnd, this.rails, 200);
    s.source(this.gnd, this.vn, this.rails, 200);
    for (const [i, o] of this.tx) s.conductance(this.nodes[o], this.level(i) ? this.vn : this.vp, 1 / 300);
  }
}

const MAX232_PINS = ['C1+', 'V+', 'C1-', 'C2+', 'C2-', 'V-', 'T2OUT', 'R2IN', 'R2OUT', 'T2IN', 'T1IN', 'R1OUT', 'R1IN', 'T1OUT', 'GND', 'VCC'];
const max232 = dipPart(
  'max232',
  'MAX232 RS-232 transceiver',
  'Dual RS-232 driver/receiver with a charge pump (the four 1 µF pump capacitors are idealised): T1IN/T2IN TTL → T1OUT/T2OUT at ±8.5 V (inverted), R1IN/R2IN RS-232 → R1OUT/R2OUT TTL (inverted, 5 kΩ input). Connects a UART to a DB9 serial port.',
  MAX232_PINS,
  'MAX232',
  (ctx) => {
    const n = nodesOf(ctx, MAX232_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 600));
    ctx.add(new Rs232Xcvr(n, n.VCC, n.GND, n['V+'], n['V-'], 8.5, [['T1IN', 'T1OUT'], ['T2IN', 'T2OUT']], [['R1IN', 'R1OUT'], ['R2IN', 'R2OUT']], 4.5));
  },
);

const RS232_PINS = ['VCC', 'GND', 'TXD', 'RXD', 'DB9-TX', 'DB9-RX', 'DB9-GND'];
const max3232Module = simpleDef({
  type: 'max3232-db9',
  name: 'RS232 ↔ TTL converter (MAX3232, DB9)',
  category: 'Modules',
  description: 'MAX3232 board with a DB9 socket, 3–5.5 V: TXD (from the MCU TX) leaves on DB9-TX at ±5.5 V; DB9-RX (from the PC / instrument) returns on RXD. Pair two to link boards over RS-232; also stands in for the isolated Waveshare converter.',
  pins: RS232_PINS,
  color: '#1d5aa8',
  summary: () => 'MAX3232 RS232',
  build: (ctx, n) => {
    ctx.add(new Resistor(n['DB9-GND'], n.GND, 0.01));
    ctx.add(new Resistor(n.VCC, n.GND, 3000));
    const m = { ...n, TIN: n.TXD, TOUT: n['DB9-TX'], RIN: n['DB9-RX'], ROUT: n.RXD };
    ctx.add(new Rs232Xcvr(m, n.VCC, n.GND, ctx.internal(), ctx.internal(), 5.5, [['TIN', 'TOUT']], [['RIN', 'ROUT']], 2.9));
  },
});

// ── RS-422 (MAX490) and RS-232 ↔ RS-485 ────────────────────────────────────
class Max490 extends PinDevice {
  private last = '';
  constructor(n: N, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['DI'], outputs: ['Y', 'Z', 'RO'], vmin: 4, rout: 20, pullUps: { A: 20_000 } });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    if (this.powered) {
      this.drive('Y', this.level('DI'));
      this.drive('Z', !this.level('DI'));
      this.drive('RO', at(v, this.nodes.A) - at(v, this.nodes.B) > 0.2);
    }
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    s.conductance(this.nodes.B, this.gnd, 1 / 20_000);
  }
}
const MAX490_PINS = ['VCC', 'RO', 'DI', 'GND', 'Y', 'Z', 'B', 'A'];
const max490 = dipPart(
  'max490',
  'MAX490 RS-422 full-duplex transceiver',
  'Always-on differential driver (DI → Y/Z) and receiver (A−B → RO) for 4-wire RS-422/RS-485: cross Y/Z of one node to A/B of the other. Fail-safe bias keeps RO high on an idle line.',
  MAX490_PINS,
  'MAX490',
  (ctx) => {
    const n = nodesOf(ctx, MAX490_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    ctx.add(new Max490(n, n.VCC, n.GND));
  },
);

/** Port-powered RS-232 ↔ RS-485 converter with automatic send-data direction control. */
class Rs232to485 extends PinDevice {
  private last = '';
  mark = true;
  constructor(n: N, vcc: number, gnd: number, readonly vp: number, readonly vn: number) {
    super(n, vcc, gnd, { inputs: ['232-TX'], outputs: ['A', 'B'], vmin: 4, rout: 20, thresholds: [0.8, 2], pullUps: { A: 4700 } });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    // A space (positive) on the RS-232 side drives the bus; a mark releases it to the bias resistors.
    const space = this.powered && this.level('232-TX');
    this.drive('A', space ? false : 'z');
    this.drive('B', space ? true : 'z');
    this.mark = at(v, this.nodes.A) - at(v, this.nodes.B) > 0.2;
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
  protected stateKey() {
    return this.mark ? 'm' : 's';
  }
  stamp(s: Stamper) {
    super.stamp(s);
    s.conductance(this.nodes['232-TX'], this.gnd, 1 / 5000);
    s.conductance(this.nodes.B, this.gnd, 1 / 4700);
    if (!this.powered) return;
    s.source(this.vp, this.gnd, 6, 200);
    s.source(this.gnd, this.vn, 6, 200);
    s.conductance(this.nodes['232-RX'], this.mark ? this.vn : this.vp, 1 / 300);
  }
}
const rs232to485 = simpleDef({
  type: 'rs232-rs485',
  name: 'RS232 ↔ RS485 converter (DB9, auto direction)',
  category: 'Modules',
  description: 'Passive-style 485A converter: an RS-232 space bit (+V on 232-TX) actively drives the A/B pair, marks are left to the bias resistors, so no direction pin is needed. Bus data comes back on 232-RX at ±6 V. Feed it from a MAX3232 board or a PC port.',
  pins: ['VCC', 'GND', '232-TX', '232-RX', 'A', 'B'],
  color: '#455a64',
  summary: () => 'RS232 ⇄ RS485',
  build: (ctx, n) => {
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    ctx.add(new Rs232to485(n, n.VCC, n.GND, ctx.internal(), ctx.internal()));
  },
});

// ── MCP2515 + TJA1050 CAN ───────────────────────────────────────────────────
export type CanFrame = { id: number; ext: boolean; rtr: boolean; data: number[] };
const CAN_NODES = new Set<MCP2515>();

/**
 * Puts a frame from another kind of CAN node (a DroneCAN peripheral, say) on the bus formed by CANH/CANL:
 * every powered MCP2515 on that pair at the same bit rate in normal or listen-only mode receives it.
 * Returns whether a node acknowledged it.
 */
export function canBroadcast(canh: number, canl: number, bitrate: number, frame: CanFrame) {
  let acked = false;
  for (const o of CAN_NODES) {
    if (o.canh !== canh || o.canl !== canl || !o.powered || o.bitrate() !== bitrate) continue;
    const op = o.opmod();
    if (op === 0 || op === 3) {
      o.receive(frame);
      if (op === 0) acked = true;
    }
  }
  return acked;
}
const TX_LOAD = [0x31, 0x36, 0x41, 0x46, 0x51, 0x56];
const FILTERS = [0x00, 0x04, 0x08, 0x10, 0x14, 0x18];

function decodeId(r: Uint8Array, a: number) {
  const sidh = r[a];
  const sidl = r[a + 1];
  const sid = (sidh << 3) | (sidl >> 5);
  const ext = (sidl & 0x08) !== 0;
  return { ext, sid, id: ext ? (sid << 18) | ((sidl & 3) << 16) | (r[a + 2] << 8) | r[a + 3] : sid };
}

/** MCP2515 stand-alone CAN controller (SPI) with the bus shared by every module wired to the same CANH/CANL. */
class MCP2515 extends PinDevice implements SPITarget {
  readonly reg = new Uint8Array(128);
  private mode: 'idle' | 'read' | 'write' | 'modify' | 'status' | 'rxstatus' | 'done' = 'idle';
  private step = 0;
  private addr = 0;
  private mask = 0;
  private rxClear = 0;
  frames = 0;
  constructor(n: N, readonly fosc: number, readonly canh: number, readonly canl: number) {
    super(n, n.VCC, n.GND, { inputs: ['CS'], outputs: ['INT'], openDrain: ['INT'], vmin: 4.5, rout: 30 });
    this.spi = this;
    this.bus = { spi: { mosi: n.SI, sck: n.SCK, miso: n.SO } };
    CAN_NODES.add(this);
    this.reset();
  }
  detach() {
    super.detach();
    CAN_NODES.delete(this);
  }
  private reset() {
    this.reg.fill(0);
    this.reg[0x0f] = 0x87;
    this.reg[0x0e] = 0x80;
    this.updateInt();
  }
  opmod() {
    return this.reg[0x0e] >> 5;
  }
  bitrate() {
    const tq = (2 * ((this.reg[0x2a] & 0x3f) + 1)) / this.fosc;
    const nbt = 1 + ((this.reg[0x29] & 7) + 1) + (((this.reg[0x29] >> 3) & 7) + 1) + ((this.reg[0x28] & 7) + 1);
    return Math.round(1 / (nbt * tq));
  }
  protected onPower(on: boolean) {
    if (on) this.reset();
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin !== 'CS') return;
    if (high && this.rxClear) {
      this.reg[0x2c] &= ~this.rxClear;
      this.updateInt();
      this.flush();
    }
    this.rxClear = 0;
    this.mode = 'idle';
    this.step = 0;
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  private read(a: number) {
    a &= 0x7f;
    if ((a & 0x0f) === 0x0e) return this.reg[0x0e];
    if ((a & 0x0f) === 0x0f) return this.reg[0x0f];
    return this.reg[a];
  }
  private write(a: number, v: number) {
    a &= 0x7f;
    if ((a & 0x0f) === 0x0e) return;
    if ((a & 0x0f) === 0x0f) {
      this.reg[0x0f] = v;
      this.reg[0x0e] = (this.reg[0x0e] & 0x1f) | (v & 0xe0);
      if (this.opmod() === 0 || this.opmod() === 2) for (const k of [0, 1, 2]) if (this.reg[0x30 + 0x10 * k] & 0x08) this.startTx(k);
      return;
    }
    // Configuration registers only change in configuration mode.
    if ((a < 0x0e || (a >= 0x10 && a < 0x1e) || (a >= 0x20 && a < 0x2b)) && this.opmod() !== 4) return;
    if (a === 0x30 || a === 0x40 || a === 0x50) {
      const k = (a - 0x30) >> 4;
      const was = this.reg[a] & 0x08;
      // A new request clears the previous attempt's ABTF / MLOA / TXERR flags.
      this.reg[a] = !was && v & 0x08 ? v & 0x0b : (this.reg[a] & 0x70) | (v & 0x0b);
      if (!was && v & 0x08) this.requestTx(k);
      return;
    }
    this.reg[a] = v;
    if (a === 0x2b || a === 0x2c) this.updateInt();
  }
  spiTransfer(b: number) {
    switch (this.mode) {
      case 'idle':
        this.instruction(b);
        return 0;
      case 'read':
        if (this.step++ === 0) {
          this.addr = b;
          return 0;
        }
        return this.read(this.addr++);
      case 'write':
        if (this.step++ === 0) this.addr = b;
        else this.write(this.addr++, b);
        this.flush();
        return 0;
      case 'modify':
        if (this.step === 0) this.addr = b;
        else if (this.step === 1) this.mask = b;
        else if (this.step === 2) this.write(this.addr, (this.read(this.addr) & ~this.mask) | (b & this.mask));
        this.step++;
        this.flush();
        return 0;
      case 'status':
        return this.status();
      case 'rxstatus':
        return this.rxStatus();
      default:
        return 0xff;
    }
  }
  private instruction(b: number) {
    this.step = 0;
    if (b === 0xc0) {
      this.reset();
      this.flush();
      this.mode = 'done';
    } else if (b === 0x03) this.mode = 'read';
    else if (b === 0x02) this.mode = 'write';
    else if (b === 0x05) this.mode = 'modify';
    else if (b === 0xa0) this.mode = 'status';
    else if (b === 0xb0) this.mode = 'rxstatus';
    else if ((b & 0xf9) === 0x90) {
      const nb = (b >> 2) & 1;
      this.addr = (nb ? 0x71 : 0x61) + ((b >> 1) & 1 ? 5 : 0);
      this.rxClear = nb ? 0x02 : 0x01;
      this.mode = 'read';
      this.step = 1;
    } else if ((b & 0xf8) === 0x40 && (b & 7) < 6) {
      this.addr = TX_LOAD[b & 7];
      this.mode = 'write';
      this.step = 1;
    } else if ((b & 0xf8) === 0x80) {
      for (const k of [0, 1, 2]) if (b & (1 << k)) this.write(0x30 + 0x10 * k, this.reg[0x30 + 0x10 * k] | 0x08);
      this.flush();
      this.mode = 'done';
    } else this.mode = 'done';
  }
  private status() {
    const f = this.reg[0x2c];
    const t = (k: number) => (this.reg[0x30 + 0x10 * k] & 0x08 ? 1 : 0);
    return (f & 3) | (t(0) << 2) | (f & 0x04 ? 8 : 0) | (t(1) << 4) | (f & 0x08 ? 0x20 : 0) | (t(2) << 6) | (f & 0x10 ? 0x80 : 0);
  }
  private rxStatus() {
    const f = this.reg[0x2c] & 3;
    if (!f) return 0;
    const base = f & 1 ? 0x60 : 0x70;
    const ext = (this.reg[base + 2] & 0x08) !== 0;
    const rtr = (this.reg[base] & 0x08) !== 0;
    return (f << 6) | (ext ? 0x10 : 0) | (rtr ? 0x08 : 0) | (f & 1 ? this.reg[0x60] & 1 : this.reg[0x70] & 7);
  }
  private updateInt() {
    this.drive('INT', this.reg[0x2c] & this.reg[0x2b] ? false : 'z');
  }
  private requestTx(k: number) {
    this.reg[0x30 + 0x10 * k] |= 0x08;
    if (this.opmod() === 0 || this.opmod() === 2) this.startTx(k);
  }
  private txFrame(k: number): CanFrame {
    const b = 0x31 + 0x10 * k;
    const { ext, id } = decodeId(this.reg, b);
    const dlc = this.reg[b + 4];
    const len = Math.min(8, dlc & 0x0f);
    const rtr = (dlc & 0x40) !== 0;
    return { id, ext, rtr, data: rtr ? [] : Array.from(this.reg.slice(b + 5, b + 5 + len)) };
  }
  private startTx(k: number) {
    const frame = this.txFrame(k);
    const bits = (frame.ext ? 67 : 47) + 8 * frame.data.length;
    this.after(bits / this.bitrate(), () => this.finishTx(k));
  }
  private finishTx(k: number) {
    const ctrl = 0x30 + 0x10 * k;
    if (!(this.reg[ctrl] & 0x08) || !this.powered) return;
    const frame = this.txFrame(k);
    let acked = false;
    if (this.opmod() === 2) acked = this.receive(frame);
    else if (this.opmod() === 0) {
      const rate = this.bitrate();
      for (const o of CAN_NODES) {
        if (o === this || o.canh !== this.canh || o.canl !== this.canl || !o.powered || o.bitrate() !== rate) continue;
        const op = o.opmod();
        if (op === 0 || op === 3) {
          o.receive(frame);
          if (op === 0) acked = true;
        }
      }
    }
    if (acked) {
      this.frames++;
      this.reg[ctrl] &= ~0x18;
      this.reg[0x2c] |= 0x04 << k;
      this.updateInt();
    } else if (this.reg[0x0f] & 0x10) {
      // ABAT: give up and flag the abort.
      this.reg[ctrl] = (this.reg[ctrl] & ~0x08) | 0x40;
    } else {
      // No acknowledge: flag the error and retry.
      this.reg[ctrl] |= 0x10;
      this.startTx(k);
    }
    this.flush();
  }
  private match(buf: 0 | 1, f: CanFrame) {
    if (((this.reg[buf ? 0x70 : 0x60] >> 5) & 3) === 3) return 0;
    const m = decodeId(this.reg, buf ? 0x24 : 0x20);
    const list = buf ? [2, 3, 4, 5] : [0, 1];
    for (const i of list) {
      const flt = decodeId(this.reg, FILTERS[i]);
      if (flt.ext !== f.ext) continue;
      const ok = f.ext ? ((flt.id ^ f.id) & ((m.sid << 18) | (m.id & 0x3ffff) | 0)) === 0 : ((flt.sid ^ f.id) & m.sid) === 0;
      if (ok) return i;
    }
    return -1;
  }
  private store(buf: 0 | 1, f: CanFrame, hit: number) {
    const b = buf ? 0x71 : 0x61;
    const r = this.reg;
    if (f.ext) {
      r[b] = (f.id >> 21) & 0xff;
      r[b + 1] = (((f.id >> 18) & 7) << 5) | 0x08 | ((f.id >> 16) & 3);
      r[b + 2] = (f.id >> 8) & 0xff;
      r[b + 3] = f.id & 0xff;
    } else {
      r[b] = (f.id >> 3) & 0xff;
      r[b + 1] = ((f.id & 7) << 5) | (f.rtr ? 0x10 : 0);
      r[b + 2] = r[b + 3] = 0;
    }
    r[b + 4] = f.data.length | (f.rtr && f.ext ? 0x40 : 0);
    f.data.forEach((d, i) => (r[b + 5 + i] = d));
    if (buf) r[0x70] = (r[0x70] & 0xf0) | (f.rtr ? 0x08 : 0) | (hit & 7);
    else r[0x60] = (r[0x60] & 0xf4) | (f.rtr ? 0x08 : 0) | (hit & 1);
    r[0x2c] |= buf ? 0x02 : 0x01;
    this.updateInt();
    this.flush();
  }
  /** Returns true when the frame was acknowledged (any error-active node acks a valid frame). */
  receive(f: CanFrame) {
    const full0 = (this.reg[0x2c] & 1) !== 0;
    const full1 = (this.reg[0x2c] & 2) !== 0;
    const hit0 = this.match(0, f);
    if (hit0 >= 0 && !full0) this.store(0, f, hit0);
    else if (hit0 >= 0 && this.reg[0x60] & 0x04 && !full1) this.store(1, f, hit0);
    else {
      const hit1 = this.match(1, f);
      if (hit1 >= 0 && !full1) this.store(1, f, hit1);
      else if (hit0 >= 0 || hit1 >= 0) this.reg[0x2d] |= full1 ? 0x80 : 0x40;
    }
    return true;
  }
}

const CAN_PINS = ['INT', 'SCK', 'SI', 'SO', 'CS', 'GND', 'VCC', 'CANH', 'CANL'];
const mcp2515 = simpleDef({
  type: 'mcp2515-can',
  name: 'MCP2515 + TJA1050 CAN bus module',
  category: 'Modules',
  description: 'SPI CAN controller with transceiver (8 MHz crystal on most boards). Wire CANH–CANH and CANL–CANL between modules; frames reach every module on the pair at the same bit rate, with acceptance masks/filters, two receive buffers and INT. Works with the CAN library (CAN.setClockFrequency(8E6)) and mcp_can.',
  pins: CAN_PINS,
  color: '#1d5aa8',
  props: {
    crystal: { type: 'select', label: 'Crystal', default: '8000000', options: [option('8000000', '8 MHz'), option('16000000', '16 MHz')] },
    termination: { type: 'select', label: '120 Ω terminator (J1)', default: 'on', options: [option('on', 'Fitted'), option('off', 'Open')] },
  },
  summary: (p) => `MCP2515 ${Number(p.crystal) / 1e6} MHz`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 500));
    if (p.termination === 'on') ctx.add(new Resistor(n.CANH, n.CANL, 120));
    ctx.add(new Resistor(n.CANH, n.GND, 25_000));
    ctx.add(new Resistor(n.CANL, n.GND, 25_000));
    const dev = new MCP2515(n, Number(p.crystal), n.CANH, n.CANL);
    ctx.add(dev);
    ctx.probe('frames', () => dev.frames);
  },
});

/** TJA1050 transceiver alone: TX low drives the bus dominant, RX follows the differential level. */
class Tja1050 extends PinDevice {
  private last = '';
  constructor(n: N) {
    super(n, n.VCC, n.GND, { inputs: ['TX'], outputs: ['CANH', 'CANL', 'RX'], vmin: 4.5, rout: 40, pullUps: { TX: 50_000 } });
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    const dom = this.powered && !this.level('TX');
    this.drive('CANH', dom ? true : 'z');
    this.drive('CANL', dom ? false : 'z');
    if (this.powered) this.drive('RX', at(v, this.nodes.CANH) - at(v, this.nodes.CANL) < 0.7);
    const sig = this.signature();
    if (sig === this.last) return changed;
    this.last = sig;
    return true;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    if (!this.powered) return;
    s.source(this.nodes.CANH, this.gnd, 2.5, 25_000);
    s.source(this.nodes.CANL, this.gnd, 2.5, 25_000);
  }
}
const tja1050 = simpleDef({
  type: 'tja1050',
  name: 'TJA1050 CAN transceiver module',
  category: 'Modules',
  description: 'Transceiver only, for MCUs with a built-in CAN controller (ESP32 TWAI, STM32 bxCAN): TX low drives CANH ≈ 3.5 V / CANL ≈ 1.5 V (dominant), otherwise both rest at 2.5 V; RX reads low while the bus is dominant.',
  pins: ['VCC', 'GND', 'TX', 'RX', 'CANH', 'CANL'],
  color: '#1d5aa8',
  props: { termination: { type: 'select', label: '120 Ω terminator', default: 'on', options: [option('on', 'Fitted'), option('off', 'Open')] } },
  summary: () => 'TJA1050',
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 1000));
    if (p.termination === 'on') ctx.add(new Resistor(n.CANH, n.CANL, 120));
    ctx.add(new Tja1050(n));
  },
});

// ── DAC0808 ─────────────────────────────────────────────────────────────────
const DAC_IN = range(8).map((i) => `A${i + 1}`);
class Dac0808 extends PinDevice {
  constructor(n: N) {
    super(n, n.VCC, n.GND, { inputs: DAC_IN, thresholds: [0.8, 2], vmin: 4.5 });
  }
  code() {
    return DAC_IN.reduce((c, p, i) => c | (this.level(p) ? 0x80 >> i : 0), 0);
  }
  protected stateKey() {
    return this.code().toString(16);
  }
  protected onEdge() {
    this.markChanged();
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const { IO, VEE } = this.nodes;
    s.conductance(IO, VEE, 1e-7);
    if (!this.powered) return;
    // The reference amplifier holds VREF+ at VREF− and sinks Iref; IO sinks Iref × code / 256.
    const g = 1 / 10;
    const k = this.code() / 256;
    const p = this.nodes['VREF+'];
    const m = this.nodes['VREF-'];
    const iref = g * (s.v(p) - s.v(m));
    s.device(
      [p, m, IO, VEE],
      [iref, 0, k * iref, -(1 + k) * iref],
      [[g, -g, 0, 0], [0, 0, 0, 0], [k * g, -k * g, 0, 0], [-(1 + k) * g, (1 + k) * g, 0, 0]],
      [s.v(p), s.v(m), s.v(IO), s.v(VEE)],
    );
  }
}
const DAC0808_PINS = ['NC', 'GND', 'VEE', 'IO', ...DAC_IN, 'VCC', 'VREF+', 'VREF-', 'COMP'];
const dac0808 = dipPart(
  'dac0808',
  'DAC0808 8-bit multiplying DAC',
  'Current-output R-2R DAC: a resistor from VREF to VREF+ sets Iref (≈ 2 mA max); IO sinks Iref × code / 256 with A1 as the MSB. Turn it into a voltage with a resistor to a positive rail or an op-amp transimpedance stage.',
  DAC0808_PINS,
  'DAC0808',
  (ctx) => {
    const n = nodesOf(ctx, DAC0808_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 20_000));
    ctx.add(new Resistor(n.GND, n.VEE, 20_000));
    ctx.add(new Dac0808(n));
  },
);

// ── APDS-9930 / TSL2584 ambient light (+ proximity) ─────────────────────────
class AlsSensor extends PinDevice implements I2CTarget {
  readonly regs = new Uint8Array(32);
  private ptr = 0;
  private auto = false;
  private first = false;
  constructor(n: N, readonly address: number, readonly id: number, readonly counts: (r: Uint8Array) => number[], readonly valid: (r: Uint8Array) => number) {
    super(n, n.VCC, n.GND, { vmin: 2.2 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.regs[0x01] = 0xff;
  }
  protected onPower(on: boolean) {
    if (on) {
      this.regs.fill(0);
      this.regs[0x01] = 0xff;
    }
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    this.first = write;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      if (b & 0x80) {
        this.ptr = b & 0x1f;
        this.auto = ((b >> 5) & 3) === 1;
      }
      return true;
    }
    if (this.ptr < 0x12) this.regs[this.ptr] = b;
    if (this.auto) this.ptr = (this.ptr + 1) & 0x1f;
    return true;
  }
  i2cRead() {
    const p = this.ptr;
    if (this.auto) this.ptr = (this.ptr + 1) & 0x1f;
    if (p === 0x12) return this.id;
    if (p === 0x13) return this.valid(this.regs);
    if (p >= 0x14 && p <= 0x19) {
      const c = this.counts(this.regs)[(p - 0x14) >> 1] ?? 0;
      return p & 1 ? (c >> 8) & 0xff : c & 0xff;
    }
    return this.regs[p];
  }
}

const apds9930 = simpleDef({
  type: 'apds9930',
  name: 'APDS-9930 proximity + ambient light sensor',
  description: 'I²C 0x39 (APDS-9900 compatible): two photodiode channels for lux and an IR LED proximity count (0–1023). Command byte 0x80 | reg (0xA0 for auto-increment); ENABLE = PON | AEN | PEN. Lux = (CH0 − 1.862·CH1) × 0.49 × 52 / (ALS time × gain).',
  pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT', 'VL'],
  color: '#6a1b9a',
  props: {
    lux: { type: 'range', label: 'Illuminance', default: 300, min: 0, max: 10000, step: 1, unit: 'lx' },
    proximity: { type: 'range', label: 'Proximity count', default: 200, min: 0, max: 1023, step: 1 },
  },
  summary: (p) => `${p.lux} lx · prox ${p.proximity}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 20_000));
    ctx.add(
      new AlsSensor(
        n,
        0x39,
        0x39,
        (r) => {
          const on = r[0] & 1;
          const atime = 256 - r[1];
          const again = [1, 8, 16, 120][r[0x0f] & 3];
          const alsit = 2.73 * atime;
          const lpc = (0.49 * 52) / (alsit * again);
          const max = Math.min(65535, 1024 * atime - 1);
          const ch0 = on && r[0] & 2 ? clamp(Math.round(p.lux / (0.4414 * lpc)), 0, max) : 0;
          const ch1 = on && r[0] & 2 ? clamp(Math.round(0.3 * ch0), 0, max) : 0;
          const prox = on && r[0] & 4 ? p.proximity : 0;
          return [ch0, ch1, prox];
        },
        (r) => (r[0] & 1 ? (r[0] & 2 ? 1 : 0) | (r[0] & 4 ? 2 : 0) : 0),
      ),
    );
  },
});

const tsl2584 = simpleDef({
  type: 'tsl2584',
  name: 'TSL2584 ambient light sensor',
  description: 'I²C 0x39 light-to-digital converter with photopic response: CONTROL (0x00) = POWER | ADC_EN, TIMING (0x01) = 256 − ms / 2.7, gain in ANALOG (0x07) 1/8/16/111×. Lux ≈ (CH0 − 2·CH1) × 53 / (ms × gain) with CH1 ≈ 0.2·CH0.',
  pins: ['VCC', 'GND', 'SCL', 'SDA', 'INT'],
  color: '#283593',
  props: { lux: { type: 'range', label: 'Illuminance', default: 300, min: 0, max: 20000, step: 1, unit: 'lx' } },
  summary: (p) => `${p.lux} lx`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 20_000));
    ctx.add(
      new AlsSensor(
        n,
        0x39,
        0x90,
        (r) => {
          if ((r[0] & 3) !== 3) return [0, 0];
          const cycles = 256 - r[1];
          const gain = [1, 8, 16, 111][r[7] & 3];
          const cpl = (cycles * 2.7 * gain) / 53;
          const max = Math.min(65535, 1024 * cycles - 1);
          const ch0 = clamp(Math.round((p.lux * cpl) / 0.6), 0, max);
          return [ch0, clamp(Math.round(0.2 * ch0), 0, max)];
        },
        (r) => ((r[0] & 3) === 3 ? 0x10 : 0),
      ),
    );
  },
});

// ── 24-bit bridge ADCs (HX710B pressure module, CS1238) ────────────────────
/** HX711-style serial ADC: DOUT low = ready, 24 bits MSB first on rising SCK, extra clocks restart a conversion. */
class Adc24 extends PinDevice {
  private count = 0;
  private value = 0;
  constructor(n: N, readonly sample: () => number, readonly period: number) {
    super(n, n.VCC, n.GND, { inputs: ['SCK'], outputs: ['DOUT'], vmin: 2.6 });
  }
  protected onPower(on: boolean) {
    if (on) this.ready();
  }
  private ready() {
    this.count = 0;
    this.value = clamp(Math.round(this.sample()), -0x800000, 0x7fffff) & 0xffffff;
    this.drive('DOUT', false);
  }
  protected onEdge(_pin: string, level: boolean) {
    if (!level) return;
    this.count++;
    if (this.count <= 24) this.drive('DOUT', ((this.value >> (24 - this.count)) & 1) === 1);
    else if (this.count === 25) {
      this.drive('DOUT', true);
      this.after(this.period, () => {
        this.ready();
        this.flush();
      });
    }
  }
}

const hx710b = simpleDef({
  type: 'hx710b-pressure',
  name: '0–40 kPa air-pressure module (MPS20N0040D + HX710B)',
  description: 'Water-level / air-pressure sensor: a 40 kPa bridge read by the HX710B 24-bit ADC on OUT/SCK (HX711-style, 25 clocks). raw = offset + kPa × counts per kPa; 1 kPa ≈ 10 cm of water. Works with the HX711 library.',
  pins: ['VCC', 'GND', 'OUT', 'SCK'],
  color: '#1565c0',
  props: {
    pressure: { type: 'range', label: 'Pressure', default: 10, min: 0, max: 40, step: 0.1, unit: 'kPa' },
    scale: { type: 'number', label: 'Counts per kPa', default: 150_000, min: 1, max: 1_000_000 },
    offset: { type: 'number', label: 'Zero offset (counts)', default: 500_000, min: -1_000_000, max: 1_000_000 },
  },
  summary: (p) => `${p.pressure} kPa`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 3000));
    ctx.add(new Adc24({ ...n, DOUT: n.OUT }, () => p.offset + p.pressure * p.scale, 0.1));
  },
});

class Cs1238 extends Adc24 {
  diff = 0;
  update(v: Float64Array) {
    this.diff = (at(v, this.nodes.AINP) - at(v, this.nodes.AINN)) / Math.max(1e-3, at(v, this.vcc) - at(v, this.gnd));
    return super.update(v);
  }
}
const cs1238 = simpleDef({
  type: 'cs1238',
  name: 'CS1238 24-bit dual-channel ADC',
  description: 'HX711-class bridge ADC measuring AINP − AINN (gain 1/2/64/128, reference = VCC): raw = (AINP − AINN) × gain / VCC × 2²³, read on DOUT/SCLK with HX711-style clocking at 40 Hz. Works with the HX711 library.',
  pins: ['VCC', 'GND', 'DOUT', 'SCLK', 'AINP', 'AINN'],
  color: '#00695c',
  props: { gain: { type: 'select', label: 'PGA gain', default: '128', options: ['1', '2', '64', '128'].map((g) => option(g, `${g}×`)) } },
  summary: (p) => `CS1238 ×${p.gain}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 3000));
    ctx.add(new Resistor(n.AINP, n.GND, 10e6));
    ctx.add(new Resistor(n.AINN, n.GND, 10e6));
    const dev: Cs1238 = new Cs1238({ ...n, SCK: n.SCLK }, () => dev.diff * Number(p.gain) * 0x800000, 0.025);
    ctx.add(dev);
  },
});

// ── ISD1820 voice recorder ─────────────────────────────────────────────────
class Isd1820 extends PinDevice {
  private recStart = -1;
  private token = 0;
  private phase = false;
  playing = false;
  constructor(n: N, readonly st: { length: number }, readonly tone: number) {
    super(n, n.VCC, n.GND, { inputs: ['REC', 'PLAYE', 'PLAYL'], outputs: ['SP+', 'SP-'], vmin: 2.4, rout: 6 });
  }
  protected stateKey() {
    return this.playing ? 'p' : '';
  }
  protected onPower(on: boolean) {
    if (!on) this.stop();
  }
  protected onEdge(pin: string, high: boolean) {
    const t = this.host.now();
    if (pin === 'REC') {
      if (high) {
        this.stop();
        this.recStart = t;
      } else if (this.recStart >= 0) {
        this.st.length = Math.min(10, t - this.recStart);
        this.recStart = -1;
      }
    } else if (this.level('REC')) return;
    else if (pin === 'PLAYE' && high) this.play(this.st.length);
    else if (pin === 'PLAYL') {
      if (high) this.play(this.st.length);
      else this.stop();
    }
  }
  private play(len: number) {
    if (len <= 0) return;
    const tok = ++this.token;
    this.playing = true;
    const end = this.host.now() + len;
    const tick = () => {
      if (tok !== this.token) return;
      if (this.host.now() >= end) {
        this.stop();
        return;
      }
      this.phase = !this.phase;
      this.drive('SP+', this.phase);
      this.drive('SP-', !this.phase);
      this.flush();
      this.after(1 / (2 * this.tone), tick);
    };
    tick();
  }
  private stop() {
    this.token++;
    this.playing = false;
    this.drive('SP+', 'z');
    this.drive('SP-', 'z');
    this.markChanged();
    this.flush();
  }
}
const isd1820 = simpleDef({
  type: 'isd1820',
  name: 'ISD1820 voice record / playback module',
  category: 'Modules',
  description: 'Records up to 10 s while REC is high (the on-board microphone is represented by a tone), PLAYE pulses play the whole message, PLAYL plays while held; drives an 8 Ω speaker on SP+/SP−. All three control pins are active high, as on the module\'s buttons.',
  pins: ['VCC', 'GND', 'REC', 'PLAYE', 'PLAYL', 'SP+', 'SP-'],
  color: '#c62828',
  props: { tone: { type: 'range', label: 'Recorded tone', default: 800, min: 100, max: 4000, step: 10, unit: 'Hz' } },
  summary: (p) => `ISD1820 · ${p.tone} Hz`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 2000));
    for (const pin of ['REC', 'PLAYE', 'PLAYL']) ctx.add(new Resistor(n[pin], n.GND, 100_000));
    const st = ctx.state('message', () => ({ length: 0 }));
    const dev = new Isd1820(n, st, p.tone);
    ctx.add(dev);
    ctx.probe('message', () => st.length);
    ctx.probe('playing', () => (dev.playing ? 1 : 0));
  },
});

// ── DRV2605L haptic driver ─────────────────────────────────────────────────
function effectSeconds(id: number) {
  if (id >= 47 && id <= 51) return 0.2;
  if (id >= 52 && id <= 56) return 0.3;
  if (id >= 70 && id <= 117) return 0.5;
  return 0.06;
}
class Drv2605 extends PinDevice implements I2CTarget {
  readonly regs = new Uint8Array(0x23);
  private ptr = 0;
  private first = false;
  private token = 0;
  private rise = 0;
  amp = 0;
  constructor(n: N) {
    super(n, n.VIN, n.GND, { inputs: ['IN'], vmin: 2.0 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
    this.defaults();
  }
  private defaults() {
    this.regs.fill(0);
    this.regs[0x00] = 0xe0; // DEVICE_ID 7 = DRV2605L
    this.regs[0x01] = 0x40; // standby
    this.regs[0x03] = 0x01;
    this.regs[0x04] = 0x01;
    this.regs[0x16] = 0x3e;
    this.regs[0x17] = 0x8c;
    this.regs[0x1a] = 0x36;
    this.regs[0x1b] = 0x93;
    this.regs[0x1c] = 0xf5;
    this.regs[0x1d] = 0xa0;
  }
  protected onPower(on: boolean) {
    if (!on) {
      this.defaults();
      this.setAmp(0);
    }
  }
  protected stateKey() {
    return this.amp.toFixed(3);
  }
  private get mode() {
    return this.regs[0x01] & 7;
  }
  private get standby() {
    return (this.regs[0x01] & 0x40) !== 0;
  }
  private setAmp(a: number) {
    if (a === this.amp) return;
    this.amp = a;
    this.markChanged();
    this.flush();
  }
  private rtp() {
    const unsigned = (this.regs[0x1d] & 0x08) !== 0;
    const v = this.regs[0x02];
    return unsigned ? v / 255 : Math.max(0, (v > 127 ? v - 256 : v) / 127);
  }
  private refresh() {
    if (this.standby) this.setAmp(0);
    else if (this.mode === 5) this.setAmp(this.rtp());
  }
  private go() {
    const tok = ++this.token;
    this.regs[0x0c] = 1;
    const seq = range(8).map((i) => this.regs[0x04 + i]);
    const stepAt = (i: number) => {
      if (tok !== this.token) return;
      const id = seq[i];
      if (i >= 8 || !id || this.standby) {
        this.regs[0x0c] = 0;
        this.setAmp(0);
        return;
      }
      const wait = id & 0x80;
      this.setAmp(wait ? 0 : 1);
      this.after(wait ? (id & 0x7f) * 0.01 : effectSeconds(id), () => stepAt(i + 1));
    };
    stepAt(0);
  }
  private stopSeq() {
    this.token++;
    this.regs[0x0c] = 0;
    this.setAmp(0);
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin !== 'IN' || this.standby) return;
    const t = this.host.now();
    if (this.mode === 1 && high) this.go();
    else if (this.mode === 2) high ? this.go() : this.stopSeq();
    else if (this.mode === 3) {
      // PWM input: duty cycle sets the drive level.
      if (high) {
        const period = t - this.rise;
        if (this.rise > 0 && period > 0 && this.lastHigh > 0) this.setAmp(clamp(this.lastHigh / period, 0, 1));
        this.rise = t;
      } else this.lastHigh = t - this.rise;
    }
  }
  private lastHigh = 0;
  addresses() {
    return [0x5a];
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
    const r = this.ptr++;
    if (r >= this.regs.length) return true;
    if (r === 0x01 && b & 0x80) {
      this.defaults();
      this.stopSeq();
      return true;
    }
    if (r === 0x00) return true;
    if (r === 0x0c) {
      if (b & 1) this.go();
      else this.stopSeq();
      return true;
    }
    this.regs[r] = b;
    if (r === 0x01 || r === 0x02 || r === 0x1d) this.refresh();
    return true;
  }
  i2cRead() {
    return this.regs[this.ptr++] ?? 0;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const p = this.nodes['OUT+'];
    const m = this.nodes['OUT-'];
    if (this.powered && this.amp > 0) s.source(p, m, this.amp * this.supply * 0.9, 2);
  }
}
const drv2605 = simpleDef({
  type: 'drv2605l',
  name: 'DRV2605L haptic motor driver',
  category: 'Modules',
  description: 'I²C (0x5A) ERM/LRA driver with the TouchSense effect library: load up to 8 waveform IDs, set GO, and OUT+/OUT− drive the vibration motor through the sequence (IDs with bit 7 set are 10 ms waits). Also real-time playback (RTP), edge/level trigger and PWM input on IN. Works with Adafruit_DRV2605.',
  pins: ['VIN', 'GND', 'SCL', 'SDA', 'IN', 'OUT+', 'OUT-'],
  color: '#1d5aa8',
  summary: () => 'DRV2605L',
  build: (ctx, n) => {
    ctx.add(new Resistor(n.VIN, n.GND, 20_000));
    const dev = new Drv2605(n);
    ctx.add(dev);
    ctx.probe('drive', () => dev.amp);
  },
});

// ── IR2110 half-bridge gate driver ──────────────────────────────────────────
class Ir2110 extends PinDevice {
  private uvLow = true;
  private uvHigh = true;
  constructor(n: N) {
    super(n, n.VDD, n.VSS, { inputs: ['HIN', 'LIN', 'SD'], vmin: 3 });
  }
  private get hi() {
    return this.powered && !this.uvHigh && !this.uvLow && this.level('HIN') && !this.level('SD');
  }
  private get lo() {
    return this.powered && !this.uvLow && this.level('LIN') && !this.level('SD');
  }
  protected stateKey() {
    return `${this.hi ? 1 : 0}${this.lo ? 1 : 0}`;
  }
  protected onEdge() {
    this.markChanged();
  }
  update(v: Float64Array) {
    const changed = super.update(v);
    const n = this.nodes;
    const uvLow = at(v, n.VCC) - at(v, n.COM) < (this.uvLow ? 8.6 : 8.2);
    const uvHigh = at(v, n.VB) - at(v, n.VS) < (this.uvHigh ? 8.6 : 8.2);
    if (uvLow === this.uvLow && uvHigh === this.uvHigh) return changed;
    this.uvLow = uvLow;
    this.uvHigh = uvHigh;
    return true;
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    s.conductance(n.VCC, n.COM, 1 / 40_000);
    s.conductance(n.VB, n.VS, 1 / 60_000);
    s.conductance(n.HO, this.hi ? n.VB : n.VS, 1 / 5);
    s.conductance(n.LO, this.lo ? n.VCC : n.COM, 1 / 5);
  }
}
const IR2110_PINS = ['LO', 'COM', 'VCC', 'NC1', 'VS', 'VB', 'HO', 'NC2', 'VDD', 'HIN', 'SD', 'LIN', 'VSS', 'NC3'];
const ir2110 = dipPart(
  'ir2110',
  'IR2110 high/low-side MOSFET driver',
  'Half-bridge gate driver: HIN/LIN logic (VDD/VSS, 3.3–20 V) switch HO between VB and VS (floating, bootstrap-supplied up to 500 V) and LO between VCC and COM, ≈ 2 A peak. SD high turns both off; each side stays off below ≈ 8.6 V of supply (UVLO).',
  IR2110_PINS,
  'IR2110',
  (ctx) => {
    const n = nodesOf(ctx, IR2110_PINS);
    ctx.add(new Resistor(n.VDD, n.VSS, 100_000));
    ctx.add(new Ir2110(n));
  },
);

// ── SG3525 PWM controller ──────────────────────────────────────────────────
const AMP_GAIN = 5000;
class Sg3525 implements Element {
  dynamic = true;
  nonlinear = true;
  maxDt = 5e-7;
  constructor(readonly n: N, readonly st: { charging: boolean; flip: boolean; on: boolean; ok: boolean; sd: boolean; sat: number }) {}
  stamp(s: Stamper) {
    const n = this.n;
    const st = this.st;
    s.conductance(n.VCC, n.GND, 1 / 1500);
    // RT is held at 2 V; the oscillator charges CT with 1.71 × the RT current (0.7·RT·CT ramp).
    s.source(n.RT, n.GND, 2, 50);
    const k = 1.714 / 50;
    stampCurrent(s, n.CT, n.GND, [n.RT, n.GND], k * (2 - (s.v(n.RT) - s.v(n.GND))), [-k, k]);
    // Discharge ends at the 0.9 V valley (pulled towards it so one time step can't overshoot).
    if (!st.charging) s.source(n.DISCH, n.GND, 0.88, 10);
    // Transconductance error amplifier, clamped to its output swing.
    // Linear within a solve; saturation at the output swing is decided per accepted step (keeps Newton stable).
    const Ro = 2000;
    if (st.sat) s.source(n.COMP, n.GND, st.sat > 0 ? 4.8 : 0.2, Ro);
    else {
      const vt = 2.5 + AMP_GAIN * (s.v(n.NI) - s.v(n.INV));
      stampCurrent(s, n.COMP, n.GND, [n.NI, n.INV, n.COMP, n.GND], (vt - (s.v(n.COMP) - s.v(n.GND))) / Ro, [AMP_GAIN / Ro, -AMP_GAIN / Ro, -1 / Ro, 1 / Ro]);
    }
    s.conductance(n.SS, n.GND, st.sd ? 1 / 100 : 1e-9);
    s.source(n.SS, n.GND, 5.1, 100_000);
    const a = st.ok && st.on && !st.flip;
    const b = st.ok && st.on && st.flip;
    s.conductance(n.OUTA, a ? n.VC : n.GND, 1 / 10);
    s.conductance(n.OUTB, b ? n.VC : n.GND, 1 / 10);
    s.conductance(n.OSC, st.charging ? n.GND : n.VREF, 1 / 1000);
  }
  accept(v: Float64Array) {
    const n = this.n;
    const st = this.st;
    const g = at(v, n.GND);
    const ct = at(v, n.CT) - g;
    if (st.charging && ct >= 3.3) st.charging = false;
    else if (!st.charging && ct <= 0.91) {
      st.charging = true;
      st.flip = !st.flip;
    }
    st.ok = at(v, n.VCC) - g > 7;
    st.sd = at(v, n.SD) - g > 0.8;
    const vt = 2.5 + AMP_GAIN * (at(v, n.NI) - at(v, n.INV));
    // Leave saturation once the drive points back into range; enter it when the linear output leaves the swing.
    if (st.sat > 0) st.sat = vt < 4.8 ? 0 : 1;
    else if (st.sat < 0) st.sat = vt > 0.2 ? 0 : -1;
    else st.sat = at(v, n.COMP) - g > 4.8 ? 1 : at(v, n.COMP) - g < 0.2 ? -1 : 0;
    const comp = Math.min(at(v, n.COMP), at(v, n.SS)) - g;
    st.on = st.charging && !st.sd && ct < comp;
  }
}
const SG_PINS = ['INV', 'NI', 'SYNC', 'OSC', 'CT', 'RT', 'DISCH', 'SS', 'COMP', 'SD', 'OUTA', 'GND', 'VC', 'OUTB', 'VCC', 'VREF'];
const sg3525 = dipPart(
  'sg3525',
  'SG3525 PWM controller',
  'Push-pull PWM IC for inverters and SMPS: the oscillator ramps CT from 0.9 to 3.3 V in 0.7·RT·CT (DISCH → CT for minimum dead time, or through RD), OUTA and OUTB alternate each cycle and stay on while the ramp is below the error-amplifier output (COMP), limited by soft-start. VREF = 5.1 V; SD > 0.8 V shuts down.',
  SG_PINS,
  'SG3525',
  (ctx) => {
    const n = nodesOf(ctx, SG_PINS);
    ctx.add(new Regulator(n.VCC, n.GND, n.VREF, 5.1, 1.5, 0));
    ctx.add(new Sg3525(n, ctx.state('osc', () => ({ charging: true, flip: false, on: false, ok: false, sd: false, sat: 0 }))));
  },
);

// ── ICL8038 waveform generator ─────────────────────────────────────────────
class Icl8038 implements Element {
  dynamic = true;
  nonlinear = true;
  maxDt = 2e-6;
  constructor(readonly n: N, readonly st: { charging: boolean }) {}
  stamp(s: Stamper) {
    const n = this.n;
    const vn = n['V-'];
    s.conductance(n['V+'], vn, 1 / 8000);
    s.conductance(n['V+'], n.FMB, 1 / 10_000);
    s.conductance(n.FMB, vn, 1 / 40_000);
    // Current sources: pins 4/5 are held at the FM sweep voltage; their RA/RB currents charge and discharge C.
    const g = 1 / 20;
    const [p4, p5, p8, c] = [n.RA, n.RB, n.FMS, n.C];
    const v = [p4, p5, p8, c, vn].map((x) => s.v(x));
    const ia = Math.max(0, g * (v[0] - v[2]));
    const ga = v[0] > v[2] ? g : 0;
    if (this.st.charging) {
      s.device([p4, p5, p8, c, vn], [ia, 0, 0, -ia, 0], [[ga, 0, -ga, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [-ga, 0, ga, 0, 0], [0, 0, 0, 0, 0]], v);
    } else {
      const ib = Math.max(0, g * (v[1] - v[2]));
      const gb = v[1] > v[2] ? g : 0;
      s.device(
        [p4, p5, p8, c, vn],
        [ia, ib, 0, -(ia - 2 * ib), -3 * ib],
        [[ga, 0, -ga, 0, 0], [0, gb, -gb, 0, 0], [0, 0, 0, 0, 0], [-ga, 2 * gb, ga - 2 * gb, 0, 0], [0, -3 * gb, 3 * gb, 0, 0]],
        v,
      );
      s.conductance(n.SQ, vn, 1 / 20);
    }
    // Buffered triangle and the shaped sine (from the timing capacitor's voltage).
    const vs = s.v(n['V+']) - s.v(vn);
    const tri = s.v(c) - s.v(vn);
    stampCurrent(s, n.TRI, vn, [c, vn, n.TRI], (tri - (s.v(n.TRI) - s.v(vn))) / 200, [1 / 200, 0, -1 / 200]);
    const x = vs > 0.5 ? clamp((tri - vs / 2) / (vs / 6), -1, 1) : 0;
    s.source(n.SINE, vn, vs / 2 + 0.22 * vs * Math.sin((Math.PI / 2) * x), 1000);
  }
  accept(v: Float64Array) {
    const n = this.n;
    const vs = at(v, n['V+']) - at(v, n['V-']);
    const vc = at(v, n.C) - at(v, n['V-']);
    if (this.st.charging && vc >= (2 * vs) / 3) this.st.charging = false;
    else if (!this.st.charging && vc <= vs / 3) this.st.charging = true;
  }
}
const ICL_PINS = ['SADJ1', 'SINE', 'TRI', 'RA', 'RB', 'V+', 'FMB', 'FMS', 'SQ', 'C', 'V-', 'SADJ2', 'NC1', 'NC2'];
const icl8038 = dipPart(
  'icl8038',
  'ICL8038 function generator',
  'Precision waveform generator: RA and RB (from V+ to pins 4/5) set the charge and discharge currents of C between ⅓ and ⅔ of the supply, giving f ≈ 0.3 / (R·C) when RA = RB. Square (open collector, pin 9, needs a pull-up), triangle (pin 3) and sine (pin 2). Tie FM bias (7) to FM sweep (8) for a fixed frequency.',
  ICL_PINS,
  'ICL8038',
  (ctx) => {
    const n = nodesOf(ctx, ICL_PINS);
    ctx.add(new Icl8038(n, ctx.state('osc', () => ({ charging: true }))));
  },
);

// ── LM723 adjustable regulator ─────────────────────────────────────────────
class Lm723 implements Element {
  nonlinear = true;
  constructor(readonly n: N) {}
  stamp(s: Stamper) {
    const n = this.n;
    s.conductance(n['V+'], n['V-'], 1 / 4800);
    s.conductance(n.VZ, n.VOUT, 1e-6);
    // Error amplifier drives the pass transistor from VC into VOUT; the CL–CS transistor steals drive above 0.65 V.
    const G = 10;
    const K = 50;
    const nodes = [n.NI, n.INV, n.CL, n.CS];
    const [vni, vinv, vcl, vcs] = nodes.map((x) => s.v(x));
    let i = G * (vni - vinv);
    let di = [G, -G, 0, 0];
    const limit = K * (0.652 - (vcl - vcs));
    if (limit < i) {
      i = limit;
      di = [0, 0, -K, K];
    }
    const headroom = s.v(n.VC) - s.v(n.VOUT) > 1.5;
    if (i < 0 || !headroom) {
      i = 0;
      di = [0, 0, 0, 0];
    }
    stampCurrent(s, n.VOUT, n.VC, nodes, i, di);
  }
}
const LM723_PINS = ['NC1', 'CL', 'CS', 'INV', 'NI', 'VREF', 'V-', 'NC2', 'VZ', 'VOUT', 'VC', 'V+', 'COMP', 'NC3'];
const lm723 = dipPart(
  'lm723',
  'LM723 adjustable voltage regulator',
  'Classic lab-supply regulator: a 7.15 V reference (VREF), an error amplifier (NI, INV) and a 150 mA series pass transistor from VC to VOUT. Divide VREF onto NI and tie INV to VOUT for 2–7 V; a sense resistor between CL (VOUT side) and CS (load side) limits current at 0.65 V / R.',
  LM723_PINS,
  'LM723',
  (ctx) => {
    const n = nodesOf(ctx, LM723_PINS);
    ctx.add(new Regulator(n['V+'], n['V-'], n.VREF, 7.15, 2, 0));
    ctx.add(new Lm723(n));
  },
);

// ── RC lost-model alarm ────────────────────────────────────────────────────
class LostAlarm extends PinDevice {
  private rise = 0;
  private lastPulse = -1;
  private armed = false;
  alarm = false;
  constructor(n: N) {
    super(n, n['+'], n['-'], { inputs: ['S'], vmin: 3, thresholds: [1, 2] });
  }
  protected stateKey() {
    return this.alarm ? 'a' : '';
  }
  protected onPower(on: boolean) {
    if (on && !this.armed) {
      this.armed = true;
      this.lastPulse = this.host.now();
      const watch = () => {
        const t = this.host.now();
        const lost = t - this.lastPulse > 1;
        if (lost !== this.alarm && (this.powered || lost)) this.set(lost);
        this.after(0.05, watch);
      };
      this.after(0.05, watch);
    }
  }
  private sw = false;
  private set(lost: boolean) {
    const a = lost || this.sw;
    if (a === this.alarm) return;
    this.alarm = a;
    this.markChanged();
    this.flush();
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin !== 'S') return;
    const t = this.host.now();
    if (high) {
      this.rise = t;
      return;
    }
    const w = t - this.rise;
    if (w < 0.0008 || w > 0.0022) return;
    this.lastPulse = t;
    // A channel switched past 1.8 ms sounds the "find my model" beeper on demand.
    this.sw = w > 0.0018;
    this.set(false);
  }
}
const lostAlarm: ComponentDef = {
  ...simpleDef({
    type: 'rc-lost-alarm',
    name: 'Lost-model alarm buzzer (RC)',
    category: 'RC',
    description: 'Plugs into a spare receiver channel: beeps when servo pulses stop for over a second (signal or power loss — its own cell keeps it beeping) or when the channel is switched above 1.8 ms.',
    pins: ['-', '+', 'S'],
    color: '#212121',
    summary: () => 'LOST ALARM',
    build: (ctx, n) => {
      ctx.add(new Resistor(n['+'], n['-'], 10_000));
      const dev = new LostAlarm(n);
      ctx.add(dev);
      ctx.probe('beeping', () => (dev.alarm ? 1 : 0));
    },
  }),
};

// ── PWM DC motor speed controller ──────────────────────────────────────────
/** Averaged PWM stage: OUT = duty × IN, input current = duty × output current; freewheels instead of sinking. */
class DutyStage implements Element {
  nonlinear = true;
  constructor(readonly n: N, readonly duty: number) {}
  stamp(s: Stamper) {
    const { 'VIN+': vp, 'VIN-': vn, 'M+': mp, 'M-': mn } = this.n;
    const G = 50;
    const d = this.duty;
    const nodes = [vp, vn, mp, mn];
    const v = nodes.map((x) => s.v(x));
    let i = G * (d * (v[0] - v[1]) - (v[2] - v[3]));
    let row = [G * d, -G * d, -G, G];
    if (i < 0 || d === 0) {
      i = 0;
      row = [0, 0, 0, 0];
    }
    s.device(nodes, [d * i, -d * i, -i, i], [row.map((x) => d * x), row.map((x) => -d * x), row.map((x) => -x), row], v);
    s.conductance(mp, mn, 1e-6);
    s.conductance(vp, vn, 1 / 20_000);
  }
}
const pwmSpeed = simpleDef({
  type: 'pwm-motor-controller',
  name: 'PWM DC motor speed controller (knob)',
  category: 'Modules',
  description: 'Stand-alone 4.5–60 V, up to 40 A low-side PWM board with a speed knob: the motor sees speed% × supply on average and the supply only provides that fraction of the motor current (a ~20 kHz switcher, simulated as its average).',
  pins: ['VIN+', 'VIN-', 'M+', 'M-'],
  color: '#37474f',
  props: { speed: { type: 'range', label: 'Speed knob', default: 50, min: 0, max: 100, step: 1, unit: '%' } },
  summary: (p) => `PWM ${p.speed}%`,
  build: (ctx, n, p) => {
    ctx.add(new DutyStage(n, p.speed / 100));
    ctx.probe('duty', () => p.speed / 100);
  },
});

export const BATCH_10: ComponentDef[] = [
  tca9548a,
  hc595Module,
  oled066,
  ssd1309,
  max232,
  max3232Module,
  max490,
  rs232to485,
  mcp2515,
  tja1050,
  dac0808,
  apds9930,
  tsl2584,
  hx710b,
  cs1238,
  isd1820,
  drv2605,
  ir2110,
  sg3525,
  icl8038,
  lm723,
  lostAlarm,
  pwmSpeed,
];
