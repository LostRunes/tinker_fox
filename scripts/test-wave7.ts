// Sensor wave 7: US-100 (both modes), TOF10120 (UART + I²C), TF-Luna frames, LD2410 OUT, HB100 IF
// frequency, GP2Y0E03 (I²C + analog), TCS3200 filters, GY-25 frames and coin-acceptor pulses.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number, board = 'arduino-uno') =>
  measure(circuit((add, wire) => { add('uno', board); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);
const P = (...vals: string[]) => vals.map((v, i) => `Serial.print(${v}); Serial.print(${i === vals.length - 1 ? "'\\n'" : "' '"});`).join(' ');
const power = (wire: Connect, id: string, vcc = 'VCC', gnd = 'GND', rail = '5V') => {
  wire(`${id}:${vcc}`, `uno:${rail}`);
  wire(`${id}:${gnd}`, 'uno:GND.1');
};

{
  const r = await run((add, wire) => {
    add('u', 'us-100', { distance: 123, mode: 'pulse' });
    power(wire, 'u');
    wire('u:TRIG', 'uno:9');
    wire('u:ECHO', 'uno:8');
  }, `void setup(){ Serial.begin(115200); pinMode(9, OUTPUT); pinMode(8, INPUT); }
void loop(){ digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW); ${P('pulseIn(8, HIGH) / 58.0')} delay(60); }`, 0.4);
  check('US-100 pulse mode (cm)', nums(r)[0], 123, 1);
}

{
  const r = await run((add, wire) => {
    add('u', 'us-100', { distance: 87.6, temperature: 31, mode: 'uart' });
    power(wire, 'u');
    wire('u:TRIG', 'uno:10');
    wire('u:ECHO', 'uno:11');
  }, `#include <SoftwareSerial.h>
SoftwareSerial us(10, 11);
void setup(){ Serial.begin(115200); us.begin(9600); }
void loop(){ us.write(0x55); delay(60); int mm = -1; if (us.available() >= 2) { mm = us.read() << 8; mm |= us.read(); }
  us.write(0x50); delay(20); int t = us.available() ? us.read() - 45 : -99; ${P('mm', 't')} delay(50); }`, 0.6);
  check('US-100 UART mode: distance (mm) and temperature', lastLine(r), '876 31');
}

{
  const r = await run((add, wire) => {
    add('t', 'tof10120', { distance: 640 });
    power(wire, 't');
    wire('t:SDA', 'uno:A4');
    wire('t:SCL', 'uno:A5');
    wire('t:TXD', 'uno:10');
    wire('t:RXD', 'uno:11');
  }, `#include <Wire.h>
#include <SoftwareSerial.h>
SoftwareSerial tof(10, 11);
void setup(){ Serial.begin(115200); Wire.begin(); tof.begin(9600); }
void loop(){ Wire.beginTransmission(0x52); Wire.write(0); Wire.endTransmission(); Wire.requestFrom(0x52, 2); int mm = Wire.read() << 8; mm |= Wire.read();
  long u = -1; if (tof.find("\\n")) u = tof.parseInt(); ${P('mm', 'u')} }`, 0.8);
  check('TOF10120 I²C and UART stream (mm)', lastLine(r), '640 640');
}

{
  const r = await run((add, wire) => {
    add('l', 'tf-luna', { distance: 345, strength: 1234, temperature: 41 });
    power(wire, 'l');
    wire('l:TXD', 'uno:19');
    wire('l:RXD', 'uno:18');
  }, `void setup(){ Serial.begin(115200); Serial1.begin(115200); }
void loop(){ if (Serial1.available() >= 9 && Serial1.read() == 0x59 && Serial1.peek() == 0x59) { uint8_t b[8]; b[0] = 0x59; Serial1.readBytes(b, 8);
  int d = b[1] | b[2] << 8, s = b[3] | b[4] << 8; float t = (b[5] | b[6] << 8) / 8.0 - 256; ${P('d', 's', 't')} } }`, 0.3, 'arduino-mega');
  check('TF-Luna frame on Mega Serial1: distance, strength, temperature', lastLine(r), '345 1234 41.00');
}

for (const present of [false, true]) {
  const r = await run((add, wire) => {
    add('l', 'ld2410', { present });
    power(wire, 'l');
    wire('l:OUT', 'uno:7');
  }, `void setup(){ Serial.begin(115200); pinMode(7, INPUT); }
void loop(){ ${P('digitalRead(7)')} delay(20); }`, 0.2);
  check(`LD2410 OUT with ${present ? 'someone' : 'nobody'} present`, nums(r)[0], present ? 1 : 0);
}

{
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('rad', 'hb100', { speed: 20, amplitude: 50 });
      add('spk', 'speaker', { impedance: '8' });
      wire('rad:VCC', 'psu:+');
      wire('rad:GND', 'psu:-');
      wire('rad:IF', 'spk:+');
      wire('spk:-', 'psu:-');
    }),
    0.3,
    0.2,
  );
  check('HB100 IF frequency at 20 km/h (Hz)', r('spk', 'voltageFreq'), 20 * 19.49, 5);
}

