// Batch 11: RC transmitters/receivers (PWM, SBUS, CRSF), SiK radio, NX4 gyro, ASR-PRO, ZK-502L,
// HV generator, IR illuminator and USB breakouts.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const board = (type: string, id: string) => (build: Build, code: string, seconds: number, window?: number) =>
  measure(circuit((add, wire) => { add(id, type); build(add, wire); }, { [id]: code }), seconds, window);
const run = board('arduino-uno', 'uno');
const mega = board('arduino-mega', 'mega');
const solve = (build: Build, seconds = 0.02, window?: number) => measure(circuit(build), seconds, window);
const lastLine = (r: Result) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Result) => lastLine(r).split(/\s+/).map(Number);

{
  const r = await run((add, wire) => {
    add('tx', 'flysky-fs-i6', { ch1: 50, ch2: -40 });
    add('rx', 'flysky-fs-ia6b', { ch1: -100 });
    wire('rx:+', 'uno:5V');
    wire('rx:-', 'uno:GND.1');
    wire('rx:CH1', 'uno:7');
    wire('rx:CH2', 'uno:8');
  }, `void setup(){ Serial.begin(115200); }
void loop(){ long a = pulseIn(7, HIGH); long b = pulseIn(8, HIGH); Serial.print(a); Serial.print(' '); Serial.println(b); }`, 0.3);
  const [a, b] = nums(r);
  check('FS-i6 handset → FS-iA6B CH1 (µs, overrides the receiver sticks)', a, 1750, 15);
  check('FS-i6 handset → FS-iA6B CH2 (µs)', b, 1300, 15);
}

{
  const r = await run((add, wire) => {
    add('tx', 'flysky-fs-i6', { ch1: 50, bind: 2 });
    add('rx', 'flysky-fs-ia6b', { ch1: -100 });
    wire('rx:+', 'uno:5V');
    wire('rx:-', 'uno:GND.1');
    wire('rx:CH1', 'uno:7');
  }, `void setup(){ Serial.begin(115200); }
void loop(){ Serial.println(pulseIn(7, HIGH)); }`, 0.2);
  check('Different bind number → receiver keeps its own sticks (µs)', nums(r)[0], 1000, 15);
}

const DECODE11 = `int ch(const byte *p, int i){ int bit = i * 11; long v = 0; for (int b = 0; b < 11; b++, bit++) if (p[bit >> 3] & (1 << (bit & 7))) v |= 1L << b; return v; }
int us(int raw){ return (int)(0.625 * raw + 880 + 0.5); }`;

{
  const r = await mega((add, wire) => {
    add('tx', 'elrs-transmitter', { ch1: 20, ch5: 100 });
    add('rx', 'elrs-receiver');
    wire('rx:+', 'mega:5V');
    wire('rx:-', 'mega:GND.1');
    wire('rx:TX', 'mega:19');
  }, `${DECODE11}
byte crc8(const byte *p, int n){ byte c = 0; for (int i = 0; i < n; i++) { c ^= p[i]; for (int k = 0; k < 8; k++) c = c & 0x80 ? (c << 1) ^ 0xD5 : c << 1; } return c; }
void setup(){ Serial.begin(115200); Serial1.begin(420000); }
void loop(){ if (Serial1.available() && Serial1.read() == 0xC8) { while (!Serial1.available()); int len = Serial1.read(); byte f[64];
  for (int i = 0; i < len; i++) { while (!Serial1.available()); f[i] = Serial1.read(); }
  bool ok = f[0] == 0x16 && crc8(f, len - 1) == f[len - 1];
  Serial.print(ok); Serial.print(' '); Serial.print(us(ch(f + 1, 0))); Serial.print(' '); Serial.print(us(ch(f + 1, 2))); Serial.print(' '); Serial.println(us(ch(f + 1, 4))); } }`, 0.2);
  check('ExpressLRS CRSF frame: CRC ok, CH1 / CH3 / CH5 (µs)', lastLine(r), '1 1600 1000 2000');
}

for (const [inv, want] of [['normal', '0 1250 1500 1000'], ['inverted', 'none']] as const) {
  const r = await mega((add, wire) => {
    add('rx', 'radiolink-r12ds', { sbus: inv, ch1: -50 });
    wire('rx:+', 'mega:5V');
    wire('rx:-', 'mega:GND.1');
    wire('rx:SBUS', 'mega:19');
  }, `${DECODE11}
void setup(){ Serial.begin(115200); Serial1.begin(100000, SERIAL_8E2); }
void loop(){ unsigned long t = millis(); while (millis() - t < 60) { if (Serial1.available() && Serial1.read() == 0x0F) { byte f[24];
    for (int i = 0; i < 24; i++) { while (!Serial1.available()); f[i] = Serial1.read(); }
    Serial.print(f[22]); Serial.print(' '); Serial.print(us(ch(f, 0))); Serial.print(' '); Serial.print(us(ch(f, 1))); Serial.print(' '); Serial.println(us(ch(f, 2))); return; } }
  Serial.println("none"); }`, 0.3);
  check(`Radiolink R12DS SBUS (${inv}) into a plain UART: flags CH1 CH2 CH3`, lastLine(r), want);
}

