// STM8 CPU core (the instruction set of PM0044): A, X, Y, SP, a 24-bit PC and CC, the 0x72 / 0x90 / 0x91 /
// 0x92 prefixed addressing modes, and the interrupt controller with software priorities. Memory and
// peripherals sit behind `read` / `write`; the board model (stm8-mcu.ts) supplies the I/O registers.

// CC bits.
const V = 0x80;
const I1 = 0x20;
const H = 0x10;
const I0 = 0x08;
const N = 0x04;
const Z = 0x02;
const C = 0x01;

/** Interrupt level from CC's I1:I0 (or a vector's ITC_SPR bits): 10 → 0, 01 → 1, 00 → 2, 11 → 3. */
const LEVEL = [2, 1, 0, 3];

export class Stm8 {
  a = 0;
  x = 0;
  y = 0;
  sp = 0;
  pc = 0;
  cc = I1 | I0;
  cycles = 0;
  /** Pending interrupt requests, bit n = vector n (IRQ0 at 0x8008). */
  irq = 0;
  /** ITC_SPR1..8: two priority bits per vector. */
  readonly spr = new Uint8Array(8).fill(0xff);
  waiting = false;
  readonly mem = new Uint8Array(0x20000);
  /** I/O register hooks (0x5000–0x57FF and the CPU / ITC block at 0x7F00). */
  ioRead: (addr: number) => number = () => 0;
  ioWrite: (addr: number, v: number) => void = () => {};
  /** Writes to flash and EEPROM (only allowed when unlocked). */
  romWrite: (addr: number, v: number) => void = () => {};
  /** Called as interrupt `n` is taken (external interrupts clear their request then). */
  onInterrupt: (n: number) => void = () => {};

  constructor(readonly ramEnd: number) {
    this.reset();
  }

  reset() {
    this.a = this.x = this.y = 0;
    this.sp = this.ramEnd;
    this.cc = I1 | I0;
    this.irq = 0;
    this.waiting = false;
    this.pc = this.read24(0x8001);
  }

  // ── Memory ───────────────────────────────────────────────────────────────
  read(addr: number): number {
    if (addr >= 0x5000 && addr < 0x5800) return this.ioRead(addr);
    if (addr >= 0x7f00 && addr < 0x8000) return this.cpuReg(addr);
    return this.mem[addr & 0x1ffff];
  }
  write(addr: number, v: number) {
    v &= 0xff;
    if (addr < 0x4000) this.mem[addr] = v;
    else if (addr >= 0x5000 && addr < 0x5800) this.ioWrite(addr, v);
    else if (addr >= 0x7f00 && addr < 0x8000) this.setCpuReg(addr, v);
    else this.romWrite(addr, v);
  }
  read16(addr: number) {
    return (this.read(addr) << 8) | this.read(addr + 1);
  }
  write16(addr: number, v: number) {
    this.write(addr, v >> 8);
    this.write(addr + 1, v);
  }
  read24(addr: number) {
    return (this.read(addr) << 16) | (this.read(addr + 1) << 8) | this.read(addr + 2);
  }
  private cpuReg(addr: number) {
    const sprAt = addr - 0x7f70;
    if (sprAt >= 0 && sprAt < 8) return this.spr[sprAt];
    switch (addr) {
      case 0x7f00: return this.a;
      case 0x7f01: return this.pc >> 16;
      case 0x7f02: return (this.pc >> 8) & 0xff;
      case 0x7f03: return this.pc & 0xff;
      case 0x7f04: return this.x >> 8;
      case 0x7f05: return this.x & 0xff;
      case 0x7f06: return this.y >> 8;
      case 0x7f07: return this.y & 0xff;
      case 0x7f08: return this.sp >> 8;
      case 0x7f09: return this.sp & 0xff;
      case 0x7f0a: return this.cc;
      default: return 0;
    }
  }
  private setCpuReg(addr: number, v: number) {
    const sprAt = addr - 0x7f70;
    // A vector's priority can't be set to the reserved 10.
    if (sprAt >= 0 && sprAt < 8) this.spr[sprAt] = v;
    else if (addr === 0x7f0a) this.cc = v;
  }

