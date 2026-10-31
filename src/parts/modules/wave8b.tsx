// ILI9225 2.2" TFT (TFT_22_ILI9225), SSD1680 2.9" e-paper (GxEPD2_290_T94) and the CC1101
// sub-GHz transceiver (SmartRC-CC1101-Driver-Lib), modelled from their libraries' traffic.
import type { ComponentDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { nodesOf } from './sensors';
import { PixelCanvas } from './displays';
import { TftScreen } from './tft';

const FONT = "'Nunito', sans-serif";
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;

/** Shared byte collection for write-only SPI displays: hardware SPI or bit-banged (MSB first, SCK rising). */
abstract class SpiDisplay extends PinDevice implements SPITarget {
  private shift = 0;
  private bits = 0;
  constructor(
    n: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly p: { cs: string; dc: string; sck: string; mosi: string; rst: string },
    outputs: string[] = [],
  ) {
    super(n, vcc, gnd, { inputs: [p.cs, p.dc, p.sck, p.mosi, p.rst], outputs, vmin: 2.4 });
    this.spi = this;
    this.bus = { spi: { mosi: n[p.mosi], sck: n[p.sck] } };
  }
  spiSelected() {
    return this.powered && !this.level(this.p.cs);
  }
  spiTransfer(b: number) {
    this.byte(this.level(this.p.dc), b);
    return 0xff;
  }
  protected onEdge(pin: string, level: boolean) {
    const p = this.p;
    if (pin === p.rst && !level) this.reset();
    if (pin === p.cs) {
      this.bits = 0;
      this.shift = 0;
      this.csEdge(level);
    }
    if (pin === p.sck && level && !this.level(p.cs)) {
      this.shift = ((this.shift << 1) | (this.level(p.mosi) ? 1 : 0)) & 0xff;
      if (++this.bits === 8) {
        this.bits = 0;
        this.byte(this.level(p.dc), this.shift);
      }
    }
  }
  protected csEdge(_high: boolean) {}
  protected abstract reset(): void;
  /** One byte; `data` is the DC/RS level (high = data / parameter). */
  protected abstract byte(data: boolean, b: number): void;
}

// ── ILI9225 ─────────────────────────────────────────────────────────────────
class ILI9225 extends SpiDisplay {
  readonly fb = new Uint16Array(176 * 220);
  private readonly regs = new Uint16Array(256);
  private index = 0;
  private hi: number | null = null;
  private x = 0;
  private y = 0;
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { cs: 'CS', dc: 'RS', sck: 'CLK', mosi: 'SDI', rst: 'RST' });
    this.reset();
  }
  protected reset() {
    this.regs.fill(0);
    this.regs[0x36] = 175;
    this.regs[0x38] = 219;
    this.regs[0x03] = 0x1030;
    this.version++;
  }
  protected csEdge() {
    this.hi = null;
  }
  protected byte(data: boolean, b: number) {
    if (this.hi === null) {
      this.hi = b;
      return;
    }
    const w = (this.hi << 8) | b;
    this.hi = null;
    if (!data) {
      this.index = w & 0xff;
      return;
    }
    if (this.index === 0x22) return this.pixel(w);
    this.regs[this.index] = w;
    if (this.index === 0x20) this.x = w;
    else if (this.index === 0x21) this.y = w;
    this.version++;
  }
  private pixel(color: number) {
    const r = this.regs;
    const [xs, xe, ys, ye] = [r[0x37], r[0x36], r[0x39], r[0x38]];
    if (this.x < 176 && this.y < 220) this.fb[this.y * 176 + this.x] = color;
    // Entry mode R03: ID0 (bit 4) x increments, ID1 (bit 5) y increments, AM (bit 3) y moves first.
    const em = r[0x03];
    const dx = em & 0x10 ? 1 : -1;
    const dy = em & 0x20 ? 1 : -1;
    const wrapX = () => (dx > 0 ? xs : xe);
    const wrapY = () => (dy > 0 ? ys : ye);
    const outX = (x: number) => x < xs || x > xe;
    const outY = (y: number) => y < ys || y > ye;
    if (em & 0x08) {
      this.y += dy;
      if (outY(this.y)) {
        this.y = wrapY();
        this.x += dx;
        if (outX(this.x)) this.x = wrapX();
      }
    } else {
      this.x += dx;
      if (outX(this.x)) {
        this.x = wrapX();
        this.y += dy;
        if (outY(this.y)) this.y = wrapY();
      }
    }
    this.version++;
  }
  snapshot() {
    const on = (this.regs[0x07] & 0x0003) === 0x0003 || (this.regs[0x07] & 0x1000) !== 0;
    return { version: this.version, fb: this.fb.slice(), on: this.powered && on, invert: false };
  }
}