{
  const r = await run((add, wire) => {
    add('g', 'gp2y0e03', { distance: 20 });
    power(wire, 'g', 'VCC', 'GND', '3.3V');
    wire('g:SDA', 'uno:A4');
    wire('g:SCL', 'uno:A5');
    wire('g:VOUT', 'uno:A0');
  }, `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); }
void loop(){ Wire.beginTransmission(0x40); Wire.write(0x5E); Wire.endTransmission(); Wire.requestFrom(0x40, 2); int hi = Wire.read(), lo = Wire.read();
  ${P('((hi << 4) | lo) / 16.0 / 4.0', 'analogRead(A0)')} delay(20); }`, 0.3);
  const [cm, adc] = nums(r);
  check('GP2Y0E03 I²C distance (cm)', cm, 20, 0.02);
  check('GP2Y0E03 analog VOUT at 20 cm (10-bit of 5 V)', adc, Math.round(((2.2 - (16 / 46) * 1.65) / 5) * 1023), 4);
}

{
  const r = await run((add, wire) => {
    add('c', 'tcs3200', { red: 200, green: 60, blue: 30, brightness: 0.05 });
    power(wire, 'c');
    ['S0', 'S1', 'S2', 'S3'].forEach((p, i) => wire(`c:${p}`, `uno:${4 + i}`));
    wire('c:OE', 'uno:GND.1');
    wire('c:OUT', 'uno:8');
  }, `void setup(){ Serial.begin(115200); for (int p = 4; p <= 7; p++) pinMode(p, OUTPUT); digitalWrite(4, HIGH); digitalWrite(5, LOW); }
long sample(int s2, int s3){ digitalWrite(6, s2); digitalWrite(7, s3); delay(5); return pulseIn(8, LOW); }
void loop(){ ${P('sample(LOW, LOW)', 'sample(HIGH, HIGH)', 'sample(LOW, HIGH)')} delay(20); }`, 0.5);
  const [red, green, blue] = nums(r);
  const half = (c: number) => 1e6 / (2 * 0.2 * (500000 * (c / 255) * 0.05 + 200));
  check('TCS3200 red half-period (µs)', red, half(200), 4);
  check('TCS3200 green half-period (µs)', green, half(60), 8);
  check('TCS3200 blue half-period (µs)', blue, half(30), 14);
}

{
  const r = await run((add, wire) => {
    add('g', 'gy-25', { yaw: 12.34, pitch: -5.5, roll: 30 });
    power(wire, 'g');
    wire('g:TX', 'uno:19');
    wire('g:RX', 'uno:18');
  }, `void setup(){ Serial.begin(115200); Serial1.begin(115200); delay(10); Serial1.write(0xA5); Serial1.write(0x52); }
void loop(){ if (Serial1.available() >= 8 && Serial1.read() == 0xAA) { uint8_t b[7]; Serial1.readBytes(b, 7); if (b[6] == 0x55) {
  ${P('(int16_t)(b[0] << 8 | b[1]) / 100.0', '(int16_t)(b[2] << 8 | b[3]) / 100.0', '(int16_t)(b[4] << 8 | b[5]) / 100.0')} } } }`, 0.3, 'arduino-mega');
  check('GY-25 yaw / pitch / roll frames', lastLine(r), '12.34 -5.50 30.00');
}

{
  const r = await run((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('c', 'coin-acceptor', { inserted: 2, pulses: 3 });
    wire('c:DC12V', 'psu:+');
    wire('c:GND', 'psu:-');
    wire('psu:-', 'uno:GND.1');
    wire('c:COIN', 'uno:2');
  }, `volatile int pulses = 0;
void count(){ pulses++; }
void setup(){ Serial.begin(115200); pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), count, FALLING); }
void loop(){ ${P('pulses')} delay(100); }`, 1.4);
  check('Coin acceptor: 2 coins × 3 pulses', nums(r)[0], 6);
}

finish('wave 7');
