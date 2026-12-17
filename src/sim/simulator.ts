import { getDef } from '../parts';
import type { BoardSpec, ElecContext, McuPin, ProbeOptions } from '../parts/types';
import type { Project } from '../types';
import { type Firmware, type I2CHandler, type McuRunner, PinMode, createMcu } from './mcu';
import { buildNetlist, pinKey } from './netlist';
import { Recorder } from './recorder';
import { CircuitSolver, type Element, type Stamper, at } from './solver';
import { type LogicElement, isLogic } from './logic';
import { type DeviceElement, type DeviceHost, isDevice } from './device';
import type { Trace } from './traces';

const PIN_R_OUT = 25; // ATmega328P output driver resistance (Ω)
const PIN_R_PULLUP = 35_000;
const PIN_R_PULLDOWN = 50_000;
const SLICE_SECONDS = 0.0005;
/** Slice for several MCUs in one circuit: bounds the skew between boards. */
const MULTI_BOARD_SLICE = 10e-6;
/** Work per loop turn before yielding to incoming messages. */
const WORK_BUDGET_MS = 12;
const MAX_CACHE = 512;
/** Default time step when the circuit needs time stepping. */
const DEFAULT_DT = 10e-6;
const MIN_DT = 50e-9;
/** Step used right after a logic output changes (about one gate delay). */
const GATE_DELAY = 50e-9;
/** Logic re-evaluations allowed per event before treating the circuit as oscillating. */
const MAX_SETTLE = 64;

/** Drives a circuit node from an MCU pin according to its current mode. */
class McuPinElement implements Element {
  /** Last logic level fed back to the CPU; null until first evaluated. */
  high: boolean | null = null;
  constructor(
    readonly runner: McuRunner,
    readonly pin: McuPin,
    readonly node: number,
    readonly vcc: number,
  ) {}
  state() {
    return this.runner.pinMode(this.pin);
  }
  stamp(s: Stamper) {
    switch (this.state()) {
      case PinMode.High:
        s.source(this.node, -1, this.vcc, PIN_R_OUT);
        break;
      case PinMode.Low:
        s.conductance(this.node, -1, 1 / PIN_R_OUT);
        break;
      case PinMode.PullUp:
        s.source(this.node, -1, this.vcc, PIN_R_PULLUP);
        break;
      case PinMode.PullDown:
        s.conductance(this.node, -1, 1 / PIN_R_PULLDOWN);
        break;
      case PinMode.Analog:
        s.source(this.node, -1, this.runner.outputVolts?.(this.pin) ?? 0, PIN_R_OUT);
        break;
    }
  }
}

interface Probe {
  part: string;
  name: string;
  fn: (v: Float64Array) => number;
  opts?: ProbeOptions;
  last: number;
  lastT: number;
  acc: number;
  max: number;
  edges: number;
  wasHigh: boolean;
  /** Rolling frequency measurement: edges and time since the last update. */
  edgeAcc: number;
  edgeSpan: number;
  freq: number;
}

interface Board {
  id: string;
  spec: BoardSpec;
  runner: McuRunner;
  lastTx: number;
  lastRx: number;
  /** Devices listening on each hardware UART's TX line. */
  uartListeners: ((byte: number) => void)[][];
}

interface Circuit {
  solver: CircuitSolver;
  /** True when the circuit must be time-stepped rather than solved on events. */
  dynamic: boolean;
  dt: number;
  mcuPins: McuPinElement[];
  adcPins: { runner: McuRunner; channel: number; node: number }[];
  probes: Probe[];
  recorders: Recorder[];
  logic: LogicElement[];
  views: { part: string; fn: () => { version: number } & Record<string, unknown> }[];
}

const emptyCircuit = (): Circuit => ({
  solver: new CircuitSolver(0, []),
  dynamic: false,
  dt: DEFAULT_DT,
  mcuPins: [],
  adcPins: [],
  probes: [],
  recorders: [],
  logic: [],
  views: [],
});

