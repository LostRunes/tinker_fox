import { useEffect, useRef } from 'react';
import type { ComponentDef, ElecContext } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { HD44780, glyphRows } from '../../sim/hd44780';
import { Diode, Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { Glow, LEG } from '../common';

const option = (value: string, label = value) => ({ value, label });
type View = Record<string, any>;
const useView = (id: string) => useViews((s) => s.views.get(id)) as View | undefined;

/** A canvas embedded in the SVG, redrawn whenever `version` changes. */
export function PixelCanvas(props: { x: number; y: number; w: number; h: number; pw: number; ph: number; version: unknown; draw(g: CanvasRenderingContext2D): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = props.draw;
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g) draw(g);
  }, [props.version, draw]);
  return (
    <foreignObject x={props.x} y={props.y} width={props.w} height={props.h} pointerEvents="none">
      <canvas ref={ref} width={props.pw} height={props.ph} style={{ width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' }} />
    </foreignObject>
  );
}

/** Header pins in a horizontal row at y, starting at x. */
const row = (ids: string[], x: number, y: number, labels?: string[]) => ids.map((id, i) => ({ id, x: x + i * 10, y, label: labels?.[i] ?? id }));
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

// ── SSD1306 OLED (I²C) ──────────────────────────────────────────────────────
const SSD_ARGS: Record<number, number> = { 0x81: 1, 0x20: 1, 0x21: 2, 0x22: 2, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1, 0x8d: 1, 0xa3: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5 };

export class SSD1306 extends PinDevice implements I2CTarget {
  readonly ram: Uint8Array;
  private col = 0;
  private page = 0;
  private colStart = 0;
  private colEnd = 127;
  private pageStart = 0;
  private pageEnd: number;
  private mode = 2;
  private cmd: number[] = [];
  private expectControl = true;
  private dataMode = false;
  private single = false;
  on = false;
  invert = false;
  remap = false;
  comReverse = false;
  version = 0;

  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly address: number,
    readonly height: number,
    /** SH1106 has 132 RAM columns with the visible 128 starting at column 2. */
    readonly ramWidth = 128,
    readonly colOffset = 0,
    /** Visible columns (64 on the 0.66" 64×48 panel). */
    readonly width = 128,
    /** 4-wire SPI instead of I²C: CS selects, DC high = data. */
    spi = false,
  ) {
    super(nodes, vcc, gnd, spi ? { vmin: 2.8, inputs: ['CS', 'DC', 'RES'] } : { vmin: 2.8 });
    this.ram = new Uint8Array(ramWidth * (height / 8));
    this.pageEnd = height / 8 - 1;
    if (spi) {
      this.spi = {
        spiSelected: () => this.powered && !this.level('CS'),
        spiTransfer: (b) => {
          if (this.level('DC')) this.data(b);
          else this.command(b);
          return 0;
        },
      };
      this.bus = { spi: { mosi: nodes.SDA, sck: nodes.SCL } };
    } else {
      this.i2c = this;
      this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
    }
  }

  protected onEdge(pin: string, high: boolean) {
    // RES low clears the controller (display off, RAM kept like the real part's undefined state).
    if (pin === 'RES' && !high) {
      this.on = false;
      this.cmd = [];
      this.version++;
    }
  }

  protected onPower(on: boolean) {
    if (!on) {
      this.ram.fill(0);
      this.on = false;
      this.version++;
    }
  }

  addresses() {
    return [this.address];
  }
  i2cStart() {
    this.expectControl = true;
  }
  i2cRead() {
    return 0;
  }
  i2cWrite(b: number) {
    if (this.expectControl) {
      this.single = (b & 0x80) !== 0;
      this.dataMode = (b & 0x40) !== 0;
      this.expectControl = false;
      return true;
    }
    if (this.dataMode) this.data(b);
    else this.command(b);
    if (this.single) this.expectControl = true;
    return true;
  }

  private command(b: number) {
    this.cmd.push(b);
    if (this.cmd.length < 1 + (SSD_ARGS[this.cmd[0]] ?? 0)) return;
    const [c, a1, a2] = this.cmd;
    this.cmd = [];
    this.version++;
    const pages = this.height / 8;
    if (c === 0xae || c === 0xaf) this.on = c === 0xaf;
    else if (c === 0xa6 || c === 0xa7) this.invert = c === 0xa7;
    else if (c === 0xa0 || c === 0xa1) this.remap = c === 0xa1;
    else if (c === 0xc0 || c === 0xc8) this.comReverse = c === 0xc8;
    else if (c === 0x20) this.mode = a1 & 3;
    else if (c === 0x21) {
      this.colStart = this.col = a1 & 127;
      this.colEnd = a2 & 127;
    } else if (c === 0x22) {
      this.pageStart = this.page = a1 % pages;
      this.pageEnd = a2 % pages;
    } else if (c >= 0xb0 && c <= 0xb7) this.page = (c & 7) % pages;
    else if (c <= 0x0f) this.col = (this.col & 0xf0) | c;
    else if (c >= 0x10 && c <= 0x1f) this.col = (this.col & 0x0f) | ((c & 0x0f) << 4);
  }

  private data(b: number) {
    this.ram[this.page * this.ramWidth + (this.col % this.ramWidth)] = b;
    this.version++;
    if (this.mode === 0) {
      if (++this.col > this.colEnd) {
        this.col = this.colStart;
        if (++this.page > this.pageEnd) this.page = this.pageStart;
      }
    } else if (this.mode === 1) {
      if (++this.page > this.pageEnd) {
        this.page = this.pageStart;
        if (++this.col > this.colEnd) this.col = this.colStart;
      }
    } else this.col = (this.col + 1) % this.ramWidth;
  }

  snapshot() {
    return {
      version: this.version,
      ram: this.ram.slice(),
      on: this.on && this.powered,
      invert: this.invert,
      remap: this.remap,
      comReverse: this.comReverse,
      height: this.height,
      ramWidth: this.ramWidth,
      colOffset: this.colOffset,
      width: this.width,
    };
  }
}

