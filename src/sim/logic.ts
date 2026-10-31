// Digital logic devices. A logic chip reads its input pins as levels using the
// thresholds of its family, runs a behavioural model, and drives its outputs as
// sources with realistic output resistance from its own VCC/GND pins.
import { type Element, type Stamper, at } from './solver';

export type Family = 'HC' | 'HCT' | 'LS' | 'CD';
export type Drive = boolean | 'z';

interface FamilySpec {
  /** Input thresholds: as fractions of VCC, or volts when `absolute`. */
  vil: number;
  vih: number;
  absolute?: boolean;
  /** Output resistance (Ω) and the voltage lost to the rails when driving. */
  rout: number;
  dropHigh: number;
  dropLow: number;
  /** Minimum supply for the chip to work. */
  vmin: number;
  /** Floating inputs pull high (TTL). */
  inputPullUp?: boolean;
}

export const FAMILIES: Record<Family, FamilySpec> = {
  HC: { vil: 0.3, vih: 0.7, rout: 50, dropHigh: 0.05, dropLow: 0.05, vmin: 1.8 },
  HCT: { vil: 0.8, vih: 2.0, absolute: true, rout: 50, dropHigh: 0.05, dropLow: 0.05, vmin: 4 },
  LS: { vil: 0.8, vih: 2.0, absolute: true, rout: 30, dropHigh: 1.5, dropLow: 0.25, vmin: 4.5, inputPullUp: true },
  CD: { vil: 0.3, vih: 0.7, rout: 400, dropHigh: 0.05, dropLow: 0.05, vmin: 3 },
};

export interface LogicIO {
  /** Logic level of an input pin. */
  in(pin: string): boolean;
  rose(pin: string): boolean;
  fell(pin: string): boolean;
  /** Drive an output: true/false, or 'z' for high impedance. */
  out(pin: string, value: Drive): void;
  /** Read several inputs as a binary number (first pin = bit 0). */
  bits(pins: string[]): number;
  /** Drive several outputs from a binary number (first pin = bit 0). */
  setBits(pins: string[], value: number, mask?: (bit: boolean) => Drive): void;
}

export interface LogicModel {
  inputs: string[];
  outputs: string[];
  /** Pins read with Schmitt-trigger hysteresis. */
  schmitt?: string[];
  /** Outputs only pull low (open collector / open drain). */
  openCollector?: boolean;
  /** Analogue switches: [pinA, pinB, name]; closed while the model sets `switch(name)`. */
  switches?: [string, string, string][];
  init?(): Record<string, any>;
  evaluate(io: LogicIO, state: Record<string, any>, sw: (name: string, closed: boolean) => void): void;
}

/** Elements that run logic after each solution. */
export interface LogicElement extends Element {
  /** Re-evaluates from the latest node voltages; true if any output changed. */
  update(v: Float64Array): boolean;
  /** Short string of output states (part of the solution cache key). */
  signature(): string;
}

export const isLogic = (e: Element): e is LogicElement => typeof (e as LogicElement).update === 'function';

const SWITCH_R = 100;

export class LogicChip implements LogicElement {
  private readonly drive = new Map<string, Drive>();
  private readonly levels = new Map<string, boolean>();
  private readonly closed = new Map<string, boolean>();
  private powered = false;
  private readonly spec: FamilySpec;

  constructor(
    readonly nodes: Record<string, number>,
    readonly vcc: number,
    readonly gnd: number,
    family: Family,
    readonly model: LogicModel,
    readonly state: Record<string, any>,
  ) {
    this.spec = FAMILIES[family];
    if (!state.__init) {
      Object.assign(state, model.init?.() ?? {}, { __init: true });
    }
  }

  stamp(s: Stamper) {
    const { spec, nodes } = this;
    s.conductance(this.vcc, this.gnd, 1e-5); // quiescent current
    if (spec.inputPullUp) {
      for (const pin of this.model.inputs) if (!this.drive.has(pin)) s.conductance(nodes[pin], this.vcc, 1 / 10_000);
    }
    for (const [a, b, name] of this.model.switches ?? []) {
      if (this.powered && this.closed.get(name)) s.conductance(nodes[a], nodes[b], 1 / SWITCH_R);
    }
    if (!this.powered) return;
    for (const [pin, d] of this.drive) {
      const node = nodes[pin];
      if (d === true && !this.model.openCollector) s.source(this.vcc, node, spec.dropHigh, spec.rout);
      else if (d === false) s.source(node, this.gnd, spec.dropLow, spec.rout);
    }
  }

  update(v: Float64Array): boolean {
    const { spec, nodes, model } = this;
    const g = at(v, this.gnd);
    const supply = at(v, this.vcc) - g;
    const powered = supply >= spec.vmin;
    let changed = powered !== this.powered;
    this.powered = powered;
    if (!powered) return changed;

    const prev = new Map(this.levels);
    const lo = spec.absolute ? spec.vil : spec.vil * supply;
    const hi = spec.absolute ? spec.vih : spec.vih * supply;
    for (const pin of model.inputs) {
      const volts = at(v, nodes[pin]) - g;
      const schmitt = model.schmitt?.includes(pin);
      const l = schmitt ? (spec.absolute ? 0.9 : 0.36 * supply) : lo;
      const h = schmitt ? (spec.absolute ? 1.7 : 0.62 * supply) : hi;
      const was = this.levels.get(pin);
      // Between the thresholds an input keeps its previous level.
      const level = volts >= h ? true : volts <= l ? false : (was ?? volts > (l + h) / 2);
      this.levels.set(pin, level);
    }

    const next = new Map<string, Drive>();
    const io: LogicIO = {
      in: (p) => this.levels.get(p) ?? false,
      rose: (p) => prev.get(p) === false && this.levels.get(p) === true,
      fell: (p) => prev.get(p) === true && this.levels.get(p) === false,
      out: (p, value) => next.set(p, value),
      bits: (pins) => pins.reduce((acc, p, i) => acc | ((this.levels.get(p) ? 1 : 0) << i), 0),
      setBits: (pins, value, mask) =>
        pins.forEach((p, i) => {
          const bit = ((value >> i) & 1) === 1;
          next.set(p, mask ? mask(bit) : bit);
        }),
    };
    const sw = (name: string, isClosed: boolean) => {
      if (this.closed.get(name) !== isClosed) changed = true;
      this.closed.set(name, isClosed);
    };
    model.evaluate(io, this.state, sw);

    for (const pin of model.outputs) {
      const d = next.has(pin) ? next.get(pin)! : (this.drive.get(pin) ?? 'z');
      if (d !== (this.drive.get(pin) ?? 'z')) changed = true;
      if (d === 'z') this.drive.delete(pin);
      else this.drive.set(pin, d);
    }
    return changed;
  }

  signature(): string {
    let s = this.powered ? 'p' : 'u';
    for (const pin of this.model.outputs) {
      const d = this.drive.get(pin);
      s += d === undefined ? 'z' : d ? '1' : '0';
    }
    for (const [, , name] of this.model.switches ?? []) s += this.closed.get(name) ? 'c' : 'o';
    return s;
  }

  /** Current drive of an output pin (for displays). */
  output(pin: string): Drive {
    return this.drive.get(pin) ?? 'z';
  }
}
