// Headless checks of analog parts and instruments against textbook values.
import { getDef } from '../src/parts';
import { defaultProps } from '../src/parts/types';
import { Simulator } from '../src/sim/simulator';
import type { PartInstance, Project, Wire } from '../src/types';

function circuit(build: (add: (id: string, type: string, props?: Record<string, unknown>) => void, wire: (a: string, b: string) => void) => void): Project {
  const parts: PartInstance[] = [];
  const wires: Wire[] = [];
  const add = (id: string, type: string, props = {}) => {
    const def = getDef(type);
    if (!def) throw new Error(`unknown part ${type}`);
    // Spread parts out so no pins coincide by accident.
    parts.push({ id, type, x: parts.length * 400, y: 0, rot: 0, props: { ...defaultProps(def), ...props } });
  };
  const wire = (a: string, b: string) => {
    const [pa, ...ra] = a.split(':');
    const [pb, ...rb] = b.split(':');
    wires.push({ id: `w${wires.length}`, from: { part: pa, pin: ra.join(':') }, to: { part: pb, pin: rb.join(':') }, points: [], color: '' });
  };
  build(add, wire);
  return { version: 1, parts, wires, code: {} };
}

/** Runs for `seconds`, then averages readings over the final `window`. */
function measure(project: Project, seconds: number, window = 0.001) {
  const sim = new Simulator({ serial() {} });
  sim.start(project, {});
  sim.runFor(seconds - window);
  sim.frame();
  sim.runFor(window);
  const { states } = sim.frame();
  sim.stop();
  return (id: string, key: string) => states.get(id)?.[key] ?? NaN;
}