export function OledScreen({ id, x, y, w, h, color }: { id: string; x: number; y: number; w: number; h: number; color: string }) {
  const view = useView(id);
  const height = (view?.height as number) ?? 64;
  const width = (view?.width as number) ?? 128;
  return (
    <PixelCanvas
      x={x}
      y={y}
      w={w}
      h={h}
      pw={width}
      ph={height}
      version={view?.version}
      draw={(g) => {
        g.fillStyle = '#05070a';
        g.fillRect(0, 0, width, height);
        if (!view?.on) return;
        const ram = view.ram as Uint8Array;
        const ramWidth = (view.ramWidth as number) ?? 128;
        const colOffset = (view.colOffset as number) ?? 0;
        const img = g.createImageData(width, height);
        const [r, gg, b] = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
        for (let page = 0; page < height / 8; page++) {
          for (let c = 0; c < width; c++) {
            const byte = ram[page * ramWidth + c + colOffset];
            for (let bit = 0; bit < 8; bit++) {
              const lit = (((byte >> bit) & 1) === 1) !== view.invert;
              if (!lit) continue;
              const px = view.remap ? c : width - 1 - c;
              const rowIdx = page * 8 + bit;
              const py = view.comReverse ? rowIdx : height - 1 - rowIdx;
              const o = (py * width + px) * 4;
              img.data[o] = r;
              img.data[o + 1] = gg;
              img.data[o + 2] = b;
              img.data[o + 3] = 255;
            }
          }
        }
        g.putImageData(img, 0, 0);
      }}
    />
  );
}

