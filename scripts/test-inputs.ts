// Headless check of the input path: button on D2 (INPUT_PULLUP) and a pot on A0.
import { compileSketch } from './compiler.mjs';
import { Simulator } from '../src/sim/simulator';
import type { Project } from '../src/types';

const code = `void setup(){ pinMode(2, INPUT_PULLUP); Serial.begin(115200); }
void loop(){ Serial.print(digitalRead(2)); Serial.print(' '); Serial.println(analogRead(A0)); delay(50); }`;

const pin = (part: string, p: string) => ({ part, pin: p });
const project: Project = {
  version: 1,
  parts: [
    { id: 'uno', type: 'arduino-uno', x: 0, y: 0, rot: 0, props: {} },
    { id: 'btn', type: 'pushbutton', x: 400, y: 0, rot: 0, props: { color: 'red', pressed: false } },
    { id: 'pot', type: 'potentiometer', x: 400, y: 200, rot: 0, props: { resistance: 10000, value: 0.25 } },
  ],
  wires: [
    { id: 'w1', from: pin('uno', '2'), to: pin('btn', '1.l'), points: [], color: '' },
    { id: 'w2', from: pin('btn', '1.r'), to: pin('uno', 'GND.1'), points: [], color: '' },
    { id: 'w3', from: pin('uno', '5V'), to: pin('pot', '2'), points: [], color: '' },
    { id: 'w4', from: pin('pot', 'W'), to: pin('uno', 'A0'), points: [], color: '' },
    { id: 'w5', from: pin('pot', '1'), to: pin('uno', 'GND.2'), points: [], color: '' },
  ],
  code: {},
};

const res = await compileSketch(code, 'arduino:avr:uno');
if (!res.ok) throw new Error(res.log);
let serial = '';
const sim = new Simulator({ serial: (_id, b) => (serial += String.fromCharCode(b)) });
sim.start(project, { uno: res.hex });
const lastLine = () => serial.trim().split('\n').pop()!.trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

await wait(400);
console.log('released, pot 25% →', lastLine(), '(expect "1 ~256")');
project.parts[1].props.pressed = true;
project.parts[2].props.value = 0.75;
sim.rebuild({ ...project, parts: project.parts.map((p) => ({ ...p })) });
await wait(300);
console.log('pressed,  pot 75% →', lastLine(), '(expect "0 ~767")');
process.exit(0);
