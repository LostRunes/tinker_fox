// Headless check: compiles the starter sketch, simulates it, and prints LED currents.
import { compileSketch } from './compiler.mjs';
import { useStore } from '../src/store';
import { Simulator } from '../src/sim/simulator';

const project = useStore.getState().project;
const res = await compileSketch(project.code.uno, 'arduino:avr:uno');
if (!res.ok) throw new Error(res.log);
let serial = '';
const sim = new Simulator({ serial: (_id, b) => (serial += String.fromCharCode(b)) });
sim.start(project, { uno: res.hex });
const t0 = performance.now();
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 200));
  const f = sim.frame().states;
  const ma = (x?: number) => ((x ?? 0) * 1000).toFixed(2).padStart(6);
  console.log(`t=${sim.time.toFixed(2)}s  led1=${ma(f.get('led1')?.current)}mA  L=${ma(f.get('uno')?.ledL)}mA  r1=${ma(f.get('r1')?.current)}mA`);
}
console.log(`speed: ${(sim.time / ((performance.now() - t0) / 1000) * 100).toFixed(0)}% of real time`);
console.log('serial:', JSON.stringify(serial));
process.exit(0);
