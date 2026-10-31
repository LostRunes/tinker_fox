// Display wave 4: HT16K33 backpacks (8×8 matrix and 4-digit 7-segment), the Nokia 5110 PCD8544
// and the ST7920 128×64 graphic LCD in serial mode — each following its usual library.
import type { ComponentDef } from '../types';
import { type I2CTarget, PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';
import { nodesOf } from './sensors';
import { PixelCanvas, SEG7 } from './displays';

const option = (value: string, label = value) => ({ value, label });
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;
const FONT = "'Nunito', sans-serif";

// ── HT16K33 ─────────────────────────────────────────────────────────────────
class HT16K33 extends PinDevice implements I2CTarget {
  readonly ram = new Uint8Array(16);
  private ptr = 0;
  private first = true;
  osc = false;
  on = false;
  blink = 0;
  brightness = 15;
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number, readonly address: number) {
    super(n, vcc, gnd, { vmin: 2.5 });
    this.i2c = this;
    this.bus = { i2c: { sda: n.SDA, scl: n.SCL } };
  }
  addresses() {
    return [this.address];
  }
  i2cStart(_a: number, write: boolean) {
    if (write) this.first = true;
  }
  i2cWrite(b: number) {
    if (this.first) {
      this.first = false;
      const kind = b & 0xf0;
      if (kind === 0x20) this.osc = (b & 1) === 1;
      else if (kind === 0x80) {
        this.on = (b & 1) === 1;
        this.blink = (b >> 1) & 3;
      } else if (kind === 0xe0) this.brightness = b & 0x0f;
      else if (kind === 0x00) this.ptr = b & 0x0f;
      this.version++;
      return true;
    }
    this.ram[this.ptr] = b;
    this.ptr = (this.ptr + 1) & 0x0f;
    this.version++;
    return true;
  }
  i2cRead() {
    return 0;
  }
  snapshot() {
    return { version: this.version, ram: Array.from(this.ram), on: this.on && this.osc && this.powered, brightness: this.brightness };
  }
}

const HT_PINS = ['VCC', 'GND', 'SDA', 'SCL'];
const htAddress = { address: { type: 'select' as const, label: 'I²C address', default: String(0x70), options: Array.from({ length: 8 }, (_, i) => option(String(0x70 + i), `0x${(0x70 + i).toString(16).toUpperCase()}`)) } };

export const ht16k33Matrix: ComponentDef = {
  type: 'ht16k33-matrix',
  name: 'HT16K33 8×8 LED matrix backpack',
  category: 'Displays',
  description: 'I²C LED matrix driver (0x70–0x77) under an 8×8 matrix. Works with the Adafruit LED Backpack library (Adafruit_8x8matrix: drawPixel, writeDisplay).',
  width: 100,
  height: 100,
  pins: HT_PINS.map((id, i) => ({ id, x: 20 + i * 20, y: 100 })),
  props: { ...htAddress, color: { type: 'select', label: 'LED colour', default: '#ff3020', options: [option('#ff3020', 'Red'), option('#30ff50', 'Green'), option('#ffd030', 'Yellow'), option('#4aa8ff', 'Blue'), option('#ffffff', 'White')] } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, HT_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 500));
    const dev = new HT16K33(n, n.VCC, n.GND, parseInt(part.props.address, 10));
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    const ram: number[] = view?.ram ?? [];
    const opacity = 0.45 + ((view?.brightness as number) ?? 15) / 30;
    return (
      <g>
        <rect x={0} y={0} width={100} height={92} rx={3} fill="#141414" />
        {Array.from({ length: 64 }, (_, i) => {
          const y = Math.floor(i / 8);
          const x = i % 8;
          const lit = view?.on && ((ram[2 * y] ?? 0) >> ((x + 7) % 8)) & 1;
          return <circle key={i} cx={15 + x * 10} cy={11 + y * 10} r={3.8} fill={lit ? part.props.color : '#2a1210'} opacity={lit ? opacity : 1} />;
        })}
        {HT_PINS.map((p, i) => (
          <g key={p}>
            <path d={`M${20 + i * 20} 92 V100`} stroke={LEG} strokeWidth={1.4} />
            <text x={20 + i * 20} y={90} fontSize={3.5} fill="#fff" textAnchor="middle">
              {p}
            </text>
          </g>
        ))}
      </g>
    );
  },
};

