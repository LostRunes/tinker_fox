// Misc parts: bare LED matrix addressing, WS2811 via Adafruit_NeoPixel on 12 V, IR LED drop,
// UBEC, and a sketch on the Mega2560 Pro.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds = 0.02) => measure(circuit(build), seconds);

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('m', 'led-matrix-8x8');
    add('rr', 'resistor', { resistance: 220 });
    wire('psu:+', 'rr:1');
    wire('rr:2', 'm:R3');
    wire('m:C5', 'psu:-');
  });
  const lit = Array.from({ length: 64 }, (_, k) => (r('m', `${Math.floor(k / 8)}${k % 8}`) > 2e-4 ? k : -1)).filter((k) => k >= 0);
  check('8×8 matrix: only row 3 / column 5 lights', lit.join(','), String(2 * 8 + 4));
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('psu', 'power-supply', { voltage: 12 });
        add('s', 'ws2811-12v');
        wire('s:VCC', 'psu:+');
        wire('s:GND', 'psu:-');
        wire('psu:-', 'uno:GND.1');
        wire('s:DIN', 'uno:6');
      },
      { uno: `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(10, 6, NEO_RGB + NEO_KHZ800);
void setup(){ strip.begin(); strip.setPixelColor(0, 255, 0, 0); strip.setPixelColor(9, 0, 0, 255); strip.show(); }
void loop(){}` },
    ),
    0.2,
  );
  const c: number[] = r.view('s')?.colors ?? [];
  check('WS2811 12 V strip receives pixels 0 and 9', [c[0], c[9]].map((x) => (x ?? 0).toString(16)).join(' '), 'ff0000 ff');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('rl', 'resistor', { resistance: 100 });
    add('d', 'ir-led');
    wire('psu:+', 'rl:1');
    wire('rl:2', 'd:A');
    wire('d:C', 'psu:-');
  });
  check('IR LED from 5 V through 100 Ω (mA)', r('d', 'current') * 1000, 38, 1.5);
}

{
  const r = await solve((add, wire) => {
    add('bat', 'power-supply', { voltage: 11.1, limit: 5 });
    add('u', 'ubec-5v');
    add('load', 'resistor', { resistance: 10 });
    wire('u:IN+', 'bat:+');
    wire('u:IN-', 'bat:-');
    wire('u:OUT+', 'load:1');
    wire('load:2', 'u:OUT-');
  });
  check('UBEC 5 V from a 3S pack (V)', r('load', 'current') * 10, 5, 0.03);
}

{
  const r = await measure(circuit((add) => add('m', 'mega2560-pro'), { m: `void setup(){ Serial.begin(115200); Serial.println("pro mini 2560"); } void loop(){}` }), 0.2);
  check('Mega2560 Pro runs a sketch', r.serial().trim(), 'pro mini 2560');
}

finish('misc 2');
