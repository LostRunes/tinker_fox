// Behavioural devices (sensors, displays, actuators). A device reads its pins as
// logic levels, drives outputs like a small chip, can schedule its own future
// events at exact simulated times, and can sit on an I²C or SPI bus.
import type { CameraTarget } from './camera';
import type { DrawCommand } from './raster';
import type { LogicElement } from './logic';
import { type Stamper, at } from './solver';

export interface DeviceHost {
  /** Simulated time in seconds. */
  now(): number;
  /** Runs `fn` after `delay` seconds of simulated time (cycle-accurate next to an MCU). */
  schedule(delay: number, fn: () => void): void;
  /** Tells the simulator outputs changed outside a solve. */
  invalidate(): void;
}

export interface I2CTarget {
  /** 7-bit addresses this device answers to. */
  addresses(): number[];
  i2cStart?(address: number, write: boolean): void;
  /** Returns ACK. */
  i2cWrite(byte: number): boolean;
  i2cRead(ack: boolean): number;
  i2cStop?(): void;
}

export interface SPITarget {
  /** True while the device is selected (usually CS low). */
  spiSelected(): boolean;
  spiTransfer(byte: number): number;
}

/** An I²S device: audio arrives from (or is requested by) the board whose data pin it sits on. */
export interface I2STarget {
  /** 16-bit interleaved samples starting at simulated time `t`. */
  i2sWrite?(samples: Int16Array, channels: number, rate: number, t: number): void;
  /** `frames` × `channels` 32-bit left-justified samples starting at time `t` (a microphone). */
  i2sRead?(frames: number, channels: number, rate: number, t: number): Int32Array;
}

export type BusPins = {
  /** Bit clock, word select and serial data. */
  i2s?: { bck: number; ws: number; sd: number };
  i2c?: { sda: number; scl: number };
  spi?: { mosi: number; sck: number; miso?: number };
  /** The device's own RX (data in) and TX (data out) nodes. */
  uart?: { rx: number; tx: number };
  /** A camera: its SCCB (I²C-style control) pins, or the node of its CSI ribbon. */
  camera?: { sda?: number; scl?: number; csi?: number };
  /** A screen on a board's video connector (HDMI or DSI). */
  display?: { link: number };
};

export interface UARTTarget {
  /** A byte arrived from the MCU's hardware UART. */
  uartReceive(byte: number): void;
  /** Connects (or disconnects) a direct path into the MCU's hardware UART receiver. */
  uartAttach(send: ((bytes: number[]) => void) | null): void;
}

/** A bus switch (e.g. TCA9548A) that forwards I²C traffic to devices on its downstream buses. */
export interface I2CMux {
  buses: { sda: number; scl: number }[];
  setChildren(children: DeviceElement[][]): void;
}

export interface DeviceElement extends LogicElement {
  attach(host: DeviceHost): void;
  /** Called when the circuit is rebuilt; pending timed callbacks must stop. */
  detach?(): void;
  powered?: boolean;
  bus?: BusPins;
  i2c?: I2CTarget;
  spi?: SPITarget;
  uart?: UARTTarget;
  mux?: I2CMux;
  i2s?: I2STarget;
  camera?: CameraTarget;
  display?: DisplayTarget;
  ble?: BleAdvertiser;
}

/** A Bluetooth LE advertiser heard by any scanning board in the circuit. */
export interface BleAdvertiser {
  /** Address (6 bytes, as printed), RSSI at the scanner and the raw advertising payload — or null when silent. */
  bleAdvert(): { addr: number[]; rssi: number; payload: number[] } | null;
}

/** A screen drawn by a board's graphics code; touches come back as events. */
export interface DisplayTarget {
  displaySize(): [number, number];
  displayDraw(cmds: DrawCommand[]): void;
  /** Pending input events ([type, x, y]) — taken by the board. */
  displayEvents(): [string, number, number][];
}

export const isDevice = (e: object): e is DeviceElement => typeof (e as DeviceElement).attach === 'function';

type Drive = boolean | 'z';

export interface PinDeviceOptions {
  /** Pins read as logic inputs. */
  inputs?: string[];
  /** Pins the device may drive. */
  outputs?: string[];
  /** Outputs that only pull low (open drain); idle released. */
  openDrain?: string[];
  /** Built-in pull-up resistors (Ω) to VCC. */
  pullUps?: Record<string, number>;
  /** Output resistance (Ω). */
  rout?: number;
  /** Minimum supply voltage to operate. */
  vmin?: number;
  /** Absolute input thresholds [low, high] in volts (default 35 % / 60 % of supply). */
  thresholds?: [number, number];
  /** Node whose voltage drives outputs high (default VCC), e.g. a motor supply. */
  driveRail?: number;
}

