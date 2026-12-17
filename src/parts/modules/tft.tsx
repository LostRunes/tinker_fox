// Colour TFT displays (ST7735, ILI9341) on SPI — hardware SPI or bit-banged.
import { useEffect, useRef } from 'react';
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';

const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

export class TFTController extends PinDevice implements SPITarget {
  readonly fb: Uint16Array;
  private cmd = -1;
  private args: number[] = [];
  private x0 = 0;
  private x1 = 0;
  private y0 = 0;
  private y1 = 0;
  private cx = 0;
  private cy = 0;
  private madctl = 0;
  private ramWrite = false;
  private hiByte: number | null = null;
  /** RGB666 (COLMOD 0x66): three bytes per pixel, as ILI9488 panels need over SPI. */
  private rgb666 = false;
  private rgbBytes: number[] = [];
  /** 16-bit SPI interface (Waveshare Pi LCDs): commands and parameters arrive as 0x00nn words. */
  wide16 = false;
  private wideHi: number | null = null;
  private shift = 0;
  private bits = 0;
  on = false;
  invert = false;
  version = 0;

  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly w: number,
    readonly h: number,
    /** ST7735 panels are mounted so MY=1 is upright; ILI9341 so MY=0 is. */
    readonly flipY: boolean,
    pins: { cs: string; dc: string; rst: string; sck: string; mosi: string },
    saved: Uint16Array | null,
    /** Controller RAM size and where the panel sits in it (e.g. a 135×240 window of an ST7789's 240×320). */
    readonly ram: { w: number; h: number; x: number; y: number } = { w, h, x: 0, y: 0 },
  ) {
    super(nodes, vcc, gnd, { inputs: [pins.cs, pins.dc, pins.rst, pins.sck, pins.mosi], vmin: 2.6 });
    this.pins = pins;
    this.fb = saved && saved.length === w * h ? saved : new Uint16Array(w * h);
    this.x1 = w - 1;
    this.y1 = h - 1;
    this.spi = this;
    this.bus = { spi: { mosi: nodes[pins.mosi], sck: nodes[pins.sck] } };
  }
  private readonly pins: { cs: string; dc: string; rst: string; sck: string; mosi: string };

  spiSelected() {
    return this.powered && !this.level(this.pins.cs);
  }
  spiTransfer(b: number) {
    this.feed(this.level(this.pins.dc), b);
    return 0;
  }

  /** A byte from SPI (or a parallel bus): pairs it up first on 16-bit interfaces. */
  feed(isData: boolean, b: number) {
    if (!this.wide16) {
      this.byte(isData, b);
      return;
    }
    if (this.wideHi === null) {
      this.wideHi = b;
      return;
    }
    const hi = this.wideHi;
    this.wideHi = null;
    if (isData && this.ramWrite) {
      this.byte(true, hi);
      this.byte(true, b);
    } else this.byte(isData, b);
  }

  protected onEdge(pin: string, level: boolean) {
    const p = this.pins;
    if (pin === p.rst && !level) this.reset();
    if (pin === p.cs && level) {
      this.bits = 0;
      this.shift = 0;
      this.wideHi = null;
    }
    // Bit-banged SPI: sample MOSI on SCK rising while selected.
    if (pin === p.sck && level && !this.level(p.cs)) {
      this.shift = ((this.shift << 1) | (this.level(p.mosi) ? 1 : 0)) & 0xff;
      if (++this.bits === 8) {
        this.bits = 0;
        this.feed(this.level(p.dc), this.shift);
      }
    }
  }

  reset() {
    this.on = false;
    this.madctl = 0;
    this.rgb666 = false;
    this.ramWrite = false;
    this.version++;
  }

  byte(isData: boolean, b: number) {
    if (!isData) {
      this.cmd = b;
      this.args = [];
      this.ramWrite = b === 0x2c;
      this.hiByte = null;
      this.rgbBytes = [];
      if (b === 0x29) this.on = true;
      else if (b === 0x28) this.on = false;
      else if (b === 0x21) this.invert = true;
      else if (b === 0x20) this.invert = false;
      else if (b === 0x01) this.reset();
      else if (b === 0x2c) {
        this.cx = this.x0;
        this.cy = this.y0;
      }
      this.version++;
      return;
    }
    if (this.ramWrite && this.rgb666) {
      this.rgbBytes.push(b);
      if (this.rgbBytes.length === 3) {
        const [r, g, bl] = this.rgbBytes;
        this.rgbBytes = [];
        this.pixel(((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (bl >> 3));
      }
      return;
    }
    if (this.ramWrite) {
      if (this.hiByte === null) {
        this.hiByte = b;
        return;
      }
      this.pixel((this.hiByte << 8) | b);
      this.hiByte = null;
      return;
    }
    this.args.push(b);
    const a = this.args;
    if (this.cmd === 0x2a && a.length === 4) {
      this.x0 = (a[0] << 8) | a[1];
      this.x1 = (a[2] << 8) | a[3];
      this.cx = this.x0;
    } else if (this.cmd === 0x2b && a.length === 4) {
      this.y0 = (a[0] << 8) | a[1];
      this.y1 = (a[2] << 8) | a[3];
      this.cy = this.y0;
    } else if (this.cmd === 0x36 && a.length === 1) this.madctl = b;
    else if (this.cmd === 0x3a && a.length === 1) this.rgb666 = (b & 0x07) === 0x06;
  }

  private pixel(color: number) {
    let c = this.cx;
    let r = this.cy;
    const mv = (this.madctl & 0x20) !== 0;
    const mx = (this.madctl & 0x40) !== 0;
    const my = (this.madctl & 0x80) !== 0;
    if (mv) [c, r] = [r, c];
    c = (mx ? c : this.ram.w - 1 - c) - this.ram.x;
    r = (my !== this.flipY ? r : this.ram.h - 1 - r) - this.ram.y;
    if (c >= 0 && c < this.w && r >= 0 && r < this.h) this.fb[r * this.w + c] = color;
    this.version++;
    if (++this.cx > this.x1) {
      this.cx = this.x0;
      if (++this.cy > this.y1) this.cy = this.y0;
    }
  }

  snapshot() {
    return { version: this.version, fb: this.fb.slice(), w: this.w, h: this.h, on: this.on && this.powered, invert: this.invert };
  }
}

export function TftScreen({ id, x, y, w, h, pw, ph }: { id: string; x: number; y: number; w: number; h: number; pw: number; ph: number }) {
  const view = useViews((s) => s.views.get(id)) as { version: number; fb: Uint16Array; on: boolean; invert: boolean } | undefined;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    const img = g.createImageData(pw, ph);
    if (view?.on) {
      for (let i = 0; i < pw * ph; i++) {
        let c = view.fb[i];
        if (view.invert) c = ~c & 0xffff;
        img.data[i * 4] = ((c >> 11) & 0x1f) * 8.23;
        img.data[i * 4 + 1] = ((c >> 5) & 0x3f) * 4.05;
        img.data[i * 4 + 2] = (c & 0x1f) * 8.23;
        img.data[i * 4 + 3] = 255;
      }
    } else for (let i = 0; i < pw * ph; i++) img.data[i * 4 + 3] = 255;
    g.putImageData(img, 0, 0);
  }, [view, pw, ph]);
  return (
    <foreignObject x={x} y={y} width={w} height={h} pointerEvents="none">
      <canvas ref={ref} width={pw} height={ph} style={{ width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' }} />
    </foreignObject>
  );
}

interface TftSpec {
  type: string;
  name: string;
  description: string;
  w: number;
  h: number;
  flipY: boolean;
  pins: string[];
  map: { cs: string; dc: string; rst: string; sck: string; mosi: string; vcc: string; gnd: string; led: string };
  scale: number;
  color: string;
  /** Round panel (GC9A01): circular screen on a round PCB with a header tab. */
  round?: boolean;
}

function tft(spec: TftSpec): ComponentDef {
  const screenW = spec.w * spec.scale;
  const screenH = spec.h * spec.scale;
  const width = Math.ceil((screenW + 20) / 10) * 10;
  const height = Math.ceil((screenH + 40) / 10) * 10;
  return {
    type: spec.type,
    name: spec.name,
    category: 'Displays',
    description: spec.description,
    width,
    height,
    pins: spec.pins.map((id, i) => ({ id, x: 10 + i * 10, y: height })),
    electrical(ctx) {
      const n = nodesOf(ctx, spec.pins);
      const m = spec.map;
      ctx.add(new Resistor(n[m.vcc], n[m.gnd], 200));
      ctx.add(new Resistor(n[m.led], n[m.gnd], 100)); // backlight
      const st = ctx.state('tft', () => ({ fb: null as Uint16Array | null }));
      const dev = new TFTController(n, n[m.vcc], n[m.gnd], spec.w, spec.h, spec.flipY, m, st.fb);
      st.fb = dev.fb;
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => {
      const cx = 10 + screenW / 2;
      const cy = 12 + screenH / 2;
      const clip = `tft-round-${part.id.replace(/[^\w-]/g, '_')}`;
      return (
        <g>
          {spec.round ? (
            <>
              <path d={`M${cx - 40} ${cy + 64} L4 ${height - 20} V${height - 6} Q4 ${height - 4} 6 ${height - 4} H${width - 6} Q${width - 4} ${height - 4} ${width - 4} ${height - 6} V${height - 20} L${cx + 40} ${cy + 64} Z`} fill={spec.color} stroke="#000" />
              <circle cx={cx} cy={cy} r={screenW / 2 + 9} fill={spec.color} stroke="#000" />
              <circle cx={cx} cy={cy} r={screenW / 2 + 4} fill="#111" stroke="#8a8f96" strokeWidth={1.2} />
              <clipPath id={clip}>
                <circle cx={cx} cy={cy} r={screenW / 2} />
              </clipPath>
              <g clipPath={`url(#${clip})`}>
                <TftScreen id={part.id} x={10} y={12} w={screenW} h={screenH} pw={spec.w} ph={spec.h} />
              </g>
            </>
          ) : (
            <>
              <rect x={0} y={0} width={width} height={height - 4} rx={3} fill={spec.color} />
              <rect x={6} y={8} width={screenW + 8} height={screenH + 8} fill="#111" />
              <TftScreen id={part.id} x={10} y={12} w={screenW} h={screenH} pw={spec.w} ph={spec.h} />
            </>
          )}
          {spec.pins.map((p, i) => (
            <g key={p}>
              <circle cx={10 + i * 10} cy={height - 8} r={2.4} fill="#d4af37" />
              <text x={10 + i * 10} y={height - 13} fontSize={3.2} fill="#fff" textAnchor="middle">{p}</text>
            </g>
          ))}
        </g>
      );
    },
  };
}

export const st7735 = tft({
  type: 'st7735-tft',
  name: 'TFT 1.8" 128×160 (ST7735, SPI)',
  description: 'Colour TFT on SPI. Works with Adafruit_ST7735 (initR(INITR_BLACKTAB)) over hardware or software SPI.',
  w: 128,
  h: 160,
  flipY: false,
  pins: ['LED', 'SCK', 'SDA', 'A0', 'RESET', 'CS', 'GND', 'VCC'],
  map: { cs: 'CS', dc: 'A0', rst: 'RESET', sck: 'SCK', mosi: 'SDA', vcc: 'VCC', gnd: 'GND', led: 'LED' },
  scale: 0.9,
  color: '#c62828',
});

export const ili9341 = tft({
  type: 'ili9341-tft',
  name: 'TFT 2.8" 240×320 (ILI9341, SPI)',
  description: 'Colour TFT on SPI. Works with Adafruit_ILI9341 over hardware or software SPI.',
  w: 240,
  h: 320,
  flipY: true,
  pins: ['VCC', 'GND', 'CS', 'RESET', 'DC', 'SDI', 'SCK', 'LED', 'SDO'],
  map: { cs: 'CS', dc: 'DC', rst: 'RESET', sck: 'SCK', mosi: 'SDI', vcc: 'VCC', gnd: 'GND', led: 'LED' },
  scale: 0.75,
  color: '#c62828',
});

export const st7789 = tft({
  type: 'st7789-tft',
  name: 'TFT 2.0" 240×320 IPS (ST7789V, SPI)',
  description: 'IPS colour TFT on SPI (the 2.0" module with an SD slot). Works with Adafruit_ST7789 (init(240, 320)) over hardware or software SPI.',
  w: 240,
  h: 320,
  flipY: false,
  pins: ['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS', 'BL'],
  map: { cs: 'CS', dc: 'DC', rst: 'RES', sck: 'SCL', mosi: 'SDA', vcc: 'VCC', gnd: 'GND', led: 'BL' },
  scale: 0.75,
  color: '#1565c0',
});

export const gc9a01 = tft({
  type: 'gc9a01-tft',
  name: 'TFT 1.28" round 240×240 (GC9A01A, SPI)',
  description: 'Round IPS TFT on SPI. Works with Adafruit_GC9A01A (begin()) over hardware or software SPI.',
  w: 240,
  h: 240,
  flipY: true,
  pins: ['VCC', 'GND', 'SCL', 'SDA', 'DC', 'CS', 'RST', 'BLK'],
  map: { cs: 'CS', dc: 'DC', rst: 'RST', sck: 'SCL', mosi: 'SDA', vcc: 'VCC', gnd: 'GND', led: 'BLK' },
  scale: 0.75,
  color: '#212121',
  round: true,
});

export const TFTS: ComponentDef[] = [st7735, ili9341, st7789, gc9a01];
