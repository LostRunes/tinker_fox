// Semiconductor and behavioural device models built on the MNA stamper.
import { type Element, type StepInfo, type Stamper, VT, at, bypass, pnjlim } from './solver';

const GJ = 1e-12; // junction leakage conductance, aids convergence

export interface BjtModel {
  is?: number;
  bf?: number;
  br?: number;
}

/** Bipolar transistor, Ebers–Moll transport model. */
export class BJT implements Element {
  nonlinear = true;
  private vbe = 0;
  private vbc = 0;
  private readonly is: number;
  private readonly bf: number;
  private readonly br: number;
  private readonly vcrit: number;
  private readonly sign: number;

  constructor(public c: number, public b: number, public e: number, pnp: boolean, model: BjtModel = {}) {
    this.is = model.is ?? 1e-14;
    this.bf = model.bf ?? 100;
    this.br = model.br ?? 1;
    this.sign = pnp ? -1 : 1;
    this.vcrit = VT * Math.log(VT / (Math.SQRT2 * this.is));
  }

  stamp(s: Stamper) {
    const { sign, is, bf, br } = this;
    const vb = s.v(this.b);
    let vbe = bypass(sign * (vb - s.v(this.e)), this.vbe);
    let vbc = bypass(sign * (vb - s.v(this.c)), this.vbc);
    const lbe = pnjlim(vbe, this.vbe, VT, this.vcrit);
    const lbc = pnjlim(vbc, this.vbc, VT, this.vcrit);
    if (lbe !== vbe || lbc !== vbc) s.limited = true;
    vbe = this.vbe = lbe;
    vbc = this.vbc = lbc;

    const ebe = Math.exp(Math.min(vbe / VT, 80));
    const ebc = Math.exp(Math.min(vbc / VT, 80));
    const gmf = (is / VT) * ebe;
    const gmr = (is / VT) * ebc;
    const gbe = gmf / bf + GJ;
    const gbc = gmr / br + GJ;
    const ic = is * (ebe - ebc) - (is / br) * (ebc - 1) - GJ * vbc;
    const ib = (is / bf) * (ebe - 1) + (is / br) * (ebc - 1) + GJ * (vbe + vbc);
    const Jc = [gmr + gbc, gmf - gmr - gbc, -gmf];
    const Jb = [-gbc, gbe + gbc, -gbe];
    const Je = [-Jc[0] - Jb[0], -Jc[1] - Jb[1], -Jc[2] - Jb[2]];
    s.device(
      [this.c, this.b, this.e],
      [sign * ic, sign * ib, -sign * (ic + ib)],
      [Jc, Jb, Je],
      [vb - sign * vbc, vb, vb - sign * vbe],
    );
  }

  /** Collector current (into C), for readouts. */
  collectorCurrent(v: Float64Array) {
    const { sign, is, br } = this;
    const vb = at(v, this.b);
    const ebe = Math.exp(Math.min((sign * (vb - at(v, this.e))) / VT, 80));
    const ebc = Math.exp(Math.min((sign * (vb - at(v, this.c))) / VT, 80));
    return sign * (is * (ebe - ebc) - (is / br) * (ebc - 1));
  }
}

export interface MosfetModel {
  vth: number;
  /** Transconductance parameter (A/V²). */
  k: number;
  lambda?: number;
  /** Input (gate) capacitance Ciss in farads. */
  ciss?: number;
}

/**
 * A parasitic capacitance (a MOSFET's gate): charged only while the circuit is time-stepped. It doesn't make a
 * circuit dynamic by itself, so a plain DC or event-driven circuit keeps its speed; when something else steps
 * time, a slow gate drive shows its charging delay. `state.v` persists across circuit rebuilds.
 */
export class ParasiticCapacitor implements Element {
  constructor(public a: number, public b: number, public farads: number, public state: { v: number }) {}
  stamp(s: Stamper) {
    if (!s.transient) return;
    const g = this.farads / s.dt;
    s.conductance(this.a, this.b, g);
    s.current(this.a, this.b, g * this.state.v);
  }
  accept(v: Float64Array, info: StepInfo) {
    // Operating points (and event-driven solves) keep it charged to the gate voltage they find.
    this.state.v = at(v, this.a) - at(v, this.b);
    void info;
  }
}