function oled(height: 64 | 32, sh1106 = false): ComponentDef {
  const pins = sh1106 ? ['VCC', 'GND', 'SCL', 'SDA'] : ['GND', 'VCC', 'SCL', 'SDA'];
  return {
    type: sh1106 ? 'sh1106' : `ssd1306-${height}`,
    name: sh1106 ? 'OLED 1.3" 128×64 (SH1106, I²C)' : `OLED ${height === 32 ? '0.91' : '0.96'}" 128×${height} (SSD1306, I²C)`,
    category: 'Displays',
    description: sh1106
      ? 'Monochrome 1.3" OLED on I²C (0x3C). Works with Adafruit_SH110X (SH1106G) and U8g2.'
      : 'Monochrome OLED on I²C (address 0x3C by default). Works with Adafruit_SSD1306 / U8g2.',
    width: 110,
    height: height === 64 ? 100 : 60,
    pins: row(pins, 40, 10),
    props: {
      address: { type: 'select', label: 'I²C address', default: '60', options: [option('60', '0x3C'), option('61', '0x3D')] },
      color: { type: 'select', label: 'Pixel colour', default: '#d8f6ff', options: [option('#d8f6ff', 'White'), option('#5ad1ff', 'Blue'), option('#ffd84a', 'Yellow')] },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 250)); // ~20 mA panel draw
      const dev = new SSD1306(n, n.VCC, n.GND, parseInt(part.props.address, 10), height, sh1106 ? 132 : 128, sh1106 ? 2 : 0);
      const st = ctx.state('oled', () => ({ ram: null as Uint8Array | null }));
      if (st.ram && st.ram.length === dev.ram.length) dev.ram.set(st.ram);
      st.ram = dev.ram;
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => {
      const h = height === 64 ? 100 : 60;
      const sh = height === 64 ? 56 : 28;
      return (
        <g>
          <rect x={0} y={0} width={110} height={h} rx={5} fill="#0c3d78" stroke="#082648" />
          {[6, 104].flatMap((x) => [6, h - 6].map((y) => <circle key={`${x},${y}`} cx={x} cy={y} r={3} fill="#e8e8e8" stroke="#888" />))}
          {pins.map((p, i) => (
            <g key={p}>
              <circle cx={40 + i * 10} cy={10} r={2.6} fill="#d4af37" />
              <text x={40 + i * 10} y={20} fontSize={3.6} fill="#fff" textAnchor="middle">{p}</text>
            </g>
          ))}
          <rect x={5} y={24} width={100} height={sh + 8} rx={2} fill="#000" />
          <OledScreen id={part.id} x={9} y={28} w={92} h={sh} color={part.props.color} />
        </g>
      );
    },
  };
}
export const oled64 = oled(64);
export const oled32 = oled(32);
export const oledSH1106 = oled(64, true);

// ── Character LCDs (HD44780) ────────────────────────────────────────────────
export function LcdScreen({ id, x, y, cols, rows, backlight }: { id: string; x: number; y: number; cols: number; rows: number; backlight: string }) {
  const view = useView(id);
  const cw = 6;
  const ch = 9;
  const pw = cols * cw + 1;
  const ph = rows * ch + 1;
  return (
    <PixelCanvas
      x={x}
      y={y}
      w={pw * 2.2}
      h={ph * 2.2}
      pw={pw * 4}
      ph={ph * 4}
      version={`${view?.version}|${view?.light}|${backlight}`}
      draw={(g) => {
        const lit = view?.light !== false && !!view;
        const bg = lit ? backlight : '#4d5a2f';
        g.fillStyle = bg;
        g.fillRect(0, 0, pw * 4, ph * 4);
        const on = view?.on;
        const lines = (view?.lines as number[][]) ?? [];
        const cg = new Uint8Array((view?.cgram as number[]) ?? 64);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const glyph = on ? glyphRows(lines[r]?.[c] ?? 0x20, cg) : new Array(8).fill(0);
            const cursorHere = on && view?.cursor && view.cursor[0] === r && view.cursor[1] === c;
            for (let yy = 0; yy < 8; yy++) {
              for (let xx = 0; xx < 5; xx++) {
                const dot = ((glyph[yy] >> (4 - xx)) & 1) === 1 || (cursorHere && yy === 7);
                g.fillStyle = dot ? '#101c10' : 'rgba(0,0,0,0.07)';
                g.fillRect((1 + c * cw + xx) * 4, (1 + r * ch + yy) * 4, 3.4, 3.4);
              }
            }
          }
        }
      }}
    />
  );
}

