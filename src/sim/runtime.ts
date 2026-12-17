import { create } from 'zustand';
import { getDef } from '../parts';
import { useStore } from '../store';
import { BuzzerAudio } from './audio';
import { compile, toFirmware } from './compile';
import type { Firmware } from './mcu-api';
import type { FromWorker, ToWorker } from './worker';
import { useReadings, useTraces, useViews } from './traces';
import { invoke, isTauri } from '../lib/platform';

const SERIAL_LIMIT = 200_000;
const PLOT_POINTS = 600;

export interface PlotData {
  series: Map<string, number[]>;
  /** Bumped on every new sample so views know to redraw. */
  version: number;
}

interface SimState {
  running: boolean;
  compiling: boolean;
  speed: number;
  time: number;
  /** Circuit time step in seconds (0 when solving on events only). */
  step: number;
  states: Map<string, Record<string, number>>;
  log: string;
  logError: boolean;
  serial: Record<string, string>;
  plots: Record<string, PlotData>;
  bottomTab: 'serial' | 'plotter' | 'output';
  setBottomTab(tab: SimState['bottomTab']): void;
  clearSerial(boardId: string): void;
}

export const useSim = create<SimState>((set) => ({
  running: false,
  compiling: false,
  speed: 0,
  time: 0,
  step: 0,
  states: new Map(),
  log: '',
  logError: false,
  serial: {},
  plots: {},
  bottomTab: 'serial',
  setBottomTab: (bottomTab) => set({ bottomTab }),
  clearSerial: (id) =>
    set((s) => ({ serial: { ...s.serial, [id]: '' }, plots: { ...s.plots, [id]: { series: new Map(), version: 0 } } })),
}));

// Serial bytes arrive thousands of times per second; batch them per animation frame.
const pendingSerial = new Map<string, string>();
const lineBuffers = new Map<string, string>();

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const post = (msg: ToWorker) => worker.postMessage(msg);
// The desktop app has its own network bridge (packaged builds have no dev server to provide one).
if (isTauri)
  invoke<string>('net_bridge_url')
    .then((url) => post({ type: 'bridge', url }))
    .catch((e) => console.warn('network bridge unavailable:', e));
const audio = new BuzzerAudio();
let frameHandle = 0;
let running = false;
let awaitingFrame = false;

/** Parses Arduino Serial Plotter lines: "1 2 3", "a:1,b:2", "temp:21.5\ttarget:22". */
function plotLine(plot: PlotData, line: string) {
  const tokens = line.trim().split(/[\s,;]+/).filter(Boolean);
  let index = 0;
  let any = false;
  for (const tok of tokens) {
    const m = tok.match(/^(?:([^:]+):)?(-?\d*\.?\d+(?:e[-+]?\d+)?)$/i);
    if (!m) continue;
    const label = m[1] ?? `value ${index + 1}`;
    index++;
    let arr = plot.series.get(label);
    if (!arr) plot.series.set(label, (arr = []));
    arr.push(parseFloat(m[2]));
    if (arr.length > PLOT_POINTS) arr.shift();
    any = true;
  }
  if (any) plot.version++;
}

function flushSerial() {
  if (!pendingSerial.size) return;
  const { serial, plots } = useSim.getState();
  const nextSerial = { ...serial };
  const nextPlots = { ...plots };
  for (const [id, text] of pendingSerial) {
    const all = (nextSerial[id] ?? '') + text;
    nextSerial[id] = all.length > SERIAL_LIMIT ? all.slice(-SERIAL_LIMIT) : all;
    const plot = (nextPlots[id] ??= { series: new Map(), version: 0 });
    const lines = ((lineBuffers.get(id) ?? '') + text).split('\n');
    lineBuffers.set(id, lines.pop()!);
    for (const line of lines) plotLine(plot, line);
    nextPlots[id] = { ...plot };
  }
  pendingSerial.clear();
  useSim.setState({ serial: nextSerial, plots: nextPlots });
}

/** Asks the worker for one frame of readings per display frame (never more than one in flight). */
function requestFrame() {
  if (!running) return;
  if (!awaitingFrame) {
    awaitingFrame = true;
    post({ type: 'frame' });
  }
  frameHandle = requestAnimationFrame(requestFrame);
}

worker.onerror = (e) => console.error('Simulation worker failed:', e.message);

/** Board workers started for the simulation worker (sketches, Python, networking). */
const boardWorkers = new Map<number, Worker>();