/** MOSFET, Shichman–Hodges (level 1) model, symmetric drain/source. */
/** SPICE3 FET gate-voltage limiting: bounds Newton steps around threshold so iterations settle. */
export function fetlim(vnew: number, vold: number, vto: number) {
  const vtsthi = Math.abs(2 * (vold - vto)) + 2;
  const vtstlo = vtsthi / 2 + 2;
  const vtox = vto + 3.5;
  const delv = vnew - vold;
  if (vold >= vto) {
    if (vold >= vtox) {
      if (delv <= 0) {
        if (vnew >= vtox) return -delv > vtstlo ? vold - vtstlo : vnew;
        return Math.max(vnew, vto + 2);
      }
      return delv >= vtsthi ? vold + vtsthi : vnew;
    }
    return delv <= 0 ? Math.max(vnew, vto - 0.5) : Math.min(vnew, vto + 4);
  }
  if (delv <= 0) return -delv > vtsthi ? vold - vtsthi : vnew;
  const vtemp = vto + 0.5;
  if (vnew <= vtemp) return delv > vtstlo ? vold + vtstlo : vnew;
  return vtemp;
}

export class Mosfet implements Element {
  nonlinear = true;
  private vgs = 0;
  private vgd = 0;
  private readonly sign: number;

  constructor(public d: number, public g: number, public s: number, pmos: boolean, public model: MosfetModel) {
    this.sign = pmos ? -1 : 1;
  }

  /**
   * Symmetric square-law channel: Id = k/2·[(Vgs−Vth)₊² − (Vgd−Vth)₊²]·(1 + λ|Vds|). It covers
   * cut-off, linear, saturation and reverse conduction without switching drain and source, so
   * Newton iterations stay smooth when a device is reverse-biased (e.g. BSS138 level shifters).
   */
  stamp(st: Stamper) {
    const { sign } = this;
    const { vth, k } = this.model;
    const lambda = this.model.lambda ?? 0.01;
    const vg = st.v(this.g);
    let vgs = bypass(sign * (vg - st.v(this.s)), this.vgs);
    let vgd = bypass(sign * (vg - st.v(this.d)), this.vgd);
    const limit = (vnew: number, vold: number) => {
      const v = fetlim(vnew, vold, vth);
      if (v !== vnew) st.limited = true;
      return v;
    };
    vgs = limit(vgs, this.vgs);
    vgd = limit(vgd, this.vgd);
    this.vgs = vgs;
    this.vgd = vgd;
    const a = Math.max(0, vgs - vth);
    const b = Math.max(0, vgd - vth);
    const vds = vgs - vgd;
    const f = 1 + lambda * Math.abs(vds);
    const core = (k / 2) * (a * a - b * b);
    const id = core * f;
    const sl = core * lambda * Math.sign(vds);
    const dA = k * a * f + sl; // ∂Id/∂Vgs
    const dB = -k * b * f - sl; // ∂Id/∂Vgd
    // In node voltages (the polarity sign cancels): ∂/∂Vd = −dB, ∂/∂Vg = dA + dB, ∂/∂Vs = −dA.
    const Jd = [-dB, dA + dB, -dA];
    const vs0 = st.v(this.s);
    const vg0 = vs0 + sign * vgs;
    st.device(
      [this.d, this.g, this.s],
      [sign * id, 0, -sign * id],
      [Jd, [0, 0, 0], [-Jd[0], -Jd[1], -Jd[2]]],
      [vg0 - sign * vgd, vg0, vs0],
    );
    st.conductance(this.d, this.s, 1e-9);
  }
}

export interface OpAmpModel {
  gain?: number;
  rout?: number;
  /** How close the output can swing to each rail. */
  headroomHigh?: number;
  headroomLow?: number;
  /** Slew rate (V/s): how fast the output can move (LM358 0.3 V/µs, TL08x 13 V/µs). */
  slew?: number;
  /** Gain-bandwidth product (Hz), default 1 MHz. */
  gbw?: number;
  /** Output short-circuit current (A), default 25 mA. */
  iMax?: number;
}

/** Behavioural op-amp: high-gain, rail-limited (tanh) output stage with a slew-rate limit. */
export class OpAmp implements Element {
  nonlinear = true;
  /** Previous tanh argument, for step limiting. */
  private u = 0;
  /** Internal output voltage at the last stamp, and at the last accepted step (for the slew limit). */
  private vo = NaN;
  private voAccepted = NaN;
  constructor(
    public inP: number,
    public inN: number,
    public out: number,
    public vPos: number,
    public vNeg: number,
    public model: OpAmpModel = {},
  ) {}

