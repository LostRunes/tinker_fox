// ATtiny25/45/85 Timer/Counter1, replacing avr8js's model, which treats PWM as phase-correct and
// never drives the pins when CTC1 is set (as ATTinyCore's analogWrite does).
//
// Datasheet behaviour: the counter runs 0…TOP (OCR1C in CTC/PWM modes, else 0xFF) then wraps to 0.
// In PWM mode, COM1x = 1 or 2 clears OC1x on compare match and sets it at 0; COM1x = 3 does the
// opposite. Outside PWM mode a match toggles, clears or sets OC1x. With PLLCSR.PCKE the timer
// is clocked from the 64 MHz PLL instead of the CPU clock. The counter advances lazily, from one
// event (compare match or wrap) to the next, so it stays cheap even at a prescaler of 1.
import type { CPU } from 'avr8js';
import type { ATtinyTimer1Config } from 'avr8js';
import { PinOverrideMode } from 'avr8js/dist/esm/peripherals/gpio';

const CTC1 = 1 << 7;
const PWM1A = 1 << 6;
const PWM1B = 1 << 6;
const FOC1B = 1 << 3;
const FOC1A = 1 << 2;
const PSR1 = 1 << 1;
const PLLCSR = 0x47;
const PCKE = 1 << 2;
const PLL_HZ = 64e6;

type Channel = 'A' | 'B';

export class ATtinyTimer1 {
  private tcnt = 0;
  private ocrA = 0;
  private ocrB = 0;
  private ocrC = 0;
  /** CPU cycles per timer tick (fractional with the PLL clock); 0 when stopped. */
  private tickCycles = 0;
  private lastCycle = 0;
  private readonly OVF;
  private readonly OCFA;
  private readonly OCFB;

  constructor(
    private readonly cpu: CPU,
    private readonly config: ATtinyTimer1Config,
    private readonly clockHz: number,
  ) {
    const flag = (address: number, flagMask: number, enableMask: number) => ({
      address,
      flagRegister: config.TIFR,
      flagMask,
      enableRegister: config.TIMSK,
      enableMask,
    });
    this.OVF = flag(config.ovfInterrupt, config.TOV1, config.TOIE1);
    this.OCFA = flag(config.compAInterrupt, config.OCF1A, config.OCIE1A);
    this.OCFB = flag(config.compBInterrupt, config.OCF1B, config.OCIE1B);

    const { TCCR1, GTCCR, TCNT1, OCR1A, OCR1B, OCR1C, TIFR, TIMSK } = config;
    cpu.readHooks[TCNT1] = () => {
      this.sync();
      return (cpu.data[TCNT1] = this.tcnt);
    };
    cpu.writeHooks[TCNT1] = (value) => {
      this.sync();
      this.tcnt = value;
      this.reschedule();
    };
    const ocr = (set: (v: number) => void) => (value: number) => {
      this.sync();
      set(value);
      this.reschedule();
    };
    cpu.writeHooks[OCR1A] = ocr((v) => (this.ocrA = v));
    cpu.writeHooks[OCR1B] = ocr((v) => (this.ocrB = v));
    cpu.writeHooks[OCR1C] = ocr((v) => (this.ocrC = v));
    cpu.writeHooks[TCCR1] = (value) => {
      this.sync();
      cpu.data[TCCR1] = value;
      this.updateClock();
      this.updateOutputs();
      this.reschedule();
      return true;
    };
    // GTCCR is shared with Timer0 (PSR0): chain with its hook.
    const prevGtccr = cpu.writeHooks[GTCCR];
    cpu.writeHooks[GTCCR] = (value, oldValue, addr, mask) => {
      this.sync();
      if (value & PSR1) this.lastCycle = cpu.cycles;
      const force = value;
      value &= ~(FOC1A | FOC1B | PSR1);
      if (prevGtccr) prevGtccr(value, oldValue, addr, mask);
      else cpu.data[GTCCR] = value;
      if (force & FOC1A && !this.pwm('A')) this.compareOutput('A');
      if (force & FOC1B && !this.pwm('B')) this.compareOutput('B');
      this.updateOutputs();
      this.reschedule();
      return true;
    };
    const prevPll = cpu.writeHooks[PLLCSR];
    cpu.writeHooks[PLLCSR] = (value, oldValue, addr, mask) => {
      this.sync();
      if (prevPll) prevPll(value, oldValue, addr, mask);
      else cpu.data[PLLCSR] = value | 1; // PLOCK: the PLL locks at once
      this.updateClock();
      this.reschedule();
      return true;
    };
    // TIFR/TIMSK are shared with Timer0: chain with its hooks.
    const prevTifr = cpu.writeHooks[TIFR];
    cpu.writeHooks[TIFR] = (value, oldValue, addr, mask) => {
      if (prevTifr) prevTifr(value, oldValue, addr, mask);
      else cpu.data[TIFR] = value;
      cpu.clearInterruptByFlag(this.OVF, value);
      cpu.clearInterruptByFlag(this.OCFA, value);
      cpu.clearInterruptByFlag(this.OCFB, value);
      return true;
    };
    const prevTimsk = cpu.writeHooks[TIMSK];
    cpu.writeHooks[TIMSK] = (value, oldValue, addr, mask) => {
      if (prevTimsk) prevTimsk(value, oldValue, addr, mask);
      cpu.updateInterruptEnable(this.OVF, value);
      cpu.updateInterruptEnable(this.OCFA, value);
      cpu.updateInterruptEnable(this.OCFB, value);
    };
  }

