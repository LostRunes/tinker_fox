// The STM8S103 / STM8S105 as a board MCU: the STM8 core plus GPIO with external interrupts, the clock divider
// (HSI 16 MHz ÷ CLK_CKDIVR, 2 MHz after reset), the UART, TIM1/TIM2/TIM3/TIM4 with PWM outputs, the ADC,
// the I²C master, SPI and the data EEPROM. Pins are McuPins with a port letter A–F and a bit.
import { Stm8, loadHex } from './stm8';
import { type I2CHandler, type McuRunner, PinMode, type SerialPort } from './mcu-api';
import type { McuPin } from '../parts/types';

export type Stm8Variant = 'STM8S103' | 'STM8S105';

const PORTS = 'ABCDEF';
const HSI = 16e6;

// IRQ vectors.
const IRQ = { EXTI0: 3, SPI: 10, TIM1_UPD: 11, TIM1_CC: 12, TIM2_UPD: 13, TIM2_CC: 14, TIM3_UPD: 15, TIM3_CC: 16, UART1_TX: 17, UART1_RX: 18, I2C: 19, UART2_TX: 20, UART2_RX: 21, ADC: 22, TIM4: 23 };

type Out = { port: number; bit: number };
type TimerSpec = {
  base: number;
  kind: 'adv' | 'gp' | 'basic';
  /** Register offsets from the base. */
  r: { CR1: number; IER: number; SR1: number; SR2?: number; EGR: number; CCMR: number[]; CCER1?: number; CCER2?: number; CNTRH?: number; CNTRL: number; PSCRH?: number; PSCR: number; ARRH?: number; ARRL: number; CCR: number[]; BKR?: number };
  irqUpd: number;
  irqCc?: number;
  outs: (Out | null)[];
  size: number;
};

const pinOf = (s: string): Out => ({ port: PORTS.indexOf(s[1]), bit: Number(s[2]) });