export const ht16k33Seg: ComponentDef = {
  type: 'ht16k33-7seg',
  name: 'HT16K33 4-digit 7-segment backpack',
  category: 'Displays',
  description: '0.56" 4-digit display with colon on an HT16K33 (I²C 0x70–0x77). Works with Adafruit_7segment (print, drawColon, writeDisplay).',
  width: 120,
  height: 60,
  pins: HT_PINS.map((id, i) => ({ id, x: 30 + i * 20, y: 60 })),
  props: htAddress,
  electrical(ctx, part) {
    const n = nodesOf(ctx, HT_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 500));
    const dev = new HT16K33(n, n.VCC, n.GND, parseInt(part.props.address, 10));
    ctx.add(dev);
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part }) => {
    const view = useView(part.id);
    const ram: number[] = view?.ram ?? [];
    const on = !!view?.on;
    const opacity = 0.45 + ((view?.brightness as number) ?? 15) / 30;
    const colon = on && ((ram[4] ?? 0) & 0x02) !== 0;
    return (
      <g>
        <rect x={0} y={0} width={120} height={52} rx={3} fill="#141414" />
        {[0, 2, 6, 8].map((addr, d) => (
          <g key={d} transform={`translate(${10 + d * 26 + (d > 1 ? 8 : 0)} 13) skewX(-6)`}>
            {SEG7.map((path, s) => {
              const lit = on && ((ram[addr] ?? 0) >> s) & 1;
              return <path key={s} d={path} fill={lit ? '#ff3020' : '#3a1210'} opacity={lit ? opacity : 1} />;
            })}
            <circle cx={17.5} cy={23} r={1.4} fill={on && (ram[addr] ?? 0) & 0x80 ? '#ff3020' : '#3a1210'} />
          </g>
        ))}
        <circle cx={63} cy={21} r={1.8} fill={colon ? '#ff3020' : '#3a1210'} />
        <circle cx={62} cy={31} r={1.8} fill={colon ? '#ff3020' : '#3a1210'} />
        {HT_PINS.map((p, i) => (
          <g key={p}>
            <path d={`M${30 + i * 20} 52 V60`} stroke={LEG} strokeWidth={1.4} />
            <text x={30 + i * 20} y={50} fontSize={3.5} fill="#fff" textAnchor="middle">
              {p}
            </text>
          </g>
        ))}
      </g>
    );
  },
};

// ── PCD8544 (Nokia 5110) ────────────────────────────────────────────────────
class PCD8544 extends PinDevice implements SPITarget {
  readonly ram = new Uint8Array(504);
  private x = 0;
  private y = 0;
  private h = false;
  private vertical = false;
  private bits = 0;
  private shift = 0;
  powerDown = true;
  mode = 0; // 0 blank, 1 all on, 2 normal, 3 inverse
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['RST', 'CE', 'DC', 'DIN', 'CLK'], vmin: 2.7 });
    this.spi = this;
    this.bus = { spi: { mosi: n.DIN, sck: n.CLK } };
  }
  spiSelected() {
    return this.powered && !this.level('CE');
  }
  spiTransfer(b: number) {
    this.byte(b);
    return 0xff;
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'RST' && !level) {
      this.x = this.y = 0;
      this.h = false;
      this.powerDown = true;
      this.mode = 0;
      this.version++;
      return;
    }
    if (pin === 'CE') {
      this.bits = 0;
      this.shift = 0;
      return;
    }
    if (pin !== 'CLK' || !level || this.level('CE')) return;
    this.shift = ((this.shift << 1) | (this.level('DIN') ? 1 : 0)) & 0xff;
    if (++this.bits === 8) {
      this.bits = 0;
      this.byte(this.shift);
    }
  }
  private byte(b: number) {
    if (this.level('DC')) {
      this.ram[this.y * 84 + this.x] = b;
      if (this.vertical) {
        if (++this.y > 5) {
          this.y = 0;
          this.x = (this.x + 1) % 84;
        }
      } else if (++this.x > 83) {
        this.x = 0;
        this.y = (this.y + 1) % 6;
      }
      this.version++;
      return;
    }
    if ((b & 0xf8) === 0x20) {
      this.powerDown = (b & 0x04) !== 0;
      this.vertical = (b & 0x02) !== 0;
      this.h = (b & 0x01) !== 0;
    } else if (!this.h) {
      if ((b & 0xf8) === 0x08) this.mode = ((b >> 2) & 1) * 2 + (b & 1);
      else if ((b & 0xf8) === 0x40) this.y = Math.min(5, b & 0x07);
      else if (b & 0x80) this.x = Math.min(83, b & 0x7f);
    }
    this.version++;
  }
  snapshot() {
    return { version: this.version, ram: this.ram.slice(), mode: this.mode, on: this.powered && !this.powerDown };
  }
}