export interface SimCallbacks {
  serial(boardId: string, byte: number): void;
  /** The run loop hit an exception (a board's emulator faulted…); the simulation has stopped. */
  error?(message: string): void;
}

export interface Frame {
  states: Map<string, Record<string, number>>;
  traces: Map<string, Trace>;
  /** Device views that changed since the previous frame. */
  views: Map<string, Record<string, unknown>>;
}

export class Simulator {
  running = false;
  speed = 1;
  /** Simulated seconds since start. */
  time = 0;
  private boards: Board[] = [];
  private circuit: Circuit = emptyCircuit();
  private cache = new Map<string, Float64Array>();
  private partState = new Map<string, Record<string, object>>();
  private lastKey = '';
  private evaluating = false;
  private frameStart = 0;
  private lastReal = 0;
  /** Override for the next time step (after a logic change). */
  private nextDt: number | null = null;
  /** Timed device events when no MCU clock is available, sorted by time. */
  private queue: { t: number; fn: () => void }[] = [];
  private viewVersions = new Map<string, number>();
  private devices: DeviceElement[] = [];

  /** Services offered to behavioural devices. */
  private readonly host: DeviceHost = {
    now: () => (this.boards.length ? this.boards[0].runner.seconds : this.time),
    schedule: (delay, fn) => {
      const board = this.boards[0];
      if (board) board.runner.schedule(delay, fn);
      else {
        const ev = { t: this.time + delay, fn };
        const i = this.queue.findIndex((q) => q.t > ev.t);
        if (i < 0) this.queue.push(ev);
        else this.queue.splice(i, 0, ev);
      }
    },
    invalidate: () => {
      if (this.circuit.dynamic) {
        // End the current CPU slice here so the next step happens at this instant.
        for (const b of this.boards) b.runner.pinsChanged = true;
        this.nextDt = this.nextDt ?? MIN_DT;
      } else this.evaluate();
    },
  };
  private channel = new MessageChannel();

  constructor(private cb: SimCallbacks) {
    this.channel.port1.onmessage = () => this.tick();
  }

  get stepSize() {
    return this.circuit.dynamic ? this.circuit.dt : 0;
  }

  /** Starts simulating; `firmware` maps board ids to compiled images (a string is Intel HEX). */
  start(project: Project, firmware: Record<string, Firmware | string>) {
    this.stop();
    for (const part of project.parts) {
      const spec = getDef(part.type)?.board;
      const raw = firmware[part.id];
      if (!spec || !raw) continue;
      const runner = createMcu(spec, typeof raw === 'string' ? { hex: raw } : raw);
      if (!runner) continue;
      const board: Board = { id: part.id, spec, runner, lastTx: -1, lastRx: -1, uartListeners: runner.serials.map(() => []) };
      runner.serials.forEach((port, i) => {
        port.onByte = (byte) => {
          if (i === 0) {
            board.lastTx = runner.seconds;
            this.cb.serial(part.id, byte);
          }
          for (const l of board.uartListeners[i]) l(byte);
        };
      });
      const notice = (text: string) => {
        for (const ch of `
[${text}]
`) this.cb.serial(part.id, ch.charCodeAt(0));
      };
      if ('onLog' in runner) runner.onLog = notice;
      if ('onListening' in runner) runner.onListening = (port, url) => notice(`Web server on port ${port}: open ${url}`);
      runner.onPinChange(() => {
        runner.pinsChanged = true;
        this.evaluate();
      });
      this.boards.push(board);
    }
    this.running = true;
    this.time = 0;
    this.lastReal = performance.now();
    this.frameStart = 0;
    this.rebuild(project);
    // Boards that load asynchronously (sketch workers) must be up before time starts moving:
    // a browser worker can't finish starting while this thread blocks waiting for it.
    const loading = this.boards.map((b) => b.runner.ready).filter((p): p is Promise<void> => !!p);
    const run = ++this.runId;
    if (!loading.length) this.channel.port2.postMessage(0);
    else
      Promise.all(loading).then(() => {
        if (this.runId !== run || !this.running) return;
        this.lastReal = performance.now();
        this.channel.port2.postMessage(0);
      });
  }
  private runId = 0;