/** One of the STM8 timers: counts up through ARR with a prescaler, compare channels with output modes. */
class Timer {
  readonly reg = new Uint8Array(0x30);
  cnt = 0;
  arr = 0xffff;
  psc = 1;
  frac = 0;
  readonly ccr: number[];
  readonly level: boolean[];
  private hiBuf = 0;
  private latch = -1;
  constructor(
    readonly spec: TimerSpec,
    private readonly changed: () => void,
  ) {
    this.ccr = spec.r.CCR.map(() => 0);
    this.level = spec.r.CCR.map(() => false);
    if (spec.kind === 'basic') this.arr = 0xff;
  }
  owns(addr: number) {
    return addr >= this.spec.base && addr < this.spec.base + this.spec.size;
  }
  get running() {
    return (this.reg[this.spec.r.CR1] & 1) !== 0;
  }
  irq(): number {
    const r = this.spec.r;
    const pending = this.reg[r.SR1] & this.reg[r.IER];
    let bits = 0;
    if (pending & 1) bits |= 1 << this.spec.irqUpd;
    if (pending & 0x1e && this.spec.irqCc !== undefined) bits |= 1 << this.spec.irqCc;
    return bits;
  }
  read(addr: number) {
    const o = addr - this.spec.base;
    const r = this.spec.r;
    if (o === r.CNTRH) {
      this.latch = this.cnt & 0xff;
      return this.cnt >> 8;
    }
    if (o === r.CNTRL) {
      const v = this.latch >= 0 ? this.latch : this.cnt & 0xff;
      this.latch = -1;
      return v;
    }
    if (o === r.ARRH) return this.arr >> 8;
    if (o === r.ARRL) return this.arr & 0xff;
    const ch = r.CCR.indexOf(o);
    if (ch >= 0) return this.ccr[ch] >> 8;
    const chL = r.CCR.indexOf(o - 1);
    if (chL >= 0) return this.ccr[chL] & 0xff;
    return this.reg[o];
  }
  write(addr: number, v: number) {
    const o = addr - this.spec.base;
    const r = this.spec.r;
    const wide = this.spec.kind !== 'basic';
    if (o === r.SR1 || o === r.SR2) {
      this.reg[o] &= v; // write 0 to clear
      return;
    }
    if (o === r.EGR) {
      if (v & 1) {
        this.cnt = 0;
        this.frac = 0;
        this.reg[r.SR1] |= 1;
      }
      this.reg[r.SR1] |= v & 0x1e;
      this.outputs();
      return;
    }
    if (wide && (o === r.CNTRH || o === r.ARRH || o === r.PSCRH || r.CCR.includes(o))) {
      this.hiBuf = v;
      return;
    }
    if (o === r.CNTRL) this.cnt = wide ? (this.hiBuf << 8) | v : v;
    else if (o === r.ARRL) this.arr = wide ? (this.hiBuf << 8) | v : v;
    else if (o === r.PSCR) this.psc = this.spec.kind === 'adv' ? ((this.hiBuf << 8) | v) + 1 : 1 << (v & (this.spec.kind === 'basic' ? 7 : 15));
    else {
      const ch = r.CCR.indexOf(o - 1);
      if (ch >= 0) this.ccr[ch] = (this.hiBuf << 8) | v;
    }
    this.reg[o] = v;
    this.outputs();
  }
  private channelOn(ch: number) {
    const r = this.spec.r;
    if (this.spec.kind === 'adv' && !(this.reg[r.BKR!] & 0x80)) return false;
    const ccer = ch < 2 ? this.reg[r.CCER1!] : this.reg[r.CCER2!];
    return (ccer & (ch & 1 ? 0x10 : 0x01)) !== 0;
  }
  /** Output pin level for a channel (null when the channel doesn't drive its pin). */
  out(ch: number): boolean | null {
    if (!this.spec.r.CCER1 || !this.channelOn(ch)) return null;
    const r = this.spec.r;
    const ccer = ch < 2 ? this.reg[r.CCER1!] : this.reg[r.CCER2!];
    const inverted = (ccer & (ch & 1 ? 0x20 : 0x02)) !== 0;
    return this.level[ch] !== inverted;
  }
  /** Recomputes the PWM / forced levels; match-driven modes keep theirs. */
  private outputs(match = -1) {
    let changed = false;
    for (let ch = 0; ch < this.ccr.length; ch++) {
      const mode = (this.reg[this.spec.r.CCMR[ch]] >> 4) & 7;
      let lvl = this.level[ch];
      if (mode === 6) lvl = this.cnt < this.ccr[ch];
      else if (mode === 7) lvl = this.cnt >= this.ccr[ch];
      else if (mode === 4) lvl = false;
      else if (mode === 5) lvl = true;
      else if (match === ch) lvl = mode === 1 ? true : mode === 2 ? false : mode === 3 ? !lvl : lvl;
      if (lvl !== this.level[ch]) {
        this.level[ch] = lvl;
        if (this.channelOn(ch)) changed = true;
      }
    }
    if (changed) this.changed();
  }
  /** The next counter value at which something happens (a compare match or the wrap past ARR). */
  private nextEvent() {
    let next = this.arr + 1;
    for (const c of this.ccr) if (c > this.cnt && c < next) next = c;
    return next;
  }
  /** Master-clock ticks until the next event (for skipping idle time). */
  ticksToEvent() {
    if (!this.running) return Infinity;
    return (this.nextEvent() - this.cnt) * this.psc - this.frac;
  }
  advance(ticks: number) {
    this.frac += ticks;
    if (this.frac < this.psc) return;
    let inc = Math.floor(this.frac / this.psc);
    this.frac -= inc * this.psc;
    while (inc > 0) {
      const target = this.nextEvent();
      const need = target - this.cnt;
      if (inc < need) {
        this.cnt += inc;
        return;
      }
      inc -= need;
      this.cnt = target;
      if (this.cnt > this.arr) {
        this.cnt = 0;
        this.reg[this.spec.r.SR1] |= 1;
      }
      let match = -1;
      for (let ch = 0; ch < this.ccr.length; ch++) {
        if (this.ccr[ch] === this.cnt) {
          this.reg[this.spec.r.SR1] |= 2 << ch;
          match = ch;
        }
      }
      this.outputs(match);
    }
  }
}

