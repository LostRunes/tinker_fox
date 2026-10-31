// API-level boards (Due, UNO R4, Nano 33, Teensy, Pico 2 W, nRF, CH32, MSP430...) plus the bare ATmega328P
// and the LilyPad on the AVR emulator.
import { check, circuit, finish, measure } from './testkit';

type Result = Awaited<ReturnType<typeof measure>>;
const run = (type: string, code?: string, seconds = 0.3, props: Record<string, unknown> = {}, build?: (wire: (a: string, b: string) => void, add: (id: string, type: string, props?: Record<string, unknown>) => void) => void) =>
  measure(circuit((add, wire) => { add('b', type, props); build?.(wire, add); }, code ? { b: code } : {}), seconds);
const first = (r: Result) => r.serial().split('\n')[0].trim();
const lit = (r: Result, i = 0) => (r('b', `led${i}`) > 0.0001 ? 1 : 0);

for (const [type, chip] of [
  ['arduino-due', 'SAM3X8E'],
  ['arduino-uno-r4-minima', 'R7FA4M1AB'],
  ['arduino-uno-r4-wifi', 'R7FA4M1AB'],
  ['arduino-uno-wifi-rev2', 'ATmega4809'],
  ['arduino-nano-33-iot', 'ATSAMD21G18'],
  ['arduino-nano-33-ble-sense', 'nRF52840'],
  ['arduino-nano-every', 'ATmega4809'],
  ['seeed-xiao-samd21', 'ATSAMD21G18'],
  ['teensy-40', 'IMXRT1062'],
  ['raspberry-pi-pico-2w', 'RP2350'],
  ['rp2350a-neo', 'RP2350A'],
  ['weact-ch32v203', 'CH32V203C8T6'],
  ['pro-micro-nrf52840', 'nRF52840'],
  ['nrf51822-lis3dh', 'nRF51822'],
  ['weact-ch582f', 'CH582F'],
  ['msp430-launchpad', 'MSP430G2553'],
  ['intel-galileo-gen2', 'Quark X1000'],
  ['arduino-uno-q', 'STM32U585'],
] as const) {
  const r = await run(type);
  check(`${type} default sketch greets`, first(r), `Hello from the ${chip}!`);
}

for (const [type, pin, led, want] of [
  ['arduino-due', 'DAC0', 'DAC0', 2.75],
  ['arduino-uno-r4-minima', 'A0', 'DAC', 5],
  ['seeed-xiao-samd21', '0', 'DAC0', 3.3],
] as const) {
  const r = await run(type, `void setup(){ analogWrite(${led}, 255); } void loop(){ delay(20); }`, 0.05, {}, (wire, add) => {
    add('dmm', 'multimeter');
    wire('dmm:V', `b:${pin}`);
    wire('dmm:COM', 'b:GND.1');
  });
  check(`${type}: analogWrite on the DAC pin gives a voltage (V)`, r('dmm', 'v'), want, 0.05);
}

{
  const r = await run('arduino-uno-r4-wifi', `#include <Arduino_LED_Matrix.h>
ArduinoLEDMatrix matrix;
const uint32_t heart[] = {0x3184a444, 0x44042081, 0x100a0040};
void setup(){ matrix.begin(); matrix.loadFrame(heart); }
void loop(){ delay(20); }`, 0.1);
  const bits = [0x3184a444, 0x44042081, 0x100a0040].reduce((n, w) => n + [...(w >>> 0).toString(2)].filter((c) => c === '1').length, 0);
  const lit96 = Array.from({ length: 96 }, (_, i) => (r('b', `m${i}`) > 0.0005 ? 1 : 0));
  check('UNO R4 WiFi LED matrix lights the heart frame (LEDs)', lit96.reduce((a, b) => a + b, 0), bits);
  check('UNO R4 WiFi matrix: first row matches the frame', lit96.slice(0, 12).join(''), (0x3184a444 >>> 0).toString(2).padStart(32, '0').slice(0, 12));
}

{
  const r = await run('arduino-uno-r4-wifi', `#include <WiFiS3.h>
void setup(){ Serial.begin(115200); WiFi.begin("TinkerFox", "pass"); while (WiFi.status() != WL_CONNECTED) delay(100); Serial.println("joined"); }
void loop(){}`, 3);
  check('UNO R4 WiFi joins the simulated network through WiFiS3', first(r), 'joined');
}

