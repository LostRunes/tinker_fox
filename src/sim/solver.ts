// Circuit solver: Modified Nodal Analysis with Newton–Raphson for nonlinear
// parts and backward-Euler time stepping for capacitors and inductors.
// Voltage sources are Norton equivalents (source + small series resistance),
// so the matrix only contains node voltages.

export const GMIN = 1e-9;
export const VT = 0.025852; // thermal voltage at 300 K

export interface StepInfo {
  t: number;
  /** Time step in seconds (0 for a DC operating point). */
  dt: number;
  transient: boolean;
}

export class Stamper {
  readonly G: Float64Array;
  readonly I: Float64Array;
  /** Solution from the previous Newton iteration. */
  x: Float64Array;
  /** Set by nonlinear elements when they had to limit a step this iteration. */
  limited = false;
  t = 0;
  dt = 0;
  transient = false;

  constructor(readonly n: number) {
    this.G = new Float64Array(n * n);
    this.I = new Float64Array(n);
    this.x = new Float64Array(n);
  }

  v(node: number): number {
    return node < 0 ? 0 : this.x[node];
  }

  conductance(a: number, b: number, g: number) {
    const { n, G } = this;
    if (a >= 0) G[a * n + a] += g;
    if (b >= 0) G[b * n + b] += g;
    if (a >= 0 && b >= 0) {
      G[a * n + b] -= g;
      G[b * n + a] -= g;
    }
  }

  /** Current `i` injected into node `a`, drawn out of node `b`. */
  current(a: number, b: number, i: number) {
    if (a >= 0) this.I[a] += i;
    if (b >= 0) this.I[b] -= i;
  }

  /** Voltage source of `volts` (a positive w.r.t. b) with series resistance. */
  source(a: number, b: number, volts: number, rSeries: number) {
    const g = 1 / rSeries;
    this.conductance(a, b, g);
    this.current(a, b, volts * g);
  }

  /**
   * Linearised multi-terminal device. `i[k]` is the current flowing from node
   * `nodes[k]` into the device at the operating point `v0`, and `J[k][j]` is
   * ∂i[k]/∂v[j]. `v0` may differ from the iterate when junctions were limited.
   */
  device(nodes: number[], i: number[], J: number[][], v0: number[]) {
    const { n, G, I } = this;
    for (let k = 0; k < nodes.length; k++) {
      const row = nodes[k];
      if (row < 0) continue;
      let rhs = -i[k];
      for (let j = 0; j < nodes.length; j++) {
        const col = nodes[j];
        const d = J[k][j];
        if (d === 0) continue;
        if (col >= 0) G[row * n + col] += d;
        rhs += d * v0[j];
      }
      I[row] += rhs;
    }
  }
}

export interface Element {
  nonlinear?: boolean;
  /** Needs time stepping (reactive parts, time-varying sources, timers). */
  dynamic?: boolean;
  /** Largest time step this element can tolerate. */
  maxDt?: number;
  stamp(s: Stamper): void;
  /** Called once for every accepted solution. */
  accept?(v: Float64Array, info: StepInfo): void;
}

export function at(v: Float64Array, node: number) {
  return node < 0 ? 0 : v[node];
}

// ── Basic elements ──────────────────────────────────────────────────────────

export class Resistor implements Element {
  constructor(public a: number, public b: number, public ohms: number) {}
  stamp(s: Stamper) {
    s.conductance(this.a, this.b, 1 / Math.max(this.ohms, 1e-6));
  }
  current(v: Float64Array) {
    return (at(v, this.a) - at(v, this.b)) / Math.max(this.ohms, 1e-6);
  }
}

export class VoltageSource implements Element {
  constructor(public a: number, public b: number, public volts: number, public rSeries = 0.05) {}
  stamp(s: Stamper) {
    s.source(this.a, this.b, this.volts, this.rSeries);
  }
  current(v: Float64Array) {
    return (this.volts - (at(v, this.a) - at(v, this.b))) / this.rSeries;
  }
}