{
  const r = await run((add, wire) => {
    add('tx', 'skydroid-handset', { ch2: 60 });
    add('rx', 'skydroid-receiver');
    wire('rx:+', 'uno:5V');
    wire('rx:-', 'uno:GND.1');
    wire('rx:CH2', 'uno:7');
  }, `void setup(){ Serial.begin(115200); }
void loop(){ Serial.println(pulseIn(7, HIGH)); }`, 0.2);
  check('Skydroid handset → air unit CH2 PWM (µs)', nums(r)[0], 1800, 15);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('a', 'arduino-uno');
        add('b', 'arduino-uno');
        add('ra', 'sik-radio');
        add('rb', 'sik-radio');
        add('rc', 'sik-radio', { netid: 7 });
        wire('ra:5V', 'a:5V');
        wire('ra:GND', 'a:GND.1');
        wire('rb:5V', 'b:5V');
        wire('rb:GND', 'b:GND.1');
        wire('rc:5V', 'b:5V');
        wire('rc:GND', 'b:GND.1');
        wire('a:11', 'ra:RX');
        wire('rb:TX', 'b:10');
        wire('rc:TX', 'b:9');
      },
      {
        a: `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void setup(){ s.begin(57600); }
void loop(){ s.println("MAV"); delay(30); }`,
        b: `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void setup(){ Serial.begin(115200); s.begin(57600); pinMode(9, INPUT); }
void loop(){ if (s.available()) { String l = s.readStringUntil('\\n'); l.trim(); if (l.length()) { Serial.print(l); Serial.print(' '); Serial.println(digitalRead(9)); } } }`,
      },
    ),
    0.3,
  );
  check('SiK radios on NETID 25 relay; NETID 7 stays idle (high)', lastLine(r), 'MAV 1');
}

{
  const r = await run((add, wire) => {
    add('g', 'nx4-gyro', { gain: 50, roll: 100 });
    wire('g:+', 'uno:5V');
    wire('g:-', 'uno:GND.1');
    wire('g:AIL-IN', 'uno:9');
    wire('g:AIL-OUT', 'uno:7');
  }, `#include <Servo.h>
Servo s;
void setup(){ Serial.begin(115200); s.attach(9); s.writeMicroseconds(1500); }
void loop(){ Serial.println(pulseIn(7, HIGH, 40000)); }`, 0.3);
  check('NX4: 1500 µs in, 100 °/s roll at 50 % gain → counter-steer (µs)', nums(r)[0], 1400, 15);
}

{
  const r = await run((add, wire) => {
    add('v', 'asr-pro', { message: 'FAN_ON', spoken: 1 });
    wire('v:VCC', 'uno:5V');
    wire('v:GND', 'uno:GND.1');
    wire('v:TX', 'uno:0');
    wire('v:OUT', 'uno:7');
  }, `void setup(){ Serial.begin(115200); }
void loop(){ if (Serial.available()) { String l = Serial.readStringUntil('\\n'); l.trim(); Serial.print("heard:"); Serial.print(l); Serial.print(' '); Serial.println(digitalRead(7)); } }`, 0.6);
  check('ASR-PRO sends its message and raises OUT', lastLine(r), 'heard:FAN_ON 1');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('a', 'zk-502l', { frequency: 440 });
    add('spk', 'speaker', { impedance: '8' });
    wire('a:VCC', 'psu:+');
    wire('a:GND', 'psu:-');
    wire('a:L+', 'spk:+');
    wire('a:L-', 'spk:-');
  }, 0.12, 0.1);
  check('ZK-502L plays the Bluetooth tone on the speaker (Hz)', r('spk', 'voltageFreq'), 440, 15);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 4, limit: 5 });
    add('hv', 'hv-generator');
    add('ir', 'ir-illuminator', { ambient: 2 });
    add('ir2', 'ir-illuminator', { ambient: 300 });
    add('p12', 'power-supply', { voltage: 12 });
    wire('hv:IN+', 'psu:+');
    wire('hv:IN-', 'psu:-');
    for (const id of ['ir', 'ir2']) {
      wire(`${id}:+12V`, 'p12:+');
      wire(`${id}:GND`, 'p12:-');
    }
  });
  check('HV generator arcs at 4 V', r('hv', 'arc'), 1);
  check('HV generator input current (A)', r('psu', 'i'), 4 / 1.5, 0.05);
  check('IR illuminator: on in the dark, off in daylight', `${r('ir', 'on')} ${r('ir2', 'on')}`, '1 0');
}

for (const [label, props, load, want] of [
  ['USB 2.0 port current-limits a 5 Ω load (A)', { source: 'usb2' }, 5, 0.5],
  ['Type-C C-to-C with 5.1 kΩ CC resistors → 5 V into 100 Ω (A)', { cable: 'c-c' }, 100, 0.05],
  ['Type-C C-to-C without CC resistors → no VBUS (A)', { cable: 'c-c', rd: false }, 100, 0],
] as const) {
  const r = await solve((add, wire) => {
    add('u', 'usb-breakout', props);
    add('load', 'resistor', { resistance: load });
    wire('u:VBUS', 'load:1');
    wire('load:2', 'u:GND');
  });
  check(label, r('load', 'current'), want, 0.002);
}

finish('batch 11');