/** PCF8574 backpack: P0 RS, P1 RW, P2 E, P3 backlight, P4–P7 → D4–D7. */
class LcdI2C extends PinDevice implements I2CTarget {
  readonly lcd: HD44780;
  private port = 0xff;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly address: number, cols: number, rows: number, saved: HD44780 | null) {
    super(nodes, vcc, gnd, { vmin: 2.8 });
    this.lcd = saved && saved.cols === cols && saved.rows === rows ? saved : new HD44780(cols, rows);
    this.i2c = this;
    this.bus = { i2c: { sda: nodes.SDA, scl: nodes.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cRead() {
    return this.port;
  }
  i2cWrite(b: number) {
    const prev = this.port;
    this.port = b;
    if (prev & 0x04 && !(b & 0x04)) this.lcd.strobe((b & 0x01) !== 0, b & 0xf0);
    if ((prev ^ b) & 0x08) this.lcd.version++;
    return true;
  }
  snapshot() {
    return { ...this.lcd.snapshot(), light: (this.port & 0x08) !== 0 && this.powered, on: this.lcd.displayOn && this.powered };
  }
}

const BACKLIGHTS = [option('#9ccc3c', 'Yellow-green'), option('#3d8bd9', 'Blue'), option('#e9e9e9', 'White')];

function lcdI2C(cols: number, rows: number): ComponentDef {
  const pins = ['GND', 'VCC', 'SDA', 'SCL'];
  const screenW = (cols * 6 + 1) * 2.2;
  const screenH = (rows * 9 + 1) * 2.2;
  const w = Math.ceil((screenW + 40) / 10) * 10;
  const h = Math.ceil((screenH + 50) / 10) * 10;
  return {
    type: `lcd${cols}x${rows}-i2c`,
    name: `LCD ${cols}×${rows} (I²C backpack)`,
    category: 'Displays',
    description: 'HD44780 character LCD with PCF8574 I²C backpack (address 0x27 or 0x3F). Works with LiquidCrystal_I2C.',
    width: w,
    height: h,
    pins: row(pins, 10, h - 10),
    props: {
      address: { type: 'select', label: 'I²C address', default: '39', options: [option('39', '0x27'), option('63', '0x3F')] },
      backlight: { type: 'select', label: 'Backlight', default: '#9ccc3c', options: BACKLIGHTS },
    },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n.VCC, n.GND, 200));
      const st = ctx.state('lcd', () => ({ lcd: null as HD44780 | null }));
      const dev = new LcdI2C(n, n.VCC, n.GND, parseInt(part.props.address, 10), cols, rows, st.lcd);
      st.lcd = dev.lcd;
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={0} width={w} height={h - 16} rx={4} fill="#1d6b2f" stroke="#0f3d1a" />
        <rect x={12} y={10} width={screenW + 16} height={screenH + 16} rx={3} fill="#222" />
        <LcdScreen id={part.id} x={20} y={18} cols={cols} rows={rows} backlight={part.props.backlight} />
        <rect x={4} y={h - 18} width={46} height={14} rx={2} fill="#1a1a1a" />
        {pins.map((p, i) => (
          <g key={p}>
            <path d={`M${10 + i * 10} ${h - 12} V${h - 10}`} stroke={LEG} />
            <text x={10 + i * 10} y={h - 15} fontSize={3.6} fill="#fff" textAnchor="middle">{p}</text>
          </g>
        ))}
      </g>
    ),
  };
}
export const lcd1602I2C = lcdI2C(16, 2);
export const lcd2004I2C = lcdI2C(20, 4);