type Uart = { base: number; tx: number; rx: number; sr: number; cr2: number; brr1: number; brr2: number; busy: boolean; pending: number; rxQueue: number[]; rxBusy: boolean; dr: number };

export class Stm8Mcu implements McuRunner {
  readonly cpu: Stm8;
  readonly serials: SerialPort[];
  readonly clockHz = HSI;
  pinsChanged = false;
  seconds = 0;
  private readonly listeners: (() => void)[] = [];
  private events: { at: number; fn: () => void }[] = [];
  private readonly io = new Uint8Array(0x800);
  private readonly odr = new Uint8Array(6);
  private readonly ddr = new Uint8Array(6);
  private readonly cr1 = new Uint8Array(6);
  private readonly cr2 = new Uint8Array(6);
  readonly pinsIn = new Uint8Array(6).fill(0xff);
  private readonly timers: Timer[];
  private readonly uart: Uart;
  private extiPending = 0;
  private readonly analog = new Float64Array(16);
  private i2c: I2CHandler | null = null;
  private spi: ((byte: number) => number) | null = null;
  private i2cState: 'idle' | 'addr' | 'tx' | 'rx' | 'nack' = 'idle';
  private i2cAddrSeen = false;
  private i2cStopPending = false;
  private eepromUnlock = 0;
  private flashUnlock = 0;
  private cpuDiv = 8;
  private masterDiv = 8;
  private readonly eeprom: [number, number];