const ILI_PINS = ['VCC', 'GND', 'GND2', 'NC', 'NC2', 'NC3', 'CLK', 'SDI', 'RS', 'RST', 'CS', 'LED'];
export const ili9225: ComponentDef = {
  type: 'ili9225-tft',
  name: 'TFT 2.2" 176×220 (ILI9225, SPI)',
  category: 'Displays',
  description: 'Colour TFT with 16-bit register access over SPI. Works with TFT_22_ILI9225 (software SPI: (RST, RS, CS, SDI, CLK, LED), or hardware SPI: (RST, RS, CS, LED)).',
  width: 170,
  height: 210,
  pins: ILI_PINS.map((id, i) => ({ id, x: 30 + i * 10, y: 210 })),
  internal: [['GND', 'GND2']],
  electrical(ctx) {
    const n = nodesOf(ctx, ILI_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 200));
    ctx.add(new Resistor(n.LED, n.GND, 100));
    const st = ctx.state('tft', () => ({ dev: null as ILI9225 | null }));
    const dev = new ILI9225(n, n.VCC, n.GND);
    if (st.dev) dev.fb.set(st.dev.fb);
    st.dev = dev;
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={170} height={206} rx={3} fill="#c62828" />
      <rect x={14} y={8} width={142} height={176} fill="#111" />
      <TftScreen id={part.id} x={18} y={12} w={134} h={168} pw={176} ph={220} />
      {ILI_PINS.map((p, i) => (
        <text key={p} x={30 + i * 10} y={200} fontSize={3} fill="#fff" textAnchor="middle">
          {p.replace(/\d$/, '')}
        </text>
      ))}
    </g>
  ),
};

// ── SSD1680 2.9" e-paper ────────────────────────────────────────────────────
const EPD_W = 128;
const EPD_H = 296;
class SSD1680 extends SpiDisplay {
  private readonly bw = new Uint8Array((EPD_W / 8) * EPD_H).fill(0xff);
  private readonly prev = new Uint8Array((EPD_W / 8) * EPD_H).fill(0xff);
  readonly shown = new Uint8Array((EPD_W / 8) * EPD_H).fill(0xff);
  private cmd = 0;
  private args: number[] = [];
  private xs = 0;
  private xe = 15;
  private ys = 0;
  private ye = EPD_H - 1;
  private x = 0;
  private y = 0;
  private updateMode = 0xf7;
  private sleeping = false;
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly st: { shown: Uint8Array | null }) {
    super(n, vcc, gnd, { cs: 'CS', dc: 'DC', sck: 'CLK', mosi: 'DIN', rst: 'RST' }, ['BUSY']);
    if (st.shown) this.shown.set(st.shown);
    st.shown = this.shown;
  }
  protected onPower(on: boolean) {
    if (on) {
      this.drive('BUSY', false);
      this.flush();
    }
  }
  protected reset() {
    this.sleeping = false;
  }
  protected byte(data: boolean, b: number) {
    if (this.sleeping) return;
    if (!data) {
      this.cmd = b;
      this.args = [];
      if (b === 0x20) this.activate();
      return;
    }
    const a = this.args;
    a.push(b);
    switch (this.cmd) {
      case 0x24:
      case 0x26: {
        const ram = this.cmd === 0x24 ? this.bw : this.prev;
        if (this.x < 16 && this.y < EPD_H) ram[this.y * 16 + this.x] = b;
        if (++this.x > this.xe) {
          this.x = this.xs;
          if (++this.y > this.ye) this.y = this.ys;
        }
        break;
      }
      case 0x44:
        if (a.length === 2) [this.xs, this.xe] = [a[0] & 0x1f, a[1] & 0x1f];
        break;
      case 0x45:
        if (a.length === 4) [this.ys, this.ye] = [a[0] | (a[1] << 8), a[2] | (a[3] << 8)];
        break;
      case 0x4e:
        this.x = b & 0x1f;
        break;
      case 0x4f:
        if (a.length === 2) this.y = a[0] | (a[1] << 8);
        break;
      case 0x22:
        this.updateMode = b;
        break;
      case 0x10:
        if (b & 1) this.sleeping = true;
        break;
    }
  }
  /** Master activation: BUSY goes high for the update time, then the panel shows RAM 0x24. */
  private activate() {
    const u = this.updateMode;
    const refresh = (u & 0x04) !== 0; // display update bit
    const t = !refresh ? 0.03 : u === 0xfc || u === 0xff ? 0.12 : 0.4;
    this.drive('BUSY', true);
    this.flush();
    this.after(t, () => {
      if (refresh) {
        this.shown.set(this.bw);
        this.version++;
      }
      this.drive('BUSY', false);
      this.flush();
    });
  }
  snapshot() {
    return { version: this.version, shown: this.shown.slice() };
  }
}

