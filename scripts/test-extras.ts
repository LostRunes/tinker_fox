// Extras: BPW34 photocurrent, NE556 astable, LM386 bias, TMC2209 kit, DRV8871, SK6812 RGBW and
// APA102 through their libraries.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds = 0.02, window = 0.001) => measure(circuit(build), seconds, window);
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('pd', 'bpw34', { lux: 1000 });
    add('rl', 'resistor', { resistance: 10_000 });
    wire('psu:+', 'pd:K');
    wire('pd:A', 'rl:1');
    wire('rl:2', 'psu:-');
  });
  check('BPW34 photocurrent at 1000 lx (µA)', r('rl', 'current') * 1e6, 50, 1);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 9 });
    add('u', 'ne556');
    add('r1', 'resistor', { resistance: 1000 });
    add('r2', 'resistor', { resistance: 10_000 });
    add('c', 'capacitor', { capacitance: 100e-9 });
    add('scope', 'oscilloscope', { timeDiv: '0.0005', trigLevel: 4.5 });
    wire('u:VCC', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('u:RESET1', 'psu:+');
    wire('psu:+', 'r1:1');
    wire('r1:2', 'u:DIS1');
    wire('u:DIS1', 'r2:1');
    wire('r2:2', 'u:THR1');
    wire('u:THR1', 'u:TRIG1');
    wire('u:THR1', 'c:1');
    wire('c:2', 'psu:-');
    wire('scope:CH1', 'u:OUT1');
    wire('scope:GND', 'psu:-');
  }, 0.5, 0.2);
  check('NE556 timer 1 astable, 1 k / 10 k / 100 nF (Hz)', r('scope', 'ch1Freq'), 1 / (Math.LN2 * 21000 * 100e-9), 15);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 9 });
    add('u', 'lm386');
    add('p', 'resistor', { resistance: 10e6 });
    wire('u:VS', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('u:VOUT', 'p:1');
    wire('p:2', 'psu:-');
  });
  check('LM386 output bias = VS / 2 (V)', r('p', 'current') * 10e6, 4.5, 0.05);
}

{
  const r = await run((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('k', 'nema17-tmc2209', { microstep: '16' });
    wire('k:STEP', 'uno:3');
    wire('k:DIR', 'uno:4');
    wire('k:VDD', 'uno:5V');
    wire('k:GND', 'uno:GND.1');
    wire('k:VMOT', 'psu:+');
    wire('psu:-', 'uno:GND.1');
  }, `void setup(){ pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(4, LOW);
  for (int i = 0; i < 400; i++) { digitalWrite(3, HIGH); delayMicroseconds(200); digitalWrite(3, LOW); delayMicroseconds(200); } }
void loop(){}`, 0.3);
  check('TMC2209 kit: 400 sixteenth-steps backwards = 315°', r('k', 'angle'), 315, 0.01);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('d', 'drv8871');
    add('m', 'resistor', { resistance: 100 });
    wire('d:VM', 'psu:+');
    wire('d:GND', 'psu:-');
    wire('d:IN2', 'psu:+');
    wire('d:IN1', 'psu:-');
    wire('d:OUT1', 'm:1');
    wire('m:2', 'd:OUT2');
  });
  check('DRV8871 IN2 high → reverse (mA)', r('m', 'current') * 1000, -120, 2);
}

{
  const r = await run((add, wire) => {
    add('s', 'sk6812-rgbw-8');
    wire('s:VCC', 'uno:5V');
    wire('s:GND', 'uno:GND.1');
    wire('s:DIN', 'uno:6');
  }, `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 6, NEO_GRBW + NEO_KHZ800);
void setup(){ strip.begin(); strip.setPixelColor(0, strip.Color(255, 0, 0, 0)); strip.setPixelColor(1, strip.Color(0, 0, 0, 255)); strip.setPixelColor(7, strip.Color(0, 0, 200, 0)); strip.show(); }
void loop(){}`, 0.2);
  const c: number[] = r.view('s')?.colors ?? [];
  check('SK6812 GRBW words (red, white, blue)', [c[0], c[1], c[7]].map((x) => (x ?? 0).toString(16)).join(' '), 'ff0000 ff c800');
}

{
  const r = await run((add, wire) => {
    add('s', 'apa102-8');
    wire('s:VCC', 'uno:5V');
    wire('s:GND', 'uno:GND.1');
    wire('s:DI', 'uno:4');
    wire('s:CI', 'uno:5');
  }, `#include <Adafruit_DotStar.h>
Adafruit_DotStar strip(8, 4, 5, DOTSTAR_BGR);
void setup(){ strip.begin(); strip.setPixelColor(0, 255, 0, 0); strip.setPixelColor(3, 0, 128, 0); strip.setPixelColor(7, 0, 0, 64); strip.show(); }
void loop(){}`, 0.2);
  const c: number[] = r.view('s')?.colors ?? [];
  check('APA102 colours (red, green, blue)', [c[0], c[3], c[7]].map((x) => (x ?? 0).toString(16)).join(' '), 'ff0000 8000 40');
}

finish('extras');