  private fetch() {
    const v = this.read(this.pc);
    this.pc = (this.pc + 1) & 0xffffff;
    return v;
  }
  private fetch16() {
    const hi = this.fetch();
    return (hi << 8) | this.fetch();
  }
  private fetch24() {
    const e = this.fetch();
    return (e << 16) | this.fetch16();
  }
  private push(v: number) {
    this.mem[this.sp] = v & 0xff;
    this.sp = (this.sp - 1) & 0xffff;
  }
  private pop() {
    this.sp = (this.sp + 1) & 0xffff;
    return this.mem[this.sp];
  }
  private pushPc16() {
    this.push(this.pc);
    this.push(this.pc >> 8);
  }

  // ── Flags ────────────────────────────────────────────────────────────────
  private nz(v: number) {
    this.cc = (this.cc & ~(N | Z)) | (v & 0x80 ? N : 0) | (v & 0xff ? 0 : Z);
  }
  private nz16(v: number) {
    this.cc = (this.cc & ~(N | Z)) | (v & 0x8000 ? N : 0) | (v & 0xffff ? 0 : Z);
  }
  private flag(bit: number, on: boolean | number) {
    this.cc = on ? this.cc | bit : this.cc & ~bit;
  }
  private add8(a: number, b: number, carry: number) {
    const r = a + b + carry;
    this.flag(C, r > 0xff);
    this.flag(H, (a & 0xf) + (b & 0xf) + carry > 0xf);
    this.flag(V, (a ^ r) & (b ^ r) & 0x80);
    this.nz(r);
    return r & 0xff;
  }
  private sub8(a: number, b: number, borrow: number) {
    const r = a - b - borrow;
    this.flag(C, r < 0);
    this.flag(V, (a ^ b) & (a ^ r) & 0x80);
    this.nz(r);
    return r & 0xff;
  }
  private add16(a: number, b: number) {
    const r = a + b;
    this.flag(C, r > 0xffff);
    this.flag(H, (a & 0xff) + (b & 0xff) > 0xff);
    this.flag(V, (a ^ r) & (b ^ r) & 0x8000);
    this.nz16(r);
    return r & 0xffff;
  }
  private sub16(a: number, b: number) {
    const r = a - b;
    this.flag(C, r < 0);
    this.flag(H, (a & 0xff) < (b & 0xff));
    this.flag(V, (a ^ b) & (a ^ r) & 0x8000);
    this.nz16(r);
    return r & 0xffff;
  }

  // ── Interrupts ───────────────────────────────────────────────────────────
  private level() {
    return LEVEL[((this.cc & I1) >> 4) | ((this.cc & I0) >> 3)];
  }
  private sprBits(n: number) {
    return (this.spr[n >> 2] >> ((n & 3) * 2)) & 3;
  }
  private takeInterrupt(): boolean {
    if (!this.irq) return false;
    const current = this.level();
    if (current === 3) {
      // Masked; WFI still waits.
      return false;
    }
    for (let n = 0; n < 32; n++) {
      if (!(this.irq & (1 << n))) continue;
      const bits = this.sprBits(n);
      if (LEVEL[bits] <= current) continue;
      this.onInterrupt(n);
      this.enter(0x8008 + 4 * n, bits);
      return true;
    }
    return false;
  }
  private enter(vector: number, bits: number) {
    this.push(this.pc);
    this.push(this.pc >> 8);
    this.push(this.pc >> 16);
    this.push(this.y);
    this.push(this.y >> 8);
    this.push(this.x);
    this.push(this.x >> 8);
    this.push(this.a);
    this.push(this.cc);
    this.cc = (this.cc & ~(I1 | I0)) | (bits & 2 ? I1 : 0) | (bits & 1 ? I0 : 0);
    this.pc = this.read24(vector + 1);
    this.waiting = false;
    this.cycles += 9;
  }

