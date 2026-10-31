import type { FC } from 'react';
import type { PartInstance } from '../types';
import type { Element } from '../sim/solver';

/** 10 world units = 0.1" (one breadboard hole pitch). */
export const PITCH = 10;

export interface PinDef {
  id: string;
  x: number;
  y: number;
  label?: string;
  /** Pin is tied to circuit ground (0 V reference). */
  ground?: boolean;
}

export type PropSpec =
  | { type: 'number'; label: string; default: number; unit?: string; min?: number; max?: number }
  | { type: 'range'; label: string; default: number; min: number; max: number; step?: number; unit?: string }
  | { type: 'select'; label: string; default: string; options: { value: string; label: string }[] }
  | { type: 'boolean'; label: string; default: boolean }
  | { type: 'text'; label: string; default: string; placeholder?: string }
  /** A text box with a Send button; stores { text, id } so the same text can be sent again. */
  | { type: 'send'; label: string; default: null; placeholder?: string };

export interface PartRenderProps {
  part: PartInstance;
  /** Time-averaged simulation readings for this part (empty when not simulating). */
  state: Record<string, number>;
  running: boolean;
  /** Changes a property live (e.g. pressing a button, turning a knob). */
  setProp(key: string, value: unknown): void;
}

export interface ProbeOptions {
  /** Count rising edges through this threshold; exposed as `<name>Freq` in Hz. */
  edges?: number;
}

export interface ElecContext {
  /** Matrix node for a pin; -1 is ground. */
  node(pinId: string): number;
  /** A private node inside the part (e.g. between an LED and its built-in resistor). */
  internal(): number;
  add(el: Element): void;
  /** Exposes a quantity, computed from node voltages, as time-averaged part state. */
  probe(name: string, fn: (v: Float64Array) => number, opts?: ProbeOptions): void;
  /** State that survives circuit rebuilds (capacitor charge, flip-flop state…). */
  state<T extends object>(key: string, init: () => T): T;
  /** Records voltage waveforms for an oscilloscope display. */
  scope(config: ScopeConfig): void;
  /**
   * Publishes non-numeric state for the part's artwork (e.g. a display's pixels).
   * `fn` returns an object with a `version` that changes whenever the data does.
   */
  view(fn: () => { version: number } & Record<string, unknown>): void;
}

export interface ScopeConfig {
  /** Channel probes as [positive node, reference node]. */
  channels: [number, number][];
  /** Visible time span in seconds. */
  window: number;
  trigger: { channel: number; level: number; edge: 'rising' | 'falling'; mode: 'auto' | 'normal' };
}

export interface McuPin {
  /** AVR port letter; omitted for MCUs with flat GPIO numbering (RP2040, ESP32). */
  port?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'J' | 'K' | 'L';
  /** Bit within the port, or the GPIO number. */
  bit: number;
  adc?: number;
}

export interface BoardSpec {
  fqbn: string;
  mcu: 'atmega328p' | 'atmega2560' | 'atmega32u4' | 'attiny85' | 'atmega8' | 'atmega16' | 'atmega32' | 'attiny2313' | 'atmega128' | 'mcs51' | 'stm8' | 'rp2040' | 'esp32' | 'stm32' | 'rpi';
  /** Programming language (default C++ / Arduino); Python programs aren't compiled. */
  language?: 'cpp' | 'python' | 'c';
  clockHz: number;
  vcc: number;
  /** GPIO pins by pin id. */
  pins: Record<string, McuPin>;
  /** Analog-only inputs (e.g. Nano A6/A7) by pin id → ADC channel. */
  adcOnly?: Record<string, number>;
  /** Serial channels in MCU order (index 0 is Serial); null for one without pins (USB). */
  uart?: ({ tx: string; rx: string } | null)[];
  i2c?: { sda: string; scl: string };
  spi?: { mosi: string; miso: string; sck: string };
  defaultCode: string;
  /** Program memory size (8051: 4 KB on the AT89S51/C51, 8 KB on the 52). */
  codeSize?: number;
}

export interface ComponentDef {
  type: string;
  name: string;
  category: string;
  description?: string;
  width: number;
  height: number;
  pins: PinDef[];
  /** Groups of pins that are permanently connected inside the part. */
  internal?: string[][];
  /** Pin groups joined inside the part that depend on its properties (e.g. stripboard track cuts). */
  connections?(part: PartInstance): string[][];
  props?: Record<string, PropSpec>;
  Render: FC<PartRenderProps>;
  electrical?(ctx: ElecContext, part: PartInstance): void;
  board?: BoardSpec;
  /** Breadboards render beneath everything else. */
  layer?: 'base';
  /** Draw pin names next to the pins (default true; off for parts that print their own). */
  pinLabels?: boolean;
}

export function defaultProps(def: ComponentDef): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, spec] of Object.entries(def.props ?? {})) out[k] = spec.default;
  return out;
}