/**
 * Base class for pin-level devices. Subclasses react in `onEdge` / `onPower`, set
 * outputs with `drive()`, and use `host.schedule()` for timed behaviour.
 */
export class PinDevice implements DeviceElement {
  host!: DeviceHost;
  bus?: BusPins;
  i2c?: I2CTarget;
  spi?: SPITarget;
  uart?: UARTTarget;
  mux?: I2CMux;
  i2s?: I2STarget;
  camera?: CameraTarget;
  display?: DisplayTarget;
  ble?: BleAdvertiser;
  powered = false;
  supply = 0;
  protected readonly levels = new Map<string, boolean>();
  private readonly drives = new Map<string, Drive>();
  private dirty = false;

  constructor(
    readonly nodes: Record<string, number>,
    readonly vcc: number,
    readonly gnd: number,
    readonly opts: PinDeviceOptions = {},
  ) {}

  private alive = true;

  attach(host: DeviceHost) {
    this.host = host;
  }

  detach() {
    this.alive = false;
  }

  /** Schedules `fn` after `delay` seconds; skipped if the device was removed meanwhile. */
  protected after(delay: number, fn: () => void) {
    this.host.schedule(delay, () => {
      if (this.alive) fn();
    });
  }

  /** Current level of an input pin. */
  level(pin: string) {
    return this.levels.get(pin) ?? false;
  }

  /** Sets an output; safe to call from scheduled callbacks. */
  drive(pin: string, value: Drive) {
    const was = this.drives.get(pin) ?? 'z';
    if (was === value) return;
    if (value === 'z') this.drives.delete(pin);
    else this.drives.set(pin, value);
    this.dirty = true;
  }

  /** Call after changing outputs from a scheduled callback. */
  protected flush() {
    if (this.dirty) this.host?.invalidate();
  }

  /** Marks internal state that affects the circuit (e.g. a relay contact) as changed. */
  protected markChanged() {
    this.dirty = true;
  }

  protected onEdge(_pin: string, _level: boolean): void {}
  protected onPower(_on: boolean): void {}

  stamp(s: Stamper) {
    const rout = this.opts.rout ?? 50;
    for (const [pin, ohms] of Object.entries(this.opts.pullUps ?? {})) s.conductance(this.nodes[pin], this.vcc, 1 / ohms);
    if (!this.powered) return;
    for (const [pin, d] of this.drives) {
      const node = this.nodes[pin];
      if (d === true && !this.opts.openDrain?.includes(pin)) s.source(this.opts.driveRail ?? this.vcc, node, 0.05, rout);
      else if (d === false) s.source(node, this.gnd, 0.05, rout);
    }
  }

  update(v: Float64Array): boolean {
    this.dirty = false;
    const g = at(v, this.gnd);
    this.supply = at(v, this.vcc) - g;
    const powered = this.supply >= (this.opts.vmin ?? 2.7);
    let changed = false;
    if (powered !== this.powered) {
      this.powered = powered;
      changed = true;
      this.onPower(powered);
    }
    if (powered) {
      for (const pin of this.opts.inputs ?? []) {
        const volts = at(v, this.nodes[pin]) - g;
        const was = this.levels.get(pin);
        const [lo, hi] = this.opts.thresholds ?? [0.35 * this.supply, 0.6 * this.supply];
        const level = volts >= hi ? true : volts <= lo ? false : (was ?? false);
        if (level !== was) {
          this.levels.set(pin, level);
          if (was !== undefined) this.onEdge(pin, level);
        }
      }
    }
    return changed || this.dirty;
  }

  /** Extra state that changes how the device stamps the circuit (e.g. relay contacts). */
  protected stateKey(): string {
    return '';
  }

  /** Output and internal states (the solution cache key, so repeated states reuse solutions). */
  signature(): string {
    let sig = (this.powered ? 'p' : 'u') + this.stateKey();
    for (const pin of this.opts.outputs ?? []) {
      const d = this.drives.get(pin);
      sig += d === undefined ? 'z' : d ? '1' : '0';
    }
    return sig;
  }
}
