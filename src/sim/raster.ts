// A small software rasteriser for simulated screens driven by drawing commands (the Raspberry Pi's pygame).
// Commands are plain arrays so they cross the HAL as JSON:
//   ['fill', r, g, b, x?, y?, w?, h?]          ['rect', r, g, b, x, y, w, h, width]
//   ['circle', r, g, b, cx, cy, radius, width]  ['ellipse', r, g, b, x, y, w, h, width]
//   ['line', r, g, b, x1, y1, x2, y2, width]    ['poly', r, g, b, width, [x0, y0, x1, y1, …]]
//   ['text', r, g, b, x, y, scale, text, bg?]    ['pixel', r, g, b, x, y]
// A width of 0 fills the shape.
import { FONT_5X7 } from './font5x7';

export type DrawCommand = (string | number | number[] | null)[];

export class Raster {
  readonly rgba: Uint8ClampedArray;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.rgba = new Uint8ClampedArray(w * h * 4);
    this.clear(0, 0, 0);
  }
  clear(r: number, g: number, b: number) {
    for (let i = 0; i < this.rgba.length; i += 4) {
      this.rgba[i] = r;
      this.rgba[i + 1] = g;
      this.rgba[i + 2] = b;
      this.rgba[i + 3] = 255;
    }
  }
  private span(y: number, x0: number, x1: number, r: number, g: number, b: number) {
    y = Math.round(y);
    if (y < 0 || y >= this.h) return;
    const a = Math.max(0, Math.round(Math.min(x0, x1)));
    const z = Math.min(this.w - 1, Math.round(Math.max(x0, x1)));
    for (let x = a, i = (y * this.w + a) * 4; x <= z; x++, i += 4) {
      this.rgba[i] = r;
      this.rgba[i + 1] = g;
      this.rgba[i + 2] = b;
    }
  }
  pixel(x: number, y: number, r: number, g: number, b: number) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.rgba[i] = r;
    this.rgba[i + 1] = g;
    this.rgba[i + 2] = b;
  }
  fillRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number) {
    for (let yy = Math.max(0, Math.round(y)); yy < Math.min(this.h, Math.round(y + h)); yy++) this.span(yy, x, x + w - 1, r, g, b);
  }
  private disc(cx: number, cy: number, rad: number, r: number, g: number, b: number) {
    for (let dy = -rad; dy <= rad; dy++) {
      const dx = Math.sqrt(Math.max(0, rad * rad - dy * dy));
      this.span(cy + dy, cx - dx, cx + dx, r, g, b);
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, r: number, g: number, b: number) {
    const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    const half = Math.max(0, (width - 1) / 2);
    for (let i = 0; i <= n; i++) {
      const x = x1 + ((x2 - x1) * i) / n;
      const y = y1 + ((y2 - y1) * i) / n;
      if (half < 0.5) this.pixel(x, y, r, g, b);
      else this.disc(x, y, half, r, g, b);
    }
  }
  ellipse(x: number, y: number, w: number, h: number, width: number, r: number, g: number, b: number) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    for (let yy = Math.ceil(y); yy < y + h; yy++) {
      const t = (yy + 0.5 - cy) / ry;
      if (Math.abs(t) > 1) continue;
      const dx = rx * Math.sqrt(1 - t * t);
      if (width <= 0) this.span(yy, cx - dx, cx + dx - 1, r, g, b);
      else {
        const ti = (yy + 0.5 - cy) / Math.max(0.5, ry - width);
        const inner = Math.abs(ti) < 1 ? (rx - width) * Math.sqrt(1 - ti * ti) : 0;
        this.span(yy, cx - dx, cx - inner - 1, r, g, b);
        this.span(yy, cx + inner, cx + dx - 1, r, g, b);
      }
    }
  }
  polygon(pts: number[], width: number, r: number, g: number, b: number) {
    const n = pts.length / 2;
    if (n < 2) return;
    if (width > 0 || n < 3) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (n < 3 && j === 0) break;
        this.line(pts[i * 2], pts[i * 2 + 1], pts[j * 2], pts[j * 2 + 1], width || 1, r, g, b);
      }
      return;
    }
    // Even-odd scanline fill.
    const ys = pts.filter((_, i) => i % 2 === 1);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(this.h - 1, Math.ceil(Math.max(...ys))); y++) {
      const xs: number[] = [];
      for (let i = 0; i < n; i++) {
        const [ax, ay, bx, by] = [pts[i * 2], pts[i * 2 + 1], pts[((i + 1) % n) * 2], pts[((i + 1) % n) * 2 + 1]];
        if ((ay <= y + 0.5 && by > y + 0.5) || (by <= y + 0.5 && ay > y + 0.5)) xs.push(ax + ((y + 0.5 - ay) * (bx - ax)) / (by - ay));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) this.span(y, xs[k], xs[k + 1] - 1, r, g, b);
    }
  }
  /** 5×7 glyphs in 6×8 cells, scaled by an integer factor. */
  text(s: string, x: number, y: number, scale: number, r: number, g: number, b: number, bg: number[] | null) {
    scale = Math.max(1, Math.round(scale));
    if (bg) this.fillRect(x, y, s.length * 6 * scale, 8 * scale, bg[0], bg[1], bg[2]);
    for (let k = 0; k < s.length; k++) {
      const code = s.charCodeAt(k) & 0xff;
      for (let col = 0; col < 5; col++) {
        const bits = FONT_5X7[code * 5 + col];
        for (let row = 0; row < 8; row++) if (bits & (1 << row)) this.fillRect(x + (k * 6 + col) * scale, y + row * scale, scale, scale, r, g, b);
      }
    }
  }
  draw(cmds: DrawCommand[]) {
    for (const c of cmds) {
      const [op, r, g, b] = [c[0] as string, c[1] as number, c[2] as number, c[3] as number];
      const n = (i: number) => Number(c[i] ?? 0);
      switch (op) {
        case 'fill':
          if (c[4] === undefined || c[4] === null) this.fillRect(0, 0, this.w, this.h, r, g, b);
          else this.fillRect(n(4), n(5), n(6), n(7), r, g, b);
          break;
        case 'rect':
          if (n(8) <= 0) this.fillRect(n(4), n(5), n(6), n(7), r, g, b);
          else {
            const [x, y, w, h, t] = [n(4), n(5), n(6), n(7), n(8)];
            this.fillRect(x, y, w, t, r, g, b);
            this.fillRect(x, y + h - t, w, t, r, g, b);
            this.fillRect(x, y, t, h, r, g, b);
            this.fillRect(x + w - t, y, t, h, r, g, b);
          }
          break;
        case 'circle':
          this.ellipse(n(4) - n(6), n(5) - n(6), n(6) * 2, n(6) * 2, n(7), r, g, b);
          break;
        case 'ellipse':
          this.ellipse(n(4), n(5), n(6), n(7), n(8), r, g, b);
          break;
        case 'line':
          this.line(n(4), n(5), n(6), n(7), n(8) || 1, r, g, b);
          break;
        case 'poly':
          this.polygon((c[5] as number[]) ?? [], n(4), r, g, b);
          break;
        case 'text':
          this.text(String(c[7] ?? ''), n(4), n(5), n(6), r, g, b, (c[8] as number[] | null) ?? null);
          break;
        case 'pixel':
          this.pixel(n(4), n(5), r, g, b);
          break;
      }
    }
  }
  /** A downscaled RGB copy for the part's picture. */
  thumbnail(maxW: number) {
    const k = Math.max(1, Math.ceil(this.w / maxW));
    const w = Math.floor(this.w / k);
    const h = Math.floor(this.h / k);
    const out = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * k * this.w + x * k) * 4;
        const o = (y * w + x) * 3;
        out[o] = this.rgba[i];
        out[o + 1] = this.rgba[i + 1];
        out[o + 2] = this.rgba[i + 2];
      }
    return { w, h, rgb: out };
  }
}