  // ── Addressing ───────────────────────────────────────────────────────────
  /** Effective address of the A–F columns (byte operand) for a prefix. */
  private ea(hi: number, pre: number): number {
    switch (hi) {
      case 0x1:
        return (this.sp + this.fetch()) & 0xffff;
      case 0xb:
        return this.fetch();
      case 0xc:
        if (pre === 0x72) return this.read16(this.fetch16());
        if (pre === 0x92 || pre === 0x91) return this.read16(this.fetch());
        return this.fetch16();
      case 0xd: {
        if (pre === 0x72) return this.read16(this.fetch16()) + this.x;
        if (pre === 0x92) return this.read16(this.fetch()) + this.x;
        if (pre === 0x91) return this.read16(this.fetch()) + this.y;
        return this.fetch16() + (pre === 0x90 ? this.y : this.x);
      }
      case 0xe:
        return this.fetch() + (pre === 0x90 ? this.y : this.x);
      default:
        return pre === 0x90 ? this.y : this.x;
    }
  }
  /** Effective address of the read-modify-write rows (0, 3, 4, 6, 7 and 72 5x). */
  private rmwEa(hi: number, pre: number): number {
    switch (hi) {
      case 0x0:
        return (this.sp + this.fetch()) & 0xffff;
      case 0x3:
        if (pre === 0x72) return this.read16(this.fetch16());
        if (pre === 0x92) return this.read16(this.fetch());
        return this.fetch();
      case 0x4:
        return this.fetch16() + (pre === 0x90 ? this.y : this.x);
      case 0x5:
        return this.fetch16();
      case 0x6:
        if (pre === 0x72) return this.read16(this.fetch16()) + this.x;
        if (pre === 0x92) return this.read16(this.fetch()) + this.x;
        if (pre === 0x91) return this.read16(this.fetch()) + this.y;
        return this.fetch() + (pre === 0x90 ? this.y : this.x);
      default:
        return pre === 0x90 ? this.y : this.x;
    }
  }
  private rmw8(op: number, v: number): number {
    const c = this.cc & C;
    let r: number;
    switch (op) {
      case 0x0: // NEG
        r = (-v) & 0xff;
        this.flag(V, r === 0x80);
        this.flag(C, r !== 0);
        break;
      case 0x3: // CPL
        r = ~v & 0xff;
        this.flag(C, 1);
        break;
      case 0x4: // SRL
        this.flag(C, v & 1);
        r = v >> 1;
        break;
      case 0x6: // RRC
        r = (v >> 1) | (c << 7);
        this.flag(C, v & 1);
        break;
      case 0x7: // SRA
        this.flag(C, v & 1);
        r = (v >> 1) | (v & 0x80);
        break;
      case 0x8: // SLL
        this.flag(C, v & 0x80);
        r = (v << 1) & 0xff;
        break;
      case 0x9: // RLC
        r = ((v << 1) | c) & 0xff;
        this.flag(C, v & 0x80);
        break;
      case 0xa: // DEC
        r = (v - 1) & 0xff;
        this.flag(V, r === 0x7f);
        break;
      case 0xc: // INC
        r = (v + 1) & 0xff;
        this.flag(V, r === 0x80);
        break;
      case 0xd: // TNZ
        r = v;
        break;
      case 0xe: // SWAP
        r = ((v << 4) | (v >> 4)) & 0xff;
        break;
      default: // CLR
        r = 0;
    }
    this.nz(r);
    return r;
  }
  private rmw16(op: number, v: number): number {
    const c = this.cc & C;
    let r: number;
    switch (op) {
      case 0x0:
        r = (-v) & 0xffff;
        this.flag(V, r === 0x8000);
        this.flag(C, r !== 0);
        break;
      case 0x3:
        r = ~v & 0xffff;
        this.flag(C, 1);
        break;
      case 0x4:
        this.flag(C, v & 1);
        r = v >> 1;
        break;
      case 0x6:
        r = (v >> 1) | (c << 15);
        this.flag(C, v & 1);
        break;
      case 0x7:
        this.flag(C, v & 1);
        r = (v >> 1) | (v & 0x8000);
        break;
      case 0x8:
        this.flag(C, v & 0x8000);
        r = (v << 1) & 0xffff;
        break;
      case 0x9:
        r = ((v << 1) | c) & 0xffff;
        this.flag(C, v & 0x8000);
        break;
      case 0xa:
        r = (v - 1) & 0xffff;
        this.flag(V, r === 0x7fff);
        break;
      case 0xc:
        r = (v + 1) & 0xffff;
        this.flag(V, r === 0x8000);
        break;
      case 0xd:
        r = v;
        break;
      case 0xe:
        r = ((v << 8) | (v >> 8)) & 0xffff;
        break;
      default:
        r = 0;
    }
    this.nz16(r);
    return r;
  }
  private branch(take: boolean) {
    const rel = this.fetch();
    if (take) {
      this.pc = (this.pc + ((rel << 24) >> 24)) & 0xffffff;
      this.cycles += 1;
    }
  }
  private condition(op: number, pre: number): boolean {
    const cc = this.cc;
    const nv = !!(cc & N) !== !!(cc & V);
    if (pre === 0x90) {
      switch (op) {
        case 0x8: return !(cc & H);
        case 0x9: return !!(cc & H);
        case 0xc: return (cc & (I1 | I0)) !== (I1 | I0);
        case 0xd: return (cc & (I1 | I0)) === (I1 | I0);
        case 0xe: return true; // JRIL: the interrupt line is low (no line modelled)
        default: return false;
      }
    }
    switch (op) {
      case 0x0: return true;
      case 0x1: return false;
      case 0x2: return !(cc & (C | Z));
      case 0x3: return !!(cc & (C | Z));
      case 0x4: return !(cc & C);
      case 0x5: return !!(cc & C);
      case 0x6: return !(cc & Z);
      case 0x7: return !!(cc & Z);
      case 0x8: return !(cc & V);
      case 0x9: return !!(cc & V);
      case 0xa: return !(cc & N);
      case 0xb: return !!(cc & N);
      case 0xc: return !(cc & Z) && !nv;
      case 0xd: return !!(cc & Z) || nv;
      case 0xe: return !nv;
      default: return nv;
    }
  }

