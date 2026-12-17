// Creates the emulator for a board; AVR lives here, other families in their own folders.
import type { BoardSpec, McuPin } from '../parts/types';
import { type Firmware, type I2CHandler, type McuRunner, PinMode, type SerialPort } from './mcu-api';
import { AVRRunner, PinState } from './avr';
import { ATMEGA2560, ATMEGA328P, ATMEGA32U4, ATTINY85 } from './avr-chips';
import { Mcs51Mcu } from './mcs51-mcu';
import { Stm8Mcu } from './stm8-mcu';
import { ATMEGA128, ATMEGA16, ATMEGA32, ATMEGA8, ATTINY2313 } from './avr-chips-classic';
import { Rp2040Mcu } from './rp2040/mcu';
import { HalMcu } from './hal/mcu';
import { SoftUartDecoder } from './soft-uart';
import { HidHost } from './usb-hid';
import { AvrComparator } from './avr-comparator';

export * from './mcu-api';

const AVR_MODES: Record<PinState, PinMode> = {
  [PinState.Low]: PinMode.Low,
  [PinState.High]: PinMode.High,
  [PinState.Input]: PinMode.Input,
  [PinState.InputPullUp]: PinMode.PullUp,
};

export class AvrMcu implements McuRunner {
  readonly runner: AVRRunner;
  readonly serials: SerialPort[];
  private softRx?: SoftUartDecoder;
  /** Software Serial's receive side: the circuit's level on RX and the Serial Monitor's transmitter. */
  private soft?: { rx: number; circuit: boolean; line: boolean; queue: number[]; busy: boolean; comparator?: AvrComparator };
  onLog: ((text: string) => void) | null = null;

  constructor(hex: string, readonly clockHz: number, chip: typeof ATMEGA328P) {
    this.runner = new AVRRunner(hex, clockHz, chip);
    this.serials = this.runner.usarts.map((u, i) => {
      const port: SerialPort = { onByte: null, send: (bytes) => this.runner.sendSerial(bytes, i) };
      u.onByteTransmit = (b) => port.onByte?.(b);
      return port;
    });
    const { usb } = this.runner;
    if (usb) {
      // Serial is USB CDC; the USARTs follow as Serial1…
      const port: SerialPort = { onByte: null, send: (bytes) => usb.send(bytes) };
      usb.onByte = (b) => port.onByte?.(b);
      // Keyboard / Mouse reports reach the computer, which shows what was typed or moved.
      const hid = new HidHost((text) => this.onLog?.(text), (delay, fn) => this.schedule(delay, fn), () => this.seconds);
      usb.onReport = (bytes) => hid.report(bytes);
      this.serials.unshift(port);
    }
    const soft = chip.softSerial;
    if (!this.serials.length && soft) {
      // Software Serial: decode the TX pin; bytes from the Serial Monitor are clocked onto RX, where the
      // analog comparator (AIN1 against the 1.1 V bandgap) catches each start bit.
      const port: SerialPort = { onByte: null, send: (bytes) => this.softSend([...bytes]) };
      const decoder = new SoftUartDecoder(clockHz, (b) => port.onByte?.(b));
      const io = this.runner.ports[soft.port]!;
      io.addListener(() => decoder.edge(this.runner.cpu.cycles, io.pinState(soft.tx) !== PinState.Low));
      this.softRx = decoder;
      this.soft = { rx: soft.rx, circuit: true, line: true, queue: [], busy: false };
      if (soft.comparator) {
        // ACO: V+ (1.1 V bandgap, or AIN0 = TX) above V− (AIN1 = RX); a high RX line is well above 1.1 V.
        this.soft.comparator = new AvrComparator(this.runner.cpu, soft.comparator.acsr, soft.comparator.vector, (bandgap) => {
          const rxHigh = this.soft!.circuit && this.soft!.line;
          return bandgap ? !rxHigh : io.pinState(soft.tx) !== PinState.Low && !rxHigh;
        });
      }
      this.serials.push(port);
    }
  }

