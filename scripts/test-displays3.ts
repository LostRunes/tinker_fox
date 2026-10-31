// Segment displays against their libraries: TM1638plus on the LED&KEY board, LedControl on the
// MAX7219 8-digit module, and SevSeg scanning a bare 4-digit multiplexed display.
import { check, circuit, finish, measure } from './testkit';
import { max7219Mask } from '../src/parts/modules/displays3';

const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('tm', 'tm1638', { keys: 0b10000101 });
        wire('tm:VCC', 'uno:5V');
        wire('tm:GND', 'uno:GND.1');
        wire('tm:STB', 'uno:4');
        wire('tm:CLK', 'uno:6');
        wire('tm:DIO', 'uno:7');
      },
      {
        uno: `#include <TM1638plus.h>
TM1638plus tm(4, 6, 7, false);
void setup(){ Serial.begin(115200); tm.displayBegin(); tm.displayText("HELLO 12"); tm.setLED(2, 1); }
void loop(){ Serial.println(tm.readButtons()); delay(20); }`,
      },
    ),
    0.4,
  );
  const mem: number[] = r.view('tm')?.mem ?? [];
  check('TM1638 buttons S1, S3, S8 via readButtons', lastLine(r), String(0b10000101));
  check('TM1638 digit 1 shows H', mem[0], 0x76);
  check('TM1638 digit 8 shows 2', mem[14], 0x5b);
  check('TM1638 LED 3 on, LED 4 off', `${mem[5]} ${mem[7]}`, '1 0');
  check('TM1638 display switched on', r.view('tm')?.on ? 1 : 0, 1);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('m', 'max7219-8digit');
        wire('m:VCC', 'uno:5V');
        wire('m:GND', 'uno:GND.1');
        wire('m:DIN', 'uno:12');
        wire('m:CLK', 'uno:11');
        wire('m:CS', 'uno:10');
      },
      {
        uno: `#include <LedControl.h>
LedControl lc(12, 11, 10, 1);
void setup(){ lc.shutdown(0, false); lc.setIntensity(0, 8); lc.clearDisplay(0); lc.setDigit(0, 0, 7, false); lc.setDigit(0, 7, 3, true); lc.setChar(0, 4, 'H', false); }
void loop(){}`,
      },
    ),
    0.3,
  );
  const v = r.view('m') ?? {};
  const mask = (d: number) => max7219Mask(v.rows?.[d] ?? 0, ((v.decode ?? 0) >> d) & 1 ? true : false);
  check('MAX7219 digit 0 (rightmost) shows 7', mask(0), 0x07);
  check('MAX7219 digit 7 shows 3 with dp', mask(7), 0x4f | 0x80);
  check('MAX7219 digit 4 shows H', mask(4), 0x76);
  check('MAX7219 woken from shutdown', v.on ? 1 : 0, 1);
}

{
  const SEGS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('d', 'seven-segment-4', { common: 'cathode' });
        SEGS.forEach((s, i) => {
          add(`r${s}`, 'resistor', { resistance: 220 });
          wire(`uno:${2 + i}`, `r${s}:1`);
          wire(`r${s}:2`, `d:${s}`);
        });
        [1, 2, 3, 4].forEach((k) => wire(`d:D${k}`, `uno:${9 + k}`));
      },
      {
        uno: `#include <SevSeg.h>
SevSeg s;
void setup(){ byte digits[] = {10, 11, 12, 13}; byte segs[] = {2, 3, 4, 5, 6, 7, 8, 9};
  s.begin(COMMON_CATHODE, 4, digits, segs, true, false, false, false); s.setBrightness(90); s.setNumber(1234); }
void loop(){ s.refreshDisplay(); }`,
      },
    ),
    0.3,
    0.05,
  );
  const shown = [0, 1, 2, 3].map((k) => SEGS.reduce((m, seg, s) => m | ((r('d', `${k}${seg}`) > 2e-4 ? 1 : 0) << s), 0));
  check('4-digit display scanned by SevSeg shows 1234', shown.map((m) => m.toString(16)).join(' '), [0x06, 0x5b, 0x4f, 0x66].map((m) => m.toString(16)).join(' '));
}

finish('displays 3');