  stop() {
    this.running = false;
    for (const b of this.boards) b.runner.dispose?.();
    this.boards = [];
    this.circuit = emptyCircuit();
    this.cache.clear();
    this.partState.clear();
    this.queue = [];
    this.viewVersions.clear();
    for (const d of this.devices) d.detach?.();
    this.devices = [];
  }

  sendSerial(boardId: string, text: string) {
    const board = this.boards.find((b) => b.id === boardId);
    if (!board) return;
    board.lastRx = board.runner.seconds;
    board.runner.serials[0]?.send(new TextEncoder().encode(text));
  }

  /** Rebuilds the electrical model after any edit to the circuit. */
  rebuild(project: Project) {
    if (!this.running) return;
    const netlist = buildNetlist(project);
    const nodeOfNet = new Map<number, number>();
    let n = 0;
    const nodeFor = (net: number | undefined) => {
      if (net === undefined) return n++;
      if (netlist.ground.has(net)) return -1;
      let idx = nodeOfNet.get(net);
      if (idx === undefined) {
        idx = n++;
        nodeOfNet.set(net, idx);
      }
      return idx;
    };
    const t = this.time;
    const elements: Element[] = [];
    const probes: Probe[] = [];
    const mcuPins: McuPinElement[] = [];
    const adcPins: Circuit['adcPins'] = [];
    const scopes: { part: string; config: import('../parts/types').ScopeConfig }[] = [];
    const views: Circuit['views'] = [];
    const liveParts = new Set<string>();
    /** Per part: header-less pins (on-board wiring) and their nodes. */
    const hiddenNodes = new Map<string, Map<string, number>>();

    for (const part of project.parts) {
      const def = getDef(part.type);
      if (!def) continue;
      liveParts.add(part.id);
      let store = this.partState.get(part.id);
      if (!store) this.partState.set(part.id, (store = {}));
      // Pins with no header (e.g. a Pico's GP25 LED) get one stable node inside the part.
      const hidden = new Map<string, number>();
      hiddenNodes.set(part.id, hidden);
      const pinNode = (pin: string) => {
        const net = netlist.net.get(pinKey(part.id, pin));
        if (net !== undefined) return nodeFor(net);
        let idx = hidden.get(pin);
        if (idx === undefined) hidden.set(pin, (idx = n++));
        return idx;
      };
      const ctx: ElecContext = {
        node: pinNode,
        internal: () => n++,
        add: (el) => elements.push(el),
        probe: (name, fn, opts) =>
          probes.push({ part: part.id, name, fn, opts, last: 0, lastT: t, acc: 0, max: 0, edges: 0, wasHigh: false, edgeAcc: 0, edgeSpan: 0, freq: 0 }),
        state: <T extends object>(key: string, init: () => T) => (store[key] ??= init()) as T,
        scope: (config) => scopes.push({ part: part.id, config }),
        view: (fn) => views.push({ part: part.id, fn }),
      };
      def.electrical?.(ctx, part);

      const board = this.boards.find((b) => b.id === part.id);
      if (!board || !def.board) continue;
      for (const [pinId, pin] of Object.entries(def.board.pins)) {
        const net = netlist.net.get(pinKey(part.id, pinId));
        // Skip unconnected pins unless the board itself loads them (e.g. D13's LED).
        if (net === undefined ? !hidden.has(pinId) : netlist.members.get(net)!.length < 2 && !nodeOfNet.has(net)) continue;
        const el = new McuPinElement(board.runner, pin, pinNode(pinId), def.board.vcc);
        mcuPins.push(el);
        elements.push(el);
        if (pin.adc !== undefined) adcPins.push({ runner: board.runner, channel: pin.adc, node: el.node });
      }
      for (const [pinId, channel] of Object.entries(def.board.adcOnly ?? {})) {
        const net = netlist.net.get(pinKey(part.id, pinId));
        if (net === undefined || netlist.members.get(net)!.length < 2) continue;
        adcPins.push({ runner: board.runner, channel, node: nodeFor(net) });
      }
    }
    for (const id of this.partState.keys()) if (!liveParts.has(id)) this.partState.delete(id);

    // Devices get host services; bus devices join the board whose bus pins they're wired to.
    for (const old of this.devices) old.detach?.();
    const devices = elements.filter((e): e is DeviceElement => isDevice(e));
    this.devices = devices;
    for (const d of devices) d.attach(this.host);
    for (const d of devices) {
      d.mux?.setChildren(d.mux.buses.map((b) => devices.filter((c) => c !== d && c.i2c && c.bus?.i2c?.sda === b.sda && c.bus.i2c.scl === b.scl)));
    }
    for (const board of this.boards) {
      const part = project.parts.find((p) => p.id === board.id)!;
      // Bus pins may be header-less (an on-board display or radio): use the node the board wired them to.
      const node = (pin: string) => {
        const net = netlist.net.get(pinKey(part.id, pin));
        return net !== undefined ? nodeFor(net) : (hiddenNodes.get(part.id)?.get(pin) ?? nodeFor(undefined));
      };
      if (board.spec.i2c) {
        const sda = node(board.spec.i2c.sda);
        const scl = node(board.spec.i2c.scl);
        attachI2C(board.runner, devices.filter((d) => d.i2c && d.bus?.i2c?.sda === sda && d.bus.i2c.scl === scl));
      }
      board.uartListeners = board.runner.serials.map(() => []);
      for (const d of devices) d.uart?.uartAttach(null);
      (board.spec.uart ?? []).forEach((pins, i) => {
        if (!pins || i >= board.runner.serials.length) return;
        const tx = node(pins.tx);
        const rx = node(pins.rx);
        for (const d of devices) {
          if (!d.uart || !d.bus?.uart) continue;
          if (d.bus.uart.rx === tx) board.uartListeners[i].push((b) => d.uart!.uartReceive(b));
          if (d.bus.uart.tx === rx) d.uart.uartAttach((bytes) => board.runner.serials[i].send(bytes));
        }
      });
      if (board.spec.spi) {
        const mosi = node(board.spec.spi.mosi);
        const sck = node(board.spec.spi.sck);
        attachSPI(board.runner, devices.filter((d) => d.spi && d.bus?.spi?.mosi === mosi && d.bus.spi.sck === sck));
      }
      if (board.runner.setI2S) {
        // I²S pins are chosen by the sketch, so route each block by the GPIO numbers it names.
        const gpioNode = new Map<number, number>();
        for (const [id, pin] of Object.entries(board.spec.pins)) gpioNode.set(pin.bit, node(id));
        const find = (sd: number, bck: number) =>
          devices.find((d) => d.i2s && d.powered !== false && d.bus?.i2s?.sd === gpioNode.get(sd) && (bck < 0 || d.bus?.i2s?.bck === gpioNode.get(bck)));
        board.runner.setI2S({
          write: (b, samples) => find(b.sd, b.bck)?.i2s?.i2sWrite?.(samples, b.channels, b.rate, b.t),
          read: (b) => find(b.sd, b.bck)?.i2s?.i2sRead?.(b.frames, b.channels, b.rate, b.t) ?? null,
        });
      }
      if (board.runner.setCamera) {
        // A camera is found by the SCCB GPIOs the driver names, or (−1, −1) by the board's CSI connector.
        const gpioNode = new Map<number, number>();
        for (const [id, pin] of Object.entries(board.spec.pins)) gpioNode.set(pin.bit, node(id));
        const csi = node('CSI');
        const find = (sda: number, scl: number) =>
          devices.find(
            (d) =>
              d.camera &&
              d.powered !== false &&
              (sda < 0 ? d.bus?.camera?.csi === csi : d.bus?.camera?.sda === gpioNode.get(sda) && d.bus?.camera?.scl === gpioNode.get(scl)),
          );
        // Bluetooth LE: every powered advertiser in the circuit is in range of a scanning board.
        board.runner.setBle?.({
          scan: () => {
            const ads = devices.filter((d) => d.ble && d.powered !== false).map((d) => d.ble!.bleAdvert()).filter((a) => a !== null);
            const out = [ads.length];
            for (const a of ads) out.push(...a.addr, a.rssi & 0xff, a.payload.length, ...a.payload);
            return new Uint8Array(out);
          },
        });
        // Screens hang off the board's HDMI (0) or DSI (1) connector pin.
        const links = [node('HDMI'), node('DSI')];
        const screen = (link: number) => devices.find((d) => d.display && d.powered !== false && d.bus?.display?.link === links[link]);
        board.runner.setDisplay?.({
          size: (link) => screen(link)?.display?.displaySize() ?? null,
          draw: (link, cmds) => screen(link)?.display?.displayDraw(cmds),
          events: (link) => screen(link)?.display?.displayEvents() ?? [],
        });
        board.runner.setCamera({
          probe: (sda, scl) => find(sda, scl)?.camera?.cameraId().pid ?? -1,
          capture: (sda, scl, w, h, format, quality, t, settings) => find(sda, scl)?.camera?.cameraFrame(w, h, format, quality, t, settings) ?? null,
        });
      }
    }

    // Keep accumulated readings and scope history for parts that still exist.
    const oldProbes = new Map(this.circuit.probes.map((p) => [`${p.part}/${p.name}`, p]));
    for (const p of probes) {
      const prev = oldProbes.get(`${p.part}/${p.name}`);
      if (prev) Object.assign(p, { ...prev, fn: p.fn, opts: p.opts });
    }
    const oldRecorders = new Map(this.circuit.recorders.map((r) => [r.part, r]));
    const recorders = scopes.map(({ part, config }) => {
      const old = oldRecorders.get(part);
      if (old && old.config.window === config.window && old.config.channels.length === config.channels.length) {
        old.config = config;
        return old;
      }
      return new Recorder(part, config);
    });

    const dynamic = elements.some((e) => e.dynamic);
    let dt = DEFAULT_DT;
    for (const e of elements) if (e.maxDt) dt = Math.min(dt, e.maxDt);
    for (const r of recorders) dt = Math.min(dt, r.config.window / 1000);
    dt = Math.max(dt, MIN_DT);

    const solver = new CircuitSolver(n, elements);
    // Start from the previous solution, unless it went non-finite (it would poison every nonlinear part).
    if (this.circuit.solver.n === n && this.circuit.solver.x.every(Number.isFinite)) solver.x.set(this.circuit.solver.x);
    this.circuit = { solver, dynamic, dt, mcuPins, adcPins, probes, recorders, logic: elements.filter(isLogic), views };
    this.cache.clear();
    this.lastKey = '\0';
    if (dynamic) this.step();
    else this.evaluate();
    // Logic that oscillated during the first evaluation switched the circuit to time steps.
    if (this.circuit.dynamic && !dynamic) this.step();
  }

