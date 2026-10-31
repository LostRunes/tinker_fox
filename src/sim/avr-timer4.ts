// ATmega32U4 Timer/Counter4 (10-bit high-speed timer), which avr8js doesn't model. Arduino uses it
// for analogWrite on Leonardo pins 13 (OC4A) and 6 (OC4D), in phase-and-frequency-correct mode.
//
// Modelled: fast PWM and dual-slope PWM (WGM4 = 00 / 01) up to TOP = OCR4C, channels A, B and D,
// COM4x output modes, the TC4H high-byte latch, the prescaler (CK / 2^(CS−1)) and the
// overflow/compare interrupts. Not modelled: PWM6 modes, dead time, fault protection, PLL clocking.
// Like the ATtiny Timer1 model, the counter advances lazily from event to event.
import type { CPU } from 'avr8js';
import { PinOverrideMode } from 'avr8js/dist/esm/peripherals/gpio';

const R = { TCNT4: 0xbe, TC4H: 0xbf, TCCR4A: 0xc0, TCCR4B: 0xc1, TCCR4C: 0xc2, TCCR4D: 0xc3, TCCR4E: 0xc4, OCR4A: 0xcf, OCR4B: 0xd0, OCR4C: 0xd1, OCR4D: 0xd2, TIFR4: 0x39, TIMSK4: 0x72 };
const PORTB = 0x25;
const PORTC = 0x28;
const PORTD = 0x2b;

type Channel = 'A' | 'B' | 'D';
const CHANNELS: Channel[] = ['A', 'B', 'D'];
/** Output pin, compare flag/enable bit and vector word address per channel. */
const CH: Record<Channel, { port: number; pin: number; flag: number; vector: number }> = {
  A: { port: PORTC, pin: 7, flag: 1 << 6, vector: 76 },
  B: { port: PORTB, pin: 6, flag: 1 << 5, vector: 78 },
  D: { port: PORTD, pin: 7, flag: 1 << 7, vector: 80 },
};
const TOV4 = 1 << 2;

export class AVRTimer4 {
  private tcnt = 0;
  private up = true;
  private readonly ocr: Record<Channel | 'C', number> = { A: 0, B: 0, C: 0x3ff, D: 0 };
  private tickCycles = 0;
  private lastCycle = 0;
  private readonly ovf = { address: 82, flagRegister: R.TIFR4, flagMask: TOV4, enableRegister: R.TIMSK4, enableMask: TOV4 };
  private readonly cmp: Record<Channel, { address: number; flagRegister: number; flagMask: number; enableRegister: number; enableMask: number }>;

  constructor(private readonly cpu: CPU) {
    const { data, readHooks, writeHooks } = cpu;
    this.ocr.C = 0xff; // OCR4C resets to 0xFF
    this.cmp = Object.fromEntries(
      CHANNELS.map((c) => [c, { address: CH[c].vector, flagRegister: R.TIFR4, flagMask: CH[c].flag, enableRegister: R.TIMSK4, enableMask: CH[c].flag }]),
    ) as AVRTimer4['cmp'];

    const tenBit = (v: number) => ((data[R.TC4H] & 3) << 8) | v;
    readHooks[R.TCNT4] = () => {
      this.sync();
      data[R.TC4H] = this.tcnt >> 8;
      return this.tcnt & 0xff;
    };
    writeHooks[R.TCNT4] = (v) => {
      this.sync();
      this.tcnt = tenBit(v);
      this.reschedule();
      return true;
    };
    for (const c of ['A', 'B', 'C', 'D'] as const)
      writeHooks[R[`OCR4${c}`]] = (v) => {
        this.sync();
        this.ocr[c] = tenBit(v);
        data[R[`OCR4${c}`]] = v;
        this.reschedule();
        return true;
      };
    const control = (addr: number) => (v: number) => {
      this.sync();
      data[addr] = v;
      if (addr === R.TCCR4B) this.updateClock();
      this.updateOutputs();
      this.reschedule();
      return true;
    };
    for (const addr of [R.TCCR4A, R.TCCR4B, R.TCCR4C, R.TCCR4D]) writeHooks[addr] = control(addr);
    writeHooks[R.TIFR4] = (v) => {
      // Flags clear by writing 1.
      for (const irq of [this.ovf, ...Object.values(this.cmp)]) cpu.clearInterruptByFlag(irq, v);
      return true;
    };
    writeHooks[R.TIMSK4] = (v) => {
      data[R.TIMSK4] = v;
      for (const irq of [this.ovf, ...Object.values(this.cmp)]) cpu.updateInterruptEnable(irq, v);
      return true;
    };
  }

