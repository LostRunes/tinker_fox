// Intel MCS-51 (8051 / 8052, e.g. Atmel AT89S51/52) instruction-level emulator: the full instruction set with
// machine-cycle timing (12 clocks each), quasi-bidirectional ports P0–P3, timers 0/1 (modes 0–3) and 2,
// the serial port (modes 0–3) and the five / six interrupt sources with two priority levels.

const CYCLES = new Uint8Array(256).fill(1);
// Two-cycle and four-cycle instructions.
for (const op of [
  0x01, 0x02, 0x10, 0x11, 0x12, 0x20, 0x21, 0x22, 0x30, 0x31, 0x32, 0x40, 0x41, 0x42 + 0x01, 0x50, 0x51, 0x53, 0x60, 0x61, 0x63, 0x70, 0x71, 0x72, 0x73, 0x75, 0x80, 0x81, 0x82, 0x83, 0x85,
  0x86, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f, 0x90, 0x91, 0x92, 0x93, 0xa0, 0xa1, 0xa3, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf, 0xb0, 0xb1, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf, 0xc0, 0xc1, 0xd0, 0xd1, 0xd5, 0xd8, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe0, 0xe1, 0xe2, 0xe3, 0xf0, 0xf1, 0xf2, 0xf3,
])
  CYCLES[op] = 2;
CYCLES[0x84] = 4;
CYCLES[0xa4] = 4;

// SFR addresses.
const P0 = 0x80;
const SP = 0x81;
const DPL = 0x82;
const DPH = 0x83;
const PCON = 0x87;
const TCON = 0x88;
const TMOD = 0x89;
const TL0 = 0x8a;
const TL1 = 0x8b;
const TH0 = 0x8c;
const TH1 = 0x8d;
const P1 = 0x90;
const SCON = 0x98;
const SBUF = 0x99;
const P2 = 0xa0;
const IE = 0xa8;
const P3 = 0xb0;
const IP = 0xb8;
const T2CON = 0xc8;
const RCAP2L = 0xca;
const RCAP2H = 0xcb;
const TL2 = 0xcc;
const TH2 = 0xcd;
const PSW = 0xd0;
const ACC = 0xe0;
const B = 0xf0;
const PORTS = [P0, P1, P2, P3];