  /** Event mode: re-solves when an MCU pin changes mode (solutions cached per pin and logic state). */
  private evaluate() {
    const c = this.circuit;
    if (this.evaluating || c.dynamic) return;
    this.evaluating = true;
    try {
      let v: Float64Array | undefined;
      let settled = false;
      for (let i = 0; i < MAX_SETTLE; i++) {
        let key = '';
        for (const p of c.mcuPins) {
          const st = p.state();
          key += st === PinMode.Analog ? `a${p.runner.outputVolts?.(p.pin).toFixed(3)};` : st;
        }
        for (const l of c.logic) key += l.signature();
        if (key === this.lastKey && i === 0) return;
        this.lastKey = key;
        v = this.cache.get(key);
        if (!v) {
          v = c.solver.solve({ t: this.time, dt: 0, transient: false }).slice();
          if (this.cache.size >= MAX_CACHE) this.cache.clear();
          this.cache.set(key, v);
        }
        if (!this.runLogic(v)) {
          settled = true;
          break;
        }
      }
      // Logic that never settles (e.g. a ring oscillator) needs real time steps.
      if (!settled && c.logic.length) {
        c.dynamic = true;
        return;
      }
      this.observe(v!, this.boards.length ? Math.max(...this.boards.map((b) => b.runner.seconds)) : this.time);
    } finally {
      this.evaluating = false;
    }
  }

