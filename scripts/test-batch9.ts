// Batch 9: sensors (AM2301, GY-US42, MaxBotix, URM09, A02, GP2Y1010, VR3), ICs (VN920, LM3914,
// ADC0804, ADC0808, LF398, UM66), relay modules (delay, RF) and motor shields (v1, v2, NodeMCU, MC33886).
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const solve = (build: Build, seconds = 0.02) => measure(circuit(build), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);
const P = (...vals: string[]) => vals.map((v, i) => `Serial.print(${v}); Serial.print(${i === vals.length - 1 ? "'\\n'" : "' '"});`).join(' ');
const power = (wire: Connect, id: string, vcc = 'VCC', gnd = 'GND') => {
  wire(`${id}:${vcc}`, 'uno:5V');
  wire(`${id}:${gnd}`, 'uno:GND.1');
};

{
  const r = await run((add, wire) => {
    add('s', 'am2301', { temperature: -5.3, humidity: 72.4 });
    power(wire, 's');
    wire('s:DATA', 'uno:2');
  }, `#include <DHT.h>
DHT dht(2, DHT21);
void setup(){ Serial.begin(115200); dht.begin(); }
void loop(){ delay(2100); ${P('dht.readTemperature()', 'dht.readHumidity()')} }`, 2.5);
  check('AM2301 via DHT library (DHT21)', lastLine(r), '-5.30 72.40');
}

{
  const r = await run((add, wire) => {
    add('s', 'gy-us42', { distance: 321 });
    power(wire, 's');
    wire('s:SDA', 'uno:A4');
    wire('s:SCL', 'uno:A5');
  }, `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); }
void loop(){ Wire.beginTransmission(0x70); Wire.write(0x51); Wire.endTransmission(); delay(100); Wire.requestFrom(0x70, 2);
  int cm = Wire.read() << 8; cm |= Wire.read(); ${P('cm')} }`, 0.5);
  check('GY-US42 range (cm)', nums(r)[0], 321);
}

{
  const r = await run((add, wire) => {
    add('m', 'maxbotix-hrlv', { distance: 1500 });
    power(wire, 'm');
    wire('m:AN', 'uno:A0');
    wire('m:PW', 'uno:7');
    wire('m:TX', 'uno:10');
  }, `#include <SoftwareSerial.h>
SoftwareSerial mb(10, 11, true);
void setup(){ Serial.begin(115200); mb.begin(9600); }
void loop(){ long pw = pulseIn(7, HIGH); int an = analogRead(A0); String s = mb.readStringUntil('\\r'); s.trim(); ${P('pw', 'an', 's')} }`, 0.8);
  const [pw, an, s] = lastLine(r).split(' ');
  check('MaxBotix PW (µs = mm)', Number(pw), 1500, 8);
  check('MaxBotix AN (VCC/5120 per mm → 10-bit)', Number(an), Math.round((1500 / 5120) * 1023), 2);
  check('MaxBotix inverted serial "R1500"', s?.slice(-5), 'R1500');
}

{
  const r = await run((add, wire) => {
    add('u', 'urm09-analog', { distance: 260 });
    power(wire, 'u');
    wire('u:OUT', 'uno:A0');
    add('w', 'a02-underwater', { distance: 1234 });
    power(wire, 'w');
    wire('w:TX', 'uno:10');
  }, `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void setup(){ Serial.begin(115200); s.begin(9600); }
void loop(){ int mm = -1; if (s.available() >= 4 && s.read() == 0xFF) { int h = s.read(), l = s.read(), c = s.read(); if (((0xFF + h + l) & 0xFF) == c) mm = h * 256 + l; }
  if (mm >= 0) { ${P('analogRead(A0) * 520L / 1023', 'mm')} } }`, 0.6);
  const [cm, mm] = nums(r);
  check('URM09 analog distance (cm)', cm, 260, 1);
  check('Underwater ultrasonic frame (mm)', mm, 1234);
}

