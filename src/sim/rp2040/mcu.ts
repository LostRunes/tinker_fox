// Raspberry Pi RP2040 (Pico) on rp2040js, behind the simulator's MCU interface.
import { ConsoleLogger, GPIOPinState, I2CMode, LogLevel, RP2040, type Simulator, USBCDC } from 'rp2040js';
import type { McuPin } from '../../parts/types';
import { type I2CHandler, type McuRunner, PinMode, type SerialPort } from '../mcu-api';
import { bootromB1 } from './bootrom';

/** The default clock RP2040 creates; its class isn't exported from the package root. */
type SimulationClock = NonNullable<ConstructorParameters<typeof Simulator>[0]>;

const CYCLE_NS = 1e9 / 125e6;
const FLASH_BASE = 0x10000000;

const MODES: Record<number, PinMode> = {
  [GPIOPinState.Low]: PinMode.Low,
  [GPIOPinState.High]: PinMode.High,
  [GPIOPinState.Input]: PinMode.Input,
  [GPIOPinState.InputPullUp]: PinMode.PullUp,
  [GPIOPinState.InputPullDown]: PinMode.PullDown,
  [GPIOPinState.InputBusKeeper]: PinMode.Input,
};

export class Rp2040Mcu implements McuRunner {
  readonly clockHz = 125e6;
  readonly rp2040: RP2040;
  readonly serials: SerialPort[];
  pinsChanged = false;
  private readonly clock: SimulationClock;
  private readonly cdc: USBCDC;
  private i2cHandler: I2CHandler | null = null;
  /** Levels the circuit puts on each GPIO; an I²C probe's ACK can hold SDA low over them. */
  private readonly circuitIn: boolean[] = [];
  private readonly probes: SoftI2CProbe[] = [];

  constructor(flashImage: Uint8Array) {
    this.rp2040 = new RP2040();
    this.rp2040.logger = new ConsoleLogger(LogLevel.Error);
    this.clock = this.rp2040.clock as SimulationClock;
    this.rp2040.loadBootrom(bootromB1);
    this.rp2040.flash.set(flashImage.subarray(0, this.rp2040.flash.length));
    this.rp2040.core.PC = FLASH_BASE;

    // Serial = USB CDC; Serial1/Serial2 = UART0/UART1.
    this.cdc = new USBCDC(this.rp2040.usbCtrl);
    const usb: SerialPort = { onByte: null, send: (bytes) => [...bytes].forEach((b) => this.cdc.sendSerialByte(b)) };
    this.cdc.onSerialData = (buf) => buf.forEach((b) => usb.onByte?.(b));
    const uarts = this.rp2040.uart.map((u) => {
      const port: SerialPort = { onByte: null, send: (bytes) => [...bytes].forEach((b) => u.feedByte(b)) };
      u.onByte = (b) => port.onByte?.(b);
      return port;
    });
    this.serials = [usb, ...uarts];
    // arduino-pico probes an address (Wire.endTransmission() with no data, as I²C scanners do) by bit-banging
    // SDA/SCL as GPIOs with pull-ups; each even/odd pin pair is watched for that and answered.
    for (let sda = 0; sda + 1 < this.rp2040.gpio.length; sda += 2) {
      const probe = new SoftI2CProbe(
        () => this.lineHigh(sda),
        () => this.lineHigh(sda + 1),
        () => this.rp2040.gpio[sda].pullupEnabled && this.rp2040.gpio[sda + 1].pullupEnabled,
        () => this.i2cHandler,
        (low) => this.rp2040.gpio[sda].setInputValue(!low && (this.circuitIn[sda] ?? true)),
      );
      this.probes.push(probe);
      this.rp2040.gpio[sda].addListener(() => probe.update());
      this.rp2040.gpio[sda + 1].addListener(() => probe.update());
    }
  }

  /** An open-drain line: low when the pin drives low, otherwise pulled up. */
  private lineHigh(pin: number) {
    return this.rp2040.gpio[pin].value !== GPIOPinState.Low;
  }

  get seconds() {
    return this.clock.nanos / 1e9;
  }