  private get tccr1() {
    return this.cpu.data[this.config.TCCR1];
  }
  private get gtccr() {
    return this.cpu.data[this.config.GTCCR];
  }
  private pwm(ch: Channel) {
    return ch === 'A' ? !!(this.tccr1 & PWM1A) : !!(this.gtccr & PWM1B);
  }
  private com(ch: Channel) {
    return ((ch === 'A' ? this.tccr1 : this.gtccr) >> 4) & 3;
  }
  private get top() {
    return this.tccr1 & CTC1 || this.pwm('A') || this.pwm('B') ? this.ocrC : 0xff;
  }

  private updateClock() {
    const divider = this.config.dividers[this.tccr1 & 0x0f] ?? 0;
    const pll = this.cpu.data[PLLCSR] & PCKE;
    const next = divider * (pll ? this.clockHz / PLL_HZ : 1);
    if (next && !this.tickCycles) this.lastCycle = this.cpu.cycles;
    this.tickCycles = next;
  }

  /** Brings the counter up to the current cycle, handling every match and wrap on the way. */
  private sync() {
    const { tickCycles } = this;
    if (!tickCycles) return;
    let ticks = Math.floor((this.cpu.cycles - this.lastCycle) / tickCycles);
    this.lastCycle += ticks * tickCycles;
    while (ticks > 0) {
      const step = this.ticksToEvent();
      if (step > ticks) {
        this.tcnt += ticks;
        return;
      }
      ticks -= step;
      this.tcnt += step;
      if (this.tcnt > (this.tcnt - step <= this.top ? this.top : 0xff)) {
        this.tcnt = 0;
        this.cpu.setInterruptFlag(this.OVF);
        this.wrapOutput('A');
        this.wrapOutput('B');
      }
      this.checkMatch();
    }
  }

  /** Ticks until the counter next reaches a compare value or wraps. */
  private ticksToEvent() {
    const t = this.tcnt;
    let step = (t <= this.top ? this.top : 0xff) - t + 1;
    for (const ocr of [this.ocrA, this.ocrB]) if (ocr > t && ocr - t < step) step = ocr - t;
    return step;
  }

  private checkMatch() {
    if (this.tcnt === this.ocrA) {
      this.cpu.setInterruptFlag(this.OCFA);
      this.compareOutput('A');
    }
    if (this.tcnt === this.ocrB) {
      this.cpu.setInterruptFlag(this.OCFB);
      this.compareOutput('B');
    }
  }

  /** `fromEvent`: avr8js runs an event while it still heads the queue, so it mustn't be cleared then. */
  private reschedule(fromEvent = false) {
    if (!fromEvent) this.cpu.clearClockEvent(this.onEvent);
    if (!this.tickCycles) return;
    const due = this.lastCycle + this.ticksToEvent() * this.tickCycles - this.cpu.cycles;
    this.cpu.addClockEvent(this.onEvent, Math.max(1, Math.ceil(due)));
  }

  private readonly onEvent = () => {
    this.sync();
    this.reschedule(true);
  };

  private pin(ch: Channel, mode: PinOverrideMode) {
    const port = this.cpu.gpioByPort[this.config.compPortB];
    port?.timerOverridePin(ch === 'A' ? this.config.compPinA : this.config.compPinB, mode);
  }

  private compareOutput(ch: Channel) {
    const com = this.com(ch);
    if (!com) return;
    if (this.pwm(ch)) this.pin(ch, com === 3 ? PinOverrideMode.Set : PinOverrideMode.Clear);
    else this.pin(ch, com === 1 ? PinOverrideMode.Toggle : com === 2 ? PinOverrideMode.Clear : PinOverrideMode.Set);
  }

  private wrapOutput(ch: Channel) {
    const com = this.com(ch);
    if (com && this.pwm(ch)) this.pin(ch, com === 3 ? PinOverrideMode.Clear : PinOverrideMode.Set);
  }

  private updateOutputs() {
    this.pin('A', this.com('A') ? PinOverrideMode.Enable : PinOverrideMode.None);
    this.pin('B', this.com('B') ? PinOverrideMode.Enable : PinOverrideMode.None);
  }
}
