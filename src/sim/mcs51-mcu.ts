// The 8051 emulator as a board MCU: pins are numbered port × 8 + bit (P1.0 = 8). Port latches set to 1 are
// weak pull-ups (quasi-bidirectional; P0 floats, being open-drain), 0 drives low; the UART is serial port 0.
import { Mcs51 } from './mcs51';
import { type I2CHandler, type McuRunner, PinMode, type SerialPort } from './mcu-api';
import type { McuPin } from '../parts/types';

export class Mcs51Mcu implements McuRunner {
  readonly cpu: Mcs51;
  readonly serials: SerialPort[];
  pinsChanged = false;
  private readonly listeners: (() => void)[] = [];
  private events: { at: number; fn: () => void }[] = [];
  constructor(hex: string, readonly clockHz: number, codeSize: number, is8052: boolean) {
    this.cpu = new Mcs51(clockHz, codeSize, is8052);
    this.cpu.loadHex(hex);
    const port: SerialPort = {
      onByte: null,
      send: (bytes) => {
        for (const b of bytes) this.cpu.receive(b);
      },
    };
    this.cpu.onSerial = (b) => port.onByte?.(b);
    this.serials = [port];
    this.cpu.onPort = () => {
      this.pinsChanged = true;
      for (const l of this.listeners) l();
    };
  }
  get seconds() {
    return (this.cpu.cycles * 12) / this.clockHz;
  }
  runUntil(seconds: number, stopOnPinChange = false) {
    const target = (seconds * this.clockHz) / 12;
    this.pinsChanged = false;
    while (this.cpu.cycles < target) {
      this.cpu.step();
      while (this.events.length && this.events[0].at <= this.cpu.cycles) this.events.shift()!.fn();
      if (stopOnPinChange && this.pinsChanged) break;
    }
  }
  pinMode(pin: McuPin): PinMode {
    const port = pin.bit >> 3;
    const high = (this.cpu.latch(port) >> (pin.bit & 7)) & 1;
    if (!high) return PinMode.Low;
    return port === 0 ? PinMode.Input : PinMode.PullUp;
  }
  setInput(pin: McuPin, high: boolean) {
    const port = pin.bit >> 3;
    const mask = 1 << (pin.bit & 7);
    this.cpu.pinsIn[port] = high ? this.cpu.pinsIn[port] | mask : this.cpu.pinsIn[port] & ~mask;
  }
  setAnalog() {}
  onPinChange(listener: () => void) {
    this.listeners.push(listener);
  }
  setI2C(_handler: I2CHandler | null) {}
  setSPI(_handler: ((byte: number) => number) | null) {}
  schedule(delay: number, fn: () => void) {
    const at = this.cpu.cycles + Math.max(1, Math.round((delay * this.clockHz) / 12));
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].at > at) i--;
    this.events.splice(i, 0, { at, fn });
  }
}