export class Mcs51 {
  readonly code = new Uint8Array(0x10000);
  readonly iram = new Uint8Array(256);
  readonly sfr = new Uint8Array(256);
  readonly xram = new Uint8Array(0x10000);
  pc = 0;
  /** Machine cycles executed. */
  cycles = 0;
  /** Levels seen on the port pins from outside (1 = high), per port. */
  readonly pinsIn = new Uint8Array([0xff, 0xff, 0xff, 0xff]);
  /** Called when a port latch changes (port 0–3, new latch). */
  onPort: ((port: number, latch: number) => void) | null = null;
  /** A byte sent on TXD (mode 1–3), at the time it finishes. */
  onSerial: ((byte: number) => void) | null = null;
  private rx: number[] = [];
  private txDoneAt = -1;
  private txByte = 0;
  private rxReadyAt = -1;
  /** Interrupt levels in service (0 low, 1 high). */
  private inService: number[] = [];
  private lastInt = [true, true];
  private lastT = [true, true];
  private readonly is8052: boolean;
  constructor(readonly clockHz: number, readonly codeSize: number, is8052 = true) {
    this.is8052 = is8052;
    this.reset();
  }
  reset() {
    this.pc = 0;
    this.sfr.fill(0);
    this.sfr[SP] = 0x07;
    for (const p of PORTS) this.sfr[p] = 0xff;
    this.inService = [];
  }
  // ── Memory ─────────────────────────────────────────────────────────────
  private parity() {
    let a = this.sfr[ACC];
    a ^= a >> 4;
    a ^= a >> 2;
    a ^= a >> 1;
    this.sfr[PSW] = (this.sfr[PSW] & 0xfe) | (a & 1);
  }
  /** Direct read: ports read their pins (latch AND outside level), SBUF the receive buffer. */
  private rd(a: number, latch = false): number {
    if (a < 0x80) return this.iram[a];
    const pi = PORTS.indexOf(a);
    if (pi >= 0 && !latch) return this.sfr[a] & this.pinsIn[pi];
    if (a === SBUF) return this.sbufRx;
    if (a === PSW) {
      this.parity();
      return this.sfr[PSW];
    }
    return this.sfr[a];
  }
  private sbufRx = 0;
  private wr(a: number, v: number) {
    v &= 0xff;
    if (a < 0x80) {
      this.iram[a] = v;
      return;
    }
    if (a === SBUF) {
      this.txByte = v;
      this.txDoneAt = this.cycles + this.charCycles();
      return;
    }
    const pi = PORTS.indexOf(a);
    const was = this.sfr[a];
    this.sfr[a] = v;
    if (pi >= 0 && was !== v) this.onPort?.(pi, v);
  }
  private ind(a: number) {
    return this.is8052 ? this.iram[a] : this.iram[a & 0x7f];
  }
  private setInd(a: number, v: number) {
    this.iram[this.is8052 ? a : a & 0x7f] = v & 0xff;
  }
  private bank() {
    return this.sfr[PSW] & 0x18;
  }
  private R(n: number) {
    return this.iram[this.bank() + n];
  }
  private setR(n: number, v: number) {
    this.iram[this.bank() + n] = v & 0xff;
  }
  private bitAddr(b: number): [number, number] {
    return b < 0x80 ? [0x20 + (b >> 3), b & 7] : [b & 0xf8, b & 7];
  }
  private getBit(b: number, latch = false) {
    const [a, i] = this.bitAddr(b);
    return (this.rd(a, latch) >> i) & 1;
  }
  private setBit(b: number, v: number) {
    const [a, i] = this.bitAddr(b);
    const cur = this.rd(a, true);
    this.wr(a, v ? cur | (1 << i) : cur & ~(1 << i));
  }
  private get cy() {
    return this.sfr[PSW] >> 7;
  }
  private setCy(v: number) {
    this.sfr[PSW] = (this.sfr[PSW] & 0x7f) | (v ? 0x80 : 0);
  }
  private push(v: number) {
    this.sfr[SP] = (this.sfr[SP] + 1) & 0xff;
    this.setInd(this.sfr[SP], v);
  }
  private pop() {
    const v = this.ind(this.sfr[SP]);
    this.sfr[SP] = (this.sfr[SP] - 1) & 0xff;
    return v;
  }
  private fetch() {
    return this.code[this.pc++ & 0xffff];
  }
  private rel(r: number) {
    return (this.pc + ((r << 24) >> 24)) & 0xffff;
  }
  get dptr() {
    return (this.sfr[DPH] << 8) | this.sfr[DPL];
  }
  set dptr(v: number) {
    this.sfr[DPH] = (v >> 8) & 0xff;
    this.sfr[DPL] = v & 0xff;
  }
  // ── Arithmetic ─────────────────────────────────────────────────────────
  private add(v: number, carry: number) {
    const a = this.sfr[ACC];
    const r = a + v + carry;
    const ac = (a & 0x0f) + (v & 0x0f) + carry > 0x0f;
    const ov = ((a ^ r) & (v ^ r) & 0x80) !== 0;
    this.sfr[PSW] = (this.sfr[PSW] & 0x3b) | (r > 0xff ? 0x80 : 0) | (ac ? 0x40 : 0) | (ov ? 0x04 : 0);
    this.sfr[ACC] = r & 0xff;
  }
  private subb(v: number) {
    const a = this.sfr[ACC];
    const c = this.cy;
    const r = a - v - c;
    const ac = (a & 0x0f) - (v & 0x0f) - c < 0;
    const ov = ((a ^ v) & (a ^ r) & 0x80) !== 0;
    this.sfr[PSW] = (this.sfr[PSW] & 0x3b) | (r < 0 ? 0x80 : 0) | (ac ? 0x40 : 0) | (ov ? 0x04 : 0);
    this.sfr[ACC] = r & 0xff;
  }
  /** Operand for the A,src forms: low three bits pick #imm, direct, @R0/@R1, R0–R7. */
  private src(op: number) {
    const m = op & 0x0f;
    if (m === 4) return this.fetch();
    if (m === 5) return this.rd(this.fetch());
    if (m === 6 || m === 7) return this.ind(this.R(m - 6));
    return this.R(m - 8);
  }
  // ── Execution ──────────────────────────────────────────────────────────
  step() {
    const op = this.fetch();
    const cyc = CYCLES[op];
    const hi = op >> 4;
    const lo = op & 0x0f;
    // AJMP / ACALL: aaa0 0001 / aaa1 0001.
    if (lo === 1) {
      const a = (((op >> 5) & 7) << 8) | this.fetch();
      if (op & 0x10) {
        this.push(this.pc & 0xff);
        this.push(this.pc >> 8);
      }
      this.pc = (this.pc & 0xf800) | a;
      return this.tickPeripherals(cyc);
    }
    switch (op) {
      case 0x00:
        break;
      case 0x02:
        this.pc = (this.fetch() << 8) | this.fetch();
        break;
      case 0x12: {
        const a = (this.fetch() << 8) | this.fetch();
        this.push(this.pc & 0xff);
        this.push(this.pc >> 8);
        this.pc = a;
        break;
      }
      case 0x22:
      case 0x32: {
        const h = this.pop();
        this.pc = (h << 8) | this.pop();
        if (op === 0x32) this.inService.pop();
        break;
      }
      case 0x03: {
        const a = this.sfr[ACC];
        this.sfr[ACC] = ((a >> 1) | (a << 7)) & 0xff;
        break;
      }
      case 0x13: {
        const a = this.sfr[ACC];
        this.sfr[ACC] = (a >> 1) | (this.cy << 7);
        this.setCy(a & 1);
        break;
      }
      case 0x23: {
        const a = this.sfr[ACC];
        this.sfr[ACC] = ((a << 1) | (a >> 7)) & 0xff;
        break;
      }
      case 0x33: {
        const a = this.sfr[ACC];
        this.sfr[ACC] = ((a << 1) | this.cy) & 0xff;
        this.setCy(a >> 7);
        break;
      }
      case 0x04:
        this.sfr[ACC] = (this.sfr[ACC] + 1) & 0xff;
        break;
      case 0x05: {
        const d = this.fetch();
        this.wr(d, this.rd(d, true) + 1);
        break;
      }
      case 0x14:
        this.sfr[ACC] = (this.sfr[ACC] - 1) & 0xff;
        break;
      case 0x15: {
        const d = this.fetch();
        this.wr(d, this.rd(d, true) - 1);
        break;
      }
      case 0x10: {
        const b = this.fetch();
        const r = this.fetch();
        if (this.getBit(b, true)) {
          this.setBit(b, 0);
          this.pc = this.rel(r);
        }
        break;
      }
      case 0x20:
      case 0x30: {
        const b = this.fetch();
        const r = this.fetch();
        if (this.getBit(b) === (op === 0x20 ? 1 : 0)) this.pc = this.rel(r);
        break;
      }
      case 0x40:
      case 0x50:
      case 0x60:
      case 0x70:
      case 0x80: {
        const r = this.fetch();
        const take = op === 0x80 || (op === 0x40 && this.cy) || (op === 0x50 && !this.cy) || (op === 0x60 && !this.sfr[ACC]) || (op === 0x70 && this.sfr[ACC]);
        if (take) this.pc = this.rel(r);
        break;
      }
      case 0x72:
        this.setCy(this.cy | this.getBit(this.fetch()));
        break;
      case 0xa0:
        this.setCy(this.cy | (this.getBit(this.fetch()) ^ 1));
        break;
      case 0x82:
        this.setCy(this.cy & this.getBit(this.fetch()));
        break;
      case 0xb0:
        this.setCy(this.cy & (this.getBit(this.fetch()) ^ 1));
        break;
      case 0x73:
        this.pc = (this.sfr[ACC] + this.dptr) & 0xffff;
        break;
      case 0x74:
        this.sfr[ACC] = this.fetch();
        break;
      case 0x75: {
        const d = this.fetch();
        this.wr(d, this.fetch());
        break;
      }
      case 0x76:
      case 0x77:
        this.setInd(this.R(op - 0x76), this.fetch());
        break;
      case 0x83:
        this.sfr[ACC] = this.code[(this.sfr[ACC] + this.pc) & 0xffff];
        break;
      case 0x93:
        this.sfr[ACC] = this.code[(this.sfr[ACC] + this.dptr) & 0xffff];
        break;
      case 0x84: {
        const a = this.sfr[ACC];
        const b = this.sfr[B];
        this.sfr[PSW] &= 0x7b;
        if (b === 0) this.sfr[PSW] |= 0x04;
        else {
          this.sfr[ACC] = Math.floor(a / b);
          this.sfr[B] = a % b;
        }
        break;
      }
      case 0xa4: {
        const r = this.sfr[ACC] * this.sfr[B];
        this.sfr[ACC] = r & 0xff;
        this.sfr[B] = r >> 8;
        this.sfr[PSW] = (this.sfr[PSW] & 0x7b) | (r > 0xff ? 0x04 : 0);
        break;
      }
      case 0x85: {
        const s = this.fetch();
        const d = this.fetch();
        this.wr(d, this.rd(s));
        break;
      }
      case 0x86:
      case 0x87:
        this.wr(this.fetch(), this.ind(this.R(op - 0x86)));
        break;
      case 0x90:
        this.dptr = (this.fetch() << 8) | this.fetch();
        break;
      case 0x92:
        this.setBit(this.fetch(), this.cy);
        break;
      case 0xa2:
        this.setCy(this.getBit(this.fetch()));
        break;
      case 0xa3:
        this.dptr = (this.dptr + 1) & 0xffff;
        break;
      case 0xa5:
        break;
      case 0xa6:
      case 0xa7:
        this.setInd(this.R(op - 0xa6), this.rd(this.fetch()));
        break;
      case 0xb2: {
        const b = this.fetch();
        this.setBit(b, this.getBit(b, true) ^ 1);
        break;
      }
      case 0xb3:
        this.setCy(this.cy ^ 1);
        break;
      case 0xc0:
        this.push(this.rd(this.fetch(), true));
        break;
      case 0xd0:
        this.wr(this.fetch(), this.pop());
        break;
      case 0xc2:
        this.setBit(this.fetch(), 0);
        break;
      case 0xc3:
        this.setCy(0);
        break;
      case 0xd2:
        this.setBit(this.fetch(), 1);
        break;
      case 0xd3:
        this.setCy(1);
        break;
      case 0xc4: {
        const a = this.sfr[ACC];
        this.sfr[ACC] = ((a << 4) | (a >> 4)) & 0xff;
        break;
      }
      case 0xc5: {
        const d = this.fetch();
        const t = this.rd(d, true);
        this.wr(d, this.sfr[ACC]);
        this.sfr[ACC] = t;
        break;
      }
      case 0xc6:
      case 0xc7: {
        const a = this.R(op - 0xc6);
        const t = this.ind(a);
        this.setInd(a, this.sfr[ACC]);
        this.sfr[ACC] = t;
        break;
      }
      case 0xd4: {
        let a = this.sfr[ACC];
        let c = this.cy;
        if ((a & 0x0f) > 9 || this.sfr[PSW] & 0x40) {
          a += 6;
          if (a > 0xff) c = 1;
        }
        if ((a & 0xf0) > 0x90 || c) {
          a += 0x60;
          if (a > 0xff) c = 1;
        }
        this.sfr[ACC] = a & 0xff;
        this.setCy(c);
        break;
      }
      case 0xd5: {
        const d = this.fetch();
        const r = this.fetch();
        const v = (this.rd(d, true) - 1) & 0xff;
        this.wr(d, v);
        if (v) this.pc = this.rel(r);
        break;
      }
      case 0xd6:
      case 0xd7: {
        const a = this.R(op - 0xd6);
        const m = this.ind(a);
        const acc = this.sfr[ACC];
        this.setInd(a, (m & 0xf0) | (acc & 0x0f));
        this.sfr[ACC] = (acc & 0xf0) | (m & 0x0f);
        break;
      }
      case 0xe0:
        this.sfr[ACC] = this.xram[this.dptr];
        break;
      case 0xe2:
      case 0xe3:
        this.sfr[ACC] = this.xram[(this.sfr[P2] << 8) | this.R(op - 0xe2)];
        break;
      case 0xf0:
        this.xram[this.dptr] = this.sfr[ACC];
        break;
      case 0xf2:
      case 0xf3:
        this.xram[(this.sfr[P2] << 8) | this.R(op - 0xf2)] = this.sfr[ACC];
        break;
      case 0xe4:
        this.sfr[ACC] = 0;
        break;
      case 0xf4:
        this.sfr[ACC] ^= 0xff;
        break;
      case 0xe5:
        this.sfr[ACC] = this.rd(this.fetch());
        break;
      case 0xe6:
      case 0xe7:
        this.sfr[ACC] = this.ind(this.R(op - 0xe6));
        break;
      case 0xf5:
        this.wr(this.fetch(), this.sfr[ACC]);
        break;
      case 0xf6:
      case 0xf7:
        this.setInd(this.R(op - 0xf6), this.sfr[ACC]);
        break;
      default:
        this.group(op, hi, lo);
    }
    this.tickPeripherals(cyc);
  }
  /** Instruction families laid out by register / addressing mode in the low nibble. */
  private group(op: number, hi: number, lo: number) {
    // INC / DEC @Ri and Rn.
    if (hi === 0x0 && lo >= 6) return lo < 8 ? this.setInd(this.R(lo - 6), this.ind(this.R(lo - 6)) + 1) : this.setR(lo - 8, this.R(lo - 8) + 1);
    if (hi === 0x1 && lo >= 6) return lo < 8 ? this.setInd(this.R(lo - 6), this.ind(this.R(lo - 6)) - 1) : this.setR(lo - 8, this.R(lo - 8) - 1);
    if (hi === 0x2 && lo >= 4) return this.add(this.src(op), 0);
    if (hi === 0x3 && lo >= 4) return this.add(this.src(op), this.cy);
    if (hi === 0x9 && lo >= 4) return this.subb(this.src(op));
    // ORL / ANL / XRL: dir,A (2), dir,#imm (3), A,src (4–F).
    if (hi === 0x4 || hi === 0x5 || hi === 0x6) {
      const f = hi === 0x4 ? (a: number, b: number) => a | b : hi === 0x5 ? (a: number, b: number) => a & b : (a: number, b: number) => a ^ b;
      if (lo === 2) {
        const d = this.fetch();
        return this.wr(d, f(this.rd(d, true), this.sfr[ACC]));
      }
      if (lo === 3) {
        const d = this.fetch();
        return this.wr(d, f(this.rd(d, true), this.fetch()));
      }
      this.sfr[ACC] = f(this.sfr[ACC], this.src(op));
      return;
    }
    if (hi === 0x7 && lo >= 8) return this.setR(lo - 8, this.fetch());
    if (hi === 0x8 && lo >= 8) return this.wr(this.fetch(), this.R(lo - 8));
    if (hi === 0xa && lo >= 8) return this.setR(lo - 8, this.rd(this.fetch()));
    if (hi === 0xb && lo >= 4) {
      // CJNE
      let a: number;
      let b: number;
      if (lo === 4) [a, b] = [this.sfr[ACC], this.fetch()];
      else if (lo === 5) [a, b] = [this.sfr[ACC], this.rd(this.fetch())];
      else if (lo < 8) [a, b] = [this.ind(this.R(lo - 6)), this.fetch()];
      else [a, b] = [this.R(lo - 8), this.fetch()];
      const r = this.fetch();
      this.setCy(a < b ? 1 : 0);
      if (a !== b) this.pc = this.rel(r);
      return;
    }
    if (hi === 0xc && lo >= 8) {
      const t = this.R(lo - 8);
      this.setR(lo - 8, this.sfr[ACC]);
      this.sfr[ACC] = t;
      return;
    }
    if (hi === 0xd && lo >= 8) {
      const r = this.fetch();
      const v = (this.R(lo - 8) - 1) & 0xff;
      this.setR(lo - 8, v);
      if (v) this.pc = this.rel(r);
      return;
    }
    if (hi === 0xe && lo >= 8) {
      this.sfr[ACC] = this.R(lo - 8);
      return;
    }
    if (hi === 0xf && lo >= 8) return this.setR(lo - 8, this.sfr[ACC]);
  }
  // ── Peripherals ────────────────────────────────────────────────────────
  /** Machine cycles per serial character in modes 1/3 (10 or 11 bits). */
  private charCycles() {
    const mode = this.sfr[SCON] >> 6;
    const bits = mode === 1 ? 10 : 11;
    if (mode === 0) return 8;
    if (mode === 2) return bits * (this.sfr[PCON] & 0x80 ? 32 : 64) / 12;
    return Math.max(1, Math.round(bits / this.baudPerCycle()));
  }
  /** Serial bits per machine cycle in modes 1 and 3: Timer 1 overflows /32 (/16 with SMOD), or Timer 2. */
  private baudPerCycle() {
    if (this.is8052 && this.sfr[T2CON] & 0x30) {
      const reload = (this.sfr[RCAP2H] << 8) | this.sfr[RCAP2L];
      // fosc / (32 × (65536 − RCAP2)) bits per second; a machine cycle is 12 clocks.
      return 12 / (32 * Math.max(1, 65536 - reload));
    }
    const mode1 = (this.sfr[TMOD] >> 4) & 3;
    const period = mode1 === 2 ? 256 - this.sfr[TH1] : 65536 - ((this.sfr[TH1] << 8) | this.sfr[TL1]);
    return 1 / (Math.max(1, period) * (this.sfr[PCON] & 0x80 ? 16 : 32));
  }
  receive(b: number) {
    this.rx.push(b & 0xff);
  }
  private timer(n: 0 | 1, count: number) {
    const mode = (this.sfr[TMOD] >> (n * 4)) & 3;
    const lo = n ? TL1 : TL0;
    const hiR = n ? TH1 : TH0;
    const flag = n ? 0x80 : 0x20;
    if (mode === 3 && n === 1) return; // Timer 1 stops in mode 3
    for (let k = 0; k < count; k++) {
      if (mode === 0 || mode === 1) {
        const max = mode === 0 ? 0x2000 : 0x10000;
        const v = mode === 0 ? (this.sfr[hiR] << 5) | (this.sfr[lo] & 0x1f) : (this.sfr[hiR] << 8) | this.sfr[lo];
        const nv = (v + 1) % max;
        if (mode === 0) {
          this.sfr[hiR] = nv >> 5;
          this.sfr[lo] = (this.sfr[lo] & 0xe0) | (nv & 0x1f);
        } else {
          this.sfr[hiR] = nv >> 8;
          this.sfr[lo] = nv & 0xff;
        }
        if (nv === 0) this.sfr[TCON] |= flag;
      } else if (mode === 2) {
        const nv = (this.sfr[lo] + 1) & 0xff;
        this.sfr[lo] = nv === 0 ? this.sfr[hiR] : nv;
        if (nv === 0) this.sfr[TCON] |= flag;
      } else {
        // Mode 3 (timer 0): TL0 is an 8-bit timer with TF0, TH0 another with TF1 (run by TR1).
        const nv = (this.sfr[TL0] + 1) & 0xff;
        this.sfr[TL0] = nv;
        if (!nv) this.sfr[TCON] |= 0x20;
      }
    }
  }
  private tickPeripherals(cyc: number) {
    this.cycles += cyc;
    const tcon = this.sfr[TCON];
    const tmod = this.sfr[TMOD];
    const p3 = this.pinsIn[3] & this.sfr[P3];
    // External interrupts INT0 (P3.2) / INT1 (P3.3): falling edge (ITx = 1) or low level.
    for (const n of [0, 1]) {
      const level = ((p3 >> (2 + n)) & 1) === 1;
      const it = (tcon >> (n * 2)) & 1;
      const ie = n ? 0x08 : 0x02;
      if (it) {
        if (this.lastInt[n] && !level) this.sfr[TCON] |= ie;
      } else this.sfr[TCON] = level ? this.sfr[TCON] & ~ie : this.sfr[TCON] | ie;
      this.lastInt[n] = level;
    }
    for (const n of [0, 1] as const) {
      const run = (tcon >> (4 + n * 2)) & 1;
      const gate = (tmod >> (n * 4 + 3)) & 1;
      const counter = (tmod >> (n * 4 + 2)) & 1;
      const intPin = (p3 >> (2 + n)) & 1;
      if (!run || (gate && !intPin)) continue;
      if (counter) {
        const t = ((p3 >> (4 + n)) & 1) === 1;
        if (this.lastT[n] && !t) this.timer(n, 1);
        this.lastT[n] = t;
      } else this.timer(n, cyc);
    }
    if ((tmod & 3) === 3 && tcon & 0x40) {
      // Timer 0 mode 3: TH0 counts with TR1 and sets TF1.
      for (let k = 0; k < cyc; k++) {
        const nv = (this.sfr[TH0] + 1) & 0xff;
        this.sfr[TH0] = nv;
        if (!nv) this.sfr[TCON] |= 0x80;
      }
    }
    if (this.is8052 && this.sfr[T2CON] & 0x04) {
      // Timer 2: auto-reload (and baud generator) or capture; counts machine cycles (C/T2 = 0).
      for (let k = 0; k < cyc; k++) {
        const v = ((this.sfr[TH2] << 8) | this.sfr[TL2]) + 1;
        if (v > 0xffff) {
          const t2 = this.sfr[T2CON];
          const reload = !(t2 & 0x01) || t2 & 0x30 ? (this.sfr[RCAP2H] << 8) | this.sfr[RCAP2L] : 0;
          this.sfr[TH2] = reload >> 8;
          this.sfr[TL2] = reload & 0xff;
          if (!(t2 & 0x30)) this.sfr[T2CON] |= 0x80;
        } else {
          this.sfr[TH2] = v >> 8;
          this.sfr[TL2] = v & 0xff;
        }
      }
    }
    // Serial port.
    if (this.txDoneAt >= 0 && this.cycles >= this.txDoneAt) {
      this.txDoneAt = -1;
      this.sfr[SCON] |= 0x02; // TI
      this.onSerial?.(this.txByte);
    }
    if (this.sfr[SCON] & 0x10 && !(this.sfr[SCON] & 0x01)) {
      if (this.rxReadyAt < 0 && this.rx.length) this.rxReadyAt = this.cycles + this.charCycles();
      if (this.rxReadyAt >= 0 && this.cycles >= this.rxReadyAt) {
        this.rxReadyAt = -1;
        this.sbufRx = this.rx.shift() ?? 0;
        this.sfr[SCON] |= 0x01; // RI
      }
    }
    this.interrupts();
  }
  private interrupts() {
    const ie = this.sfr[IE];
    if (!(ie & 0x80)) return;
    const tcon = this.sfr[TCON];
    // Pending enabled sources, one bit each in IE order: INT0, T0, INT1, T1, serial, T2.
    const pend =
      (ie & 0x01 && tcon & 0x02 ? 0x01 : 0) |
      (ie & 0x02 && tcon & 0x20 ? 0x02 : 0) |
      (ie & 0x04 && tcon & 0x08 ? 0x04 : 0) |
      (ie & 0x08 && tcon & 0x80 ? 0x08 : 0) |
      (ie & 0x10 && this.sfr[SCON] & 0x03 ? 0x10 : 0) |
      (this.is8052 && ie & 0x20 && this.sfr[T2CON] & 0xc0 ? 0x20 : 0);
    if (!pend) return;
    const current = this.inService.length ? this.inService[this.inService.length - 1] : -1;
    for (const level of [1, 0]) {
      if (level <= current) continue;
      for (let i = 0; i < 6; i++) {
        const bit = 1 << i;
        if (!(pend & bit) || (this.sfr[IP] & bit ? 1 : 0) !== level) continue;
        // Edge-triggered external interrupts and timer 0/1 overflows clear as they are taken.
        if (i === 0 && tcon & 0x01) this.sfr[TCON] &= ~0x02;
        if (i === 1) this.sfr[TCON] &= ~0x20;
        if (i === 2 && tcon & 0x04) this.sfr[TCON] &= ~0x08;
        if (i === 3) this.sfr[TCON] &= ~0x80;
        this.push(this.pc & 0xff);
        this.push(this.pc >> 8);
        this.pc = 3 + 8 * i;
        this.inService.push(level);
        this.cycles += 2;
        return;
      }
    }
  }
  /** Port latch: 1 bits are weak pull-ups (P0: floating), 0 bits drive low. */
  latch(port: number) {
    return this.sfr[PORTS[port]];
  }
  loadHex(hex: string) {
    let base = 0;
    for (const line of hex.split(/\r?\n/)) {
      if (!line.startsWith(':')) continue;
      const bytes = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
      const [n, ah, al, type] = bytes;
      if (type === 0) for (let i = 0; i < n; i++) this.code[(base + (ah << 8) + al + i) & 0xffff] = bytes[4 + i];
      else if (type === 4) base = ((bytes[4] << 8) | bytes[5]) << 16;
      else if (type === 1) break;
    }
  }
}