  stamp(s: Stamper) {
    const gain = this.model.gain ?? 1e5;
    const rout = this.model.rout ?? 10;
    const hi = s.v(this.vPos) - (this.model.headroomHigh ?? 1.5);
    const lo = s.v(this.vNeg) + (this.model.headroomLow ?? 0.05);
    if (hi - lo < 0.1) {
      // Unpowered: output just leaks to the negative rail.
      s.conductance(this.out, this.vNeg, 1e-6);
      this.u = 0;
      return;
    }
    const mid = (hi + lo) / 2;
    const half = (hi - lo) / 2;
    const vp = s.v(this.inP);
    let vn: number;
    let vo: number;
    let dvo: number;
    if (s.transient && Number.isFinite(this.voAccepted)) {
      // Time steps: a dominant-pole amplifier (open-loop gain, gain-bandwidth product) integrated by
      // backward Euler, its output moving no faster than the slew rate and staying within the rails.
      vn = s.v(this.inN);
      const k = s.dt * ((2 * Math.PI * (this.model.gbw ?? 1e6)) / gain);
      vo = (this.voAccepted + k * gain * (vp - vn)) / (1 + k);
      dvo = (k * gain) / (1 + k);
      const step = (this.model.slew ?? Infinity) * s.dt;
      if (vo > this.voAccepted + step) {
        vo = this.voAccepted + step;
        dvo = 0;
      } else if (vo < this.voAccepted - step) {
        vo = this.voAccepted - step;
        dvo = 0;
      }
      if (vo > hi || vo < lo) {
        vo = vo > hi ? hi : lo;
        dvo = 0;
      }
      this.u = Math.atanh(Math.max(-0.999999, Math.min(0.999999, (vo - mid) / half)));
    } else {
      // Operating points: the static transfer, a rail-limited (tanh) high-gain stage.
      let u = (gain * (vp - s.v(this.inN))) / half;
      // Limit jumps into saturation (like junction limiting); the allowed step grows
      // geometrically so comparators still saturate within a few iterations.
      const du = u - this.u;
      if (Math.abs(du) > 2 && Math.abs(u) > 2) {
        u = this.u + Math.sign(du) * Math.min(Math.abs(du), Math.max(2, Math.abs(this.u)));
        s.limited = true;
      }
      this.u = u;
      vn = vp - (u * half) / gain;
      const th = Math.tanh(u);
      vo = mid + half * th;
      dvo = Math.max(gain * (1 - th * th), gain * 1e-6);
    }
    this.vo = vo;
    const vout = s.v(this.out);
    // Output current is drawn from V+ when sourcing and returned to V− when sinking. In time steps it is
    // limited (smoothly) at ±iMax as in real op-amps, with a weak path beyond so Newton keeps the loop's
    // sensitivity; operating points start from a cold guess, so they keep the plain output resistance.
    let g = 1 / rout;
    let iOut = (vout - vo) * g;
    if (s.transient) {
      const iMax = this.model.iMax ?? 0.025;
      const t = Math.tanh(iOut / iMax);
      const gWeak = 1 / (200 * rout);
      iOut = iMax * t + (vout - vo) * gWeak;
      // In saturation the tangent is nearly flat and Newton would overshoot; the secant (never shallower for
      // this concave curve) lands it back on the output instead.
      g = Math.max((1 - t * t) / rout + gWeak, Math.abs(vout - vo) > 1e-9 ? iOut / (vout - vo) : 0);
    }
    const rail = iOut < 0 ? this.vPos : this.vNeg;
    const row = [g, -dvo * g, dvo * g, 0];
    s.device(
      [this.out, this.inP, this.inN, rail],
      [iOut, 0, 0, -iOut],
      [row, [0, 0, 0, 0], [0, 0, 0, 0], row.map((x) => -x)],
      [vout, vp, vn, s.v(rail)],
    );
  }

  accept(_v: Float64Array, info: StepInfo) {
    // Time steps carry the slewing output forward; operating points only set where it starts.
    if (info.transient || !Number.isFinite(this.voAccepted)) this.voAccepted = this.vo;
  }
}

/** NE555 timer: internal divider, two comparators, flip-flop, output and discharge. */
export class Timer555 implements Element {
  dynamic = true;
  constructor(
    public pins: { gnd: number; trig: number; out: number; reset: number; ctrl: number; thr: number; dis: number; vcc: number },
    public mid: number,
    public state: { q: boolean },
  ) {}