const NOKIA_PINS = ['RST', 'CE', 'DC', 'DIN', 'CLK', 'VCC', 'BL', 'GND'];
export const nokia5110: ComponentDef = {
  type: 'nokia-5110',
  name: 'Nokia 5110 LCD (PCD8544, 84×48)',
  category: 'Displays',
  description: 'Monochrome 84×48 SPI LCD with a backlight pin. Works with Adafruit_PCD8544 (software SPI: (CLK, DIN, DC, CE, RST), or hardware SPI).',
  width: 120,
  height: 110,
  pins: NOKIA_PINS.map((id, i) => ({ id, x: 20 + i * 10, y: 0 })),
  props: { backlight: { type: 'select', label: 'Backlight colour', default: '#8fd3ff', options: [option('#8fd3ff', 'Blue'), option('#b9f6ca', 'Green'), option('#ffffff', 'White')] } },
  electrical(ctx) {
    const n = nodesOf(ctx, NOKIA_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    ctx.add(new Resistor(n.BL, n.GND, 300));
    const dev = new PCD8544(n, n.VCC, n.GND);
    ctx.add(dev);
    ctx.probe('bl', (v) => (n.BL < 0 ? 0 : v[n.BL]) - (n.GND < 0 ? 0 : v[n.GND]));
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part, state }) => {
    const view = useView(part.id);
    const lit = (state.bl ?? 0) > 1.5;
    return (
      <g>
        <rect x={0} y={4} width={120} height={106} rx={4} fill="#b71c1c" />
        {NOKIA_PINS.map((p, i) => (
          <text key={p} x={20 + i * 10} y={12} fontSize={3.4} fill="#fff" textAnchor="middle">
            {p}
          </text>
        ))}
        <rect x={8} y={18} width={104} height={84} rx={3} fill="#263238" />
        <PixelCanvas
          x={13}
          y={26}
          w={94}
          h={54}
          pw={84}
          ph={48}
          version={`${view?.version}-${lit}`}
          draw={(g) => {
            g.fillStyle = lit ? part.props.backlight : '#9aa79a';
            g.fillRect(0, 0, 84, 48);
            if (!view?.on || view.mode === 0) return;
            g.fillStyle = '#1b2a1b';
            const ram = view.ram as Uint8Array;
            for (let y = 0; y < 48; y++)
              for (let x = 0; x < 84; x++) {
                let px = view.mode === 1 ? 1 : (ram[(y >> 3) * 84 + x] >> (y & 7)) & 1;
                if (view.mode === 3) px ^= 1;
                if (px) g.fillRect(x, y, 1, 1);
              }
          }}
        />
        <text x={60} y={95} fontSize={5} fill="#90a4ae" textAnchor="middle" fontFamily={FONT}>
          NOKIA 5110
        </text>
      </g>
    );
  },
};

