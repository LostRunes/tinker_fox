// HD44780 character-LCD controller (16×2, 20×4, …): 4/8-bit bus, DDRAM, CGRAM.

/** Classic 5×7 font, ASCII 0x20–0x7E, five column bytes per glyph (bit 0 = top row). */
const FONT_HEX =
  '0000000000' + '00005f0000' + '0007000700' + '147f147f14' + '242a7f2a12' + '2313086462' + '3649552250' + '0005030000' +
  '001c224100' + '0041221c00' + '082a1c2a08' + '08083e0808' + '0050300000' + '0808080808' + '0060600000' + '2010080402' +
  '3e5149453e' + '00427f4000' + '4261514946' + '2141454b31' + '1814127f10' + '2745454539' + '3c4a494930' + '0171090503' +
  '3649494936' + '064949291e' + '0036360000' + '0056360000' + '0008142241' + '1414141414' + '4122140800' + '0201510906' +
  '324979413e' + '7e1111117e' + '7f49494936' + '3e41414122' + '7f4141221c' + '7f49494941' + '7f09090101' + '3e41415132' +
  '7f0808087f' + '00417f4100' + '2040413f01' + '7f08142241' + '7f40404040' + '7f0204027f' + '7f0408107f' + '3e4141413e' +
  '7f09090906' + '3e4151215e' + '7f09192946' + '4649494931' + '01017f0101' + '3f4040403f' + '1f2040201f' + '7f2018207f' +
  '6314081463' + '0304780403' + '6151494543' + '00007f4141' + '0204081020' + '41417f0000' + '0402010204' + '4040404040' +
  '0001020400' + '2054545478' + '7f48444438' + '3844444420' + '384444487f' + '3854545418' + '087e090102' + '081454543c' +
  '7f08040478' + '00447d4000' + '2040443d00' + '007f102844' + '00417f4000' + '7c04180478' + '7c08040478' + '3844444438' +
  '7c14141408' + '081414187c' + '7c08040408' + '4854545420' + '043f444020' + '3c4040207c' + '1c2040201c' + '3c4030403c' +
  '4428102844' + '0c5050503c' + '4464544c44' + '0008364100' + '00007f0000' + '0041360800' + '08082a1c08';

const FONT: number[][] = [];
for (let i = 0; i < FONT_HEX.length / 10; i++) {
  FONT.push(Array.from({ length: 5 }, (_, c) => parseInt(FONT_HEX.slice(i * 10 + c * 2, i * 10 + c * 2 + 2), 16)));
}

/** Non-ASCII glyphs from the HD44780 A00 ROM, as 8 rows (bit 4 = left). */
const ROM_EXTRAS: Record<number, number[]> = {
  0xdf: [0b00110, 0b01001, 0b01001, 0b00110, 0, 0, 0, 0], // °
  0x7e: [0, 0b00100, 0b00010, 0b11111, 0b00010, 0b00100, 0, 0], // →
  0x7f: [0, 0b00100, 0b01000, 0b11111, 0b01000, 0b00100, 0, 0], // ←
  0xe4: [0, 0, 0b10001, 0b10001, 0b10011, 0b11101, 0b10000, 0b10000], // µ
  0xf4: [0, 0b01110, 0b10001, 0b10001, 0b10001, 0b01010, 0b11011, 0], // Ω
  0xff: [0b11111, 0b11111, 0b11111, 0b11111, 0b11111, 0b11111, 0b11111, 0b11111], // block
};

/** Returns the 8 row bitmaps (5 bits wide, bit 4 = left) for a character code. */
export function glyphRows(code: number, cgram: Uint8Array): number[] {
  if (code < 16) {
    const base = (code & 7) * 8;
    return Array.from(cgram.slice(base, base + 8), (r) => r & 0x1f);
  }
  const special = ROM_EXTRAS[code];
  if (special) return special;
  const cols = code >= 0x20 && code <= 0x7e ? FONT[code - 0x20] : code >= 0xa0 ? [0x7f, 0x7f, 0x7f, 0x7f, 0x7f] : [0, 0, 0, 0, 0];
  const rows: number[] = [];
  for (let r = 0; r < 8; r++) {
    let bits = 0;
    for (let c = 0; c < 5; c++) if ((cols[c] >> r) & 1) bits |= 1 << (4 - c);
    rows.push(bits);
  }
  return rows;
}