const EPD_PINS = ['VCC', 'GND', 'DIN', 'CLK', 'CS', 'DC', 'RST', 'BUSY'];
export const epaper29: ComponentDef = {
  type: 'epaper-2.9',
  name: 'E-paper 2.9" 128×296 (SSD1680)',
  category: 'Displays',
  description: 'Black/white e-ink module (Waveshare/GoodDisplay GDEM029T94). Works with GxEPD2 (GxEPD2_290_T94, paged drawing). BUSY is high during a refresh (shortened here to ~0.4 s); the image stays when power is removed.',
  width: 200,
  height: 110,
  pins: EPD_PINS.map((id, i) => ({ id, x: 0, y: 20 + i * 10 })),
  electrical(ctx) {
    const n = nodesOf(ctx, EPD_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 2000));
    const st = ctx.state('epd', () => ({ shown: null as Uint8Array | null }));
    const dev = new SSD1680(n, n.VCC, n.GND, st);
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    return (
      <g>
        <rect x={4} y={4} width={196} height={102} rx={4} fill="#263238" />
        {EPD_PINS.map((p, i) => (
          <text key={p} x={8} y={21.5 + i * 10} fontSize={3.6} fill="#fff">
            {p}
          </text>
        ))}
        {/* The panel is 128 × 296 portrait; drawn rotated to landscape here. */}
        <PixelCanvas
          x={34}
          y={14}
          w={160}
          h={70}
          pw={EPD_H}
          ph={EPD_W}
          version={view?.version}
          draw={(g) => {
            g.fillStyle = '#e8e6df';
            g.fillRect(0, 0, EPD_H, EPD_W);
            const shown = view?.shown as Uint8Array | undefined;
            if (!shown) return;
            g.fillStyle = '#1b1b1b';
            for (let y = 0; y < EPD_H; y++)
              for (let xb = 0; xb < 16; xb++) {
                const b = shown[y * 16 + xb];
                if (b === 0xff) continue;
                for (let bit = 0; bit < 8; bit++) if (!((b >> (7 - bit)) & 1)) g.fillRect(y, EPD_W - 1 - (xb * 8 + bit), 1, 1);
              }
          }}
        />
        <text x={114} y={98} fontSize={5} fill="#90a4ae" textAnchor="middle" fontFamily={FONT}>
          2.9" e-paper
        </text>
      </g>
    );
  },
};

// ── CC1101 ──────────────────────────────────────────────────────────────────
const CC_AIR = new Set<CC1101>();
const CC_RESET: [number, number][] = [
  [0x00, 0x29],
  [0x01, 0x2e],
  [0x02, 0x3f],
  [0x04, 0xd3],
  [0x05, 0x91],
  [0x06, 0xff],
  [0x07, 0x04],
  [0x08, 0x45],
  [0x0d, 0x1e],
  [0x0e, 0xc4],
  [0x0f, 0xec],
  [0x10, 0x8c],
  [0x11, 0x22],
  [0x12, 0x02],
  [0x17, 0x30],
];

