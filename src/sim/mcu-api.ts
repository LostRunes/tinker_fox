// Architecture-neutral view of an emulated microcontroller, shared by every MCU backend.
import type { McuPin } from '../parts/types';
import type { CameraSettings } from './camera';
import type { DrawCommand } from './raster';

export enum PinMode {
  Low,
  High,
  Input,
  PullUp,
  PullDown,
  /** Driven to an arbitrary voltage (DAC); see McuRunner.outputVolts. */
  Analog,
}

/** One serial channel: bytes the firmware transmits, and a way to feed it bytes. */
export interface SerialPort {
  onByte: ((byte: number) => void) | null;
  send(bytes: Iterable<number>): void;
}

/** What an I²C controller asks of the devices on its bus. */
export interface I2CHandler {
  start(): void;
  connect(address: number, write: boolean): boolean;
  write(byte: number): boolean;
  read(ack: boolean): number;
  stop(): void;
}

/** A block of I²S audio between a board and the device on its data pin. */
export interface I2SBlock {
  port: number;
  rate: number;
  channels: number;
  /** GPIO numbers of the clock, word-select and data pins. */
  bck: number;
  ws: number;
  sd: number;
  frames: number;
  /** Simulated time of the first frame. */
  t: number;
}
export interface I2SHandler {
  /** 16-bit interleaved samples sent by the board. */
  write(block: I2SBlock, samples: Int16Array): void;
  /** 32-bit left-justified interleaved samples for the board (frames × channels). */
  read(block: I2SBlock): Int32Array | null;
}

/** Cameras on a board: found by their SCCB GPIOs (−1, −1 means the CSI connector). */
export interface CameraHandler {
  probe(sda: number, scl: number): number;
  capture(sda: number, scl: number, width: number, height: number, format: number, quality: number, t: number, settings: CameraSettings): Uint8Array | null;
}

/** Screens on a board's video connectors (0 HDMI, 1 DSI). */
export interface DisplayHandler {
  size(link: number): [number, number] | null;
  draw(link: number, cmds: DrawCommand[]): void;
  events(link: number): [string, number, number][];
}

/** Bluetooth LE advertisers around a scanning board, encoded as in Reason.Ble. */
export interface BleHandler {
  scan(): Uint8Array;
}

export interface McuRunner {
  readonly clockHz: number;
  /** Simulated seconds executed so far. */
  readonly seconds: number;
  /** Set by pin-change listeners; lets time-stepped circuits stop at the exact instruction. */
  pinsChanged: boolean;
  runUntil(seconds: number, stopOnPinChange?: boolean): void;
  pinMode(pin: McuPin): PinMode;
  setInput(pin: McuPin, high: boolean): void;
  setAnalog(channel: number, volts: number): void;
  onPinChange(listener: () => void): void;
  /** Serial channels in board order (index 0 is the Serial Monitor). */
  readonly serials: SerialPort[];
  setI2C(handler: I2CHandler | null): void;
  setSPI(handler: ((byte: number) => number) | null): void;
  /** Boards with an I²S peripheral (API-level cores). */
  setI2S?(handler: I2SHandler | null): void;
  /** Boards whose core has a camera driver (esp_camera, picamera2). */
  setCamera?(handler: CameraHandler | null): void;
  /** Boards with video output (the Raspberry Pi's pygame). */
  setDisplay?(handler: DisplayHandler | null): void;
  /** Boards with a Bluetooth LE scanner (ESP32 BLEDevice). */
  setBle?(handler: BleHandler | null): void;
  /** Voltage of a pin in PinMode.Analog. */
  outputVolts?(pin: McuPin): number;
  /** Messages from the board's runtime (unsupported features, crashes), shown to the user. */
  onLog?: ((text: string) => void) | null;
  /** A server in the sketch started listening; `url` reaches it from this computer. */
  onListening?: ((boardPort: number, url: string) => void) | null;
  /** Resolves once the board can run (e.g. its sketch worker has loaded); absent = ready at once. */
  ready?: Promise<void>;
  /** Releases resources (worker threads) when the simulation stops. */
  dispose?(): void;
  /** Runs `fn` after `delay` seconds of this MCU's simulated time. */
  schedule(delay: number, fn: () => void): void;
}

/** Firmware image produced by the compiler. */
export interface Firmware {
  hex?: string;
  /** Raw flash image (RP2040, ESP32…). */
  bin?: Uint8Array;
  /** Program source for boards that run it directly (Raspberry Pi: Python). */
  python?: string;
}