  constructor(
    hex: string,
    readonly variant: Stm8Variant,
    readonly vdd: number,
  ) {
    const s105 = variant === 'STM8S105';
    this.cpu = new Stm8(s105 ? 0x07ff : 0x03ff);
    loadHex(this.cpu.mem, hex);
    // Unique ID (STM8S103) and empty option bytes.
    for (let i = 0; i < 12; i++) this.cpu.mem[0x4865 + i] = (0x31 + i * 7) & 0xff;
    this.cpu.reset();
    this.eeprom = s105 ? [0x4000, 0x43ff] : [0x4000, 0x427f];
    this.cpu.ioRead = (a) => this.read(a);
    this.cpu.ioWrite = (a, v) => this.write(a, v);
    this.cpu.romWrite = (a, v) => this.romWrite(a, v);
    this.cpu.onInterrupt = (n) => {
      this.extiPending &= ~(1 << n);
      this.refreshIrq();
    };
    const changed = () => this.portChanged();
    const tim1: TimerSpec = {
      base: 0x5250,
      kind: 'adv',
      r: { CR1: 0, IER: 4, SR1: 5, SR2: 6, EGR: 7, CCMR: [8, 9, 10, 11], CCER1: 12, CCER2: 13, CNTRH: 14, CNTRL: 15, PSCRH: 16, PSCR: 17, ARRH: 18, ARRL: 19, CCR: [21, 23, 25, 27], BKR: 29 },
      irqUpd: IRQ.TIM1_UPD,
      irqCc: IRQ.TIM1_CC,
      outs: s105 ? ['PC1', 'PC2', 'PC3', 'PC4'].map(pinOf) : ['PC6', 'PC7', 'PC3', 'PC4'].map(pinOf),
      size: 0x20,
    };
    // The STM8S103's TIM2 and TIM4 have two extra registers after CR1.
    const k = s105 ? 0 : 2;
    const tim2: TimerSpec = {
      base: 0x5300,
      kind: 'gp',
      r: { CR1: 0, IER: 1 + k, SR1: 2 + k, SR2: 3 + k, EGR: 4 + k, CCMR: [5 + k, 6 + k, 7 + k], CCER1: 8 + k, CCER2: 9 + k, CNTRH: 10 + k, CNTRL: 11 + k, PSCR: 12 + k, ARRH: 13 + k, ARRL: 14 + k, CCR: [15 + k, 17 + k, 19 + k] },
      irqUpd: IRQ.TIM2_UPD,
      irqCc: IRQ.TIM2_CC,
      outs: ['PD4', 'PD3', 'PA3'].map(pinOf),
      size: 0x20,
    };
    const tim4: TimerSpec = {
      base: 0x5340,
      kind: 'basic',
      r: { CR1: 0, IER: 1 + k, SR1: 2 + k, EGR: 3 + k, CCMR: [], CNTRL: 4 + k, PSCR: 5 + k, ARRL: 6 + k, CCR: [] },
      irqUpd: IRQ.TIM4,
      outs: [],
      size: 0x10,
    };
    this.timers = [new Timer(tim1, changed), new Timer(tim2, changed), new Timer(tim4, changed)];
    if (s105) {
      const tim3: TimerSpec = {
        base: 0x5320,
        kind: 'gp',
        r: { CR1: 0, IER: 1, SR1: 2, SR2: 3, EGR: 4, CCMR: [5, 6], CCER1: 7, CNTRH: 8, CNTRL: 9, PSCR: 10, ARRH: 11, ARRL: 12, CCR: [13, 15] },
        irqUpd: IRQ.TIM3_UPD,
        irqCc: IRQ.TIM3_CC,
        outs: ['PD2', 'PD0'].map(pinOf),
        size: 0x20,
      };
      this.timers.push(new Timer(tim3, changed));
    }
    this.uart = s105
      ? { base: 0x5240, tx: IRQ.UART2_TX, rx: IRQ.UART2_RX, sr: 0xc0, cr2: 0, brr1: 0, brr2: 0, busy: false, pending: -1, rxQueue: [], rxBusy: false, dr: 0 }
      : { base: 0x5230, tx: IRQ.UART1_TX, rx: IRQ.UART1_RX, sr: 0xc0, cr2: 0, brr1: 0, brr2: 0, busy: false, pending: -1, rxQueue: [], rxBusy: false, dr: 0 };
    this.io[0x50c6 - 0x5000] = 0x18; // CLK_CKDIVR: HSI / 8
    this.io[0x50c4 - 0x5000] = 0xe1;
    this.io[0x50c3 - 0x5000] = 0xe1;
    this.io[0x5203 - 0x5000] = 0x02; // SPI_SR: TXE
    const port: SerialPort = { onByte: null, send: (bytes) => this.uartReceive([...bytes]) };
    this.serials = [port];
  }