export class LcdParallel extends PinDevice {
  readonly lcd: HD44780;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, cols: number, rows: number, saved: HD44780 | null) {
    super(nodes, vcc, gnd, { inputs: ['RS', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'], vmin: 2.8 });
    this.lcd = saved && saved.cols === cols && saved.rows === rows ? saved : new HD44780(cols, rows);
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin !== 'E' || level) return;
    let bus = 0;
    for (let i = 0; i < 8; i++) if (this.level(`D${i}`)) bus |= 1 << i;
    this.lcd.strobe(this.level('RS'), bus);
  }
  snapshot() {
    return { ...this.lcd.snapshot(), on: this.lcd.displayOn && this.powered };
  }
}

const LCD_PINS = ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'];
function lcdParallel(cols: number, rows: number): ComponentDef {
  const screenW = (cols * 6 + 1) * 2.2;
  const screenH = (rows * 9 + 1) * 2.2;
  const w = Math.max(180, Math.ceil((screenW + 40) / 10) * 10);
  const h = Math.ceil((screenH + 50) / 10) * 10;
  return {
    type: `lcd${cols}x${rows}`,
    name: `LCD ${cols}×${rows} (parallel)`,
    category: 'Displays',
    description: 'HD44780 character LCD, 16-pin header. Works with the LiquidCrystal library (4- or 8-bit). A/K power the backlight.',
    width: w,
    height: h,
    pins: row(LCD_PINS, 10, 10),
    props: { backlight: { type: 'select', label: 'Backlight', default: '#9ccc3c', options: BACKLIGHTS } },
    electrical(ctx) {
      const n = nodesOf(ctx, LCD_PINS);
      ctx.add(new Resistor(n.VDD, n.VSS, 2000));
      const bl = new Diode(ctx.internal(), n.K, { vf: 3, iRef: 0.02 });
      ctx.add(new Resistor(n.A, bl.a, 20));
      ctx.add(bl);
      ctx.probe('bl', (v) => bl.current(v));
      const st = ctx.state('lcd', () => ({ lcd: null as HD44780 | null }));
      const dev = new LcdParallel(n, n.VDD, n.VSS, cols, rows, st.lcd);
      st.lcd = dev.lcd;
      ctx.add(dev);
      ctx.view(() => ({ ...dev.snapshot() }));
    },
    Render: ({ part, state }) => (
      <g>
        <rect x={0} y={0} width={w} height={h} rx={4} fill="#1d6b2f" stroke="#0f3d1a" />
        {LCD_PINS.map((p, i) => (
          <g key={p}>
            <circle cx={10 + i * 10} cy={10} r={2.5} fill="#d4af37" />
            <text x={10 + i * 10} y={19} fontSize={3.4} fill="#fff" textAnchor="middle">{p}</text>
          </g>
        ))}
        <rect x={12} y={24} width={screenW + 16} height={screenH + 16} rx={3} fill="#222" />
        <LcdScreen id={part.id} x={20} y={32} cols={cols} rows={rows} backlight={(state.bl ?? 0) > 0.002 ? part.props.backlight : '#4d5a2f'} />
      </g>
    ),
  };
}
export const lcd1602 = lcdParallel(16, 2);
export const lcd2004 = lcdParallel(20, 4);

// ── MAX7219 8×8 LED matrix ──────────────────────────────────────────────────
export class Max7219 extends PinDevice implements SPITarget {
  private shiftReg = 0;
  readonly rows = new Uint8Array(8);
  shutdown = true;
  test = false;
  intensity = 7;
  /** Code-B decode bits per digit (register 0x09) and the scan limit (0x0B). */
  decode = 0;
  scan = 7;
  version = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number) {
    super(nodes, vcc, gnd, { inputs: ['DIN', 'CS', 'CLK'], vmin: 4 });
    this.spi = this;
    this.bus = { spi: { mosi: nodes.DIN, sck: nodes.CLK } };
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer(b: number) {
    this.shiftReg = ((this.shiftReg << 8) | b) & 0xffff;
    return 0;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CLK' && level) this.shiftReg = ((this.shiftReg << 1) | (this.level('DIN') ? 1 : 0)) & 0xffff;
    if (pin === 'CS' && level) this.latch();
  }
  private latch() {
    const reg = (this.shiftReg >> 8) & 0x0f;
    const data = this.shiftReg & 0xff;
    if (reg >= 1 && reg <= 8) this.rows[reg - 1] = data;
    else if (reg === 0x09) this.decode = data;
    else if (reg === 0x0a) this.intensity = data & 0x0f;
    else if (reg === 0x0b) this.scan = data & 7;
    else if (reg === 0x0c) this.shutdown = (data & 1) === 0;
    else if (reg === 0x0f) this.test = (data & 1) === 1;
    this.version++;
  }
  snapshot() {
    return { version: this.version, rows: Array.from(this.rows), on: this.powered && !this.shutdown, test: this.test, intensity: this.intensity, decode: this.decode, scan: this.scan };
  }
}

export const max7219Matrix: ComponentDef = {
  type: 'max7219-matrix',
  name: 'MAX7219 8×8 LED matrix',
  category: 'Displays',
  description: 'Red 8×8 dot matrix with MAX7219 driver. Works with LedControl (bit-banged) and MD_MAX72XX (hardware SPI).',
  width: 110,
  height: 100,
  pins: row(['VCC', 'GND', 'DIN', 'CS', 'CLK'], 10, 90).map((p) => ({ ...p, x: 10, y: 20 + (p.x - 10) })),
  electrical(ctx) {
    const n = nodesOf(ctx, ['VCC', 'GND', 'DIN', 'CS', 'CLK']);
    ctx.add(new Resistor(n.VCC, n.GND, 500));
    const dev = new Max7219(n, n.VCC, n.GND);
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    const on = view?.on;
    const rows = (view?.rows as number[]) ?? [];
    const bright = 0.45 + ((view?.intensity as number) ?? 7) / 30;
    return (
      <g>
        <rect x={0} y={0} width={110} height={100} rx={3} fill="#1b5e20" />
        {['VCC', 'GND', 'DIN', 'CS', 'CLK'].map((p, i) => (
          <text key={p} x={16} y={22 + i * 10} fontSize={4} fill="#fff">{p}</text>
        ))}
        <rect x={26} y={8} width={80} height={84} rx={2} fill="#141414" />
        {Array.from({ length: 64 }, (_, i) => {
          const r = Math.floor(i / 8);
          const c = i % 8;
          const lit = on && (view?.test || ((rows[r] ?? 0) >> (7 - c)) & 1);
          return <circle key={i} cx={32 + c * 10} cy={15 + r * 10} r={3.6} fill={lit ? '#ff3020' : '#3a1210'} opacity={lit ? bright : 1} />;
        })}
      </g>
    );
  },
};

// ── TM1637 4-digit display ──────────────────────────────────────────────────
class TM1637 extends PinDevice {
  private active = false;
  private bits = 0;
  private byte = 0;
  private acking = false;
  private first = true;
  private addr = 0;
  readonly digits = new Uint8Array(6);
  on = false;
  brightness = 7;
  version = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number) {
    super(nodes, vcc, gnd, { inputs: ['CLK', 'DIO'], outputs: ['DIO'], openDrain: ['DIO'], pullUps: { CLK: 10_000, DIO: 10_000 }, vmin: 3 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'DIO' && this.level('CLK') && !this.acking) {
      if (!level) {
        this.active = true;
        this.first = true;
        this.bits = 0;
        this.byte = 0;
      } else this.active = false;
      return;
    }
    if (pin !== 'CLK' || !this.active) return;
    if (level) {
      if (this.bits < 8) this.byte |= (this.level('DIO') ? 1 : 0) << this.bits++;
    } else if (this.bits === 8 && !this.acking) {
      this.acking = true;
      this.drive('DIO', false);
      this.receive(this.byte);
    } else if (this.acking) {
      this.acking = false;
      this.drive('DIO', 'z');
      this.bits = 0;
      this.byte = 0;
    }
  }
  private receive(b: number) {
    if (this.first) {
      this.first = false;
      if ((b & 0xc0) === 0xc0) this.addr = b & 0x07;
      else if ((b & 0xc0) === 0x80) {
        this.on = (b & 0x08) !== 0;
        this.brightness = b & 0x07;
      }
    } else if (this.addr < 6) this.digits[this.addr++] = b;
    this.version++;
  }
  snapshot() {
    return { version: this.version, digits: Array.from(this.digits), on: this.on && this.powered, brightness: this.brightness };
  }
}

export const SEG7 = [
  'M3 1 h10 l-1.5 2 h-7 z',
  'M13.5 1.5 l1.5 1.5 v8 l-1.5 1 l-1.5 -1 v-7.5 z',
  'M13.5 13 l1.5 1 v8 l-1.5 1.5 l-1.5 -2 v-7.5 z',
  'M3 24 h10 l-1.5 -2 h-7 z',
  'M2.5 13 l1.5 1 v7.5 l-1.5 2 l-1.5 -1.5 v-8 z',
  'M2.5 1.5 l1.5 1.5 v7.5 l-1.5 1 l-1.5 -1 v-8 z',
  'M4 11.5 h8 l1.5 1 l-1.5 1 h-8 l-1.5 -1 z',
];

export const tm1637: ComponentDef = {
  type: 'tm1637',
  name: 'TM1637 4-digit display',
  category: 'Displays',
  description: '4-digit 7-segment module with colon. Works with the TM1637Display library.',
  width: 120,
  height: 60,
  pins: row(['CLK', 'DIO', 'VCC', 'GND'], 110, 10).map((p, i) => ({ ...p, x: 110, y: 15 + i * 10 })),
  electrical(ctx) {
    const n = nodesOf(ctx, ['CLK', 'DIO', 'VCC', 'GND']);
    ctx.add(new Resistor(n.VCC, n.GND, 300));
    const dev = new TM1637(n, n.VCC, n.GND);
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    const digits = (view?.digits as number[]) ?? [];
    const opacity = 0.5 + ((view?.brightness as number) ?? 7) / 14;
    return (
      <g>
        <rect x={0} y={0} width={120} height={60} rx={3} fill="#1e4fa0" />
        {['CLK', 'DIO', 'VCC', 'GND'].map((p, i) => (
          <text key={p} x={104} y={17 + i * 10} fontSize={4} fill="#fff" textAnchor="end">{p}</text>
        ))}
        <rect x={4} y={8} width={86} height={44} rx={2} fill="#141414" />
        {[0, 1, 2, 3].map((d) => (
          <g key={d} transform={`translate(${8 + d * 21} 17) skewX(-6)`}>
            {SEG7.map((path, s) => {
              const lit = view?.on && ((digits[d] ?? 0) >> s) & 1;
              return <path key={s} d={path} fill={lit ? '#ff3020' : '#3a1210'} opacity={lit ? opacity : 1} />;
            })}
          </g>
        ))}
        <circle cx={47} cy={26} r={1.6} fill={view?.on && (digits[1] ?? 0) & 0x80 ? '#ff3020' : '#3a1210'} />
        <circle cx={47} cy={34} r={1.6} fill={view?.on && (digits[1] ?? 0) & 0x80 ? '#ff3020' : '#3a1210'} />
      </g>
    );
  },
};

// ── WS2812B NeoPixels ───────────────────────────────────────────────────────
export class NeoPixel extends PinDevice {
  private lastRise = 0;
  private lastFall = 0;
  private bitCount = 0;
  private current = 0;
  private index = 0;
  private readonly pending: Uint32Array;
  readonly colors: Uint32Array;
  version = 0;
  /** `thresholds`: absolute input levels, for 12 V parts (WS2811) whose logic runs from an internal 5 V. */
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly count: number, thresholds?: [number, number]) {
    super(nodes, vcc, gnd, { inputs: ['DIN'], vmin: 3.5, thresholds });
    this.pending = new Uint32Array(count);
    this.colors = new Uint32Array(count);
  }
  protected onEdge(_pin: string, level: boolean) {
    const t = this.host.now();
    if (level) {
      if (t - this.lastFall > 50e-6) this.reset();
      this.lastRise = t;
      return;
    }
    this.lastFall = t;
    const bit = t - this.lastRise > 0.55e-6 ? 1 : 0;
    this.current = (this.current << 1) | bit;
    if (++this.bitCount === 24) {
      if (this.index < this.count) this.pending[this.index] = this.current;
      this.index++;
      this.bitCount = 0;
      this.current = 0;
    }
    // Latch once the line has stayed low for the reset time.
    const fall = t;
    this.after(60e-6, () => {
      if (this.lastFall === fall && this.lastRise < fall) this.reset();
    });
  }
  private reset() {
    if (this.index > 0) {
      this.colors.set(this.pending);
      this.version++;
    }
    this.index = 0;
    this.bitCount = 0;
    this.current = 0;
  }
  snapshot() {
    return { version: this.version + (this.powered ? 0 : 0.5), colors: Array.from(this.colors), on: this.powered };
  }
}