  private runLogic(v: Float64Array) {
    let changed = false;
    for (const l of this.circuit.logic) if (l.update(v)) changed = true;
    return changed;
  }

  /** Time-step mode: advances the circuit by `dt` to the current time. */
  private step(dt = this.circuit.dt) {
    const v = this.circuit.solver.solve({ t: this.time, dt, transient: true });
    if (this.runLogic(v)) this.nextDt = GATE_DELAY;
    this.observe(v, this.time);
  }

  /** Updates readings, feeds voltages back into MCU inputs, records scopes. */
  private observe(v: Float64Array, t: number) {
    const c = this.circuit;
    for (const p of c.probes) {
      const val = p.fn(v);
      p.acc += p.last * (t - p.lastT);
      p.last = val;
      p.lastT = t;
      p.max = Math.max(p.max, Math.abs(val));
      if (p.opts?.edges !== undefined) {
        const high = val > p.opts.edges;
        if (high && !p.wasHigh) p.edges++;
        p.wasHigh = high;
      }
    }
    for (const p of c.mcuPins) {
      const st = p.state();
      if (st === PinMode.High || st === PinMode.Low || st === PinMode.Analog) continue;
      const volts = at(v, p.node);
      const threshold = p.high === null ? 0.5 : p.high ? 0.3 : 0.6;
      const high = volts > p.vcc * threshold;
      if (high !== p.high) {
        p.high = high;
        p.runner.setInput(p.pin, high);
      }
    }
    for (const a of c.adcPins) a.runner.setAnalog(a.channel, Math.max(0, at(v, a.node)));
    for (const r of c.recorders) r.record(t, v);
  }