  // ── Execution ────────────────────────────────────────────────────────────
  /** Runs one instruction (or an interrupt entry, or a cycle of WFI). */
  step() {
    if (this.irq && this.takeInterrupt()) return;
    if (this.waiting) {
      this.cycles += 1;
      return;
    }
    this.cycles += 1;
    let pre = 0;
    let op = this.fetch();
    if (op === 0x72 || op === 0x90 || op === 0x91 || op === 0x92) {
      pre = op;
      op = this.fetch();
      this.cycles += 1;
    }
    const hi = op >> 4;
    const lo = op & 0xf;
    if (hi >= 0xa || hi === 0x1) this.column(hi, lo, pre);
    else if (hi === 0x2) this.branch(this.condition(lo, pre));
    else if (hi === 0x8) this.row8(lo, pre);
    else if (hi === 0x9) this.row9(lo, pre);
    else this.rowRmw(hi, lo, pre);
  }

  /** Columns 1 and A–F: ALU on A, CPW / LDW, JP / CALL and the 72 / 90 bit and word specials. */
  private column(hi: number, lo: number, pre: number) {
    if (hi === 0x1 && pre === 0x72) {
      // BSET / BRES longmem,#n
      const addr = this.fetch16();
      const bit = 1 << (lo >> 1);
      this.write(addr, lo & 1 ? this.read(addr) & ~bit : this.read(addr) | bit);
      return;
    }
    if (hi === 0x1 && pre === 0x90) {
      // BCPL / BCCM longmem,#n
      const addr = this.fetch16();
      const bit = 1 << (lo >> 1);
      const v = this.read(addr);
      this.write(addr, lo & 1 ? (this.cc & C ? v | bit : v & ~bit) : v ^ bit);
      return;
    }
    if (pre === 0x72 && (hi === 0xa || hi === 0xb || hi === 0xf) && [0x0, 0x2, 0x9, 0xb].includes(lo)) {
      // ADDW / SUBW X|Y with #word, longmem or (shortoff,SP).
      const v = hi === 0xa ? this.fetch16() : hi === 0xb ? this.read16(this.fetch16()) : this.read16((this.sp + this.fetch()) & 0xffff);
      this.cycles += 1;
      if (lo === 0x0) this.x = this.sub16(this.x, v);
      else if (lo === 0x2) this.y = this.sub16(this.y, v);
      else if (lo === 0x9) this.y = this.add16(this.y, v);
      else this.x = this.add16(this.x, v);
      return;
    }
    if (hi === 0x1) {
      switch (lo) {
        case 0x6:
          this.y = this.read16((this.sp + this.fetch()) & 0xffff);
          this.nz16(this.y);
          return;
        case 0x7: {
          const addr = (this.sp + this.fetch()) & 0xffff;
          this.write16(addr, this.y);
          this.nz16(this.y);
          return;
        }
        case 0xc:
          this.x = this.add16(this.x, this.fetch16());
          return;
        case 0xd:
          this.x = this.sub16(this.x, this.fetch16());
          return;
      }
    }
    if (hi === 0xa) {
      switch (lo) {
        case 0x7:
        case 0xf: {
          // LDF (extoff,X|Y),A / LDF A,(extoff,X|Y), or via [longptr.e] with 0x92 / 0x91.
          const base = pre === 0x92 || pre === 0x91 ? this.read24(this.fetch16()) : this.fetch24();
          const addr = (base + (pre === 0x90 || pre === 0x91 ? this.y : this.x)) & 0xffffff;
          if (lo === 0x7) this.write(addr, this.a);
          else this.a = this.read(addr);
          this.nz(this.a);
          return;
        }
        case 0xc: // JPF
          this.pc = pre === 0x92 ? this.read24(this.fetch16()) : this.fetch24();
          this.cycles += 1;
          return;
        case 0xd: {
          // CALLR
          const rel = this.fetch();
          this.pushPc16();
          this.pc = (this.pc + ((rel << 24) >> 24)) & 0xffffff;
          this.cycles += 3;
          return;
        }
      }
    }
    if (hi === 0xb && (lo === 0xc || lo === 0xd)) {
      // LDF A,extmem / LDF extmem,A (or [longptr.e] with 0x92)
      const addr = pre === 0x92 ? this.read24(this.fetch16()) : this.fetch24();
      if (lo === 0xc) this.a = this.read(addr);
      else this.write(addr, this.a);
      this.nz(this.a);
      return;
    }
    const usesY = pre === 0x90 || pre === 0x91;
    const indexed = hi >= 0xd;
    if (lo === 0x3 || lo === 0xe || lo === 0xf) {
      // Word ops: in direct modes the register is X (Y with 90 / 91); in indexed modes loads target the
      // index register and stores / compares use the other one.
      const index = usesY ? 'y' : 'x';
      const other = usesY ? 'x' : 'y';
      const reg = indexed ? (lo === 0xe ? index : other) : index;
      if (hi === 0xa && lo !== 0xf) {
        const v = this.fetch16();
        if (lo === 0x3) this.sub16Cmp(this[reg], v);
        else {
          this[reg] = v;
          this.nz16(v);
        }
        return;
      }
      const addr = hi === 0x1 ? (this.sp + this.fetch()) & 0xffff : this.ea(hi, pre);
      this.cycles += 1;
      if (lo === 0x3) this.sub16Cmp(this[reg], this.read16(addr));
      else if (lo === 0xe) {
        this[reg] = this.read16(addr);
        this.nz16(this[reg]);
      } else {
        this.write16(addr, this[reg]);
        this.nz16(this[reg]);
      }
      return;
    }
    if (lo === 0xc || lo === 0xd) {
      // JP / CALL (16-bit within the current section)
      const addr = this.ea(hi, pre) & 0xffff;
      if (lo === 0xd) {
        this.pushPc16();
        this.cycles += 3;
      }
      this.pc = (this.pc & 0xff0000) | addr;
      return;
    }
    if (lo === 0x7) {
      const addr = this.ea(hi, pre);
      this.write(addr, this.a);
      this.nz(this.a);
      return;
    }
    const v = hi === 0xa ? this.fetch() : this.read(this.ea(hi, pre));
    switch (lo) {
      case 0x0: this.a = this.sub8(this.a, v, 0); break;
      case 0x1: this.sub8(this.a, v, 0); break;
      case 0x2: this.a = this.sub8(this.a, v, this.cc & C); break;
      case 0x4: this.a &= v; this.nz(this.a); break;
      case 0x5: this.nz(this.a & v); break;
      case 0x6: this.a = v; this.nz(v); break;
      case 0x8: this.a ^= v; this.nz(this.a); break;
      case 0x9: this.a = this.add8(this.a, v, this.cc & C); break;
      case 0xa: this.a |= v; this.nz(this.a); break;
      case 0xb: this.a = this.add8(this.a, v, 0); break;
    }
  }
  private sub16Cmp(a: number, b: number) {
    const r = a - b;
    this.flag(C, r < 0);
    this.flag(V, (a ^ b) & (a ^ r) & 0x8000);
    this.nz16(r);
  }