{
  const r = await run((add, wire) => {
    add('d', 'gp2y1010', { dust: 0.2 });
    wire('d:VCC', 'uno:5V');
    wire('d:V-LED', 'uno:5V');
    wire('d:S-GND', 'uno:GND.1');
    wire('d:LED-GND', 'uno:GND.1');
    wire('d:LED', 'uno:7');
    wire('d:VO', 'uno:A0');
  }, `void setup(){ Serial.begin(115200); pinMode(7, OUTPUT); digitalWrite(7, HIGH); }
void loop(){ digitalWrite(7, LOW); delayMicroseconds(280); int v = analogRead(A0); delayMicroseconds(40); digitalWrite(7, HIGH); int off = analogRead(A0); ${P('v', 'off')} delay(10); }`, 0.3);
  const [on, off] = nums(r);
  check('GP2Y1010 VO during the LED pulse (0.6 + 5 × 0.2 = 1.6 V)', on, Math.round((1.6 / 5) * 1023), 4);
  check('GP2Y1010 VO with the LED off (≈ 0)', off, 10, 12);
}

{
  const r = await run((add, wire) => {
    add('v', 'voice-v3', { record: 5, spoken: 1 });
    wire('v:5V', 'uno:5V');
    wire('v:GND', 'uno:GND.1');
    wire('v:TXD', 'uno:2');
    wire('v:RXD', 'uno:3');
  }, `#include <SoftwareSerial.h>
SoftwareSerial vr(2, 3);
void setup(){ Serial.begin(115200); vr.begin(9600); const byte clr[] = {0xAA, 0x02, 0x31, 0x0A}; vr.write(clr, 4); }
void loop(){ if (vr.available()) { Serial.print(vr.read(), HEX); Serial.print(' '); } else { delay(50); if (millis() > 900) { Serial.println(); while (1); } } }`, 1.1);
  check('VR3: clear reply, then record 5 recognised', lastLine(r), 'AA 3 31 0 A AA 7 D 0 FF 5 0 0 A');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('u', 'vn920');
    add('load', 'resistor', { resistance: 100 });
    wire('u:VCC', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('u:IN', 'psu:+');
    wire('u:OUT', 'load:1');
    wire('load:2', 'psu:-');
  });
  check('VN920 IN high → load on (A)', r('load', 'current'), 0.12, 0.002);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('sig', 'power-supply', { voltage: 0.65 });
    add('u', 'lm3914');
    wire('u:V+', 'psu:+');
    wire('u:V-', 'psu:-');
    wire('sig:-', 'psu:-');
    wire('sig:+', 'u:SIG');
    wire('u:REFADJ', 'psu:-');
    wire('u:RHI', 'u:REFOUT');
    wire('u:RLO', 'psu:-');
    wire('u:MODE', 'psu:+');
    for (let i = 1; i <= 10; i++) {
      add(`l${i}`, 'led');
      wire(`l${i}:A`, 'psu:+');
      wire(`l${i}:C`, `u:LED${i}`);
    }
  });
  const lit = Array.from({ length: 10 }, (_, i) => (r(`l${i + 1}`, 'current') > 0.005 ? 1 : 0)).join('');
  check('LM3914 bar mode at 0.65 V of 1.25 V: LEDs 1–5 lit', lit, '1111100000');
  check('LM3914 LED current regulated (~10 mA)', r('l1', 'current') * 1000, 10, 0.5);
}