/** Capacitor (backward Euler). `state.v` persists across circuit rebuilds. */
export class Capacitor implements Element {
  dynamic = true;
  constructor(public a: number, public b: number, public farads: number, public state: { v: number }) {}
  stamp(s: Stamper) {
    if (!s.transient) {
      s.conductance(this.a, this.b, 1e-12);
      return;
    }
    const g = this.farads / s.dt;
    s.conductance(this.a, this.b, g);
    s.current(this.a, this.b, g * this.state.v);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (info.transient) this.state.v = at(v, this.a) - at(v, this.b);
  }
}

/** Inductor (backward Euler) with a small winding resistance. */
export class Inductor implements Element {
  dynamic = true;
  private g = 0;
  constructor(public a: number, public b: number, public henries: number, public state: { i: number }) {}
  stamp(s: Stamper) {
    if (!s.transient) {
      s.conductance(this.a, this.b, 1e3);
      return;
    }
    this.g = s.dt / this.henries;
    s.conductance(this.a, this.b, this.g);
    s.current(this.b, this.a, this.state.i);
  }
  accept(v: Float64Array, info: StepInfo) {
    if (info.transient) this.state.i += this.g * (at(v, this.a) - at(v, this.b));
  }
}

export interface DiodeModel {
  /** Forward voltage at `iRef`. */
  vf: number;
  iRef?: number;
  n?: number;
}

/** Shockley diode with SPICE-style junction voltage limiting. */
export class Diode implements Element {
  nonlinear = true;
  readonly is: number;
  readonly nvt: number;
  readonly vcrit: number;
  /** Exponent cap where the current would reach ~10 kA; avoids overflow for any Vf. */
  private readonly maxArg: number;
  private vd = 0;

  constructor(public a: number, public k: number, model: DiodeModel) {
    const n = model.n ?? 2;
    this.nvt = n * VT;
    this.is = (model.iRef ?? 0.02) / Math.exp(model.vf / this.nvt);
    this.vcrit = this.nvt * Math.log(this.nvt / (Math.SQRT2 * this.is));
    this.maxArg = Math.log(1e4 / this.is);
  }

  stamp(s: Stamper) {
    let vd = bypass(s.v(this.a) - s.v(this.k), this.vd);
    const limited = pnjlim(vd, this.vd, this.nvt, this.vcrit);
    if (limited !== vd) s.limited = true;
    vd = limited;
    this.vd = vd;
    const e = Math.exp(Math.min(vd / this.nvt, this.maxArg));
    const id = this.is * (e - 1);
    const gd = (this.is * e) / this.nvt + 1e-12;
    s.conductance(this.a, this.k, gd);
    s.current(this.k, this.a, id - gd * vd);
  }

  current(v: Float64Array) {
    const vd = at(v, this.a) - at(v, this.k);
    return this.is * (Math.exp(Math.min(vd / this.nvt, this.maxArg)) - 1);
  }
}

/**
 * SPICE-style bypass: if a junction voltage moved less than 1 µV, keep the previous
 * linearisation so the matrix stays bit-identical and its factorisation can be reused.
 */
export function bypass(v: number, previous: number) {
  return Math.abs(v - previous) < 1e-6 ? previous : v;
}

export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    }
    return vt * Math.log(vnew / vt);
  }
  return vnew;
}

// ── Solver ──────────────────────────────────────────────────────────────────

/**
 * Solves one circuit repeatedly (operating points or time steps). For linear
 * circuits the LU factorisation is reused while the matrix is unchanged, so a
 * time step costs only a forward/back substitution.
 */
export class CircuitSolver {
  /** Solves that hit the iteration limit without converging (diagnostics). */
  static failures = 0;
  x: Float64Array;
  private s: Stamper;
  private readonly nonlinear: boolean;
  private lu: Float64Array;
  private perm: Int32Array;
  private factoredG: Float64Array | null = null;
  /** Ping-pong solution buffers (no allocation per step). */
  private readonly bufA: Float64Array;
  private readonly bufB: Float64Array;