  private row8(lo: number, pre: number) {
    switch (lo) {
      case 0x0: {
        // IRET
        this.cc = this.pop();
        this.a = this.pop();
        this.x = (this.pop() << 8) | this.pop();
        this.y = (this.pop() << 8) | this.pop();
        this.pc = (this.pop() << 16) | (this.pop() << 8) | this.pop();
        this.cycles += 10;
        return;
      }
      case 0x1: // RET
        this.pc = (this.pc & 0xff0000) | (this.pop() << 8) | this.pop();
        this.cycles += 3;
        return;
      case 0x2: // INT (only in the vector table)
        this.pc = this.fetch24();
        return;
      case 0x3: // TRAP
        this.enter(0x8004, 3);
        return;
      case 0x4:
        this.a = this.pop();
        return;
      case 0x5: {
        const v = (this.pop() << 8) | this.pop();
        if (pre === 0x90) this.y = v;
        else this.x = v;
        this.cycles += 1;
        return;
      }
      case 0x6:
        this.cc = this.pop();
        return;
      case 0x7: // RETF
        this.pc = (this.pop() << 16) | (this.pop() << 8) | this.pop();
        this.cycles += 4;
        return;
      case 0x8:
        this.push(this.a);
        return;
      case 0x9: {
        const v = pre === 0x90 ? this.y : this.x;
        this.push(v);
        this.push(v >> 8);
        this.cycles += 1;
        return;
      }
      case 0xa:
        this.push(this.cc);
        return;
      case 0xb: // BREAK: no debugger attached
        return;
      case 0xc: // CCF
        this.cc ^= C;
        return;
      case 0xd: {
        // CALLF extmem / [longptr.e]
        const target = pre === 0x92 ? this.read24(this.fetch16()) : this.fetch24();
        this.push(this.pc);
        this.push(this.pc >> 8);
        this.push(this.pc >> 16);
        this.pc = target;
        this.cycles += 4;
        return;
      }
      default:
        // HALT, WFI (and WFE with 0x72): sleep until an interrupt.
        this.waiting = true;
    }
  }