  /** Advances simulated time to `target`, stopping early at the real-time `deadline`. */
  private advance(target: number, deadline = Infinity) {
    const c = this.circuit;
    if (c.dynamic) {
      // Lockstep: run the CPUs for one circuit step, then solve. A step ends early at the
      // exact instruction where an MCU pin changes, so short pulses are never missed.
      let i = 0;
      while (this.time < target && this.circuit === c) {
        let next = this.time + (this.nextDt ?? c.dt);
        this.nextDt = null;
        if (!this.boards.length && this.queue.length) next = Math.min(next, Math.max(this.queue[0].t, this.time + MIN_DT));
        for (const b of this.boards) {
          b.runner.runUntil(next, true);
          next = Math.min(next, b.runner.seconds);
        }
        const dt = next - this.time;
        if (dt <= 0) continue;
        this.time = next;
        this.step(dt);
        if (!this.boards.length) this.runQueue(this.time);
        if ((++i & 63) === 0 && performance.now() > deadline) break;
      }
    } else if (this.boards.length > 1) {
      // Several MCUs talking to each other: a pin change on one board reaches the others at
      // their current time, so keep the boards within a short slice of each other (like the
      // dynamic lockstep) or edges arrive up to a whole slice early or late.
      let i = 0;
      while (this.time < target && this.circuit === c) {
        const next = Math.min(this.time + MULTI_BOARD_SLICE, target);
        for (const b of this.boards) b.runner.runUntil(next);
        this.time = next;
        if ((++i & 255) === 0 && performance.now() > deadline) break;
      }
    } else if (this.boards.length) {
      while (this.time < target && performance.now() < deadline) {
        const next = Math.min(this.time + SLICE_SECONDS, target);
        for (const b of this.boards) b.runner.runUntil(next);
        this.time = next;
      }
    } else {
      this.runQueue(target);
      this.time = target;
    }
  }

  /** Fires queued device events up to `until` (used when no MCU clock exists). */
  private runQueue(until: number) {
    while (this.queue.length && this.queue[0].t <= until) {
      const ev = this.queue.shift()!;
      this.time = Math.max(this.time, ev.t);
      ev.fn();
    }
  }