  get seconds() {
    return this.runner.seconds;
  }
  get pinsChanged() {
    return this.runner.pinsChanged;
  }
  set pinsChanged(v: boolean) {
    this.runner.pinsChanged = v;
  }
  runUntil(seconds: number, stopOnPinChange = false) {
    this.runner.runUntil(seconds * this.clockHz, stopOnPinChange);
    this.softRx?.poll(this.runner.cpu.cycles);
  }
  pinMode(pin: McuPin) {
    return AVR_MODES[this.runner.pinState(pin.port!, pin.bit)];
  }
  setInput(pin: McuPin, high: boolean) {
    const soft = this.soft;
    if (soft && pin.bit === soft.rx && pin.port === this.runner.chip.softSerial?.port) {
      soft.circuit = high;
      this.applySoftRx();
      return;
    }
    this.runner.ports[pin.port!]!.setPin(pin.bit, high);
  }
  /** RX sees the circuit and the Serial Monitor's transmitter together (either can pull it low). */
  private applySoftRx() {
    const soft = this.soft!;
    this.runner.ports[this.runner.chip.softSerial!.port]!.setPin(soft.rx, soft.circuit && soft.line);
    soft.comparator?.update();
  }
  /** Sends bytes 8N1 on the RX pin at the baud rate the sketch transmits at (9600 until it has sent). */
  private softSend(bytes: number[]) {
    const soft = this.soft!;
    soft.queue.push(...bytes);
    if (soft.busy) return;
    soft.busy = true;
    const bit = this.softRx?.bitCycles || this.clockHz / 9600;
    const cpu = this.runner.cpu;
    const next = () => {
      const byte = soft.queue.shift();
      if (byte === undefined) {
        soft.busy = false;
        return;
      }
      const levels = [false, ...Array.from({ length: 8 }, (_, i) => ((byte >> i) & 1) === 1), true];
      const start = cpu.cycles;
      levels.forEach((level, i) =>
        cpu.addClockEvent(() => {
          soft.line = level;
          this.applySoftRx();
        }, Math.max(1, Math.round(start + i * bit - cpu.cycles))),
      );
      // A little idle time after the stop bit, as a USB-serial adapter leaves between bytes.
      cpu.addClockEvent(next, Math.round(10.5 * bit));
    };
    next();
  }
  setAnalog(channel: number, volts: number) {
    this.runner.adc.channelValues[channel] = volts;
  }
  onPinChange(listener: () => void) {
    for (const port of Object.values(this.runner.ports)) port!.addListener(listener);
  }
  setI2C(handler: I2CHandler | null) {
    const twi = this.runner.twi;
    if (!twi) return;
    twi.eventHandler = handler
      ? {
          start: () => {
            handler.start();
            twi.completeStart();
          },
          stop: () => {
            handler.stop();
            twi.completeStop();
          },
          connectToSlave: (addr, write) => twi.completeConnect(handler.connect(addr, write)),
          writeByte: (value) => twi.completeWrite(handler.write(value)),
          readByte: (ack) => twi.completeRead(handler.read(ack)),
        }
      : {
          start: () => twi.completeStart(),
          stop: () => twi.completeStop(),
          connectToSlave: () => twi.completeConnect(false),
          writeByte: () => twi.completeWrite(false),
          readByte: () => twi.completeRead(0xff),
        };
  }
  setSPI(handler: ((byte: number) => number) | null) {
    const spi = this.runner.spi;
    if (!spi) return;
    spi.onByte = (value) => {
      const reply = handler ? handler(value) : 0xff;
      this.runner.cpu.addClockEvent(() => spi.completeTransfer(reply), spi.transferCycles);
    };
  }
  schedule(delay: number, fn: () => void) {
    this.runner.cpu.addClockEvent(() => fn(), Math.max(1, Math.round(delay * this.clockHz)));
  }
}

/** Creates the emulator for a board. Returns null if the firmware type doesn't fit. */
export function createMcu(spec: BoardSpec, fw: Firmware): McuRunner | null {
  if (spec.mcu === 'rp2040') return fw.bin ? new Rp2040Mcu(fw.bin) : null;
  if (spec.mcu === 'esp32' || spec.mcu === 'stm32') return fw.bin ? new HalMcu({ wasm: fw.bin }, spec.clockHz) : null;
  if (spec.mcu === 'rpi') return fw.python !== undefined ? new HalMcu({ python: fw.python, board: spec.fqbn.split(':')[1] }, spec.clockHz) : null;
  if (!fw.hex) return null;
  if (spec.mcu === 'stm8') return new Stm8Mcu(fw.hex, spec.fqbn.includes('STM8S105') ? 'STM8S105' : 'STM8S103', spec.vcc);
  if (spec.mcu === 'mcs51') return new Mcs51Mcu(fw.hex, spec.clockHz, spec.codeSize ?? 8192, (spec.codeSize ?? 8192) > 4096);
  const chip = { atmega2560: ATMEGA2560, attiny85: ATTINY85, atmega32u4: ATMEGA32U4, atmega328p: ATMEGA328P, atmega8: ATMEGA8, atmega16: ATMEGA16, atmega32: ATMEGA32, attiny2313: ATTINY2313, atmega128: ATMEGA128 }[spec.mcu];
  const mcu = new AvrMcu(fw.hex, spec.clockHz, chip);
  // The ADC's default reference is AVCC; avr8js assumes 5 V, so 3.3 V boards (LilyPad…) would read low.
  mcu.runner.adc.avcc = spec.vcc;
  return mcu;
}