  constructor(readonly n: number, readonly elements: Element[]) {
    this.s = new Stamper(n);
    this.x = new Float64Array(n);
    this.lu = new Float64Array(n * n);
    this.perm = new Int32Array(n);
    this.nonlinear = elements.some((e) => e.nonlinear);
    this.bufA = new Float64Array(n);
    this.bufB = new Float64Array(n);
  }

  /** Returns the solution in an internal buffer that the next solve overwrites; copy it to keep it. */
  solve(info: StepInfo): Float64Array {
    const { n, s, elements } = this;
    if (n > 0) {
      s.t = info.t;
      s.dt = info.dt;
      s.transient = info.transient;
      s.x.set(this.x);
      const maxIter = this.nonlinear ? 200 : 1;
      for (let iter = 0; iter < maxIter; iter++) {
        s.G.fill(0);
        s.I.fill(0);
        s.limited = false;
        for (const el of elements) el.stamp(s);
        for (let i = 0; i < n; i++) s.G[i * n + i] += GMIN;
        if (!this.factoredG || !sameArray(this.factoredG, s.G)) {
          this.lu.set(s.G);
          luFactor(n, this.lu, this.perm);
          (this.factoredG ??= new Float64Array(n * n)).set(s.G);
        }
        const x = luSubstitute(n, this.lu, this.perm, s.I, s.x === this.bufA ? this.bufB : this.bufA);
        let maxDelta = 0;
        for (let i = 0; i < n; i++) maxDelta = Math.max(maxDelta, Math.abs(x[i] - s.x[i]));
        s.x = x;
        if (!this.nonlinear || (!s.limited && maxDelta < 1e-7)) break;
        if (iter === maxIter - 1) CircuitSolver.failures++;
      }
      // A diverged solve must not stick: NaN would carry into every later step. Restart from zero instead.
      if (!s.x.every(Number.isFinite)) {
        CircuitSolver.failures++;
        s.x.fill(0);
      }
      this.x = s.x;
    }
    for (const el of elements) el.accept?.(this.x, info);
    return this.x;
  }
}

function sameArray(a: Float64Array, b: Float64Array) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** In-place LU factorisation with partial pivoting (row permutation in `perm`). */
function luFactor(n: number, A: Float64Array, perm: Int32Array) {
  for (let i = 0; i < n; i++) perm[i] = i;
  for (let c = 0; c < n; c++) {
    let p = c;
    let best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) {
      const val = Math.abs(A[r * n + c]);
      if (val > best) {
        best = val;
        p = r;
      }
    }
    if (p !== c) {
      for (let k = 0; k < n; k++) {
        const t = A[c * n + k];
        A[c * n + k] = A[p * n + k];
        A[p * n + k] = t;
      }
      const t = perm[c];
      perm[c] = perm[p];
      perm[p] = t;
    }
    const pivot = A[c * n + c];
    if (Math.abs(pivot) < 1e-30) continue;
    for (let r = c + 1; r < n; r++) {
      const f = (A[r * n + c] /= pivot);
      if (f === 0) continue;
      for (let k = c + 1; k < n; k++) A[r * n + k] -= f * A[c * n + k];
    }
  }
}

function luSubstitute(n: number, LU: Float64Array, perm: Int32Array, b: Float64Array, y: Float64Array): Float64Array {
  for (let i = 0; i < n; i++) {
    let sum = b[perm[i]];
    for (let k = 0; k < i; k++) sum -= LU[i * n + k] * y[k];
    y[i] = sum;
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) sum -= LU[i * n + k] * y[k];
    const d = LU[i * n + i];
    y[i] = Math.abs(d) < 1e-30 ? 0 : sum / d;
  }
  return y;
}