class CC1101 extends PinDevice implements SPITarget {
  readonly regs = new Uint8Array(0x30);
  private txFifo: number[] = [];
  private rxFifo: number[] = [];
  private header = -1;
  private state: 'idle' | 'rx' | 'tx' = 'idle';
  private status = { rssi: 0, lqi: 0 };
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly rssiDbm: number) {
    super(n, vcc, gnd, { inputs: ['CSN'], outputs: ['SO', 'GDO0'], vmin: 1.8 });
    this.spi = this;
    this.bus = { spi: { mosi: n.SI, sck: n.SCK, miso: n.SO } };
    this.resetRegs();
  }
  private resetRegs() {
    this.regs.fill(0);
    for (const [a, v] of CC_RESET) this.regs[a] = v;
  }
  protected onPower(on: boolean) {
    if (on) {
      CC_AIR.add(this);
      this.drive('GDO0', false);
      this.drive('SO', 'z');
      this.flush();
    } else CC_AIR.delete(this);
  }
  detach() {
    CC_AIR.delete(this);
    super.detach();
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'CSN') return;
    // CHIP_RDYn: SO goes low as soon as CSN falls (the library waits for it before every transfer).
    this.header = -1;
    this.drive('SO', level ? 'z' : false);
    this.flush();
  }
  spiSelected() {
    return this.powered && !this.level('CSN');
  }
  private chipStatus() {
    return (this.state === 'rx' ? 1 : this.state === 'tx' ? 2 : 0) << 4;
  }
  private strobe(a: number) {
    switch (a) {
      case 0x30:
        this.resetRegs();
        this.state = 'idle';
        this.txFifo = [];
        this.rxFifo = [];
        break;
      case 0x34:
        this.state = 'rx';
        break;
      case 0x35:
        this.transmit();
        break;
      case 0x36:
      case 0x39:
        this.state = 'idle';
        break;
      case 0x3a:
        this.rxFifo = [];
        break;
      case 0x3b:
        this.txFifo = [];
        break;
    }
  }
  private matches(o: CC1101) {
    return [0x0d, 0x0e, 0x0f, 0x0a, 0x10, 0x11, 0x12, 0x04, 0x05].every((a) => this.regs[a] === o.regs[a]);
  }
  private gdo0(high: boolean) {
    this.drive('GDO0', high);
    this.flush();
  }
  private transmit() {
    if (this.state === 'tx' || !this.txFifo.length) return;
    const packet = this.txFifo.slice();
    this.state = 'tx';
    // GDO0 (IOCFG0 = 0x06): high from sync word to end of packet, here ~2 ms.
    const listeners = [...CC_AIR].filter((o) => o !== this && o.state === 'rx' && o.matches(this));
    this.after(0.0002, () => {
      this.gdo0(true);
      listeners.forEach((o) => o.gdo0(true));
    });
    this.after(0.0022, () => {
      this.gdo0(false);
      this.state = 'idle';
      for (const o of listeners) o.deliver(packet);
    });
  }
  private deliver(packet: number[]) {
    const rssiRaw = Math.round((this.rssiDbm + 74) * 2) & 0xff;
    this.status = { rssi: rssiRaw, lqi: 0x80 | 0x2e };
    this.rxFifo.push(...packet, rssiRaw, 0x80 | 0x2e);
    this.state = 'idle'; // MCSM1 default: RX → IDLE after a packet
    this.gdo0(false);
  }
  private statusReg(a: number) {
    switch (a) {
      case 0x30:
        return 0x00; // PARTNUM
      case 0x31:
        return 0x14; // VERSION
      case 0x33:
        return this.status.lqi;
      case 0x34:
        return this.status.rssi;
      case 0x35:
        return this.state === 'rx' ? 0x0d : this.state === 'tx' ? 0x13 : 0x01; // MARCSTATE
      case 0x3a:
        return Math.min(this.txFifo.length, 0x7f);
      case 0x3b:
        return Math.min(this.rxFifo.length, 0x7f);
      default:
        return 0;
    }
  }
  spiTransfer(b: number) {
    if (this.header < 0) {
      this.header = b;
      const a = b & 0x3f;
      const read = (b & 0x80) !== 0;
      const burst = (b & 0x40) !== 0;
      if (a >= 0x30 && a <= 0x3d && !(read && burst)) this.strobe(a);
      return this.chipStatus();
    }
    const h = this.header;
    const a = h & 0x3f;
    const read = (h & 0x80) !== 0;
    const burst = (h & 0x40) !== 0;
    if (a === 0x3f) {
      if (read) return this.rxFifo.shift() ?? 0;
      this.txFifo.push(b);
      return this.chipStatus();
    }
    if (a >= 0x30 && a <= 0x3d) return read && burst ? this.statusReg(a) : this.chipStatus();
    if (a === 0x3e) return 0;
    const v = read ? this.regs[a] : ((this.regs[a] = b), this.chipStatus());
    if (burst) this.header = (h & 0xc0) | ((a + 1) & 0x3f);
    return v;
  }
}

const CC_PINS = ['GND', 'VCC', 'GDO0', 'CSN', 'SCK', 'SI', 'SO', 'GDO2'];
export const cc1101: ComponentDef = {
  type: 'cc1101',
  name: 'CC1101 sub-GHz transceiver (433 MHz)',
  category: 'Communication',
  description:
    '315/433/868/915 MHz FSK/OOK radio on SPI. Works with SmartRC-CC1101-Driver-Lib (ELECHOUSE_cc1101: Init, setCCMode(1), SendData, CheckReceiveFlag, ReceiveData): modules on the same frequency, data rate and sync word exchange packets. SO goes low when CSN falls (chip ready). 3.3 V.',
  width: 90,
  height: 50,
  pins: CC_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  props: { rssi: { type: 'range', label: 'Received signal', default: -55, min: -110, max: -20, step: 1, unit: 'dBm' } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, CC_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 300));
    ctx.add(new CC1101(n, n.VCC, n.GND, part.props.rssi));
  },
  Render: () => (
    <g>
      <rect x={2} y={4} width={86} height={38} rx={3} fill="#1b5e20" />
      <rect x={30} y={10} width={20} height={20} fill="#111" />
      <text x={40} y={22} fontSize={4} fill="#bbb" textAnchor="middle">
        CC1101
      </text>
      {CC_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 42 V50`} stroke="#a7adb3" strokeWidth={1.4} />
          <text x={10 + i * 10} y={40} fontSize={3} fill="#fff" textAnchor="middle">
            {p}
          </text>
        </g>
      ))}
    </g>
  ),
};

export const WAVE_8B: ComponentDef[] = [ili9225, epaper29, cc1101];
