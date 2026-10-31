// ATmega32U4 boards (Leonardo, Micro, Pro Micro): native USB Serial, Serial1, ADC incl. MUX5, I²C, PWM.
import { check, circuit, finish, measure } from './testkit';

const run = (type: string, build: Parameters<typeof circuit>[0], code: string | undefined, seconds: number, window = 0.001, typed?: { text: string; at: number }) =>
  measure(circuit((add, wire) => { add('b', type); build(add, wire); }, code ? { b: code } : {}), seconds, window, typed && { board: 'b', ...typed });
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

// Default sketch: USB enumerates, while (!Serial) passes, greeting arrives, D13 LED blinks.
{
  const r = await run('arduino-leonardo', () => {}, undefined, 0.3);
  check('Leonardo USB Serial greeting', r.serial().split('\n')[0].trim(), 'Hello from the 32U4!');
  check('Leonardo L LED lit at 0.3 s', r('b', 'ledL') > 0.001 ? 1 : 0, 1);
}

// USB echo: the Serial Monitor sends text, the sketch answers.
{
  const r = await run('arduino-leonardo', () => {}, `void setup(){ Serial.begin(9600); }
void loop(){ if (Serial.available()) { Serial.print("echo "); Serial.println((char)Serial.read()); } }`, 0.1, 0.001, { text: 'hi', at: 0.05 });
  check('Leonardo USB receive → echo', r.serial().trim().replace(/\r/g, ''), 'echo h\necho i');
}

// A0 (ADC7) and A6 = D4 (ADC8, via MUX5) read dividers; prints over USB.
{
  const r = await run('arduino-leonardo', (add, wire) => {
    add('r1', 'resistor', { resistance: 10000 });
    add('r2', 'resistor', { resistance: 10000 });
    add('r3', 'resistor', { resistance: 30000 });
    add('r4', 'resistor', { resistance: 10000 });
    wire('b:5V', 'r1:1'); wire('r1:2', 'b:A0'); wire('b:A0', 'r2:1'); wire('r2:2', 'b:GND.1');
    wire('b:5V', 'r3:1'); wire('r3:2', 'b:4'); wire('b:4', 'r4:1'); wire('r4:2', 'b:GND.2');
  }, `void setup(){ Serial.begin(9600); }
void loop(){ Serial.print(analogRead(A0)); Serial.print(' '); Serial.println(analogRead(A6)); delay(10); }`, 0.15);
  const [a0, a6] = lastLine(r).split(' ').map(Number);
  check('Leonardo analogRead(A0) of 2.5 V', a0, 512, 3);
  check('Leonardo analogRead(A6 = D4, MUX5) of 1.25 V', a6, 256, 3);
}

// Serial1 (USART1 on pins 0/1) → USB-TTL terminal.
{
  const r = await run('arduino-leonardo', (add, wire) => {
    add('t', 'usb-ttl');
    wire('t:RXD', 'b:1');
    wire('t:GND', 'b:GND.1');
  }, `void setup(){ Serial1.begin(9600); Serial1.println("from serial1"); } void loop(){}`, 0.1);
  check('Leonardo Serial1 → terminal', ((r.view('t')?.text as string) ?? '').trim(), 'from serial1');
}

// I²C on pins 2/3 (SDA/SCL): write and read back DS1307 RAM.
{
  const r = await run('arduino-leonardo', (add, wire) => {
    add('rtc', 'ds1307');
    wire('rtc:SDA', 'b:SDA'); wire('rtc:SCL', 'b:SCL');
    wire('rtc:VCC', 'b:5V'); wire('rtc:GND', 'b:GND.1');
  }, `#include <Wire.h>
void setup(){ Serial.begin(9600); Wire.begin(); }
void loop(){
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x3C); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.endTransmission();
  Wire.requestFrom(0x68, 1); Serial.println(Wire.read() == 0x3C ? "ok" : "bad"); delay(10);
}`, 0.1);
  check('Leonardo I2C (D2/D3) read-back', lastLine(r), 'ok');
}

