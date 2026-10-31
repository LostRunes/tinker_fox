// Analogue sensor boards (sensors6) and lighting parts (leds2) against their datasheet numbers.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds = 0.02) => measure(circuit(build), seconds);
/** Reads a node voltage as the current through a 10 MΩ resistor to the supply's − rail. */
const probe = (add: Add, wire: Connect, id: string, node: string, ground: string) => {
  add(id, 'resistor', { resistance: 10e6 });
  wire(`${id}:1`, node);
  wire(`${id}:2`, ground);
};
const volts = (r: Awaited<ReturnType<typeof measure>>, id: string) => r(id, 'current') * 10e6;

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 3.3 });
    add('a', 'adxl335', { ax: 0.5, ay: -1, az: 1 });
    wire('a:VCC', 'psu:+');
    wire('a:GND', 'psu:-');
    probe(add, wire, 'px', 'a:X', 'psu:-');
    probe(add, wire, 'py', 'a:Y', 'psu:-');
  });
  check('ADXL335 X at +0.5 g, 3.3 V (V)', volts(r, 'px'), 1.65 + 0.165, 0.01);
  check('ADXL335 Y at −1 g (V)', volts(r, 'py'), 1.65 - 0.33, 0.01);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('g', 'enc-03', { rate: 100 });
    wire('g:VCC', 'psu:+');
    wire('g:GND', 'psu:-');
    probe(add, wire, 'p', 'g:OUT', 'psu:-');
  });
  check('ENC-03 at 100 °/s (V)', volts(r, 'p'), 1.417, 0.002);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('t', 'pressure-transducer', { pressure: 0.6, span: '1.2' });
    wire('t:VCC', 'psu:+');
    wire('t:GND', 'psu:-');
    probe(add, wire, 'p', 't:OUT', 'psu:-');
  });
  check('Pressure transducer at half scale (V)', volts(r, 'p'), 2.5, 0.01);
}

{
  // 24 V loop: supply → transmitter → receiver shunt → supply; receiver powered from 5 V.
  const r = await solve((add, wire) => {
    add('loop', 'power-supply', { voltage: 24 });
    add('vcc', 'power-supply', { voltage: 5 });
    add('tx', 'bp-801', { pressure: 3 });
    add('rx', 'current-loop-receiver');
    wire('loop:+', 'tx:+');
    wire('tx:-', 'rx:I+');
    wire('rx:I-', 'loop:-');
    wire('vcc:-', 'loop:-');
    wire('rx:VCC', 'vcc:+');
    wire('rx:GND', 'vcc:-');
    probe(add, wire, 'p', 'rx:VOUT', 'vcc:-');
  });
  check('BP-801 + 4–20 mA receiver at half scale (V)', volts(r, 'p'), 2.5, 0.02);
}

{
  const r = await solve((add, wire) => {
    add('tc', 'thermocouple-k', { temperature: 200 });
    probe(add, wire, 'p', 'tc:+', 'tc:-');
  });
  check('K thermocouple 200 °C vs 25 °C cold junction (mV)', volts(r, 'p') * 1000, 8.138 - 1.0, 0.005);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('lc', 'load-cell', { weight: 2500, capacity: '5' });
    wire('lc:E+', 'psu:+');
    wire('lc:E-', 'psu:-');
    probe(add, wire, 'p', 'lc:A+', 'lc:A-');
  });
  check('Load cell, half of 5 kg at 5 V excitation (mV)', volts(r, 'p') * 1000, 2.5, 0.02);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 3 });
    add('m', 'mpx10dp', { pressure: 10 });
    wire('m:VS', 'psu:+');
    wire('m:GND', 'psu:-');
    probe(add, wire, 'p', 'm:OUT+', 'm:OUT-');
  });
  check('MPX10DP full scale at 3 V (mV)', volts(r, 'p') * 1000, 35, 0.5);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('tl', 'traffic-light');
    wire('tl:G', 'psu:+');
    wire('tl:GND', 'psu:-');
  });
  check('Traffic light: green on, red off (mA)', `${(r('tl', 'G') * 1000).toFixed(0)} ${(r('tl', 'R') * 1000).toFixed(0)}`, '13 0');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('b', 'led-board-8');
    wire('b:VCC', 'psu:+');
    wire('b:D3', 'psu:-');
  });
  check('8-LED board: D3 pulled low lights it (mA)', r('b', 'D3') * 1000, 3.1, 0.2);
  check('8-LED board: D4 floating stays dark (mA)', r('b', 'D4') * 1000, 0, 0.01);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('l', 'laser-ky008');
    wire('l:S', 'psu:+');
    wire('l:-', 'psu:-');
  });
  check('KY-008 laser current at 5 V (mA)', r('l', 'current') * 1000, 33, 5);
}