  /** Runs synchronously for `seconds` of simulated time (tests and fast-forward). */
  runFor(seconds: number) {
    const end = this.time + seconds;
    while (this.time < end - 1e-12) this.advance(Math.min(end, this.time + 0.01));
  }

  private tick() {
    if (!this.running) return;
    const now = performance.now();
    const realDt = Math.min((now - this.lastReal) / 1000, 0.05);
    this.lastReal = now;
    const start = this.time;
    try {
      this.advance(start + realDt, now + WORK_BUDGET_MS);
    } catch (err) {
      // Runs from a MessagePort handler, outside the worker's own error handling: without this the loop
      // would just stop while the app still shows "running".
      this.running = false;
      this.cb.error?.(err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err));
      return;
    }
    if (realDt > 0) this.speed = this.speed * 0.9 + ((this.time - start) / realDt) * 0.1;
    this.channel.port2.postMessage(0);
  }

  /** Time-averaged readings and scope traces since the previous frame. */
  frame(): Frame {
    const t = this.time;
    const span = t - this.frameStart;
    const states = new Map<string, Record<string, number>>();
    const get = (id: string) => {
      let s = states.get(id);
      if (!s) states.set(id, (s = {}));
      return s;
    };
    for (const p of this.circuit.probes) {
      const s = get(p.part);
      const acc = p.acc + p.last * (t - p.lastT);
      s[p.name] = span > 1e-12 ? acc / span : p.last;
      s[p.name + 'Max'] = Math.max(p.max, Math.abs(p.last));
      if (p.opts?.edges !== undefined) {
        // Update after ≥20 edges or 0.25 s so readouts are steady but still responsive.
        p.edgeAcc += p.edges;
        p.edgeSpan += span;
        if (p.edgeAcc >= 20 || p.edgeSpan >= 0.25) {
          p.freq = p.edgeSpan > 0 ? p.edgeAcc / p.edgeSpan : 0;
          p.edgeAcc = 0;
          p.edgeSpan = 0;
        }
        s[p.name + 'Freq'] = p.freq;
      }
      p.acc = 0;
      p.lastT = t;
      p.max = Math.abs(p.last);
      p.edges = 0;
    }
    for (const b of this.boards) {
      const s = get(b.id);
      s.tx = t - b.lastTx < 0.05 && b.lastTx >= 0 ? 1 : 0;
      s.rx = t - b.lastRx < 0.05 && b.lastRx >= 0 ? 1 : 0;
      s.on = 1;
    }
    const traces = new Map<string, Trace>();
    for (const r of this.circuit.recorders) {
      r.hold(t);
      const tr = r.trace(t);
      if (tr) traces.set(r.part, tr);
    }
    const views = new Map<string, Record<string, unknown>>();
    for (const v of this.circuit.views) {
      const data = v.fn();
      if (this.viewVersions.get(v.part) === data.version) continue;
      this.viewVersions.set(v.part, data.version);
      views.set(v.part, data);
    }
    this.frameStart = t;
    return { states, traces, views };
  }
}

/** Routes a board's hardware I²C to devices by address. */
function attachI2C(runner: McuRunner, devices: DeviceElement[]) {
  let target: DeviceElement | undefined;
  const handler: I2CHandler = {
    start: () => {},
    stop: () => {
      target?.i2c?.i2cStop?.();
      target = undefined;
    },
    connect: (addr, write) => {
      target = devices.find((d) => d.powered !== false && d.i2c!.addresses().includes(addr));
      target?.i2c?.i2cStart?.(addr, write);
      return Boolean(target);
    },
    write: (value) => (target ? target.i2c!.i2cWrite(value) : false),
    read: (ack) => (target ? target.i2c!.i2cRead(ack) : 0xff),
  };
  runner.setI2C(handler);
}

/** Routes a board's hardware SPI to whichever device is selected. */
function attachSPI(runner: McuRunner, devices: DeviceElement[]) {
  runner.setSPI((value) => {
    const dev = devices.find((d) => d.spi!.spiSelected());
    return dev ? dev.spi!.spiTransfer(value) : 0xff;
  });
}