function neopixel(type: string, name: string, count: number, shape: 'ring' | 'strip'): ComponentDef {
  const ring = shape === 'ring';
  const radius = Math.max(30, count * 3.4);
  const w = ring ? Math.ceil((radius * 2 + 24) / 10) * 10 : count * 20 + 20;
  const h = ring ? w + 20 : 40;
  const pos = (i: number): [number, number] =>
    ring ? [w / 2 + radius * Math.sin((i / count) * Math.PI * 2), w / 2 - radius * Math.cos((i / count) * Math.PI * 2)] : [20 + i * 20, 20];
  const pins = (ring ? row(['GND', 'VCC', 'DIN'], w / 2 - 10, h - 10) : [
    { id: 'GND', x: 0, y: 10, label: 'GND' },
    { id: 'VCC', x: 0, y: 20, label: '5V' },
    { id: 'DIN', x: 0, y: 30, label: 'DIN' },
  ]).map((p) => ({ ...p, x: Math.round(p.x / 10) * 10 }));
  // The wires' solder tab: a strip's left end, or a small board hanging below a ring.
  const Tab = () =>
    ring ? (
      <g>
        <rect x={pins[0].x - 6} y={w - 4} width={pins[2].x - pins[0].x + 12} height={h - w - 4} rx={2} fill="#151515" />
        {pins.map((p) => (
          <path key={p.id} d={`M${p.x} ${h - 14} V${p.y}`} stroke={LEG} strokeWidth={1.4} />
        ))}
      </g>
    ) : (
      <g>
        {pins.map((p) => (
          <g key={p.id}>
            <path d={`M${p.x} ${p.y} H8`} stroke={LEG} strokeWidth={1.4} />
            <circle cx={8} cy={p.y} r={1.8} fill="#c9a227" />
          </g>
        ))}
      </g>
    );
  return {
    type,
    name,
    category: 'Displays',
    description: `${count} WS2812B addressable RGB LEDs. Works with Adafruit_NeoPixel and FastLED.`,
    width: w,
    height: h,
    pins,
    electrical(ctx) {
      const n = nodesOf(ctx, ['GND', 'VCC', 'DIN']);
      ctx.add(new Resistor(n.VCC, n.GND, 5000 / count));
      const dev = new NeoPixel(n, n.VCC, n.GND, count);
      const st = ctx.state('px', () => ({ colors: null as Uint32Array | null }));
      if (st.colors?.length === count) dev.colors.set(st.colors);
      st.colors = dev.colors;
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => {
      const view = useView(part.id);
      const colors = (view?.colors as number[]) ?? [];
      return (
        <g>
          {ring && <Tab />}
          {ring ? (
            <circle cx={w / 2} cy={w / 2} r={radius + 9} fill="none" stroke="#151515" strokeWidth={16} />
          ) : (
            <rect x={6} y={4} width={w - 8} height={32} rx={3} fill="#151515" />
          )}
          {!ring && <Tab />}
          {Array.from({ length: count }, (_, i) => {
            const grb = view?.on ? colors[i] ?? 0 : 0;
            const r = (grb >> 8) & 0xff;
            const g = (grb >> 16) & 0xff;
            const b = grb & 0xff;
            const level = Math.max(r, g, b) / 255;
            const [x, y] = pos(i);
            const css = `rgb(${Math.min(255, r * 1.6 + 40 * level)},${Math.min(255, g * 1.6 + 40 * level)},${Math.min(255, b * 1.6 + 40 * level)})`;
            return (
              <g key={i}>
                <rect x={x - 6} y={y - 6} width={12} height={12} rx={2} fill="#eee" />
                {level > 0.02 && <Glow cx={x} cy={y} r={12} color={`#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`} intensity={0.5 + level} />}
                <circle cx={x} cy={y} r={4.2} fill={level > 0.02 ? css : '#cfd3d6'} />
              </g>
            );
          })}
        </g>
      );
    },
  };
}
export const neopixelSingle = neopixel('neopixel-1', 'NeoPixel (single WS2812B)', 1, 'strip');
export const neopixelStrip8 = neopixel('neopixel-strip-8', 'NeoPixel stick (8)', 8, 'strip');
export const neopixelRing12 = neopixel('neopixel-ring-12', 'NeoPixel ring (12)', 12, 'ring');
export const neopixelRing16 = neopixel('neopixel-ring-16', 'NeoPixel ring (16)', 16, 'ring');
export const neopixelRing24 = neopixel('neopixel-ring-24', 'NeoPixel ring (24)', 24, 'ring');

export const DISPLAY_MODULES: ComponentDef[] = [
  oled64, oled32, oledSH1106, lcd1602I2C, lcd2004I2C, lcd1602, lcd2004, max7219Matrix, tm1637,
  neopixelSingle, neopixelStrip8, neopixelRing12, neopixelRing16, neopixelRing24,
];