// PWM: pin 9 (Timer1 OC1A) and pin 5 (Timer3 OC3A) at 25 % → RC-filtered.
{
  const r = await run('arduino-micro', (add, wire) => {
    add('r1', 'resistor', { resistance: 1000 });
    add('c1', 'electrolytic', { capacitance: 10e-6 });
    add('r2', 'resistor', { resistance: 1000 });
    add('c2', 'electrolytic', { capacitance: 10e-6 });
    wire('b:9', 'r1:1'); wire('r1:2', 'c1:+'); wire('c1:-', 'b:GND.1');
    wire('b:5', 'r2:1'); wire('r2:2', 'c2:+'); wire('c2:-', 'b:GND.2');
  }, `void setup(){ analogWrite(9, 64); analogWrite(5, 64); } void loop(){}`, 0.4, 0.2);
  check('Micro PWM pin 9 (Timer1) filtered (V)', r('c1', 'v'), 1.25, 0.08);
  check('Micro PWM pin 5 (Timer3) filtered (V)', r('c2', 'v'), 1.25, 0.08);
}

// Timer4 (10-bit, dual-slope): pin 6 (OC4D) at 50 % and pin 13 (OC4A) at 75 %, while pin 10
// (Timer1 OC1B, which shares PB6 with OC4B) keeps its own 25 % PWM.
{
  const rc = (add: Parameters<Parameters<typeof circuit>[0]>[0], wire: Parameters<Parameters<typeof circuit>[0]>[1], pin: string, n: number) => {
    add(`r${n}`, 'resistor', { resistance: 1000 });
    add(`c${n}`, 'electrolytic', { capacitance: 10e-6 });
    wire(`b:${pin}`, `r${n}:1`); wire(`r${n}:2`, `c${n}:+`); wire(`c${n}:-`, 'b:GND.1');
  };
  const r = await run('arduino-leonardo', (add, wire) => {
    rc(add, wire, '6', 1);
    rc(add, wire, '13', 2);
    rc(add, wire, '10', 3);
  }, `void setup(){ analogWrite(10, 64); analogWrite(6, 128); analogWrite(13, 191); } void loop(){}`, 0.4, 0.2);
  check('Leonardo PWM pin 6 (Timer4 OC4D) filtered (V)', r('c1', 'v'), 2.5, 0.1);
  check('Leonardo PWM pin 13 (Timer4 OC4A) filtered (V)', r('c2', 'v'), 3.75, 0.15);
  check('Leonardo PWM pin 10 alongside Timer4 (V)', r('c3', 'v'), 1.25, 0.08);
}

// Pro Micro: USB Serial and pin 10 driving an LED.
{
  const r = await run('pro-micro', (add, wire) => {
    add('rl', 'resistor', { resistance: 330 });
    add('led', 'led');
    wire('b:10', 'rl:1'); wire('rl:2', 'led:A'); wire('led:C', 'b:GND.1');
  }, `void setup(){ Serial.begin(9600); pinMode(10, OUTPUT); digitalWrite(10, HIGH); }
void loop(){ Serial.println("pro"); delay(20); }`, 0.15);
  check('Pro Micro pin 10 lights LED (mA)', r('led', 'current') * 1000, 9.3, 0.6);
  check('Pro Micro USB Serial', lastLine(r), 'pro');
}

// USB HID: Keyboard and Mouse reports reach the computer (shown as notices), apart from the CDC Serial stream.
{
  const r = await run('arduino-leonardo', () => {}, `#include <Keyboard.h>
#include <Mouse.h>
void setup() {
  Serial.begin(9600);
  Keyboard.begin();
  Mouse.begin();
  delay(100);
  Serial.println("typing");
  Keyboard.print("Hi, 5!");
  Keyboard.write(KEY_RETURN);
  Mouse.move(20, -7);
  Mouse.move(5, 2);
  Mouse.click();
  Serial.println("done");
}
void loop() {}`, 0.8);
  const text = r.serial();
  check('Leonardo Keyboard.print reaches the computer', /\[USB keyboard typed: Hi, 5!⏎\]/.test(text) ? 'typed' : text, 'typed');
  check('Leonardo Mouse.move / click reach the computer', /\[USB mouse: moved \+25, -5, left click\]/.test(text) ? 'moved' : text, 'moved');
  // The notices interleave with Serial (separate USB interfaces); Serial itself carries only the sketch's lines.
  const serialLines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('['));
  check('Leonardo HID reports stay out of the Serial stream', serialLines.join('|'), 'typing|done');
}

finish('32u4');