let failures = 0;
function check(name: string, got: number, want: number, tol: number) {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(44)} got ${got.toPrecision(4).padStart(9)}  want ${want.toPrecision(4)} ±${tol}`);
}

// 1. RC charging: 5 V through 1 kΩ into 100 µF; after one time constant Vc = 63.2 %.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('r', 'resistor', { resistance: 1000 });
      add('c', 'electrolytic', { capacitance: 100e-6 });
      wire('psu:+', 'r:1');
      wire('r:2', 'c:+');
      wire('c:-', 'psu:-');
    }),
    0.1,
    0.0002,
  );
  check('RC charge at t = τ (V)', r('c', 'v'), 5 * (1 - Math.exp(-1)), 0.03);
}

// 2. 555 astable: f = 1 / (ln2 · (R1 + 2·R2) · C).
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('u', 'ne555');
      add('r1', 'resistor', { resistance: 1000 });
      add('r2', 'resistor', { resistance: 10000 });
      add('c', 'capacitor', { capacitance: 100e-9 });
      add('scope', 'oscilloscope', { timeDiv: '0.0005', trigLevel: 2.5 });
      wire('psu:+', 'u:VCC');
      wire('psu:+', 'u:RESET');
      wire('psu:-', 'u:GND');
      wire('psu:+', 'r1:1');
      wire('r1:2', 'u:DIS');
      wire('u:DIS', 'r2:1');
      wire('r2:2', 'u:THR');
      wire('u:THR', 'u:TRIG');
      wire('u:THR', 'c:1');
      wire('c:2', 'psu:-');
      wire('scope:CH1', 'u:OUT');
      wire('scope:GND', 'psu:-');
    }),
    0.5,
    0.2,
  );
  check('555 astable frequency (Hz)', r('scope', 'ch1Freq'), 1 / (Math.LN2 * 21000 * 100e-9), 15);
}

// 3. LM358 non-inverting amplifier: Vin = 12·1k/11k, gain = 1 + 22k/10k.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 12 });
      add('u', 'lm358');
      add('ra', 'resistor', { resistance: 10000 });
      add('rb', 'resistor', { resistance: 1000 });
      add('rf', 'resistor', { resistance: 22000 });
      add('rg', 'resistor', { resistance: 10000 });
      add('dmm', 'multimeter');
      wire('psu:+', 'u:VCC');
      wire('psu:-', 'u:GND');
      wire('psu:+', 'ra:1');
      wire('ra:2', 'u:IN1+');
      wire('u:IN1+', 'rb:1');
      wire('rb:2', 'psu:-');
      wire('u:OUT1', 'rf:1');
      wire('rf:2', 'u:IN1-');
      wire('u:IN1-', 'rg:1');
      wire('rg:2', 'psu:-');
      wire('dmm:V', 'u:OUT1');
      wire('dmm:COM', 'psu:-');
    }),
    0.01,
  );
  check('LM358 non-inverting amp output (V)', r('dmm', 'v'), (12 / 11) * 3.2, 0.01);
}

// 4. BC547 low-side switch driving a red LED through 220 Ω.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('q', 'bc547');
      add('rb', 'resistor', { resistance: 1000 });
      add('rl', 'resistor', { resistance: 220 });
      add('led', 'led');
      wire('psu:+', 'rb:1');
      wire('rb:2', 'q:B');
      wire('q:E', 'psu:-');
      wire('psu:+', 'rl:1');
      wire('rl:2', 'led:A');
      wire('led:C', 'q:C');
    }),
    0.01,
  );
  check('BC547-switched LED current (A)', r('led', 'current'), 0.0135, 0.001);
}

// 5. 7805 regulator from 9 V into a 100 Ω load.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 9 });
      add('u', '7805');
      add('rl', 'resistor', { resistance: 100 });
      add('dmm', 'multimeter');
      wire('psu:+', 'u:IN');
      wire('psu:-', 'u:GND');
      wire('u:OUT', 'rl:1');
      wire('rl:2', 'psu:-');
      wire('dmm:V', 'u:OUT');
      wire('dmm:COM', 'psu:-');
    }),
    0.01,
  );
  check('7805 output (V)', r('dmm', 'v'), 5, 0.01);
  check('Supply current incl. 5 mA quiescent (A)', r('psu', 'i'), 0.055, 0.002);
}

// 6. Function generator: 1 kHz, 4 Vpp sine → RMS = 1.414 V; scope measures frequency.
{
  const r = measure(
    circuit((add, wire) => {
      add('fg', 'function-generator', { frequency: 1000, amplitude: 4, wave: 'sine' });
      add('dmm', 'multimeter', { mode: 'acv' });
      add('scope', 'oscilloscope', { trigLevel: 0 });
      wire('dmm:V', 'fg:OUT');
      wire('dmm:COM', 'fg:COM');
      wire('scope:CH1', 'fg:OUT');
      wire('scope:GND', 'fg:COM');
    }),
    0.2,
    0.1,
  );
  const rms = Math.sqrt(r('dmm', 'v2') - r('dmm', 'v') ** 2);
  check('Function generator AC RMS (V)', rms, 2 / Math.SQRT2, 0.01);
  check('Scope frequency readout (Hz)', r('scope', 'ch1Freq'), 1000, 15);
}

// 7. 5.1 V Zener fed from 12 V through 1 kΩ.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 12 });
      add('r', 'resistor', { resistance: 1000 });
      add('z', 'zener', { vz: 5.1 });
      add('dmm', 'multimeter');
      wire('psu:+', 'r:1');
      wire('r:2', 'z:K');
      wire('z:A', 'psu:-');
      wire('dmm:V', 'z:K');
      wire('dmm:COM', 'z:A');
    }),
    0.01,
  );
  check('Zener clamp voltage (V)', r('dmm', 'v'), 5.15, 0.15);
}

// 8. IRFZ44N switching a 100 Ω load at 12 V with Vgs = 6 V: almost all 12 V across the load.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 12 });
      add('q', 'irfz44n');
      add('rl', 'resistor', { resistance: 100 });
      add('g1', 'resistor', { resistance: 10000 });
      add('g2', 'resistor', { resistance: 10000 });
      add('dmm', 'multimeter');
      wire('psu:+', 'rl:1');
      wire('rl:2', 'q:D');
      wire('q:S', 'psu:-');
      wire('psu:+', 'g1:1');
      wire('g1:2', 'q:G');
      wire('q:G', 'g2:1');
      wire('g2:2', 'psu:-');
      wire('dmm:V', 'q:D');
      wire('dmm:COM', 'q:S');
    }),
    0.01,
  );
  check('IRFZ44N Vds when on (V)', r('dmm', 'v'), 0.06, 0.06);
}

// 9. Bench supply current limit: 5 V set, 0.1 A limit, 10 Ω load → CC at 1 V.
{
  const r = measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5, limit: 0.1 });
      add('rl', 'resistor', { resistance: 10 });
      wire('psu:+', 'rl:1');
      wire('rl:2', 'psu:-');
    }),
    0.01,
  );
  check('Supply in CC mode: output (V)', r('psu', 'v'), 1, 0.01);
  check('Supply in CC mode: CC flag', r('psu', 'cc'), 1, 0);
}

// 10. Multimeter resistance mode across 4.7 kΩ.
{
  const r = measure(
    circuit((add, wire) => {
      add('rx', 'resistor', { resistance: 4700 });
      add('dmm', 'multimeter', { mode: 'ohm' });
      wire('dmm:V', 'rx:1');
      wire('dmm:COM', 'rx:2');
    }),
    0.01,
  );
  const vm = r('dmm', 'vm');
  check('Ohmmeter reading (Ω)', (1000 * vm) / (1 - vm), 4700, 1);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll analog checks passed');
process.exit(failures ? 1 : 0);