worker.onmessage = (e: MessageEvent<FromWorker>) => {
  if (e.data.type === 'spawn-worker') {
    const { id, entry, data } = e.data;
    const w =
      entry === 'worker'
        ? new Worker(new URL('./hal/worker.ts', import.meta.url), { type: 'module' })
        : entry === 'py-worker'
          ? new Worker(new URL('./hal/py-worker.ts', import.meta.url), { type: 'module' })
          : new Worker(new URL('./hal/net-worker.ts', import.meta.url), { type: 'module' });
    w.postMessage(data, Object.values(data).filter((v): v is MessagePort => v instanceof MessagePort));
    boardWorkers.set(id, w);
    return;
  }
  if (e.data.type === 'terminate-worker') {
    boardWorkers.get(e.data.id)?.terminate();
    boardWorkers.delete(e.data.id);
    return;
  }
  if (e.data.type === 'error') {
    console.error('Simulation error:', e.data.message);
    const message = e.data.message;
    awaitingFrame = false;
    if (running) stopSimulation();
    useSim.setState((s) => ({ log: `${s.log}\nSimulation stopped: ${message}\n`, logError: true, bottomTab: 'output' }));
    return;
  }
  awaitingFrame = false;
  if (!running) return;
  const { speed, time, step } = e.data;
  const states = new Map(e.data.states);
  for (const [id, text] of e.data.serial) pendingSerial.set(id, (pendingSerial.get(id) ?? '') + text);
  flushSerial();
  useSim.setState({ states, speed, time, step });
  useReadings.setState({ states });
  if (e.data.traces.length || useTraces.getState().traces.size) useTraces.setState({ traces: new Map(e.data.traces) });
  if (e.data.views.length) {
    const views = new Map(useViews.getState().views);
    for (const [id, v] of e.data.views) views.set(id, v);
    useViews.setState({ views });
  }
  audio.update(useStore.getState().project, states);
};

/** Bumped by every stop, so a start whose compile finishes after the project was replaced or stopped is dropped. */
let startGeneration = 0;

export async function startSimulation() {
  if (useSim.getState().compiling) return;
  stopSimulation();
  const generation = startGeneration;
  const stale = () => {
    if (generation === startGeneration) return false;
    useSim.setState({ compiling: false });
    return true;
  };
  audio.resume();
  const project = useStore.getState().project;
  const boards = project.parts.filter((p) => getDef(p.type)?.board);
  const firmware: Record<string, Firmware> = {};
  let log = '';

  if (boards.length) {
    useSim.setState({ compiling: true, log: 'Compiling…\n', logError: false });
    for (const b of boards) {
      const spec = getDef(b.type)!.board!;
      if (spec.language === 'python') {
        // Python runs as written; errors show in the Serial Monitor.
        firmware[b.id] = { python: project.code[b.id] ?? spec.defaultCode };
        continue;
      }
      const res = await compile(project.code[b.id] ?? spec.defaultCode, spec.fqbn).catch((e) => ({
        ok: false,
        log: String(e),
      }));
      if (stale()) return;
      log +=`── ${b.id} (${spec.fqbn}) ──\n${res.log.trim()}\n\n`;
      const fw = res.ok ? toFirmware(res) : null;
      if (!fw) {
        useSim.setState({ compiling: false, log, logError: true, bottomTab: 'output' });
        return;
      }
      firmware[b.id] = fw;
    }
  }

  useSim.setState({ compiling: false, running: true, log, logError: false, serial: {}, plots: {} });
  lineBuffers.clear();
  pendingSerial.clear();
  running = true;
  awaitingFrame = false;
  post({ type: 'start', project: useStore.getState().project, firmware });
  frameHandle = requestAnimationFrame(requestFrame);
}

export function stopSimulation() {
  startGeneration++;
  running = false;
  post({ type: 'stop' });
  audio.stop();
  cancelAnimationFrame(frameHandle);
  useSim.setState({ running: false, states: new Map(), speed: 0, step: 0 });
  useReadings.setState({ states: new Map() });
  useTraces.setState({ traces: new Map() });
  useViews.setState({ views: new Map() });
}

export function sendSerial(boardId: string, text: string) {
  post({ type: 'serial', board: boardId, text });
}

// Live-edit: any change to the circuit while running updates the electrical model.
useStore.subscribe((s, prev) => {
  if (running && s.project !== prev.project) post({ type: 'project', project: s.project });
});
