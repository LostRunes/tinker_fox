// Shared helpers for headless simulator tests.
import { compileSketch } from './compiler.mjs';
import { toFirmware } from '../src/sim/compile';
import type { Firmware } from '../src/sim/mcu-api';
import { getDef } from '../src/parts';
import { defaultProps } from '../src/parts/types';
import { Simulator } from '../src/sim/simulator';
import type { PartInstance, Project, Wire } from '../src/types';

export type Add = (id: string, type: string, props?: Record<string, unknown>) => void;
export type Connect = (a: string, b: string) => void;

/** Builds a project from parts and "part:pin" wires; parts are spaced so pins never touch by accident. */
export function circuit(build: (add: Add, wire: Connect) => void, code: Record<string, string> = {}): Project {
  const parts: PartInstance[] = [];
  const wires: Wire[] = [];
  build(
    (id, type, props = {}) => {
      const def = getDef(type);
      if (!def) throw new Error(`unknown part ${type}`);
      if (parts.some((p) => p.id === id)) throw new Error(`duplicate part id ${id}`);
      parts.push({ id, type, x: parts.length * 400, y: 0, rot: 0, props: { ...defaultProps(def), ...props } });
    },
    (a, b) => {
      const [pa, ...ra] = a.split(':');
      const [pb, ...rb] = b.split(':');
      wires.push({ id: `w${wires.length}`, from: { part: pa, pin: ra.join(':') }, to: { part: pb, pin: rb.join(':') }, points: [], color: '' });
    },
  );
  return { version: 1, parts, wires, code };
}

/** Compiles every board's sketch, runs for `seconds`, and returns readings averaged over the final `window`. */
export async function measure(project: Project, seconds: number, window = 0.001, input?: { board: string; text: string; at: number }) {
  const firmware: Record<string, Firmware> = {};
  for (const p of project.parts) {
    const spec = getDef(p.type)?.board;
    if (!spec) continue;
    if (spec.language === 'python') {
      firmware[p.id] = { python: project.code[p.id] ?? spec.defaultCode };
      continue;
    }
    const res = await compileSketch(project.code[p.id] ?? spec.defaultCode, spec.fqbn);
    if (!res.ok) throw new Error(res.log);
    firmware[p.id] = toFirmware(res)!;
  }
  let serial = '';
  const perBoard = new Map<string, string>();
  const sim = new Simulator({
    serial: (id, b) => {
      const c = String.fromCharCode(b);
      serial += c;
      perBoard.set(id, (perBoard.get(id) ?? '') + c);
    },
  });
  sim.start(project, firmware);
  if (input) {
    // Typed into the Serial Monitor at `input.at` seconds.
    sim.runFor(input.at);
    sim.sendSerial(input.board, input.text);
  }
  sim.runFor(Math.max(0, seconds - window - (input?.at ?? 0)));
  const views = new Map(sim.frame().views);
  sim.runFor(window);
  const last = sim.frame();
  for (const [id, v] of last.views) views.set(id, v);
  const { states } = last;
  const dynamic = sim.stepSize > 0;
  sim.stop();
  const read = (id: string, key: string) => states.get(id)?.[key] ?? NaN;
  return Object.assign(read, { serial: (board?: string) => (board ? (perBoard.get(board) ?? '') : serial), dynamic, view: (id: string) => views.get(id) as Record<string, any> | undefined });
}

let failures = 0;
export function check(name: string, got: number | string, want: number | string, tol = 0) {
  const ok = typeof want === 'number' ? Math.abs((got as number) - want) <= tol : got === want;
  if (!ok) failures++;
  const show = (x: number | string) => (typeof x === 'number' ? x.toPrecision(4) : x);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(48)} got ${String(show(got)).padStart(10)}  want ${show(want)}${typeof want === 'number' && tol ? ` ±${tol}` : ''}`);
}

export function finish(label: string) {
  console.log(failures ? `\n${failures} ${label} check(s) failed` : `\nAll ${label} checks passed`);
  // Worker terminations (API-level boards) finish asynchronously; exiting mid-teardown can crash
  // Node with SIGSEGV, so give them a moment before leaving.
  setTimeout(() => process.exit(failures ? 1 : 0), 300);
}