  stamp(s: Stamper) {
    const p = this.pins;
    s.conductance(p.vcc, p.ctrl, 1 / 5000);
    s.conductance(p.ctrl, this.mid, 1 / 5000);
    s.conductance(this.mid, p.gnd, 1 / 5000);
    s.conductance(p.vcc, p.gnd, 1 / 2000); // quiescent supply current
    s.conductance(p.vcc, p.reset, 1 / 100_000); // weak pull-up so a floating RESET doesn't hold it off
    if (this.state.q) s.source(p.vcc, p.out, 1.7, 10);
    else {
      s.source(p.out, p.gnd, 0.1, 10);
      s.conductance(p.dis, p.gnd, 1 / 10);
    }
  }

  accept(v: Float64Array) {
    const p = this.pins;
    const g = at(v, p.gnd);
    const ctrl = at(v, p.ctrl) - g;
    if (at(v, p.vcc) - g < 2) this.state.q = false;
    else if (at(v, p.reset) - g < 0.7) this.state.q = false;
    else if (at(v, p.trig) - g < ctrl / 2) this.state.q = true;
    else if (at(v, p.thr) - g > ctrl) this.state.q = false;
  }
}

/** Linear regulator: holds OUT at `vref` above REF (GND or ADJ), limited by dropout; can't sink. */
export class Regulator implements Element {
  nonlinear = true;
  constructor(
    public vin: number,
    public ref: number,
    public out: number,
    public vref: number,
    public dropout: number,
    public quiescent = 0.005,
  ) {}

  stamp(s: Stamper) {
    const g = 20;
    const vi = s.v(this.vin);
    const vr = s.v(this.ref);
    const vo = s.v(this.out);
    const regulating = vr + this.vref < vi - this.dropout;
    const target = regulating ? vr + this.vref : vi - this.dropout;
    let i = g * (target - vo);
    let J = regulating ? [0, g, -g] : [g, 0, -g];
    if (i < 0) {
      i = 0;
      J = [0, 0, 0];
    }
    s.device(
      [this.vin, this.ref, this.out],
      [i, 0, -i],
      [J, [0, 0, 0], [-J[0], -J[1], -J[2]]],
      [vi, vr, vo],
    );
    if (this.quiescent > 0 && vi - vr > 0.5) s.current(this.ref, this.vin, this.quiescent);
    s.conductance(this.out, this.ref, 1e-6);
  }
}

/** Bench supply: constant voltage until the current limit, then constant current. */
export class BenchSupply implements Element {
  nonlinear = true;
  cc = false;
  private static readonly G = 100;
  constructor(public plus: number, public minus: number, public volts: number, public limit: number) {}

  /** Output current and its slope (−dI/dV) at a terminal voltage: constant voltage behind 10 mΩ, rounding
   *  smoothly into the current limit. The slope never drops below limit/volts (the line to zero current at the
   *  set voltage), so a cold Newton start that sees a short lands near the set voltage instead of far past it. */
  private curve(vdiff: number): [number, number] {
    const G = BenchSupply.G;
    if (this.limit <= 0 || vdiff >= this.volts) return [G * (this.volts - vdiff), G];
    const t = Math.tanh((G * (this.volts - vdiff)) / this.limit);
    return [this.limit * t, Math.max(G * (1 - t * t), this.limit / Math.max(this.volts, 0.1))];
  }

  stamp(s: Stamper) {
    const vdiff = s.v(this.plus) - s.v(this.minus);
    const [i, g] = this.curve(vdiff);
    this.cc = i > 0.99 * this.limit;
    // A weak tie of the − terminal to earth, as a real supply has, gives a floating circuit (one coupled only
    // through an optocoupler or a transformer) a reference, so its solution is well conditioned.
    s.conductance(this.minus, -1, 1e-6);
    // Norton equivalent of the linearised curve: I(v) ≈ i − g·(v − vdiff).
    s.current(this.plus, this.minus, i + g * vdiff);
    s.conductance(this.plus, this.minus, g);
  }

  output(v: Float64Array) {
    return this.curve(at(v, this.plus) - at(v, this.minus))[0];
  }
}

export type Waveform = 'sine' | 'square' | 'triangle' | 'sawtooth';

export function waveValue(wave: Waveform, phase: number, duty: number) {
  switch (wave) {
    case 'square':
      return phase < duty ? 1 : -1;
    case 'triangle':
      return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    case 'sawtooth':
      return 2 * phase - 1;
    default:
      return Math.sin(2 * Math.PI * phase);
  }
}

