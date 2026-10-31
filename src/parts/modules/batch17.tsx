// Batch 17 displays: ILI9488 3.5" SPI TFT and the 3.5" Raspberry Pi SPI LCD (both with XPT2046 touch),
// 2.4"/2.8" (ILI9341) and 3.5" (ILI9486) parallel Uno TFT shields with resistive touch, the DWIN serial
// HMI and a HUB75 RGB LED matrix panel.
import type { ComponentDef, PinDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { FONT, nodesOf } from './sensors';
import { TFTController, TftScreen } from './tft';
import { Transcript, UartDevice } from './uart';

type N = Record<string, number>;
const range = (label: string, def: number, min: number, max: number, step: number, unit: string) => ({ type: 'range' as const, label, default: def, min, max, step, unit });

// ── XPT2046 resistive-touch controller ─────────────────────────────────────
class XPT2046 extends PinDevice implements SPITarget {
  private value = 0;
  private phase = 0;
  constructor(n: N, vcc: number, gnd: number, readonly touch: { pressed: boolean; x: number; y: number }) {
    super(n, vcc, gnd, { inputs: ['T_CS'], outputs: ['T_IRQ'], openDrain: ['T_IRQ'], vmin: 2.2, pullUps: { T_IRQ: 50_000 } });
    this.spi = this;
    this.bus = { spi: { mosi: n.T_DIN, sck: n.T_CLK, miso: n.T_DO } };
  }
  protected onPower(on: boolean) {
    if (on) this.drive('T_IRQ', this.touch.pressed ? false : 'z');
  }
  spiSelected() {
    return this.powered && !this.level('T_CS');
  }
  spiTransfer(b: number) {
    let out = 0;
    // The 12-bit result of the previous command clocks out over the next two bytes.
    if (this.phase === 1) out = (this.value >> 5) & 0x7f;
    else if (this.phase === 2) out = (this.value << 3) & 0xf8;
    this.phase = this.phase === 1 ? 2 : 0;
    if (b & 0x80) {
      const t = this.touch;
      const ch = (b >> 4) & 7;
      this.value = !t.pressed ? (ch === 4 ? 4095 : 0) : ch === 5 ? t.x : ch === 1 ? t.y : ch === 3 ? 1500 : ch === 4 ? 3000 : 0;
      this.phase = 1;
    }
    return out;
  }
}

// ── SPI TFTs: ILI9488 module and the Raspberry Pi 3.5" LCD ─────────────────
const touchProps = {
  pressed: { type: 'boolean' as const, label: 'Screen touched', default: false },
  tx: range('Touch X (raw)', 2048, 0, 4095, 1, ''),
  ty: range('Touch Y (raw)', 2048, 0, 4095, 1, ''),
};
function spiTft(o: { type: string; name: string; description: string; pins: string[]; map: { cs: string; dc: string; rst: string; sck: string; mosi: string; vcc: string; gnd: string }; wide16: boolean; color: string; title: string }): ComponentDef {
  const W = 320;
  const H = 480;
  const sw = 150;
  const sh = 225;
  const width = Math.max(sw + 30, o.pins.length * 10 + 20);
  const height = sh + 50;
  return {
    type: o.type,
    name: o.name,
    category: 'Displays',
    description: o.description,
    width,
    height,
    pins: o.pins.map((id, i) => ({ id, x: 10 + i * 10, y: height })),
    props: touchProps,
    electrical(ctx, part) {
      const n = nodesOf(ctx, o.pins);
      const m = o.map;
      ctx.add(new Resistor(n[m.vcc], n[m.gnd], 100));
      const st = ctx.state('tft', () => ({ fb: null as Uint16Array | null }));
      const dev = new TFTController(n, n[m.vcc], n[m.gnd], W, H, false, m, st.fb);
      dev.wide16 = o.wide16;
      st.fb = dev.fb;
      ctx.add(dev);
      ctx.add(new XPT2046(n, n[m.vcc], n[m.gnd], { pressed: !!part.props.pressed, x: part.props.tx, y: part.props.ty }));
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={0} width={width} height={height - 4} rx={3} fill={o.color} />
        <rect x={(width - sw) / 2 - 4} y={8} width={sw + 8} height={sh + 8} fill="#111" />
        <TftScreen id={part.id} x={(width - sw) / 2} y={12} w={sw} h={sh} pw={W} ph={H} />
        <text x={width / 2} y={height - 18} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {o.title}
        </text>
        {o.pins.map((p, i) => (
          <g key={p}>
            <circle cx={10 + i * 10} cy={height - 8} r={2.4} fill="#d4af37" />
            <text x={10 + i * 10} y={height - 12} fontSize={2.8} fill="#fff" textAnchor="middle">
              {p}
            </text>
          </g>
        ))}
      </g>
    ),
  };
}
const ili9488 = spiTft({
  type: 'ili9488-tft',
  name: 'ILI9488 3.5" SPI TFT 480×320 with touch',
  description: 'Large SPI TFT: ILI9488 needs 18-bit colour over SPI (COLMOD 0x66, three bytes per pixel — TFT_eSPI and the ILI9488 libraries do this), plus an XPT2046 resistive-touch controller on the T_ pins (share SCK/MOSI/MISO; T_IRQ goes LOW when touched). Set the touch point in the inspector.',
  pins: ['VCC', 'GND', 'CS', 'RESET', 'DC', 'SDI', 'SCK', 'LED', 'SDO', 'T_CLK', 'T_CS', 'T_DIN', 'T_DO', 'T_IRQ'],
  map: { cs: 'CS', dc: 'DC', rst: 'RESET', sck: 'SCK', mosi: 'SDI', vcc: 'VCC', gnd: 'GND' },
  wide16: false,
  color: '#c62828',
  title: 'ILI9488 3.5"',
});
const piLcd35 = spiTft({
  type: 'pi-spi-lcd-35',
  name: '3.5" Raspberry Pi SPI touch LCD (ILI9486 + XPT2046)',
  description: 'Waveshare-style (A) Pi display on the GPIO header: ILI9486 behind a 16-bit shift-register SPI interface (commands and parameters as 0x00nn words, pixels as 16-bit words) on CE0 with RS on GPIO24 and RESET on GPIO25, and an XPT2046 touch controller on CE1 with its interrupt on GPIO17. Drive it with spidev, or from a microcontroller.',
  pins: ['5V', 'GND', 'MOSI', 'MISO', 'SCLK', 'LCD_CS', 'RS', 'RST', 'TP_CS', 'TP_IRQ'],
  map: { cs: 'LCD_CS', dc: 'RS', rst: 'RST', sck: 'SCLK', mosi: 'MOSI', vcc: '5V', gnd: 'GND' },
  wide16: true,
  color: '#1565c0',
  title: 'Pi 3.5" LCD',
});
// The Pi LCD names its touch pins differently: alias them for the XPT2046.
const piLcdElectrical = piLcd35.electrical!;
piLcd35.electrical = (ctx, part) => {
  const extra = { T_CLK: ctx.node('SCLK'), T_DIN: ctx.node('MOSI'), T_DO: ctx.node('MISO'), T_CS: ctx.node('TP_CS'), T_IRQ: ctx.node('TP_IRQ') };
  const node = ctx.node;
  piLcdElectrical({ ...ctx, node: (id: string) => (id in extra ? extra[id as keyof typeof extra] : node(id)) }, part);
};

// ── Parallel Uno TFT shields (ILI9341 / ILI9486) with resistive touch ──────
const LCD_DATA = ['D8', 'D9', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];
const LCD_CTRL: Record<string, string> = { RD: 'A0', WR: 'A1', RS: 'A2', CS: 'A3', RST: 'A4' };
class ParallelTft extends PinDevice {
  readonly ctrl: TFTController;
  private cmd = 0;
  private readIdx = 0;
  constructor(n: N, w: number, h: number, saved: Uint16Array | null, readonly id: [number, number]) {
    super(n, n['5V'], n.GND, { inputs: [...LCD_DATA, ...Object.values(LCD_CTRL)], outputs: LCD_DATA, vmin: 3, rout: 60 });
    this.ctrl = new TFTController({}, -1, -1, w, h, true, { cs: '', dc: '', rst: '', sck: '', mosi: '' }, saved);
  }
  private dataBus() {
    return LCD_DATA.reduce((v, p, i) => v | (this.level(p) ? 1 << i : 0), 0);
  }
  private release() {
    for (const p of LCD_DATA) this.drive(p, 'z');
  }
  protected onPower(on: boolean) {
    this.ctrl.on = false;
    if (on) this.release();
  }
  protected onEdge(pin: string, high: boolean) {
    const c = LCD_CTRL;
    if (pin === c.RST && !high) this.ctrl.reset();
    if (pin === c.CS && high) {
      this.release();
      this.flush();
    }
    if (this.level(c.CS)) return;
    if (pin === c.WR && high) {
      const b = this.dataBus();
      if (!this.level(c.RS)) {
        this.cmd = b;
        this.readIdx = 0;
      }
      this.ctrl.byte(this.level(c.RS), b);
    } else if (pin === c.RD) {
      if (!high) {
        // Register reads: ID (0xD3) answers [dummy, 00, id_hi, id_lo]; everything else reads 0.
        const table = this.cmd === 0xd3 ? [0x00, 0x00, this.id[0], this.id[1]] : [];
        const b = table[this.readIdx++] ?? 0;
        LCD_DATA.forEach((p, i) => this.drive(p, ((b >> i) & 1) === 1));
      } else this.release();
      this.flush();
    }
  }
}
function tftShield(o: { type: string; name: string; description: string; w: number; h: number; id: [number, number]; title: string }): ComponentDef {
  const pins = [...LCD_DATA, ...Object.values(LCD_CTRL), '5V', '3V3', 'GND'];
  const scale = o.w > 240 ? 0.5 : 0.6;
  const sw = o.w * scale;
  const sh = o.h * scale;
  const width = Math.max(sw + 40, pins.length * 10 + 20);
  const height = sh + 50;
  return {
    type: o.type,
    name: o.name,
    category: 'Displays',
    description: `${o.description} Plugs onto an Uno: LCD_D0–D7 on D8, D9, D2–D7; RD/WR/RS/CS/RST on A0–A4 (wire each pin to the Uno pin of the same name). The resistive touch plates share XP = D8, YM = D9, XM = A2, YP = A3, as on most of these shields — read them with Adafruit TouchScreen. Works with MCUFRIEND_kbv.`,
    width,
    height,
    pins: pins.map((id, i) => ({ id, x: 10 + i * 10, y: height, label: id, ground: id === 'GND' || undefined })),
    props: { pressed: { type: 'boolean', label: 'Screen touched', default: false }, fx: range('Touch X (0–1 across the X plate)', 0.5, 0, 1, 0.01, ''), fy: range('Touch Y (0–1 across the Y plate)', 0.5, 0, 1, 0.01, '') },
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n['5V'], n.GND, 50));
      ctx.add(new Resistor(n['3V3'], n.GND, 1e6));
      const st = ctx.state('tft', () => ({ fb: null as Uint16Array | null }));
      const dev = new ParallelTft(n, o.w, o.h, st.fb, o.id);
      st.fb = dev.ctrl.fb;
      ctx.add(dev);
      ctx.view(() => dev.ctrl.snapshot());
      // Touch plates: X (300 Ω) between XP and XM, Y (500 Ω) between YP and YM, touching at (fx, fy).
      const cx = ctx.internal();
      const cy = ctx.internal();
      const fx = Math.min(0.995, Math.max(0.005, part.props.fx));
      const fy = Math.min(0.995, Math.max(0.005, part.props.fy));
      ctx.add(new Resistor(n.D8, cx, 300 * fx));
      ctx.add(new Resistor(cx, n.A2, 300 * (1 - fx)));
      ctx.add(new Resistor(n.A3, cy, 500 * fy));
      ctx.add(new Resistor(cy, n.D9, 500 * (1 - fy)));
      if (part.props.pressed) ctx.add(new Resistor(cx, cy, 400));
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={0} width={width} height={height - 4} rx={3} fill="#c62828" />
        <rect x={(width - sw) / 2 - 4} y={8} width={sw + 8} height={sh + 8} fill="#111" />
        <TftScreen id={part.id} x={(width - sw) / 2} y={12} w={sw} h={sh} pw={o.w} ph={o.h} />
        <text x={width / 2} y={height - 18} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {o.title}
        </text>
        {pins.map((p, i) => (
          <g key={p}>
            <circle cx={10 + i * 10} cy={height - 8} r={2.4} fill="#d4af37" />
            <text x={10 + i * 10} y={height - 12} fontSize={2.8} fill="#fff" textAnchor="middle">
              {p}
            </text>
          </g>
        ))}
      </g>
    ),
  };
}
const tftShield24 = tftShield({ type: 'tft-shield-24', name: '2.4" / 2.8" TFT Uno shield (ILI9341, 8-bit parallel, resistive touch)', description: '240×320 colour TFT shield (also the Waveshare 2.8" shield) driven over an 8-bit parallel bus; reads back ID 0x9341.', w: 240, h: 320, id: [0x93, 0x41], title: '2.4" TFT shield' });
const tftShield35 = tftShield({ type: 'tft-shield-35', name: '3.5" ILI9486 Uno TFT shield 480×320 with touch', description: 'Large 320×480 TFT shield on an 8-bit parallel bus; reads back ID 0x9486.', w: 320, h: 480, id: [0x94, 0x86], title: '3.5" TFT shield' });

