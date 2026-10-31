import { AVRADC, AVRIOPort, AVRSPI, AVRTWI, AVRTimer, AVRUSART, CPU, type CPUMemoryHook, PinState, avrInstruction } from 'avr8js';
import { ATtinyTimer1 } from './attiny-timer1';
import { AVRUSB } from './avr-usb';
import { AVRTimer4 } from './avr-timer4';
import { ATMEGA328P, type AvrChip, type PortLetter } from './avr-chips';
import { loadHex } from './hex';

/** An AVR microcontroller (ATmega328P, ATmega2560, …) running compiled firmware. */
export class AVRRunner {
  readonly cpu: CPU;
  readonly ports: Partial<Record<PortLetter, AVRIOPort>>;
  readonly usarts: AVRUSART[];
  readonly adc: AVRADC;
  readonly twi?: AVRTWI;
  readonly spi?: AVRSPI;
  readonly usb?: AVRUSB;
  /** Bytes waiting to be received by each USART. */
  private readonly rxQueues: number[][];

  constructor(hex: string, readonly clockHz = 16e6, readonly chip: AvrChip = ATMEGA328P) {
    const program = new Uint16Array(chip.flashBytes / 2);
    loadHex(hex, new Uint8Array(program.buffer));
    this.cpu = new CPU(program, chip.sramBytes);
    // Timers sharing TIMSK/TIFR (classic AVRs) each install their own hook: run them all. TIFR bits clear when written with 1.
    const shared = new Map<number, CPUMemoryHook[]>();
    for (const cfg of chip.timers) {
      new AVRTimer(this.cpu, cfg);
      for (const addr of [cfg.TIFR, cfg.TIMSK]) shared.set(addr, [...(shared.get(addr) ?? []), this.cpu.writeHooks[addr]]);
    }
    for (const [addr, hooks] of shared) {
      if (hooks.length < 2) continue;
      const isFlags = chip.timers.some((t) => t.TIFR === addr);
      this.cpu.writeHooks[addr] = (value, old, a, mask) => {
        for (const hook of hooks) hook(value, old, a, mask);
        if (!isFlags) return false;
        this.cpu.data[addr] = old & ~value;
        return true;
      };
    }
    if (chip.attinyTimer1) new ATtinyTimer1(this.cpu, chip.attinyTimer1, clockHz);
    if (chip.timer4) new AVRTimer4(this.cpu);
    this.ports = {};
    for (const [letter, cfg] of Object.entries(chip.ports)) this.ports[letter as PortLetter] = new AVRIOPort(this.cpu, cfg!);
    this.usarts = chip.usarts.map((cfg) => new AVRUSART(this.cpu, cfg, clockHz));
    // avr8js rewrites UCSRA with only MPCM/U2X, wiping the read-only RXC and UDRE flags: a second
    // Serial.begin() (which writes UCSRA) then never transmits again. Keep those flags across writes.
    for (const cfg of chip.usarts) {
      const hook = this.cpu.writeHooks[cfg.UCSRA];
      this.cpu.writeHooks[cfg.UCSRA] = (value, old, addr, mask) => {
        const handled = hook(value, old, addr, mask);
        this.cpu.data[cfg.UCSRA] |= old & 0xa0;
        return handled;
      };
    }
    this.rxQueues = this.usarts.map(() => []);
    this.adc = new AVRADC(this.cpu, chip.adc);
    const mux5 = chip.adcMux5Bit;
    if (mux5 !== undefined) {
      // Show avr8js MUX5 at bit 3 only while it starts a conversion, then restore ADCSRB.
      const { ADCSRA, ADCSRB } = chip.adc;
      const startConversion = this.cpu.writeHooks[ADCSRA];
      this.cpu.writeHooks[ADCSRA] = (value, old, addr, mask) => {
        const saved = this.cpu.data[ADCSRB];
        this.cpu.data[ADCSRB] = (saved & ~0x08) | (saved & (1 << mux5) ? 0x08 : 0);
        const handled = startConversion(value, old, addr, mask);
        this.cpu.data[ADCSRB] = saved;
        return handled;
      };
    }
    if (chip.twi) this.twi = new AVRTWI(this.cpu, chip.twi, clockHz);
    if (chip.spi) this.spi = new AVRSPI(this.cpu, chip.spi, clockHz);
    if (chip.usb) this.usb = new AVRUSB(this.cpu, clockHz);
    chip.install?.(this.cpu);
  }

  get seconds() {
    return this.cpu.cycles / this.clockHz;
  }

  pinState(port: PortLetter, bit: number): PinState {
    return this.ports[port]!.pinState(bit);
  }

  /** Queues bytes for a USART's receiver (default USART0). */
  sendSerial(bytes: Iterable<number>, usart = 0) {
    const q = this.rxQueues[usart];
    if (q) for (const b of bytes) q.push(b);
  }

  /** Set by GPIO listeners when a pin changes; lets time-stepped circuits react at the exact instruction. */
  pinsChanged = false;

  /** Executes until the CPU cycle counter reaches `cycles` (or a pin changes, if `stopOnPinChange`). */
  runUntil(cycles: number, stopOnPinChange = false) {
    const { cpu } = this;
    this.pinsChanged = false;
    while (cpu.cycles < cycles) {
      avrInstruction(cpu);
      cpu.tick();
      if (stopOnPinChange && this.pinsChanged) break;
    }
    for (let i = 0; i < this.rxQueues.length; i++) {
      const q = this.rxQueues[i];
      if (q.length && this.usarts[i].writeByte(q[0])) q.shift();
    }
  }
}

export { PinState };