  runUntil(seconds: number, stopOnPinChange = false) {
    const target = seconds * 1e9;
    const { core } = this.rp2040;
    this.pinsChanged = false;
    while (this.clock.nanos < target) {
      if (core.waiting) {
        const skip = Math.min(this.clock.nanosToNextAlarm, target - this.clock.nanos);
        this.clock.tick(Math.max(skip, CYCLE_NS));
      } else this.clock.tick(core.executeInstruction() * CYCLE_NS);
      if (stopOnPinChange && this.pinsChanged) break;
    }
  }

  pinMode(pin: McuPin) {
    return MODES[this.rp2040.gpio[pin.bit].value] ?? PinMode.Input;
  }
  setInput(pin: McuPin, high: boolean) {
    this.circuitIn[pin.bit] = high;
    const probe = pin.bit % 2 === 0 ? this.probes[pin.bit / 2] : undefined;
    this.rp2040.gpio[pin.bit].setInputValue(high && !probe?.acking);
  }
  setAnalog(channel: number, volts: number) {
    this.rp2040.adc.channelValues[channel] = Math.max(0, Math.min(4095, Math.round((volts / 3.3) * 4095)));
  }
  onPinChange(listener: () => void) {
    for (const g of this.rp2040.gpio) g.addListener(listener);
  }

  setI2C(handler: I2CHandler | null) {
    this.i2cHandler = handler;
    for (const i2c of this.rp2040.i2c) {
      i2c.onStart = () => {
        handler?.start();
        i2c.completeStart();
      };
      i2c.onConnect = (addr, mode) => i2c.completeConnect(handler ? handler.connect(addr, mode === I2CMode.Write) : false);
      i2c.onWriteByte = (v) => i2c.completeWrite(handler ? handler.write(v) : false);
      i2c.onReadByte = (ack) => i2c.completeRead(handler ? handler.read(ack) : 0xff);
      i2c.onStop = () => {
        handler?.stop();
        i2c.completeStop();
      };
    }
  }
  setSPI(handler: ((byte: number) => number) | null) {
    for (const spi of this.rp2040.spi) spi.onTransmit = (v) => spi.completeTransmit(handler ? handler(v) : 0xff);
  }
  schedule(delay: number, fn: () => void) {
    this.clock.createAlarm(fn).schedule(Math.max(1, delay * 1e9));
  }
}

/** Decodes a bit-banged I²C address phase on two GPIOs and ACKs it for the addressed device. */
class SoftI2CProbe {
  acking = false;
  private sda = true;
  private scl = true;
  private bits = -1;
  private byte = 0;
  private active = false;

  constructor(
    private readonly sdaHigh: () => boolean,
    private readonly sclHigh: () => boolean,
    private readonly pulledUp: () => boolean,
    private readonly handler: () => I2CHandler | null,
    private readonly holdSda: (low: boolean) => void,
  ) {}

  update() {
    const sda = this.sdaHigh();
    const scl = this.sclHigh();
    const wasSda = this.sda;
    const wasScl = this.scl;
    this.sda = sda;
    this.scl = scl;
    if (scl && wasScl && sda !== wasSda) {
      if (!sda && this.pulledUp()) {
        // START
        this.active = true;
        this.bits = 0;
        this.byte = 0;
        this.handler()?.start();
      } else if (sda && this.active) {
        // STOP
        this.active = false;
        this.release();
        this.handler()?.stop();
      }
      return;
    }
    if (!this.active) return;
    if (scl && !wasScl && this.bits >= 0 && this.bits < 8) {
      this.byte = (this.byte << 1) | (sda ? 1 : 0);
      this.bits++;
    } else if (!scl && wasScl) {
      if (this.bits === 8) {
        // After the eighth bit: the device ACKs by holding SDA low through the ninth clock.
        const h = this.handler();
        const ack = h ? h.connect(this.byte >> 1, (this.byte & 1) === 0) : false;
        this.bits = 9;
        if (ack) {
          this.acking = true;
          this.holdSda(true);
        }
      } else if (this.bits === 9) {
        // Only the address is decoded: probes stop here.
        this.release();
        this.bits = -1;
      }
    }
  }

  private release() {
    if (!this.acking) return;
    this.acking = false;
    this.holdSda(false);
  }
}