{
  const r = await run((add, wire) => {
    add('a', 'adc0804');
    add('v', 'power-supply', { voltage: 2 });
    wire('a:VCC', 'uno:5V');
    wire('a:DGND', 'uno:GND.1');
    wire('a:VIN-', 'uno:GND.1');
    wire('v:-', 'uno:GND.2');
    wire('v:+', 'a:VIN+');
    wire('a:CS', 'uno:GND.1');
    wire('a:WR', 'uno:10');
    wire('a:RD', 'uno:11');
    wire('a:INTR', 'uno:12');
    for (let i = 0; i < 8; i++) wire(`a:DB${i}`, `uno:${2 + i}`);
  }, `void setup(){ Serial.begin(115200); pinMode(10, OUTPUT); pinMode(11, OUTPUT); digitalWrite(10, HIGH); digitalWrite(11, HIGH); }
void loop(){ digitalWrite(10, LOW); digitalWrite(10, HIGH); while (digitalRead(12)); digitalWrite(11, LOW); int v = 0; for (int i = 0; i < 8; i++) v |= digitalRead(2 + i) << i; digitalWrite(11, HIGH); ${P('v')} delay(20); }`, 0.3);
  check('ADC0804 at 2 V of 5 V (8-bit)', nums(r)[0], Math.round((2 / 5) * 255), 1);
}

{
  const r = await run((add, wire) => {
    add('a', 'adc0808');
    add('v', 'power-supply', { voltage: 3 });
    wire('a:VCC', 'uno:5V');
    wire('a:VREF+', 'uno:5V');
    wire('a:GND', 'uno:GND.1');
    wire('a:VREF-', 'uno:GND.1');
    wire('v:-', 'uno:GND.2');
    wire('v:+', 'a:IN3');
    wire('a:ADDA', 'uno:A0');
    wire('a:ADDB', 'uno:A1');
    wire('a:ADDC', 'uno:A2');
    wire('a:ALE', 'uno:10');
    wire('a:START', 'uno:11');
    wire('a:EOC', 'uno:12');
    wire('a:OE', 'uno:13');
    for (let i = 0; i < 8; i++) wire(`a:D${i}`, `uno:${2 + i}`);
  }, `void setup(){ Serial.begin(115200); for (int p = 10; p <= 13; p++) if (p != 12) pinMode(p, OUTPUT); pinMode(A0, OUTPUT); pinMode(A1, OUTPUT); pinMode(A2, OUTPUT); }
void loop(){ digitalWrite(A0, HIGH); digitalWrite(A1, HIGH); digitalWrite(A2, LOW); digitalWrite(10, HIGH); digitalWrite(10, LOW);
  digitalWrite(11, HIGH); digitalWrite(11, LOW); delayMicroseconds(10); while (!digitalRead(12)); digitalWrite(13, HIGH); int v = 0; for (int i = 0; i < 8; i++) v |= digitalRead(2 + i) << i; digitalWrite(13, LOW); ${P('v')} delay(20); }`, 0.3);
  check('ADC0808 channel 3 at 3 V (8-bit)', nums(r)[0], Math.round((3 / 5) * 255), 1);
}

{
  const r = await run((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('s', 'lf398');
    wire('psu:-', 'uno:GND.1');
    wire('s:V+', 'psu:+');
    wire('s:V-', 'psu:-');
    wire('s:REF', 'psu:-');
    wire('s:IN', 'uno:8');
    wire('s:LOGIC', 'uno:9');
    wire('s:OUT', 'uno:A0');
  }, `void setup(){ Serial.begin(115200); pinMode(8, OUTPUT); pinMode(9, OUTPUT); }
void loop(){ digitalWrite(8, HIGH); digitalWrite(9, HIGH); delay(2); digitalWrite(9, LOW); delay(1); digitalWrite(8, LOW); delay(2); int held = analogRead(A0);
  digitalWrite(9, HIGH); delay(2); int track = analogRead(A0); ${P('held', 'track')} delay(10); }`, 0.3);
  const [held, track] = nums(r);
  check('LF398 holds 5 V after IN drops', held, 1023, 3);
  check('LF398 tracks IN (0 V) when sampling', track, 0, 3);
}

{
  const r = await run((add, wire) => {
    add('m', 'um66');
    wire('m:VDD', 'uno:5V');
    wire('m:GND', 'uno:GND.1');
    wire('m:OUT', 'uno:7');
  }, `void setup(){ Serial.begin(115200); }
void loop(){ ${P('pulseIn(7, HIGH)')} delay(30); }`, 0.3);
  check('UM66 first note E5 (659 Hz half period, µs)', nums(r)[0], Math.round(1e6 / 659 / 2), 6);
}