// ── ST7920 128×64 (serial mode) ─────────────────────────────────────────────
class ST7920 extends PinDevice {
  readonly gdram = new Uint8Array(32 * 32);
  private bits = 0;
  private shift = 0;
  private data = false;
  private nibble = -1;
  private re = false;
  private stage = 0;
  private vy = 0;
  private hx = 0;
  private sel = 0;
  graphics = false;
  on = false;
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['RS', 'RW', 'E', 'RST'], vmin: 4 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (pin === 'RST' && !level) {
      this.gdram.fill(0);
      this.graphics = this.on = this.re = false;
      this.version++;
      return;
    }
    // RS is the serial chip select (active high), RW the data, E the clock (sampled on rising).
    if (pin === 'RS') {
      this.bits = 0;
      this.shift = 0;
      return;
    }
    if (pin !== 'E' || !level || !this.level('RS')) return;
    this.shift = ((this.shift << 1) | (this.level('RW') ? 1 : 0)) & 0xff;
    if (++this.bits < 8) return;
    this.bits = 0;
    const b = this.shift;
    if ((b & 0xf8) === 0xf8) {
      this.data = (b & 0x02) !== 0;
      this.nibble = -1;
      return;
    }
    if (this.nibble < 0) {
      this.nibble = b & 0xf0;
      return;
    }
    const value = this.nibble | (b >> 4);
    this.nibble = -1;
    if (this.data) this.write(value);
    else this.command(value);
  }
  private command(v: number) {
    if ((v & 0xe0) === 0x20) {
      this.re = (v & 0x04) !== 0;
      if (this.re) this.graphics = (v & 0x02) !== 0;
    } else if ((v & 0xf8) === 0x08) this.on = (v & 0x04) !== 0;
    else if (v & 0x80 && this.re) {
      if (this.stage === 0) {
        this.vy = v & 0x3f;
        this.stage = 1;
      } else {
        this.hx = v & 0x0f;
        this.stage = 0;
        this.sel = 0;
      }
    }
    this.version++;
  }
  private write(v: number) {
    this.gdram[(this.vy & 31) * 32 + this.hx * 2 + this.sel] = v;
    if (++this.sel === 2) {
      this.sel = 0;
      this.hx = (this.hx + 1) & 15;
    }
    this.version++;
  }
  snapshot() {
    return { version: this.version, gdram: this.gdram.slice(), on: this.powered && this.on, graphics: this.graphics };
  }
}

const ST_PINS = ['GND', 'VCC', 'V0', 'RS', 'RW', 'E', 'PSB', 'RST', 'BLA', 'BLK'];
export const st7920: ComponentDef = {
  type: 'st7920',
  name: 'ST7920 128×64 graphic LCD (12864)',
  category: 'Displays',
  description: 'Monochrome 128×64 LCD in serial mode (PSB to GND): RS = chip select (high), RW = data, E = clock. Works with U8g2 (U8G2_ST7920_128X64_F_SW_SPI(rotation, E, RW, RS, RST)). BLA/BLK power the backlight.',
  width: 200,
  height: 120,
  pins: ST_PINS.map((id, i) => ({ id, x: 30 + i * 10, y: 0 })),
  electrical(ctx) {
    const n = nodesOf(ctx, ST_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 2000));
    ctx.add(new Resistor(n.BLA, n.BLK, 100));
    const dev = new ST7920(n, n.VCC, n.GND);
    ctx.add(dev);
    ctx.probe('bl', (v) => (n.BLA < 0 ? 0 : v[n.BLA]) - (n.BLK < 0 ? 0 : v[n.BLK]));
    ctx.view(() => dev.snapshot());
  },
  Render: ({ part, state }) => {
    const view = useView(part.id);
    const lit = (state.bl ?? 0) > 2;
    return (
      <g>
        <rect x={0} y={4} width={200} height={116} rx={4} fill="#1b5e20" />
        {ST_PINS.map((p, i) => (
          <text key={p} x={30 + i * 10} y={12} fontSize={3.2} fill="#fff" textAnchor="middle">
            {p}
          </text>
        ))}
        <rect x={10} y={18} width={180} height={96} rx={3} fill="#222" />
        <PixelCanvas
          x={20}
          y={26}
          w={160}
          h={80}
          pw={128}
          ph={64}
          version={`${view?.version}-${lit}`}
          draw={(g) => {
            g.fillStyle = lit ? '#7fd3ff' : '#55707a';
            g.fillRect(0, 0, 128, 64);
            if (!view?.on || !view.graphics) return;
            g.fillStyle = '#10204a';
            const gd = view.gdram as Uint8Array;
            for (let vy = 0; vy < 32; vy++)
              for (let hx = 0; hx < 16; hx++)
                for (let k = 0; k < 2; k++) {
                  const byte = gd[vy * 32 + hx * 2 + k];
                  if (!byte) continue;
                  for (let bit = 0; bit < 8; bit++)
                    if ((byte >> (7 - bit)) & 1) g.fillRect((hx & 7) * 16 + k * 8 + bit, vy + (hx >= 8 ? 32 : 0), 1, 1);
                }
          }}
        />
      </g>
    );
  },
};

export const DISPLAYS_4: ComponentDef[] = [ht16k33Matrix, ht16k33Seg, nokia5110, st7920];