  // ── Clock and time ───────────────────────────────────────────────────────
  private get fMaster() {
    return HSI / this.masterDiv;
  }
  runUntil(seconds: number, stopOnPinChange = false) {
    this.pinsChanged = false;
    const cpu = this.cpu;
    while (this.seconds < seconds) {
      if (cpu.waiting && !cpu.irq) {
        // Asleep (WFI): jump to the next timer event or scheduled event.
        let ticks = Infinity;
        for (const t of this.timers) ticks = Math.min(ticks, t.ticksToEvent());
        let until = Math.min(seconds, this.events.length ? this.events[0].at : Infinity, this.seconds + ticks / this.fMaster);
        if (until <= this.seconds) until = this.seconds + this.cpuDiv / HSI * this.masterDiv;
        const masterTicks = Math.max(1, Math.round((until - this.seconds) * this.fMaster));
        for (const t of this.timers) if (t.running) t.advance(masterTicks);
        this.seconds += masterTicks / this.fMaster;
        cpu.cycles += Math.round(masterTicks / this.cpuDiv);
        this.refreshIrq();
      } else {
        const before = cpu.cycles;
        cpu.step();
        const dc = cpu.cycles - before;
        const ticks = dc * this.cpuDiv;
        this.seconds += ticks / this.fMaster;
        for (const t of this.timers) {
          if (t.running) {
            const was = t.irq();
            t.advance(ticks);
            if (t.irq() !== was) this.refreshIrq();
          }
        }
      }
      while (this.events.length && this.events[0].at <= this.seconds) this.events.shift()!.fn();
      if (stopOnPinChange && this.pinsChanged) break;
    }
  }
  schedule(delay: number, fn: () => void) {
    const at = this.seconds + Math.max(delay, 1e-9);
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].at > at) i--;
    this.events.splice(i, 0, { at, fn });
  }

  // ── Interrupt lines ──────────────────────────────────────────────────────
  private refreshIrq() {
    let bits = this.extiPending;
    for (const t of this.timers) bits |= t.irq();
    const u = this.uart;
    if ((u.cr2 & 0x80 && u.sr & 0x80) || (u.cr2 & 0x40 && u.sr & 0x40)) bits |= 1 << u.tx;
    if (u.cr2 & 0x20 && u.sr & 0x28) bits |= 1 << u.rx;
    const adcCsr = this.io[0x400];
    if (adcCsr & 0x80 && adcCsr & 0x20) bits |= 1 << IRQ.ADC;
    this.cpu.irq = bits;
  }

  // ── GPIO ─────────────────────────────────────────────────────────────────
  private portChanged() {
    this.pinsChanged = true;
    for (const l of this.listeners) l();
  }
  /** A pin the timers or the UART drive instead of the port: its level, or null. */
  private override(port: number, bit: number): boolean | null {
    for (const t of this.timers) {
      for (let ch = 0; ch < t.spec.outs.length; ch++) {
        const o = t.spec.outs[ch];
        if (o && o.port === port && o.bit === bit) {
          const lvl = t.out(ch);
          if (lvl !== null) return lvl;
        }
      }
    }
    // UART TX (PD5) idles high while the transmitter is enabled.
    if (port === 3 && bit === 5 && this.uart.cr2 & 0x08) return true;
    return null;
  }
  pinMode(pin: McuPin): PinMode {
    const p = PORTS.indexOf(pin.port ?? 'A');
    const m = 1 << pin.bit;
    const forced = this.override(p, pin.bit);
    if (forced !== null) return forced ? PinMode.High : PinMode.Low;
    if (this.ddr[p] & m) {
      const high = (this.odr[p] & m) !== 0;
      // True open-drain pins (I²C) and CR1 = 0 outputs only pull low.
      const openDrain = !(this.cr1[p] & m) || (p === 1 && (pin.bit === 4 || pin.bit === 5));
      if (!high) return PinMode.Low;
      return openDrain ? PinMode.Input : PinMode.High;
    }
    const pullUp = this.cr1[p] & m && !(p === 1 && (pin.bit === 4 || pin.bit === 5));
    return pullUp ? PinMode.PullUp : PinMode.Input;
  }
  setInput(pin: McuPin, high: boolean) {
    const p = PORTS.indexOf(pin.port ?? 'A');
    const m = 1 << pin.bit;
    const was = (this.pinsIn[p] & m) !== 0;
    if (was === high) return;
    this.pinsIn[p] = high ? this.pinsIn[p] | m : this.pinsIn[p] & ~m;
    // External interrupt: an input with CR2 set, edge per EXTI_CR1 / EXTI_CR2.
    if (p <= 4 && !(this.ddr[p] & m) && this.cr2[p] & m) {
      const cr = p < 4 ? (this.io[0xa0] >> (p * 2)) & 3 : this.io[0xa1] & 3;
      const fire = cr === 3 || (cr === 1 && high) || ((cr === 0 || cr === 2) && !high);
      if (fire) {
        this.extiPending |= 1 << (IRQ.EXTI0 + p);
        this.refreshIrq();
      }
    }
  }
  setAnalog(channel: number, volts: number) {
    this.analog[channel] = volts;
  }
  onPinChange(listener: () => void) {
    this.listeners.push(listener);
  }
  setI2C(handler: I2CHandler | null) {
    this.i2c = handler;
  }
  setSPI(handler: ((byte: number) => number) | null) {
    this.spi = handler;
  }

  // ── Registers ────────────────────────────────────────────────────────────
  private read(addr: number): number {
    if (addr < 0x501e) {
      const p = Math.floor((addr - 0x5000) / 5);
      switch ((addr - 0x5000) % 5) {
        case 0: return this.odr[p];
        case 1: {
          // Inputs and released open-drain outputs read the pin; driven outputs their latch.
          const pushPull = this.cr1[p] & ~(p === 1 ? 0x30 : 0);
          const driven = this.ddr[p] & (pushPull | ~this.odr[p]);
          return ((driven & this.odr[p]) | (~driven & this.pinsIn[p])) & 0xff;
        }
        case 2: return this.ddr[p];
        case 3: return this.cr1[p];
        default: return this.cr2[p];
      }
    }
    for (const t of this.timers) if (t.owns(addr)) return t.read(addr);
    const u = this.uart;
    if (addr >= u.base && addr < u.base + 10) return this.uartRead(addr - u.base);
    if (addr >= 0x5210 && addr < 0x5220) return this.i2cRead(addr);
    if (addr === 0x5204) {
      this.io[0x203] &= ~0x01;
      return this.io[0x204];
    }
    switch (addr) {
      case 0x505f: {
        // FLASH_IAPSR: reading clears EOP.
        const v = this.io[0x5f];
        this.io[0x5f] &= ~0x04;
        return v;
      }
      case 0x50c0:
        return this.io[0xc0] | 0x02; // HSIRDY
      case 0x50c1:
        return this.io[0xc1] & 1 ? this.io[0xc1] | 0x02 : this.io[0xc1]; // HSERDY once enabled
      case 0x50c5:
        return this.io[0xc5] & ~0x01; // never busy switching
      case 0x5404:
      case 0x5405:
      case 0x53e0:
        return this.io[addr - 0x5000];
    }
    return this.io[addr - 0x5000];
  }
  private write(addr: number, v: number) {
    if (addr < 0x501e) {
      const p = Math.floor((addr - 0x5000) / 5);
      switch ((addr - 0x5000) % 5) {
        case 0: this.odr[p] = v; break;
        case 1: return;
        case 2: this.ddr[p] = v; break;
        case 3: this.cr1[p] = v; break;
        default: this.cr2[p] = v;
      }
      this.portChanged();
      return;
    }
    for (const t of this.timers) {
      if (t.owns(addr)) {
        t.write(addr, v);
        this.refreshIrq();
        return;
      }
    }
    const u = this.uart;
    if (addr >= u.base && addr < u.base + 10) {
      this.uartWrite(addr - u.base, v);
      return;
    }
    if (addr >= 0x5210 && addr < 0x5220) {
      this.i2cWrite(addr, v);
      return;
    }
    const o = addr - 0x5000;
    switch (addr) {
      case 0x5204: {
        // SPI_DR: a full-duplex byte with the selected device.
        if (this.io[0x200] & 0x40) {
          this.io[0x204] = this.spi ? this.spi(v) & 0xff : 0xff;
          this.io[0x203] |= 0x03;
        }
        return;
      }
      case 0x5062: // FLASH_PUKR
        this.flashUnlock = this.flashUnlock === 0 && v === 0x56 ? 1 : this.flashUnlock === 1 && v === 0xae ? 2 : 0;
        if (this.flashUnlock === 2) this.io[0x5f] |= 0x02;
        return;
      case 0x5064: // FLASH_DUKR
        this.eepromUnlock = this.eepromUnlock === 0 && v === 0xae ? 1 : this.eepromUnlock === 1 && v === 0x56 ? 2 : 0;
        if (this.eepromUnlock === 2) this.io[0x5f] |= 0x08;
        return;
      case 0x505f:
        // Clearing DUL / PUL locks again.
        this.io[0x5f] &= v | ~0x0a;
        return;
      case 0x50c6: {
        this.io[o] = v & 0x1f;
        this.masterDiv = 1 << ((v >> 3) & 3);
        this.cpuDiv = 1 << (v & 7);
        return;
      }
      case 0x50c5:
        // Clock switch: done at once.
        this.io[o] = v;
        if (v & 0x02) {
          this.io[0xc3] = this.io[0xc4];
          this.io[o] = (v & ~0x01) | 0x08;
        }
        return;
      case 0x5400:
        this.io[o] = (this.io[o] & 0x80 & v) | (v & 0x7f);
        this.refreshIrq();
        return;
      case 0x5401: {
        const wasOn = this.io[o] & 1;
        this.io[o] = v;
        if (wasOn && v & 1) this.adcStart();
        return;
      }
    }
    this.io[o] = v;
  }
  private romWrite(addr: number, v: number) {
    const mem = this.cpu.mem;
    const eeprom = addr >= this.eeprom[0] && addr <= this.eeprom[1];
    if (eeprom ? this.io[0x5f] & 0x08 : addr >= 0x8000 && this.io[0x5f] & 0x02) {
      mem[addr] = v;
      this.io[0x5f] |= 0x04; // EOP
    }
  }

  // ── ADC ──────────────────────────────────────────────────────────────────
  private adcStart() {
    const div = [2, 3, 4, 6, 8, 10, 12, 18][(this.io[0x401] >> 4) & 7];
    this.schedule((14 * div) / this.fMaster, () => {
      const ch = this.io[0x400] & 0x0f;
      const d = Math.max(0, Math.min(1023, Math.round((this.analog[ch] / this.vdd) * 1023)));
      if (this.io[0x402] & 0x08) {
        this.io[0x404] = d >> 8;
        this.io[0x405] = d & 0xff;
      } else {
        this.io[0x404] = d >> 2;
        this.io[0x405] = d & 3;
      }
      this.io[0x400] |= 0x80;
      this.refreshIrq();
      if (this.io[0x401] & 0x02 && this.io[0x401] & 1) this.adcStart();
    });
  }

  // ── UART ─────────────────────────────────────────────────────────────────
  private frameTime() {
    const u = this.uart;
    const div = ((u.brr2 & 0xf0) << 8) | (u.brr1 << 4) | (u.brr2 & 0x0f);
    return (10 * Math.max(16, div)) / this.fMaster;
  }
  private uartRead(o: number) {
    const u = this.uart;
    switch (o) {
      case 0:
        return u.sr;
      case 1: {
        u.sr &= ~0x28;
        this.refreshIrq();
        this.uartPump();
        return u.dr;
      }
      case 2: return u.brr1;
      case 3: return u.brr2;
      case 5: return u.cr2;
      default: return this.io[u.base - 0x5000 + o];
    }
  }
  private uartWrite(o: number, v: number) {
    const u = this.uart;
    switch (o) {
      case 0:
        u.sr &= v | ~0x60; // TC and RXNE clear by writing 0
        break;
      case 1:
        if (!(u.cr2 & 0x08)) return;
        u.sr &= ~0x40;
        if (!u.busy) this.uartShift(v);
        else {
          u.pending = v;
          u.sr &= ~0x80;
        }
        break;
      case 2: u.brr1 = v; break;
      case 3: u.brr2 = v; break;
      case 5:
        u.cr2 = v;
        this.uartPump();
        break;
      default:
        this.io[u.base - 0x5000 + o] = v;
    }
    this.refreshIrq();
  }
  private uartShift(byte: number) {
    const u = this.uart;
    u.busy = true;
    this.schedule(this.frameTime(), () => {
      this.serials[0].onByte?.(byte);
      if (u.pending >= 0) {
        const next = u.pending;
        u.pending = -1;
        u.sr |= 0x80;
        this.uartShift(next);
      } else {
        u.busy = false;
        u.sr |= 0xc0;
      }
      this.refreshIrq();
    });
  }
  private uartReceive(bytes: number[]) {
    this.uart.rxQueue.push(...bytes);
    this.uartPump();
  }
  private uartPump() {
    const u = this.uart;
    if (u.rxBusy || !u.rxQueue.length || !(u.cr2 & 0x04) || u.sr & 0x20) return;
    u.rxBusy = true;
    this.schedule(this.frameTime(), () => {
      u.rxBusy = false;
      u.dr = u.rxQueue.shift() ?? 0;
      u.sr |= 0x20;
      this.refreshIrq();
    });
  }

  // ── I²C master ───────────────────────────────────────────────────────────
  private i2cRead(addr: number) {
    const o = addr - 0x5000;
    switch (addr) {
      case 0x5217: {
        // SR1: a received byte arrives once the program looks for it (with the ACK bit as set then).
        if (this.i2cState === 'rx' && !(this.io[o] & 0x02) && !(this.io[o] & 0x40)) {
          const ack = (this.io[0x211] & 0x04) !== 0 && !this.i2cStopPending;
          this.io[0x216] = this.i2c ? this.i2c.read(ack) & 0xff : 0xff;
          this.io[o] |= 0x44;
          if (this.i2cStopPending) this.i2cStop();
        }
        if (this.io[o] & 0x02) this.i2cAddrSeen = true;
        return this.io[o];
      }
      case 0x5219: {
        // SR3 after SR1 clears ADDR.
        if (this.i2cAddrSeen && this.io[0x217] & 0x02) {
          this.io[0x217] &= ~0x02;
          if (this.i2cState === 'tx') this.io[0x217] |= 0x80;
        }
        this.i2cAddrSeen = false;
        return this.io[o];
      }
      case 0x5216:
        this.io[0x217] &= ~0x44;
        return this.io[o];
    }
    return this.io[o];
  }
  private i2cWrite(addr: number, v: number) {
    const o = addr - 0x5000;
    switch (addr) {
      case 0x5211: {
        this.io[o] = v;
        if (v & 0x80) {
          // SWRST
          this.i2cState = 'idle';
          this.io[0x217] = this.io[0x218] = this.io[0x219] = 0;
          return;
        }
        if (v & 0x01 && this.io[0x210] & 1) {
          this.i2c?.start();
          this.io[0x217] = 0x01; // SB
          this.io[0x219] |= 0x03; // MSL, BUSY
          this.i2cState = 'addr';
          this.io[o] &= ~0x01;
        }
        if (v & 0x02) {
          if (this.i2cState === 'rx' && !(this.io[0x217] & 0x02)) this.i2cStopPending = true;
          else this.i2cStop();
        }
        return;
      }
      case 0x5216: {
        if (this.i2cState === 'addr') {
          const write = !(v & 1);
          const ok = this.i2c ? this.i2c.connect(v >> 1, write) : false;
          this.io[0x217] &= ~0x01;
          if (ok) {
            this.io[0x217] |= 0x02;
            this.io[0x219] = (this.io[0x219] & ~0x04) | (write ? 0x04 : 0);
            this.i2cState = write ? 'tx' : 'rx';
          } else {
            this.io[0x218] |= 0x04; // AF
            this.i2cState = 'nack';
          }
        } else if (this.i2cState === 'tx') {
          const ack = this.i2c ? this.i2c.write(v) : false;
          this.io[0x217] |= 0x84; // TXE, BTF
          if (!ack) this.io[0x218] |= 0x04;
        }
        this.io[o] = v;
        return;
      }
      case 0x5218:
        this.io[o] &= v;
        return;
    }
    this.io[o] = v;
  }
  private i2cStop() {
    this.i2c?.stop();
    this.i2cStopPending = false;
    this.i2cState = 'idle';
    this.io[0x211] &= ~0x02;
    this.io[0x217] &= 0x40; // keep a last received byte
    this.io[0x219] &= ~0x07;
  }
}