// ── DWIN DGUS smart HMI ────────────────────────────────────────────────────
class Dwin extends UartDevice {
  private rx: number[] = [];
  readonly vars = new Map<number, number>();
  text = '';
  version = 0;
  /** A touch waiting to be reported once the panel runs (set from the inspector). */
  pending: string | null = null;
  constructor(n: N, readonly log: Transcript) {
    super(n, n['5V'], n.GND, 'RX', 'TX', 115_200, { vmin: 4.5 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on && this.pending !== null) {
      const key = this.pending;
      this.pending = null;
      this.sendText(key);
    }
  }
  protected onByte(b: number) {
    const r = this.rx;
    r.push(b);
    if (r.length === 1 && b !== 0x5a) r.length = 0;
    else if (r.length === 2 && b !== 0xa5) r.length = 0;
    if (r.length < 3 || r.length < 3 + r[2]) return;
    const frame = r.splice(0, 3 + r[2]);
    const cmd = frame[3];
    const vp = (frame[4] << 8) | frame[5];
    const data = frame.slice(6);
    if (cmd === 0x82) {
      if (vp >= 0x2000) this.text = String.fromCharCode(...data.filter((c) => c !== 0xff && c !== 0));
      else for (let i = 0; i + 1 < data.length; i += 2) this.vars.set(vp + i / 2, ((data[i] << 8) | data[i + 1]) << 16 >> 16);
      this.version++;
      this.send([0x5a, 0xa5, 0x03, 0x82, 0x4f, 0x4b]);
    } else if (cmd === 0x83) {
      const words = data[0] ?? 1;
      const out: number[] = [];
      for (let i = 0; i < words; i++) {
        const v = this.vars.get(vp + i) ?? 0;
        out.push((v >> 8) & 0xff, v & 0xff);
      }
      this.send([0x5a, 0xa5, 4 + out.length, 0x83, vp >> 8, vp & 0xff, words, ...out]);
    }
  }
  /** A touch on a "return key code" button: 5A A5 06 83 50 00 01 00 key. */
  sendText(s: string) {
    const key = parseInt(s, 10) & 0xffff;
    this.log.add(`touch ${key}\n`);
    // The panel reports a touch after its 50 ms debounce.
    this.after(0.05, () => this.send([0x5a, 0xa5, 0x06, 0x83, 0x50, 0x00, 0x01, key >> 8, key & 0xff]));
  }
}
function DwinScreen({ id }: { id: string }) {
  const v = useViews((s) => s.views.get(id)) as { vars?: [number, number][]; text?: string } | undefined;
  const vars = new Map(v?.vars ?? []);
  return (
    <g fontFamily={FONT}>
      <rect x={10} y={10} width={140} height={100} rx={3} fill="#0d47a1" />
      <text x={80} y={30} fontSize={9} fill="#fff" textAnchor="middle">
        {v?.text || 'DWIN DGUS'}
      </text>
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <rect x={18 + i * 33} y={48} width={28} height={22} rx={2} fill="#1565c0" />
          <text x={32 + i * 33} y={63} fontSize={8} fill="#ffeb3b" textAnchor="middle">
            {vars.get(0x1000 + i) ?? 0}
          </text>
          <text x={32 + i * 33} y={80} fontSize={4} fill="#bbdefb" textAnchor="middle">
            {`VP ${(0x1000 + i).toString(16).toUpperCase()}`}
          </text>
          <rect x={18 + i * 33} y={88} width={28} height={14} rx={3} fill="#ff9800" />
          <text x={32 + i * 33} y={98} fontSize={5} fill="#000" textAnchor="middle">
            {`Key ${i + 1}`}
          </text>
        </g>
      ))}
    </g>
  );
}
const dwin: ComponentDef = {
  type: 'dwin-hmi-24',
  name: 'DWIN 2.4" smart HMI touch LCD (DMG32240C024)',
  category: 'Displays',
  description: 'Serial HMI with its screens stored on the panel (DGUS II), 115 200 baud: write variables with 5A A5 len 82 VP data (numbers at VP 0x1000–0x1003 show in the four boxes, text at VP 0x2000 in the title) — the panel answers 5A A5 03 82 4F 4B — and read them with 83. Touching a key sends 5A A5 06 83 50 00 01 00 <key>; type the key number in the inspector to touch it.',
  width: 160,
  height: 130,
  pins: ['5V', 'GND', 'TX', 'RX'].map((id, i) => ({ id, x: 40 + i * 20, y: 130, ground: id === 'GND' || undefined })),
  props: { touch: { type: 'send', label: 'Touch key number', default: null, placeholder: '1' } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ['5V', 'GND', 'TX', 'RX']);
    ctx.add(new Resistor(n['5V'], n.GND, 50));
    const st = ctx.state('dwin', () => ({ log: new Transcript(), lastId: 0 }));
    const dev = new Dwin(n, st.log);
    ctx.add(dev);
    const touch = part.props.touch as { text: string; id: number } | null;
    if (touch && touch.id !== st.lastId) {
      st.lastId = touch.id;
      dev.pending = touch.text;
    }
    ctx.view(() => ({ version: dev.version, vars: [...dev.vars.entries()], text: dev.text }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={160} height={122} rx={4} fill="#212121" />
      <DwinScreen id={part.id} />
    </g>
  ),
};

// ── HUB75 RGB LED matrix panel ─────────────────────────────────────────────
const HUB75_PINS = ['R1', 'G1', 'B1', 'R2', 'G2', 'B2', 'A', 'B', 'C', 'D', 'CLK', 'LAT', 'OE', 'GND'];
class Hub75 extends PinDevice {
  private readonly shift: Uint8Array;
  private readonly latched: Uint8Array;
  private readonly onTime: Float32Array;
  private oeStart = -1;
  private row = 0;
  private last = 0;
  readonly colors: Uint32Array;
  version = 0;
  constructor(n: N, readonly w: number, readonly h: number) {
    super(n, n.VCC, n.GND, { inputs: HUB75_PINS.filter((p) => p !== 'GND'), vmin: 3.5, thresholds: [1, 2] });
    this.shift = new Uint8Array(w * 2);
    this.latched = new Uint8Array(w * 2);
    this.onTime = new Float32Array(w * h * 3);
    this.colors = new Uint32Array(w * h);
  }
  private addr() {
    return (this.level('A') ? 1 : 0) | (this.level('B') ? 2 : 0) | (this.level('C') ? 4 : 0) | (this.level('D') && this.h > 16 ? 8 : 0);
  }
  /** Adds the time the current row has been lit (OE low) to its pixels. */
  private accumulate() {
    if (this.oeStart < 0) return;
    const t = this.host.now();
    const dt = t - this.oeStart;
    this.oeStart = t;
    const half = this.h / 2;
    for (let half2 = 0; half2 < 2; half2++) {
      const y = this.row + half2 * half;
      for (let x = 0; x < this.w; x++) {
        const bits = this.latched[half2 * this.w + x];
        for (let c = 0; c < 3; c++) if ((bits >> c) & 1) this.onTime[(y * this.w + x) * 3 + c] += dt;
      }
    }
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'CLK' && high) {
      // Pixels arrive left to right: shift the row towards the far end.
      for (const base of [0, this.w]) {
        this.shift.copyWithin(base + 1, base, base + this.w - 1);
      }
      this.shift[0] = (this.level('R1') ? 1 : 0) | (this.level('G1') ? 2 : 0) | (this.level('B1') ? 4 : 0);
      this.shift[this.w] = (this.level('R2') ? 1 : 0) | (this.level('G2') ? 2 : 0) | (this.level('B2') ? 4 : 0);
    } else if (pin === 'LAT' && high) {
      this.accumulate();
      // The first pixel clocked has travelled to the last column.
      for (let half = 0; half < 2; half++) for (let x = 0; x < this.w; x++) this.latched[half * this.w + x] = this.shift[half * this.w + (this.w - 1 - x)];
    } else if (pin === 'OE') {
      if (!high) {
        this.row = this.addr();
        this.oeStart = this.host.now();
      } else {
        this.accumulate();
        this.oeStart = -1;
      }
    } else if (pin === 'A' || pin === 'B' || pin === 'C' || pin === 'D') {
      this.accumulate();
      this.row = this.addr();
    }
  }
  /** Brightness per pixel since the last view: lit time relative to a full 1/(h/2) multiplex share. */
  snapshot() {
    this.accumulate();
    const t = this.host?.now() ?? 0;
    const span = Math.max(1e-6, t - this.last);
    this.last = t;
    const share = span / (this.h / 2);
    for (let i = 0; i < this.w * this.h; i++) {
      let rgb = 0;
      for (let c = 0; c < 3; c++) rgb |= Math.min(255, Math.round((this.onTime[i * 3 + c] / share) * 255)) << (16 - 8 * c);
      this.colors[i] = rgb;
    }
    this.onTime.fill(0);
    return { version: ++this.version, colors: this.colors.slice(), w: this.w, h: this.h };
  }
}
function Hub75Screen({ id, w, h, cell }: { id: string; w: number; h: number; cell: number }) {
  const v = useViews((s) => s.views.get(id)) as { colors?: Uint32Array } | undefined;
  const colors = v?.colors;
  return (
    <g>
      {Array.from({ length: w * h }, (_, i) => {
        const c = colors?.[i] ?? 0;
        return <rect key={i} x={10 + (i % w) * cell} y={10 + Math.floor(i / w) * cell} width={cell - 0.8} height={cell - 0.8} fill={c ? `#${c.toString(16).padStart(6, '0')}` : '#1a1a1a'} />;
      })}
    </g>
  );
}
function hub75(w: number, h: number): ComponentDef {
  const cell = w > 32 ? 3 : 5;
  const width = w * cell + 20;
  const height = h * cell + 40;
  const pins: PinDef[] = [...HUB75_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: height, ground: id === 'GND' || undefined })), { id: 'VCC', x: width - 10, y: height }];
  return {
    type: `hub75-${w}x${h}`,
    name: `P10 RGB LED panel ${w}×${h} (HUB75)`,
    category: 'Displays',
    description: `Full-colour matrix with a HUB75 input: R1/G1/B1 feed the top half and R2/G2/B2 the bottom half one pixel per CLK rising edge (left to right); LAT copies the shifted row to the drivers and while OE is LOW the row pair selected by A–${h > 16 ? 'D' : 'C'} (${h / 2} pairs, 1/${h / 2} scan) lights. Brightness follows the lit time, so PWM (bit-plane) refresh like RGBmatrixPanel shows its colour depth. Power from 5 V.`,
    width,
    height,
    pins,
    electrical(ctx) {
      const n = nodesOf(ctx, [...HUB75_PINS, 'VCC']);
      ctx.add(new Resistor(n.VCC, n.GND, 25));
      const dev = new Hub75(n, w, h);
      ctx.add(dev);
      ctx.view(() => dev.snapshot());
    },
    Render: ({ part }) => (
      <g>
        <rect x={0} y={0} width={width} height={height - 4} rx={2} fill="#101010" />
        <Hub75Screen id={part.id} w={w} h={h} cell={cell} />
        {pins.map((p) => (
          <text key={p.id} x={p.x} y={height - 10} fontSize={3.2} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {p.id}
          </text>
        ))}
      </g>
    ),
  };
}

export const BATCH_17: ComponentDef[] = [ili9488, piLcd35, tftShield24, tftShield35, dwin, hub75(32, 16), hub75(64, 32)];