  private row9(lo: number, pre: number) {
    const y = pre === 0x90;
    switch (lo) {
      case 0x3: // LDW X,Y / LDW Y,X
        if (y) this.y = this.x;
        else this.x = this.y;
        return;
      case 0x4: // LDW SP,X|Y
        this.sp = y ? this.y : this.x;
        return;
      case 0x5: // LD XH|YH,A
        if (y) this.y = (this.a << 8) | (this.y & 0xff);
        else this.x = (this.a << 8) | (this.x & 0xff);
        return;
      case 0x6: // LDW X|Y,SP
        if (y) this.y = this.sp;
        else this.x = this.sp;
        return;
      case 0x7: // LD XL|YL,A
        if (y) this.y = (this.y & 0xff00) | this.a;
        else this.x = (this.x & 0xff00) | this.a;
        return;
      case 0x8:
        this.cc &= ~C;
        return;
      case 0x9:
        this.cc |= C;
        return;
      case 0xa: // RIM: level 0
        this.cc = (this.cc & ~(I1 | I0)) | I1;
        return;
      case 0xb: // SIM
        this.cc |= I1 | I0;
        return;
      case 0xc:
        this.cc &= ~V;
        return;
      case 0xd: // NOP
        return;
      case 0xe: // LD A,XH|YH
        this.a = (y ? this.y : this.x) >> 8;
        return;
      case 0xf: // LD A,XL|YL
        this.a = (y ? this.y : this.x) & 0xff;
        return;
    }
  }