{
  // Filament warm-up: the cold surge is ~10× the running current.
  const bulb: Build = (add, wire) => {
    add('psu', 'power-supply', { voltage: 3.8, limit: 5 });
    add('b', 'torch-bulb', { rating: '3.8' });
    wire('b:1', 'psu:+');
    wire('b:2', 'psu:-');
  };
  const cold = await solve(bulb, 0.002);
  const hot = await solve(bulb, 0.6);
  check('Torch bulb inrush at 2 ms (A)', cold('b', 'current'), 2.5, 1);
  check('Torch bulb running current (A)', hot('b', 'current'), 0.3, 0.01);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('s', 'led-strip-12v', { segments: 10 });
    wire('s:+', 'psu:+');
    wire('s:-', 'psu:-');
  });
  check('12 V strip, 10 segments (mA)', r('s', 'current') * 1000, 200, 25);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('r', 'resistor', { resistance: 5 });
    add('p', 'power-led', { watts: '1', color: 'white' });
    wire('psu:+', 'r:1');
    wire('r:2', 'p:A');
    wire('p:C', 'psu:-');
  });
  check('1 W LED from 5 V through 5 Ω (mA)', r('p', 'current') * 1000, 350, 40);
}

// Slew rate: a 100 kHz sine (0–10 V; the generator's amplitude is peak to peak) through a voltage follower
// into a peak detector (1 kΩ, diode, 1 µF). The sine needs 3.1 V/µs: the TL081 (13 V/µs) follows it to 10 V,
// while the LM741 (0.5 V/µs) turns it into a ±1.25 V triangle around 5 V.
// (The detector itself loses ~1.3 V: the diode drop plus partial charging at each crest.)
for (const [chip, peak, tol] of [['lm741', 5.25, 0.3], ['tl081', 8.7, 0.3]] as const) {
  const r = await solve((add, wire) => {
    add('p1', 'power-supply', { voltage: 15, limit: 5 });
    add('p2', 'power-supply', { voltage: 15, limit: 5 });
    wire('p1:-', 'p2:+');
    add('u', chip);
    wire('u:V+', 'p1:+');
    wire('u:V-', 'p2:-');
    add('fg', 'function-generator', { wave: 'sine', frequency: 100000, amplitude: 10, offset: 5 });
    wire('fg:OUT', 'u:IN+');
    wire('fg:COM', 'p1:-');
    wire('u:OUT', 'u:IN-');
    add('rs', 'resistor', { resistance: 1000 });
    add('d', '1n4148');
    add('c', 'electrolytic', { capacitance: 1e-6 });
    add('rl', 'resistor', { resistance: 100_000 });
    wire('u:OUT', 'rs:1');
    wire('rs:2', 'd:A');
    wire('d:K', 'c:+');
    wire('c:-', 'p1:-');
    wire('c:+', 'rl:1');
    wire('rl:2', 'p1:-');
  }, 0.03);
  check(`${chip.toUpperCase()} slew rate on a 100 kHz, 10 V sine (peak-detected V)`, r('c', 'v'), peak, tol);
}

// Output current limit: an LM358 follower at 3 V into 22 Ω can't deliver 136 mA; it stops at about 25 mA.
{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('u', 'lm358');
    wire('psu:+', 'u:VCC');
    wire('psu:-', 'u:GND');
    add('fg', 'function-generator', { wave: 'sine', frequency: 1, amplitude: 0.001, offset: 3 });
    wire('fg:OUT', 'u:IN1+');
    wire('fg:COM', 'psu:-');
    wire('u:OUT1', 'u:IN1-');
    add('rl', 'resistor', { resistance: 22 });
    wire('u:OUT1', 'rl:1');
    wire('rl:2', 'psu:-');
    add('dmm', 'multimeter');
    wire('dmm:V', 'u:OUT1');
    wire('dmm:COM', 'psu:-');
  }, 0.05);
  check('LM358 output current limit into 22 Ω (mA)', (r('dmm', 'v') / 22) * 1000, 27, 4);
}

// Gate capacitance: an IRFZ44N (Ciss 1.47 nF) switched by a 10 kHz 0–10 V square. Through 1 kΩ the gate
// follows (τ 1.5 µs), so the drain spends half the time high; through 100 kΩ (τ 147 µs) the gate settles
// near the 5 V average and the MOSFET stays on.
for (const [rg, want, tol] of [[1000, 6, 0.6], [100_000, 0.5, 0.5]] as const) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('q', 'irfz44n');
    add('rd', 'resistor', { resistance: 100 });
    wire('psu:+', 'rd:1');
    wire('rd:2', 'q:D');
    wire('q:S', 'psu:-');
    add('fg', 'function-generator', { wave: 'square', frequency: 10000, amplitude: 10, offset: 5 });
    add('rg', 'resistor', { resistance: rg });
    wire('fg:OUT', 'rg:1');
    wire('rg:2', 'q:G');
    wire('fg:COM', 'psu:-');
    add('dmm', 'multimeter');
    wire('dmm:V', 'q:D');
    wire('dmm:COM', 'psu:-');
  }, 0.02);
  check(`MOSFET gate capacitance through ${rg / 1000} kΩ: average drain voltage (V)`, r('dmm', 'v'), want, tol);
}

finish('analog 2');