for (const [at, want] of [[0.6, 0.12], [1.5, 0]] as const) {
  const r = await run((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('k', 'delay-relay', { mode: 'oneshot', t1: 1 });
    add('load', 'resistor', { resistance: 100 });
    wire('k:VCC', 'uno:5V');
    wire('k:GND', 'uno:GND.1');
    wire('k:TRIG', 'uno:7');
    wire('psu:-', 'uno:GND.2');
    wire('psu:+', 'k:COM');
    wire('k:NO', 'load:1');
    wire('load:2', 'psu:-');
  }, `void setup(){ pinMode(7, OUTPUT); delay(100); digitalWrite(7, HIGH); delay(10); digitalWrite(7, LOW); }
void loop(){}`, at);
  check(`Delay relay (1 s one-shot) at ${at} s: load current (A)`, r('load', 'current'), want, 0.002);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('fob', 'rf-keyfob', { button: '2' });
    add('k', 'rf-relay-4ch', { mode: 'momentary' });
    add('load', 'resistor', { resistance: 100 });
    wire('k:VCC', 'psu:+');
    wire('k:GND', 'psu:-');
    wire('psu:+', 'k:COM3');
    wire('k:NO3', 'load:1');
    wire('load:2', 'psu:-');
  }, 0.3);
  check('RF relay module: fob button C closes relay 3 (A)', r('load', 'current'), 0.12, 0.002);
}

{
  const r = await run((add, wire) => {
    add('ms', 'motor-shield-v1');
    add('psu', 'power-supply', { voltage: 9 });
    add('m', 'resistor', { resistance: 100 });
    for (const p of ['D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D11', 'D12']) wire(`ms:${p}`, `uno:${p.slice(1)}`);
    wire('ms:5V', 'uno:5V');
    wire('ms:GND', 'uno:GND.1');
    wire('psu:-', 'uno:GND.2');
    wire('psu:+', 'ms:EXT+');
    wire('ms:M1A', 'm:1');
    wire('m:2', 'ms:M1B');
  }, `#include <AFMotor.h>
AF_DCMotor motor(1);
void setup(){ motor.setSpeed(255); motor.run(FORWARD); }
void loop(){}`, 0.2);
  check('AFMotor M1 forward at full speed (A)', r('m', 'current'), 0.09, 0.006);
}

{
  const r = await run((add, wire) => {
    add('ms', 'motor-shield-v2');
    add('psu', 'power-supply', { voltage: 12 });
    add('m', 'resistor', { resistance: 100 });
    wire('ms:5V', 'uno:5V');
    wire('ms:GND', 'uno:GND.1');
    wire('ms:SDA', 'uno:A4');
    wire('ms:SCL', 'uno:A5');
    wire('psu:-', 'uno:GND.2');
    wire('psu:+', 'ms:VM');
    wire('ms:M2A', 'm:1');
    wire('m:2', 'ms:M2B');
  }, `#include <Adafruit_MotorShield.h>
Adafruit_MotorShield AFMS;
Adafruit_DCMotor *motor = AFMS.getMotor(2);
void setup(){ AFMS.begin(); motor->setSpeed(255); motor->run(BACKWARD); }
void loop(){}`, 0.4);
  check('Motor Shield v2 M2 backward at full speed (A)', r('m', 'current'), -0.12, 0.006);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 9 });
    add('s', 'nodemcu-motor-shield');
    add('m', 'resistor', { resistance: 100 });
    wire('s:VM', 'psu:+');
    wire('s:GND', 'psu:-');
    wire('s:D1', 'psu:+');
    wire('s:D3', 'psu:-');
    wire('s:A+', 'm:1');
    wire('m:2', 's:A-');
  });
  check('NodeMCU motor shield: speed A on, direction LOW → reverse (A)', r('m', 'current'), -0.09, 0.006);
}

finish('batch 9');