/** DDRAM start address of each visible line. */
const LINE_ADDR = [0x00, 0x40, 0x14, 0x54];

export class HD44780 {
  readonly ddram = new Uint8Array(0x80).fill(0x20);
  readonly cgram = new Uint8Array(64);
  private addr = 0;
  private cgMode = false;
  private increment = true;
  private shiftDisplay = false;
  displayOn = false;
  cursorOn = false;
  blinkOn = false;
  /** Horizontal scroll from display-shift commands. */
  shift = 0;
  private fourBit = false;
  private pendingHigh: number | null = null;
  version = 0;

  constructor(readonly cols = 16, readonly rows = 2) {}

  /** Called on the falling edge of E with the data bus value (D7–D0; in 4-bit mode use D7–D4). */
  strobe(rs: boolean, bus: number) {
    if (this.fourBit) {
      const nibble = (bus >> 4) & 0xf;
      if (this.pendingHigh === null) {
        this.pendingHigh = nibble;
        return;
      }
      const value = (this.pendingHigh << 4) | nibble;
      this.pendingHigh = null;
      this.write(rs, value);
    } else {
      this.write(rs, bus & 0xff);
    }
  }

  private write(rs: boolean, value: number) {
    this.version++;
    if (rs) {
      if (this.cgMode) this.cgram[this.addr & 0x3f] = value;
      else this.ddram[this.addr & 0x7f] = value;
      this.advance();
      return;
    }
    if (value & 0x80) {
      this.cgMode = false;
      this.addr = value & 0x7f;
    } else if (value & 0x40) {
      this.cgMode = true;
      this.addr = value & 0x3f;
    } else if (value & 0x20) {
      // Function set: DL bit selects the bus width.
      this.fourBit = (value & 0x10) === 0;
      this.pendingHigh = null;
    } else if (value & 0x10) {
      const display = (value & 0x08) !== 0;
      const right = (value & 0x04) !== 0;
      if (display) this.shift += right ? 1 : -1;
      else this.addr = (this.addr + (right ? 1 : -1)) & 0x7f;
    } else if (value & 0x08) {
      this.displayOn = (value & 0x04) !== 0;
      this.cursorOn = (value & 0x02) !== 0;
      this.blinkOn = (value & 0x01) !== 0;
    } else if (value & 0x04) {
      this.increment = (value & 0x02) !== 0;
      this.shiftDisplay = (value & 0x01) !== 0;
    } else if (value & 0x02) {
      this.addr = 0;
      this.shift = 0;
      this.cgMode = false;
    } else if (value & 0x01) {
      this.ddram.fill(0x20);
      this.addr = 0;
      this.shift = 0;
      this.increment = true;
      this.cgMode = false;
    }
  }

  private advance() {
    this.addr = (this.addr + (this.increment ? 1 : -1)) & (this.cgMode ? 0x3f : 0x7f);
    if (!this.cgMode && this.shiftDisplay) this.shift += this.increment ? -1 : 1;
  }

  /** Visible text as character codes, one array per line. */
  lines(): number[][] {
    return Array.from({ length: this.rows }, (_, r) =>
      Array.from({ length: this.cols }, (_, c) => this.ddram[(LINE_ADDR[r] + ((((c - this.shift) % 40) + 40) % 40)) & 0x7f]),
    );
  }

  /** Cursor position (line, column) if it is on screen. */
  cursor(): [number, number] | null {
    if (this.cgMode) return null;
    for (let r = 0; r < this.rows; r++) {
      const col = this.addr - LINE_ADDR[r];
      if (col >= 0 && col < this.cols) return [r, col];
    }
    return null;
  }

  snapshot() {
    return {
      version: this.version,
      lines: this.lines(),
      cgram: Array.from(this.cgram),
      on: this.displayOn,
      cursor: this.cursorOn ? this.cursor() : null,
      blink: this.blinkOn,
    };
  }
}