  private get dualSlope() {
    return (this.cpu.data[R.TCCR4D] & 3) === 1;
  }
  private pwm(c: Channel) {
    const { data } = this.cpu;
    return c === 'A' ? !!(data[R.TCCR4A] & 2) : c === 'B' ? !!(data[R.TCCR4A] & 1) : !!(data[R.TCCR4C] & 1);
  }
  private com(c: Channel) {
    const { data } = this.cpu;
    return c === 'A' ? data[R.TCCR4A] >> 6 : c === 'B' ? (data[R.TCCR4A] >> 4) & 3 : (data[R.TCCR4C] >> 2) & 3;
  }
  private get top() {
    return this.ocr.C;
  }

  private updateClock() {
    const cs = this.cpu.data[R.TCCR4B] & 0x0f;
    const next = cs ? 2 ** (cs - 1) : 0;
    if (next && !this.tickCycles) this.lastCycle = this.cpu.cycles;
    this.tickCycles = next;
  }

  /** Ticks to the next compare match, TOP or BOTTOM in the current direction. */
  private ticksToEvent() {
    const t = this.tcnt;
    const top = this.top;
    if (t > top) return 0x3ff - t + 1; // TOP was lowered below the counter: run to 0x3FF and wrap
    let step = this.up ? (this.dualSlope ? top - t : top - t + 1) : t;
    for (const c of CHANNELS) {
      const o = this.ocr[c];
      const d = this.up ? o - t : t - o;
      if (d > 0 && d < step) step = d;
    }
    return Math.max(step, 1);
  }

  private sync() {
    if (!this.tickCycles) return;
    let ticks = Math.floor((this.cpu.cycles - this.lastCycle) / this.tickCycles);
    this.lastCycle += ticks * this.tickCycles;
    while (ticks > 0) {
      const step = this.ticksToEvent();
      if (step > ticks) {
        this.tcnt += this.up ? ticks : -ticks;
        return;
      }
      ticks -= step;
      this.tcnt += this.up ? step : -step;
      if (this.tcnt > 0x3ff || (!this.dualSlope && this.tcnt === this.top + 1)) {
        // Fast PWM / normal: wrap to BOTTOM.
        this.tcnt = 0;
        this.bottom();
      } else if (this.dualSlope && this.up && this.tcnt >= this.top) {
        this.up = false;
      } else if (this.dualSlope && !this.up && this.tcnt <= 0) {
        this.tcnt = 0;
        this.up = true;
        this.bottom();
      }
      for (const c of CHANNELS) if (this.tcnt === this.ocr[c]) this.match(c);
    }
  }

  private bottom() {
    this.cpu.setInterruptFlag(this.ovf);
    if (this.dualSlope) return;
    for (const c of CHANNELS) {
      const com = this.com(c);
      if (com && this.pwm(c)) this.pin(c, com === 3 ? PinOverrideMode.Clear : PinOverrideMode.Set);
    }
  }

  private match(c: Channel) {
    this.cpu.setInterruptFlag(this.cmp[c]);
    const com = this.com(c);
    if (!com) return;
    if (!this.pwm(c)) {
      this.pin(c, com === 1 ? PinOverrideMode.Toggle : com === 2 ? PinOverrideMode.Clear : PinOverrideMode.Set);
      return;
    }
    // PWM: clear on an up-counting match (set on a down-counting one); COM = 3 inverts.
    const clear = this.dualSlope ? this.up : true;
    this.pin(c, clear !== (com === 3) ? PinOverrideMode.Clear : PinOverrideMode.Set);
  }

  private reschedule(fromEvent = false) {
    if (!fromEvent) this.cpu.clearClockEvent(this.onEvent);
    if (!this.tickCycles) return;
    const due = this.lastCycle + this.ticksToEvent() * this.tickCycles - this.cpu.cycles;
    this.cpu.addClockEvent(this.onEvent, Math.max(1, Math.ceil(due)));
  }

  /** avr8js runs an event while it still heads the queue, so it re-adds itself without clearing. */
  private readonly onEvent = () => {
    this.sync();
    this.reschedule(true);
  };

  private pin(c: Channel, mode: PinOverrideMode) {
    this.cpu.gpioByPort[CH[c].port]?.timerOverridePin(CH[c].pin, mode);
  }

  private readonly lastCom: Record<Channel, number> = { A: 0, B: 0, D: 0 };

  /** Connects or releases a channel's pin, only when its COM bits change: OC4B shares PB6 with OC1B. */
  private updateOutputs() {
    for (const c of CHANNELS) {
      const com = this.com(c);
      if (!com === !this.lastCom[c]) continue;
      this.lastCom[c] = com;
      this.pin(c, com ? PinOverrideMode.Enable : PinOverrideMode.None);
    }
  }
}
