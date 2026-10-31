// Speed check: Arduino PWM into an RC filter, watched by the scope (MCU + time-stepped circuit).
import { compileSketch } from './compiler.mjs';
import { getDef } from '../src/parts';
import { defaultProps } from '../src/parts/types';
import { Simulator } from '../src/sim/simulator';
import type { Project } from '../src/types';

const part = (id: string, type: string, x: number, props = {}) => ({ id, type, x, y: 0, rot: 0 as const, props: { ...defaultProps(getDef(type)!), ...props } });
const w = (id: string, a: string, ap: string, b: string, bp: string) => ({ id, from: { part: a, pin: ap }, to: { part: b, pin: bp }, points: [], color: '' });
const project: Project = {
  version: 1,
  parts: [part('uno', 'arduino-uno', 0), part('r', 'resistor', 400, { resistance: 1000 }), part('c', 'electrolytic', 800, { capacitance: 10e-6 }), part('scope', 'oscilloscope', 1200, { timeDiv: '0.002', trigLevel: 2.5 })],
  wires: [w('a', 'uno', '9', 'r', '1'), w('b', 'r', '2', 'c', '+'), w('c', 'c', '-', 'uno', 'GND.1'), w('d', 'scope', 'CH1', 'uno', '9'), w('e', 'scope', 'CH2', 'c', '+'), w('f', 'scope', 'GND', 'uno', 'GND.2')],
  code: {},
};
const res = await compileSketch('void setup(){ analogWrite(9, 128); } void loop(){}', 'arduino:avr:uno');
if (!res.ok) throw new Error(res.log);
const sim = new Simulator({ serial() {} });
sim.start(project, { uno: res.hex });
const t0 = performance.now();
sim.runFor(0.5);
sim.frame();
sim.runFor(0.2);
const { states } = sim.frame();
const secs = (performance.now() - t0) / 1000;
console.log(`time step ${(sim.stepSize * 1e6).toFixed(1)} µs, ${(0.7 / secs * 100).toFixed(0)}% of real time`);
console.log(`PWM frequency ${states.get('scope')!.ch1Freq.toFixed(0)} Hz (Uno pin 9 ≈ 490 Hz), filtered average ${states.get('c')!.v.toFixed(2)} V (≈ 2.51 V)`);
process.exit(0);
