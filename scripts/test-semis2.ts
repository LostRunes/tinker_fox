// Discrete semiconductors from semis2: every BJT switches and amplifies, the Darlingtons, MOSFETs,
// diodes, the bridge rectifier and the phototransistor behave like their datasheets.
import { getDef } from '../src/parts';
import { SEMIS_2 } from '../src/parts/semis2';
import { defaultProps } from '../src/parts/types';
import { Simulator } from '../src/sim/simulator';
import type { PartInstance, Project, Wire } from '../src/types';

type Add = (id: string, type: string, props?: Record<string, unknown>) => void;
type Link = (a: string, b: string) => void;
function circuit(build: (add: Add, wire: Link) => void): Project {
  const parts: PartInstance[] = [];
  const wires: Wire[] = [];
  const add: Add = (id, type, props = {}) => {
    const def = getDef(type);
    if (!def) throw new Error(`unknown part ${type}`);
    parts.push({ id, type, x: parts.length * 400, y: 0, rot: 0, props: { ...defaultProps(def), ...props } });
  };
  const wire: Link = (a, b) => {
    const [pa, ...ra] = a.split(':');
    const [pb, ...rb] = b.split(':');
    wires.push({ id: `w${wires.length}`, from: { part: pa, pin: ra.join(':') }, to: { part: pb, pin: rb.join(':') }, points: [], color: '' });
  };
  build(add, wire);
  return { version: 1, parts, wires, code: {} };
}

/** Settles a DC circuit and returns its probe readings. */
function solve(build: (add: Add, wire: Link) => void) {
  const sim = new Simulator({ serial() {} });
  sim.start(circuit(build), {});
  sim.runFor(0.01);
  const { states } = sim.frame();
  sim.stop();
  return (id: string, key: string) => states.get(id)?.[key] ?? NaN;
}

let failures = 0;
function within(name: string, got: number, lo: number, hi: number) {
  const ok = got >= lo && got <= hi;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(46)} got ${got.toPrecision(4).padStart(10)}  want ${lo.toPrecision(3)}…${hi.toPrecision(3)}`);
}

/** Common-emitter stage from a 5 V supply: base resistor rb, 1 kΩ collector load. Returns |load current|. */
function stage(type: string, pnp: boolean, rb: number) {
  const r = solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('q', type);
    add('rb', 'resistor', { resistance: rb });
    add('rc', 'resistor', { resistance: 1000 });
    const [rail, ret] = pnp ? ['psu:-', 'psu:+'] : ['psu:+', 'psu:-'];
    wire('q:E', ret);
    wire('rb:1', rail);
    wire('rb:2', 'q:B');
    wire('rc:1', rail);
    wire('rc:2', 'q:C');
  });
  return Math.abs(r('rc', 'current'));
}

const types = new Set(SEMIS_2.map((d) => d.type));
const bjts = SEMIS_2.filter((d) => /(NPN|PNP), pins/.test(d.description ?? '') && d.type !== 'tip122');
for (const d of bjts) {
  const pnp = d.description!.includes('PNP');
  // 10 kΩ base drive saturates every part into the 1 kΩ load (≈ 4.8 mA).
  within(`${d.type} saturated switch (mA)`, stage(d.type, pnp, 10_000) * 1000, 4.5, 5);
  // 1 MΩ base drive (≈ 4.3 µA) leaves it in the active region: Ic = β·Ib, well short of saturation.
  within(`${d.type} active region (mA)`, stage(d.type, pnp, 1e6) * 1000, 0.05, 2);
}
within('2n3904 gain at Ib ≈ 4.3 µA (mA)', stage('2n3904', false, 1e6) * 1000, 0.75, 0.95);
within('tip122 Darlington saturated (mA)', stage('tip122', false, 10_000) * 1000, 3.8, 4.5);

for (const t of ['bs170', 'irf520', 'irf740', 'irf840', 'stp55nf06']) {
  const at = (vg: number) =>
    solve((add, wire) => {
      add('psu', 'power-supply', { voltage: 10 });
      add('g', 'power-supply', { voltage: vg });
      add('m', t);
      add('rd', 'resistor', { resistance: 1000 });
      wire('psu:+', 'rd:1');
      wire('rd:2', 'm:D');
      wire('m:S', 'psu:-');
      wire('g:-', 'psu:-');
      wire('g:+', 'm:G');
    })('rd', 'current') * 1000;
  within(`${t} off at Vgs = 0 (mA)`, at(0), -0.01, 0.01);
  within(`${t} on at Vgs = 10 V (mA)`, at(10), 9.5, 10);
}

for (const [t, vf] of [['1n5822', 0.3], ['bat85', 0.35], ['10a10', 0.65], ['1n34a', 0.3]] as const) {
  const r = solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('d', t);
    add('r', 'resistor', { resistance: 1000 });
    wire('psu:+', 'd:A');
    wire('d:K', 'r:1');
    wire('r:2', 'psu:-');
  });
  // ≈ 4.3 mA through 1 kΩ: the forward drop sets the rest.
  within(`${t} forward drop at ~4 mA (V)`, 5 - r('r', 'current') * 1000, vf - 0.15, vf + 0.2);
}

for (const flip of [false, true]) {
  const r = solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('br', 'bridge-rectifier');
    add('load', 'resistor', { resistance: 1000 });
    wire(flip ? 'psu:-' : 'psu:+', 'br:AC1');
    wire(flip ? 'psu:+' : 'psu:-', 'br:AC2');
    wire('br:+', 'load:1');
    wire('load:2', 'br:-');
  });
  within(`bridge rectifier output, ${flip ? 'reversed' : 'forward'} input (mA)`, r('load', 'current') * 1000, 10.2, 11);
}

for (const [lux, lo, hi] of [[0, -0.001, 0.001], [1000, 0.3, 0.5]] as const) {
  const r = solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('pt', 'l14f1', { lux });
    add('r', 'resistor', { resistance: 10_000 });
    wire('psu:+', 'r:1');
    wire('r:2', 'pt:C');
    wire('pt:E', 'psu:-');
  });
  within(`l14f1 collector current at ${lux} lx (mA)`, r('r', 'current') * 1000, lo, hi);
}

if (!types.has('tip122') || bjts.length < 20) {
  failures++;
  console.log(`FAIL  expected 20 BJTs and the TIP122, found ${bjts.length}`);
}
console.log(failures ? `\n${failures} semis2 check(s) failed` : '\nAll semis2 checks passed');
process.exit(failures ? 1 : 0);
