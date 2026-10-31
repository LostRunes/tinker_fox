// Splits simulation time between the circuit solver and the CPU emulator (PWM + RC + scope).
import { compileSketch } from './compiler.mjs';
import { getDef } from '../src/parts';
import { defaultProps } from '../src/parts/types';
import { Simulator } from '../src/sim/simulator';
import { CircuitSolver } from '../src/sim/solver';
const part = (id: string, type: string, x: number, props = {}) => ({ id, type, x, y: 0, rot: 0 as const, props: { ...defaultProps(getDef(type)!), ...props } });
const w = (id: string, a: string, ap: string, b: string, bp: string) => ({ id, from: { part: a, pin: ap }, to: { part: b, pin: bp }, points: [], color: '' });
const project = { version: 1 as const, parts: [part('uno', 'arduino-uno', 0), part('r', 'resistor', 400, { resistance: 1000 }), part('c', 'electrolytic', 800, { capacitance: 10e-6 }), part('scope', 'oscilloscope', 1200, { timeDiv: '0.002', trigLevel: 2.5 })],
  wires: [w('a', 'uno', '9', 'r', '1'), w('b', 'r', '2', 'c', '+'), w('c', 'c', '-', 'uno', 'GND.1'), w('d', 'scope', 'CH1', 'uno', '9'), w('e', 'scope', 'CH2', 'c', '+'), w('f', 'scope', 'GND', 'uno', 'GND.2')], code: {} };
const res = await compileSketch('void setup(){ analogWrite(9, 128); } void loop(){}', 'arduino:avr:uno');
let solveMs = 0, solves = 0;
const orig = CircuitSolver.prototype.solve;
CircuitSolver.prototype.solve = function (info) { const t = performance.now(); const r = orig.call(this, info); solveMs += performance.now() - t; solves++; return r; };
const sim = new Simulator({ serial() {} });
sim.start(project, { uno: res.hex! });
const t0 = performance.now();
sim.runFor(0.5);
const total = performance.now() - t0;
console.log(`total ${total.toFixed(0)} ms for 0.5 s sim; circuit solve ${solveMs.toFixed(0)} ms over ${solves} steps (${(solveMs / solves * 1000).toFixed(2)} µs/step); rest (AVR + bookkeeping) ${(total - solveMs).toFixed(0)} ms`);
process.exit(0);