for (const [type, addr, reg, want, label] of [
  ['arduino-nano-33-iot', 0x6a, 0x0f, 0x69, 'LSM6DS3 WHO_AM_I'],
  ['arduino-nano-33-ble-sense', 0x39, 0x92, 0xab, 'APDS-9960 ID'],
  ['nrf51822-lis3dh', 0x18, 0x0f, 0x33, 'LIS3DH WHO_AM_I'],
] as const) {
  const r = await run(type, `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); Wire.beginTransmission(${addr}); Wire.write(${reg}); Wire.endTransmission(false); Wire.requestFrom(${addr}, 1); Serial.println(Wire.read()); }
void loop(){ delay(20); }`, 0.1);
  check(`${type}: on-board ${label}`, Number(first(r)), want);
}

{
  const r = await run('arduino-nano-33-ble-sense', 'void setup(){ pinMode(LEDR, OUTPUT); digitalWrite(LEDR, LOW); pinMode(LEDB, OUTPUT); digitalWrite(LEDB, HIGH); } void loop(){ delay(20); }', 0.05);
  check('Nano 33 BLE: LEDR lit LOW, LEDB off HIGH', `${lit(r, 1)}${lit(r, 3)}`, '10');
}

{
  const r = await run('msp430-launchpad', 'void setup(){ Serial.begin(9600); pinMode(PUSH2, INPUT_PULLUP); pinMode(GREEN_LED, OUTPUT); digitalWrite(GREEN_LED, HIGH); Serial.println(digitalRead(PUSH2)); } void loop(){ delay(20); }', 0.05, { btn0: true });
  check('MSP430 LaunchPad: PUSH2 pressed reads LOW, GREEN_LED lit', `${first(r)} ${lit(r, 1)}`, '0 1');
}

{
  const r = await run('raspberry-pi-pico-2w', 'void setup(){ pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); } void loop(){ delay(20); }', 0.05);
  check('Pico 2 W: LED_BUILTIN (on the wireless chip) lit', lit(r), 1);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('u', 'atmega328p-dip');
        add('psu', 'power-supply', { voltage: 5 });
        add('led', 'led');
        add('res', 'resistor', { resistance: 330 });
        wire('psu:+', 'u:VCC');
        wire('psu:-', 'u:GND.1');
        wire('u:PB5', 'res:1');
        wire('res:2', 'led:A');
        wire('led:C', 'psu:-');
      },
      { u: 'void setup(){ Serial.begin(9600); Serial.println("dip ok"); pinMode(13, OUTPUT); digitalWrite(13, HIGH); } void loop(){}' },
    ),
    0.1,
  );
  check('Bare ATmega328P: Serial and D13 (PB5, pin 19) drive an LED', `${first(r)} ${r('led', 'current') > 0.005 ? 'lit' : 'off'}`, 'dip ok lit');
}

{
  const r = await run('arduino-lilypad', undefined, 0.3);
  check('LilyPad (8 MHz) greets', first(r), 'Hello from the LilyPad!');
  check('LilyPad D13 LED lit in the first half second', r('b', 'ledL') > 0.0001 ? 1 : 0, 1);
}

{
  // UNO Q: 13×8 matrix from a pixel array (row-major, one byte per LED), and the RGB LED lit LOW.
  const r = await run('arduino-uno-q', `#include <Arduino_LED_Matrix.h>
ArduinoLEDMatrix matrix;
uint8_t px[8][13];
void setup(){ for (int y = 0; y < 8; y++) for (int x = 0; x < 13; x++) px[y][x] = (x == y) || (x == 12); matrix.begin(); matrix.renderBitmap(px, 8, 13);
  pinMode(LED3_G, OUTPUT); digitalWrite(LED3_G, LOW); }
void loop(){ delay(20); }`, 0.1);
  const lit104 = Array.from({ length: 104 }, (_, i) => (r('b', `m${i}`) > 0.0005 ? 1 : 0));
  check('UNO Q 13×8 matrix: diagonal plus right column (LEDs)', lit104.reduce((a, b) => a + b, 0), 16);
  check('UNO Q matrix: row 3 lights x = 3 and x = 12', lit104.slice(39, 52).join(''), '0001000000001');
  check('UNO Q RGB LED: green lit LOW', `${lit(r, 0)}${lit(r, 1)}${lit(r, 2)}`, '010');
}

finish('API boards');