/** Function generator output with 50 Ω source impedance. */
export class FunctionGenerator implements Element {
  dynamic = true;
  maxDt: number;
  constructor(
    public out: number,
    public com: number,
    public wave: Waveform,
    public freq: number,
    public vpp: number,
    public offset: number,
    public duty: number,
  ) {
    this.maxDt = 1 / (Math.max(freq, 1e-3) * 200);
  }

  value(t: number) {
    const phase = (t * this.freq) % 1;
    return this.offset + (this.vpp / 2) * waveValue(this.wave, phase, this.duty);
  }

  stamp(s: Stamper) {
    s.source(this.out, this.com, this.value(s.t), 50);
  }
}

export type { StepInfo };

/**
 * Ratiometric output: holds OUT at `fraction` of the supply (VCC − REF) through a
 * small output resistance, like the analogue output of most sensor modules.
 */
export class Ratiometric implements Element {
  constructor(
    public out: number,
    public ref: number,
    public vcc: number,
    public fraction: number,
    public rout = 100,
  ) {}
  stamp(s: Stamper) {
    // i(out→device) = g·((vout − vref) − f·(vcc − vref))
    const g = 1 / this.rout;
    const f = this.fraction;
    const vo = s.v(this.out);
    const vr = s.v(this.ref);
    const vc = s.v(this.vcc);
    const i = g * (vo - vr - f * (vc - vr));
    const row = [g, -g + g * f, -g * f];
    s.device([this.out, this.ref, this.vcc], [i, -i, 0], [row, row.map((x) => -x), [0, 0, 0]], [vo, vr, vc]);
  }
}

/** Brushed DC motor: winding resistance, back-EMF and rotor inertia (time-stepped). */
export class DCMotor implements Element {
  dynamic = true;
  private dt = 0;
  constructor(
    public a: number,
    public b: number,
    public ohms: number,
    /** Back-EMF / torque constant (V·s/rad). */
    public k: number,
    public inertia: number,
    public friction: number,
    public state: { w: number; angle: number },
  ) {}
  stamp(s: Stamper) {
    const g = 1 / this.ohms;
    this.dt = s.dt;
    s.conductance(this.a, this.b, g);
    s.current(this.a, this.b, g * this.k * this.state.w);
  }
  current(v: Float64Array) {
    return (at(v, this.a) - at(v, this.b) - this.k * this.state.w) / this.ohms;
  }
  accept(v: Float64Array, info: StepInfo) {
    if (!info.transient) return;
    const torque = this.k * this.current(v) - this.friction * this.state.w;
    this.state.w += (torque / this.inertia) * this.dt;
    this.state.angle = (this.state.angle + this.state.w * this.dt) % (Math.PI * 2);
  }
}

/**
 * Switch-mode DC-DC converter (behavioural, power-conserving): OUT is regulated to
 * `set` (limited by topology), and the input draws P_out / efficiency.
 */
export class DCDC implements Element {
  nonlinear = true;
  private iIn = 0;
  constructor(
    public vin: number,
    public gnd: number,
    public vout: number,
    public set: number,
    public mode: 'buck' | 'boost' | 'buck-boost',
    public efficiency = 0.88,
    public vinMin = 3,
  ) {}

  target(vi: number) {
    if (vi < this.vinMin) return 0;
    if (this.mode === 'buck') return Math.min(this.set, vi - 1.2);
    if (this.mode === 'boost') return Math.max(this.set, vi - 0.4);
    return this.set;
  }

  stamp(s: Stamper) {
    const vi = s.v(this.vin) - s.v(this.gnd);
    const t = this.target(vi);
    const rout = 0.005;
    s.conductance(this.vin, this.gnd, 1e-4); // quiescent draw
    if (t <= 0) {
      s.conductance(this.vout, this.gnd, 1e-6);
      this.iIn = 0;
      return;
    }
    s.source(this.vout, this.gnd, t, rout);
    // The input is a constant-power load: a positive conductance drawing P_out / η at the
    // present input voltage. Updated each Newton iteration, it converges without overshoot.
    const vo = Math.max(0, s.v(this.vout) - s.v(this.gnd));
    const pOut = Math.max(0, vo * ((t - vo) / rout));
    const pIn = pOut / this.efficiency;
    const v = Math.max(vi, 0.5);
    const g = Math.min(1e3, pIn / (v * v));
    s.conductance(this.vin, this.gnd, g);
    this.iIn = g * Math.max(vi, 0);
  }

  inputCurrent() {
    return this.iIn;
  }
}