  /** Rows 0 and 3–7: read-modify-write and the specials in columns 1, 2, 5 and B. */
  private rowRmw(hi: number, lo: number, pre: number) {
    if (hi === 0x0 && pre === 0x72) {
      // BTJT / BTJF longmem,#n,rel
      const v = this.read(this.fetch16());
      const set = (v >> (lo >> 1)) & 1;
      this.flag(C, set);
      this.cycles += 1;
      this.branch(lo & 1 ? !set : !!set);
      return;
    }
    const useY = pre === 0x90;
    switch (op2(hi, lo)) {
      case 0x01:
      case 0x02: {
        // RRWA / RLWA X|Y,A
        const w = useY ? this.y : this.x;
        let r: number;
        if (lo === 1) {
          r = (this.a << 8) | (w >> 8);
          this.a = w & 0xff;
        } else {
          r = ((w & 0xff) << 8) | this.a;
          this.a = w >> 8;
        }
        if (useY) this.y = r;
        else this.x = r;
        this.nz16(r);
        return;
      }
      case 0x31: {
        // EXG A,longmem
        const addr = this.fetch16();
        const v = this.read(addr);
        this.write(addr, this.a);
        this.a = v;
        return;
      }
      case 0x32: // POP longmem
        this.write(this.fetch16(), this.pop());
        return;
      case 0x35: {
        // MOV longmem,#byte
        const v = this.fetch();
        this.write(this.fetch16(), v);
        return;
      }
      case 0x3b: // PUSH longmem
        this.push(this.read(this.fetch16()));
        return;
      case 0x41: {
        // EXG A,XL
        const v = this.x & 0xff;
        this.x = (this.x & 0xff00) | this.a;
        this.a = v;
        return;
      }
      case 0x42: {
        // MUL X|Y,A
        const r = ((useY ? this.y : this.x) & 0xff) * this.a;
        if (useY) this.y = r;
        else this.x = r;
        this.cc &= ~(H | C);
        this.cycles += 3;
        return;
      }
      case 0x45: {
        // MOV shortmem,shortmem (source first)
        const v = this.read(this.fetch());
        this.write(this.fetch(), v);
        return;
      }
      case 0x4b:
        this.push(this.fetch());
        return;
      case 0x51: {
        const t = this.x;
        this.x = this.y;
        this.y = t;
        return;
      }
      case 0x52:
        this.sp = (this.sp - this.fetch()) & 0xffff;
        return;
      case 0x55: {
        const v = this.read(this.fetch16());
        this.write(this.fetch16(), v);
        return;
      }
      case 0x5b:
        this.sp = (this.sp + this.fetch()) & 0xffff;
        return;
      case 0x61: {
        // EXG A,YL
        const v = this.y & 0xff;
        this.y = (this.y & 0xff00) | this.a;
        this.a = v;
        return;
      }
      case 0x62: {
        // DIV X|Y,A
        const w = useY ? this.y : this.x;
        this.cycles += 10;
        if (!this.a) {
          this.cc |= C;
          return;
        }
        const q = Math.floor(w / this.a);
        this.a = w % this.a;
        if (useY) this.y = q;
        else this.x = q;
        this.cc &= ~(V | H | N | C);
        this.flag(Z, q === 0);
        return;
      }
      case 0x65: {
        // DIVW X,Y
        this.cycles += 10;
        if (!this.y) {
          this.cc |= C;
          return;
        }
        const q = Math.floor(this.x / this.y);
        this.y = this.x % this.y;
        this.x = q;
        this.cc &= ~(V | H | N | C);
        this.flag(Z, q === 0);
        return;
      }
      case 0x6b:
        this.write((this.sp + this.fetch()) & 0xffff, this.a);
        this.nz(this.a);
        return;
      case 0x7b:
        this.a = this.read((this.sp + this.fetch()) & 0xffff);
        this.nz(this.a);
        return;
    }
    if (hi === 0x4 && !pre) {
      this.a = this.rmw8(lo, this.a);
      return;
    }
    if (hi === 0x5 && pre !== 0x72) {
      if (useY) this.y = this.rmw16(lo, this.y);
      else this.x = this.rmw16(lo, this.x);
      return;
    }
    const addr = this.rmwEa(hi, pre);
    const r = this.rmw8(lo, this.read(addr));
    if (lo !== 0xd) this.write(addr, r);
    this.cycles += 1;
  }
}

/** The (row, column) code of an opcode, ignoring the prefixes that only change the addressing. */
function op2(hi: number, lo: number) {
  return (hi << 4) | lo;
}

/** Loads an Intel HEX image into memory. */
export function loadHex(mem: Uint8Array, hex: string) {
  let base = 0;
  for (const line of hex.split(/\r?\n/)) {
    if (!line.startsWith(':')) continue;
    const bytes = line.slice(1).match(/../g)!.map((b) => parseInt(b, 16));
    const [len, hiAddr, loAddr, type] = bytes;
    if (type === 0) for (let i = 0; i < len; i++) mem[base + ((hiAddr << 8) | loAddr) + i] = bytes[4 + i];
    else if (type === 2) base = ((bytes[4] << 8) | bytes[5]) << 4;
    else if (type === 4) base = ((bytes[4] << 8) | bytes[5]) << 16;
  }
}
