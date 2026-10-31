// Shields: LCD Keypad (LiquidCrystal + A0 ladder), Joystick shield, Multi-function shield
// (74HC595 display multiplexing, LEDs, pot, buttons) and the RGB LCD plate (Adafruit_RGBLCDShield).
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const text = (r: Awaited<ReturnType<typeof measure>>, id: string, row: number) =>
  String.fromCharCode(...((r.view(id)?.lines as number[][])?.[row] ?? [])).trimEnd();
/** Wires shield pins to the same-named Arduino pins. */
const plug = (wire: Connect, id: string, pins: string[]) =>
  pins.forEach((p) => wire(`${id}:${p}`, `uno:${p === '5V' ? '5V' : p === 'GND' ? 'GND.1' : p.replace(/^D/, '')}`));

{
  const r = await run((add, wire) => {
    add('s', 'lcd-keypad-shield', { button: 'UP' });
    plug(wire, 's', ['D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'A0', '5V', 'GND']);
  }, `#include <LiquidCrystal.h>
LiquidCrystal lcd(8, 9, 4, 5, 6, 7);
void setup(){ Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); lcd.begin(16, 2); lcd.print("Keypad shield"); }
void loop(){ int a = analogRead(A0); lcd.setCursor(0, 1); lcd.print(a); lcd.print("   "); Serial.println(a); delay(50); }`, 0.5);
  check('LCD Keypad shield line 1', text(r, 's', 0), 'Keypad shield');
  check('LCD Keypad shield UP on A0 (≈ 145)', Number(lastLine(r)), 145, 3);
}

{
  const r = await run((add, wire) => {
    add('j', 'joystick-shield', { x: 0.25, y: 0.75, button: 'C' });
    plug(wire, 'j', ['A0', 'A1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', '5V', 'GND']);
  }, `void setup(){ Serial.begin(115200); for (int p = 2; p <= 8; p++) pinMode(p, INPUT_PULLUP); }
void loop(){ Serial.print(analogRead(A0)); Serial.print(' '); Serial.print(analogRead(A1)); Serial.print(' '); for (int p = 2; p <= 8; p++) Serial.print(digitalRead(p)); Serial.println(); delay(30); }`, 0.3);
  check('Joystick shield X / Y / buttons (C held)', lastLine(r), '255 767 1101111');
}

{
  const r = await run((add, wire) => {
    add('m', 'multi-function-shield', { pot: 0.4, button: 'S2' });
    plug(wire, 'm', ['D3', 'D4', 'D7', 'D8', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3', '5V', 'GND']);
  }, `const byte SEG[] = {0xC0, 0xF9, 0xA4, 0xB0, 0x99, 0x92, 0x82, 0xF8, 0x80, 0x90};
const byte SEL[] = {0xF1, 0xF2, 0xF4, 0xF8};
void show(byte d, byte v){ digitalWrite(4, LOW); shiftOut(8, 7, MSBFIRST, SEG[v]); shiftOut(8, 7, MSBFIRST, SEL[d]); digitalWrite(4, HIGH); }
unsigned long last = 0;
void setup(){ Serial.begin(115200); pinMode(4, OUTPUT); pinMode(7, OUTPUT); pinMode(8, OUTPUT); pinMode(13, OUTPUT); digitalWrite(13, LOW); pinMode(12, OUTPUT); digitalWrite(12, HIGH); }
void loop(){ for (byte d = 0; d < 4; d++) { show(d, d + 1); delay(2); }
  if (millis() - last > 50) { last = millis(); Serial.print(analogRead(A0)); Serial.print(' '); Serial.print(digitalRead(A1)); Serial.println(digitalRead(A2)); } }`, 0.4);
  const digits: number[] = r.view('m')?.digits ?? [];
  check('Multi-function shield shows 1234', digits.map((x) => x.toString(16)).join(' '), 'f9 a4 b0 99');
  check('Multi-function shield pot / S1 / S2 (held)', lastLine(r), '409 10');
  check('Multi-function shield LED D1 (D13 LOW) lit, D2 off', `${r('m', 'led1') > 1e-3 ? 1 : 0}${r('m', 'led2') > 1e-3 ? 1 : 0}`, '10');
}

{
  const r = await run((add, wire) => {
    add('p', 'rgb-lcd-plate', { button: 'LEFT' });
    wire('p:5V', 'uno:5V');
    wire('p:GND', 'uno:GND.1');
    wire('p:SDA', 'uno:A4');
    wire('p:SCL', 'uno:A5');
  }, `#include <Adafruit_RGBLCDShield.h>
Adafruit_RGBLCDShield lcd;
void setup(){ Serial.begin(115200); lcd.begin(16, 2); lcd.print("RGB plate"); lcd.setBacklight(0x2); }
void loop(){ Serial.println(lcd.readButtons()); delay(50); }`, 0.8);
  check('RGB LCD plate text', text(r, 'p', 0), 'RGB plate');
  check('RGB LCD plate LEFT button (BUTTON_LEFT = 0x10)', Number(lastLine(r)), 0x10);
  check('RGB LCD plate backlight green only', `${r('p', 'red') > 5e-4 ? 1 : 0}${r('p', 'green') > 5e-4 ? 1 : 0}${r('p', 'blue') > 5e-4 ? 1 : 0}`, '010');
}

finish('shields');
