// Snap Circuits blocks: lamp and LED circuits, a transistor switch, the sound ICs and an RC charge.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, seconds: number, window = 0.05) => measure(circuit(build), seconds, window);

// Project 1: battery, slide switch and lamp in a loop (switch on).
{
  const r = await run((add, wire) => {
    add('b', 'snap-b1');
    add('s', 'snap-s1', { on: true });
    add('l', 'snap-l1');
    add('w', 'snap-wire-3');
    wire('b:+', 's:1');
    wire('s:2', 'l:1');
    wire('l:2', 'w:S1');
    wire('w:S3', 'b:-');
  }, 0.2);
  check('Snap lamp lights on 3 V through the switch (A)', r('l', 'current'), 0.3, 0.06);
}
{
  const r = await run((add, wire) => {
    add('b', 'snap-b1');
    add('s', 'snap-s1', { on: false });
    add('l', 'snap-l1');
    wire('b:+', 's:1');
    wire('s:2', 'l:1');
    wire('l:2', 'b:-');
  }, 0.2);
  check('Snap lamp stays dark with the switch off (A)', r('l', 'current'), 0, 0.001);
}

// LED with its built-in resistor.
{
  const r = await run((add, wire) => {
    add('b', 'snap-b1');
    add('d', 'snap-d1');
    wire('b:+', 'd:+');
    wire('d:-', 'b:-');
  }, 0.1);
  check('Snap LED D1 draws a safe current (mA)', r('d', 'current') * 1000, 10, 3);
}

// Transistor switch: 1 kΩ into Q2's base saturates it and lights the lamp in its collector.
{
  const r = await run((add, wire) => {
    add('b', 'snap-b1');
    add('r', 'snap-r2');
    add('q', 'snap-q2');
    add('l', 'snap-l1');
    wire('b:+', 'r:1');
    wire('r:2', 'q:B');
    wire('b:+', 'l:1');
    wire('l:2', 'q:C');
    wire('q:E', 'b:-');
  }, 0.2);
  check('Snap Q2 switches the lamp on (A)', r('l', 'current'), 0.25, 0.08);
}

// Sound ICs into the speaker.
for (const [ic, props, lo, hi] of [
  ['snap-u1', {}, 250, 450],
  ['snap-u2', { sound: 'siren' }, 600, 1200],
] as const) {
  const r = await run((add, wire) => {
    add('b', 'snap-b1');
    add('u', ic, props);
    add('sp', 'snap-sp');
    add('o', 'oscilloscope', { timeDiv: '0.001' });
    wire('b:+', 'u:+');
    wire('u:-', 'b:-');
    wire('u:OUT', 'sp:+');
    wire('sp:-', 'b:-');
    wire('o:CH1', 'sp:+');
    wire('o:GND', 'sp:-');
  }, 0.6, 0.15);
  const f = r('o', 'ch1Freq');
  check(`${ic} plays through the speaker (Hz in range)`, f >= lo && f <= hi ? 'ok' : String(f), 'ok');
}
{
  const quiet = await run((add, wire) => {
    add('b', 'snap-b1');
    add('u', 'snap-u3');
    add('sp', 'snap-sp');
    wire('b:+', 'u:+');
    wire('u:-', 'b:-');
    wire('u:OUT', 'sp:+');
    wire('sp:-', 'b:-');
  }, 0.3, 0.1);
  check('Space war IC is silent until IN is touched (W)', quiet('sp', 'power'), 0, 1e-4);
  const loud = await run((add, wire) => {
    add('b', 'snap-b1');
    add('u', 'snap-u3');
    add('sp', 'snap-sp');
    add('s', 'snap-s2', { on: true });
    wire('b:+', 'u:+');
    wire('u:-', 'b:-');
    wire('u:OUT', 'sp:+');
    wire('sp:-', 'b:-');
    wire('b:+', 's:1');
    wire('s:2', 'u:IN');
  }, 0.2, 0.15);
  check('Space war IC fires an effect when IN goes to + (W)', loud('sp', 'power') > 0.001 ? 'sound' : String(loud('sp', 'power')), 'sound');
}

// RC: 100 kΩ charging 100 µF from 3 V for 2 s (τ = 10 s).
{
  const r = await run((add, wire) => {
    add('b', 'snap-b1');
    add('r', 'snap-r5');
    add('c', 'snap-c4');
    add('m', 'multimeter');
    wire('b:+', 'r:1');
    wire('r:2', 'c:+');
    wire('c:-', 'b:-');
    wire('m:V', 'c:+');
    wire('m:COM', 'b:-');
  }, 2, 0.01);
  check('Snap R5 + C4 charge with τ = 10 s (V after 2 s)', r('m', 'v'), 3 * (1 - Math.exp(-0.2)) * (1 - 0.4 / 100_000), 0.05);
}

finish('snap circuits');
