// ESP32 DevKit (API-level WebAssembly core): GPIO, Serial, ADC, LEDC PWM, DAC, I²C, Serial2, interrupts.
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string | undefined, seconds: number, window = 0.001, typed?: { text: string; at: number }) =>
  measure(circuit((add, wire) => { add('esp', 'esp32-devkit'); build(add, wire); }, code ? { esp: code } : {}), seconds, window, typed && { board: 'esp', ...typed });
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

// Default sketch: greeting, blue LED on GPIO2 lit during the first half second.
{
  const r = await run(() => {}, undefined, 0.3);
  check('ESP32 Serial greeting', r.serial().split('\n')[0].trim(), 'Hello from the ESP32!');
  check('ESP32 GPIO2 LED lit at 0.3 s', r('esp', 'ledL') > 0.0001 ? 1 : 0, 1);
}

// GPIO34 (ADC1) reads a 1.65 V divider off 3V3; analogReadMilliVolts and analogRead (12-bit, 3.1 V full scale).
{
  const r = await run((add, wire) => {
    add('r1', 'resistor', { resistance: 10000 });
    add('r2', 'resistor', { resistance: 10000 });
    wire('esp:3V3', 'r1:1'); wire('r1:2', 'esp:D34'); wire('esp:D34', 'r2:1'); wire('r2:2', 'esp:GND.1');
  }, `void setup(){ Serial.begin(115200); }
void loop(){ Serial.printf("%u %d\\n", analogReadMilliVolts(34), analogRead(34)); delay(10); }`, 0.1);
  const [mv, raw] = lastLine(r).split(' ').map(Number);
  check('ESP32 analogReadMilliVolts(34) of 1.65 V', mv, 1650, 15);
  check('ESP32 analogRead(34) (12-bit, 3.1 V full scale)', raw, 2180, 25);
}

// GPIO18 drives an LED; LEDC PWM at 25 % on GPIO25 through an RC filter.
{
  const r = await run((add, wire) => {
    add('rl', 'resistor', { resistance: 220 });
    add('led', 'led');
    add('r', 'resistor', { resistance: 1000 });
    add('c', 'electrolytic', { capacitance: 100e-6 });
    wire('esp:D18', 'rl:1'); wire('rl:2', 'led:A'); wire('led:C', 'esp:GND.1');
    wire('esp:D27', 'r:1'); wire('r:2', 'c:+'); wire('c:-', 'esp:GND.2');
  }, `void setup(){ pinMode(18, OUTPUT); digitalWrite(18, HIGH); ledcAttach(27, 5000, 8); ledcWrite(27, 64); }
void loop(){ delay(100); }`, 0.6, 0.1);
  check('ESP32 GPIO18 lights LED (mA)', r('led', 'current') * 1000, 6.3, 1.2);
  check('ESP32 LEDC 25 % on GPIO27 filtered (V)', r('c', 'v'), 0.825, 0.06);
}

// dacWrite(25, 128) → about 1.66 V.
{
  const r = await run((add, wire) => {
    add('r', 'resistor', { resistance: 100000 });
    wire('esp:D25', 'r:1'); wire('r:2', 'esp:GND.1');
  }, `void setup(){ dacWrite(25, 128); } void loop(){ delay(100); }`, 0.05);
  check('ESP32 DAC GPIO25 = 128 (V)', r('r', 'current') * 100000, 1.656, 0.03);
}

// Wire on GPIO21/22: write and read back DS1307 RAM.
{
  const r = await run((add, wire) => {
    add('rtc', 'ds1307');
    wire('rtc:SDA', 'esp:D21'); wire('rtc:SCL', 'esp:D22');
    wire('rtc:VCC', 'esp:3V3'); wire('rtc:GND', 'esp:GND.1');
  }, `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); }
void loop(){
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x5A); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.endTransmission(false);
  Wire.requestFrom(0x68, 1); Serial.println(Wire.read() == 0x5A ? "ok" : "bad");
  Wire.beginTransmission(0x50); Serial.println(Wire.endTransmission());
  delay(20);
}`, 0.1);
  const lines = r.serial().trim().split('\n').map((l) => l.trim());
  check('ESP32 I2C write + read back RTC RAM', lines[lines.length - 2], 'ok');
  check('ESP32 I2C missing device NACKs (endTransmission = 2)', lines[lines.length - 1], '2');
}

// Serial2 (GPIO17 TX) → USB-TTL terminal.
{
  const r = await run((add, wire) => {
    add('t', 'usb-ttl');
    wire('t:RXD', 'esp:TX2');
    wire('t:GND', 'esp:GND.1');
  }, `void setup(){ Serial2.begin(9600); Serial2.println("from serial2"); } void loop(){ delay(100); }`, 0.1);
  check('ESP32 Serial2 → terminal', ((r.view('t')?.text as string) ?? '').trim(), 'from serial2');
}

// attachInterrupt on GPIO4 counts a 50 Hz clock for 0.5 s.
{
  const r = await run((add, wire) => {
    add('clk', 'clock-generator', { frequency: '50' });
    wire('clk:CLK', 'esp:D4'); wire('clk:GND', 'esp:GND.1');
  }, `volatile int n = 0; void IRAM_ATTR tick(){ n++; }
void setup(){ Serial.begin(115200); pinMode(4, INPUT); attachInterrupt(digitalPinToInterrupt(4), tick, RISING); delay(500); Serial.println(n); }
void loop(){ delay(100); }`, 0.6);
  check('ESP32 interrupt edge count in 0.5 s', parseInt(lastLine(r), 10), 25, 1);
}

// Serial Monitor input → echo.
{
  const r = await run(() => {}, `void setup(){ Serial.begin(115200); }
void loop(){ while (Serial.available()) { Serial.print("echo "); Serial.println((char)Serial.read()); } delay(5); }`, 0.1, 0.001, { text: 'ok', at: 0.05 });
  check('ESP32 Serial input → echo', r.serial().trim().replace(/\r/g, ''), 'echo o\necho k');
}

finish('esp32');
