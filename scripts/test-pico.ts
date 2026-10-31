// Raspberry Pi Pico (RP2040): GPIO, USB Serial, ADC, UART0, I²C and the on-board LED.
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string, seconds: number, window = 0.001) =>
  measure(circuit((add, wire) => { add('pico', 'rpi-pico'); build(add, wire); }, code ? { pico: code } : {}), seconds, window);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

// GP15 drives an LED; GP26 (ADC0) reads a 1.65 V divider off 3V3; USB Serial prints the reading.
{
  const r = await run((add, wire) => {
    add('rl', 'resistor', { resistance: 220 });
    add('led', 'led');
    add('r1', 'resistor', { resistance: 10000 });
    add('r2', 'resistor', { resistance: 10000 });
    wire('pico:GP15', 'rl:1'); wire('rl:2', 'led:A'); wire('led:C', 'pico:GND.4');
    wire('pico:3V3', 'r1:1'); wire('r1:2', 'pico:GP26'); wire('pico:GP26', 'r2:1'); wire('r2:2', 'pico:GND.6');
  }, `void setup(){ Serial.begin(115200); pinMode(15, OUTPUT); digitalWrite(15, HIGH); analogReadResolution(12); }
void loop(){ Serial.println(analogRead(26)); delay(20); }`, 0.3);
  check('Pico GP15 lights LED (mA)', r('led', 'current') * 1000, 6.3, 1);
  check('Pico analogRead(GP26) of 1.65 V (12-bit)', parseInt(lastLine(r), 10), 2047, 20);
}

// Default blink sketch: the GP25 LED toggles and Serial counts millis.
{
  const r = await run(() => {}, '', 1.2);
  check('Pico on-board LED lit at 1.2 s', r('pico', 'ledL') > 0.001 ? 1 : 0, 1);
  check('Pico USB Serial greeting', r.serial().includes('Hello from the Pico!') ? 1 : 0, 1);
}

// Serial1 (UART0 on GP0) → USB-TTL terminal
{
  const r = await run((add, wire) => {
    add('t', 'usb-ttl');
    wire('t:RXD', 'pico:GP0');
    wire('t:GND', 'pico:GND.1');
  }, `void setup(){ Serial1.begin(9600); Serial1.println("from uart0"); } void loop(){}`, 0.1);
  check('Pico Serial1 → terminal', ((r.view('t')?.text as string) ?? '').trim(), 'from uart0');
}

// Wire (I²C0 on GP4/GP5) reads a DS1307 RTC.
{
  const r = await run((add, wire) => {
    add('rtc', 'ds1307');
    wire('rtc:SDA', 'pico:GP4'); wire('rtc:SCL', 'pico:GP5');
    wire('rtc:VCC', 'pico:3V3'); wire('rtc:GND', 'pico:GND.2');
  }, `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); }
void loop(){
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x5A); Wire.endTransmission(); // RTC RAM byte
  Wire.beginTransmission(0x68); Wire.write(0x08); byte e = Wire.endTransmission();
  Wire.requestFrom(0x68, 1); Serial.println(e == 0 && Wire.read() == 0x5A ? "found" : "missing"); delay(20);
}`, 0.3);
  check('Pico I2C writes and reads back DS1307 RAM', lastLine(r), 'found');
}

// An I²C scanner: arduino-pico bit-bangs zero-length probes on the pins, which the devices must answer.
{
  const r = await run((add, wire) => {
    add('rtc', 'ds1307');
    wire('rtc:SDA', 'pico:GP4'); wire('rtc:SCL', 'pico:GP5');
    wire('rtc:VCC', 'pico:3V3'); wire('rtc:GND', 'pico:GND.2');
  }, `#include <Wire.h>
void setup() {
  Serial.begin(115200);
  while (!Serial) delay(1);
  Wire.begin();
  Serial.print("found");
  for (byte a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { Serial.print(" 0x"); Serial.print(a, HEX); }
  }
  Serial.println();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x3C); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.endTransmission();
  Wire.requestFrom(0x68, 1);
  Serial.println(Wire.read() == 0x3C ? "hardware I2C still works" : "hardware I2C broken");
}
void loop() {}`, 0.6);
  const out = r.serial().trim().split('\n').map((l) => l.trim());
  check('Pico I2C scanner finds the DS1307 by zero-length probes', out[0] ?? '', 'found 0x68');
  check('Pico hardware I2C works after the bit-banged probes', out[1] ?? '', 'hardware I2C still works');
}

finish('pico');
