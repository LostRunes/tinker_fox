// Sensors, displays and actuators driven by real Arduino libraries.
import { check, circuit, finish, measure } from './testkit';
import type { Add, Connect } from './testkit';

const run = (build: (add: Add, wire: Connect) => void, code: string, seconds: number, window = 0.001) =>
  measure(circuit((add, wire) => {
    add('uno', 'arduino-uno');
    build(add, wire);
  }, { uno: code }), seconds, window);

const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
const power = (wire: Connect, id: string, vcc = 'VCC', gnd = 'GND') => {
  wire(`${id}:${vcc}`, 'uno:5V');
  wire(`${id}:${gnd}`, 'uno:GND.2');
};

// Servo
{
  const r = await run(
    (add, wire) => {
      add('s', 'servo-sg90');
      wire('s:V+', 'uno:5V');
      wire('s:GND', 'uno:GND.1');
      wire('s:PWM', 'uno:9');
    },
    `#include <Servo.h>
Servo s; void setup(){ s.attach(9); s.write(45); } void loop(){}`,
    0.3,
  );
  check('Servo.write(45) → angle (°)', r('s', 'angle'), 45, 2);
}

// HC-SR04 at 100 cm, measured with pulseIn
{
  const r = await run(
    (add, wire) => {
      add('u', 'hc-sr04', { distance: 100 });
      power(wire, 'u');
      wire('u:TRIG', 'uno:9');
      wire('u:ECHO', 'uno:10');
    },
    `void setup(){ Serial.begin(115200); pinMode(9, OUTPUT); pinMode(10, INPUT); }
void loop(){ digitalWrite(9, LOW); delayMicroseconds(2); digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);
  long d = pulseIn(10, HIGH); Serial.println(d * 0.0343 / 2); delay(60); }`,
    0.3,
  );
  check('HC-SR04 distance via pulseIn (cm)', parseFloat(lastLine(r)), 100, 1);
}

// DHT22 with the Adafruit DHT library
{
  const r = await run(
    (add, wire) => {
      add('d', 'dht22', { temperature: 24.5, humidity: 61.2 });
      power(wire, 'd');
      wire('d:DATA', 'uno:2');
    },
    `#include <DHT.h>
DHT dht(2, DHT22);
void setup(){ Serial.begin(115200); dht.begin(); delay(2100); Serial.print(dht.readTemperature(), 1); Serial.print(' '); Serial.println(dht.readHumidity(), 1); }
void loop(){}`,
    2.4,
  );
  check('DHT22 via Adafruit DHT', lastLine(r), '24.5 61.2');
}

// SSD1306 with Adafruit_SSD1306
{
  const r = await run(
    (add, wire) => {
      add('o', 'ssd1306-64');
      power(wire, 'o');
      wire('o:SDA', 'uno:A4');
      wire('o:SCL', 'uno:A5');
    },
    `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 d(128, 64, &Wire, -1);
void setup(){ Serial.begin(115200); Serial.println(d.begin(SSD1306_SWITCHCAPVCC, 0x3C) ? "ok" : "fail");
  d.clearDisplay(); d.fillRect(0, 0, 8, 8, SSD1306_WHITE); d.display(); }
void loop(){}`,
    1.0,
  );
  const v = r.view('o');
  const lit = v ? Array.from(v.ram as Uint8Array).reduce((a, b) => a + [...b.toString(2)].filter((c) => c === '1').length, 0) : 0;
  check('SSD1306 begin() over I²C', lastLine(r), 'ok');
  check('SSD1306 display on', v?.on ? 1 : 0, 1);
  check('SSD1306 8×8 block = 64 lit pixels', lit, 64);
}

// LCD 16×2 with I²C backpack
{
  const r = await run(
    (add, wire) => {
      add('l', 'lcd16x2-i2c');
      power(wire, 'l');
      wire('l:SDA', 'uno:A4');
      wire('l:SCL', 'uno:A5');
    },
    `#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup(){ lcd.init(); lcd.backlight(); lcd.print("Hello, Fox!"); lcd.setCursor(0, 1); lcd.print(42); }
void loop(){}`,
    2.0,
  );
  const lines = (r.view('l')?.lines as number[][]) ?? [];
  const text = lines.map((l) => String.fromCharCode(...l).trimEnd());
  check('LCD I²C line 1', text[0] ?? '', 'Hello, Fox!');
  check('LCD I²C line 2', text[1] ?? '', '42');
  check('LCD I²C backlight on', r.view('l')?.light ? 1 : 0, 1);
}

// LCD 16×2 parallel, 4-bit mode
{
  const r = await run(
    (add, wire) => {
      add('l', 'lcd16x2');
      wire('l:VSS', 'uno:GND.1');
      wire('l:VDD', 'uno:5V');
      wire('l:RW', 'uno:GND.1');
      wire('l:RS', 'uno:12');
      wire('l:E', 'uno:11');
      wire('l:D4', 'uno:5');
      wire('l:D5', 'uno:4');
      wire('l:D6', 'uno:3');
      wire('l:D7', 'uno:2');
    },
    `#include <LiquidCrystal.h>
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
void setup(){ lcd.begin(16, 2); lcd.print("Parallel LCD"); }
void loop(){}`,
    0.5,
  );
  const lines = (r.view('l')?.lines as number[][]) ?? [];
  check('LCD parallel (LiquidCrystal) line 1', String.fromCharCode(...(lines[0] ?? [])).trimEnd(), 'Parallel LCD');
}

// NeoPixel stick
{
  const r = await run(
    (add, wire) => {
      add('n', 'neopixel-strip-8');
      power(wire, 'n');
      wire('n:DIN', 'uno:6');
    },
    `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel px(8, 6, NEO_GRB + NEO_KHZ800);
void setup(){ px.begin(); px.setPixelColor(0, px.Color(255, 0, 0)); px.setPixelColor(1, px.Color(0, 255, 0)); px.setPixelColor(7, px.Color(0, 0, 255)); px.show(); }
void loop(){}`,
    0.3,
  );
  const c = (r.view('n')?.colors as number[]) ?? [];
  check('NeoPixel 0 = red (GRB 0x00FF00)', c[0] ?? -1, 0x00ff00);
  check('NeoPixel 1 = green (GRB 0xFF0000)', c[1] ?? -1, 0xff0000);
  check('NeoPixel 7 = blue (GRB 0x0000FF)', c[7] ?? -1, 0x0000ff);
}

// MAX7219 matrix with LedControl (bit-banged)
{
  const r = await run(
    (add, wire) => {
      add('m', 'max7219-matrix');
      power(wire, 'm');
      wire('m:DIN', 'uno:12');
      wire('m:CLK', 'uno:11');
      wire('m:CS', 'uno:10');
    },
    `#include <LedControl.h>
LedControl lc(12, 11, 10, 1);
void setup(){ lc.shutdown(0, false); lc.setIntensity(0, 8); lc.clearDisplay(0); lc.setRow(0, 0, B10100101); lc.setLed(0, 7, 7, true); }
void loop(){}`,
    0.3,
  );
  const rows = (r.view('m')?.rows as number[]) ?? [];
  check('MAX7219 on', r.view('m')?.on ? 1 : 0, 1);
  check('MAX7219 row 0', rows[0] ?? -1, 0b10100101);
  check('MAX7219 row 7', rows[7] ?? -1, 0b00000001);
}

// TM1637 with TM1637Display
{
  const r = await run(
    (add, wire) => {
      add('t', 'tm1637');
      power(wire, 't');
      wire('t:CLK', 'uno:2');
      wire('t:DIO', 'uno:3');
    },
    `#include <TM1637Display.h>
TM1637Display d(2, 3);
void setup(){ d.setBrightness(7); d.showNumberDec(1234); }
void loop(){}`,
    0.3,
  );
  const dg = (r.view('t')?.digits as number[]) ?? [];
  check('TM1637 shows 1234', dg.slice(0, 4).map((x) => x.toString(16)).join(','), '6,5b,4f,66');
}

// 4×4 keypad with the Keypad library
{
  const r = await run(
    (add, wire) => {
      add('k', 'keypad-4x4', { key: 9 });
      ['R1', 'R2', 'R3', 'R4'].forEach((p, i) => wire(`k:${p}`, `uno:${9 - i}`));
      ['C1', 'C2', 'C3', 'C4'].forEach((p, i) => wire(`k:${p}`, `uno:${5 - i}`));
    },
    `#include <Keypad.h>
char keys[4][4] = {{'1','2','3','A'},{'4','5','6','B'},{'7','8','9','C'},{'*','0','#','D'}};
byte rowPins[4] = {9, 8, 7, 6}; byte colPins[4] = {5, 4, 3, 2};
Keypad kp = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);
void setup(){ Serial.begin(115200); }
void loop(){ char k = kp.getKey(); if (k) Serial.println(k); }`,
    0.3,
  );
  check('Keypad reports held key "8" (row 3, col 2)', lastLine(r), '8');
}

// MPU6050 raw registers over Wire
{
  const r = await run(
    (add, wire) => {
      add('m', 'mpu6050', { az: 1, ax: 0.5 });
      power(wire, 'm');
      wire('m:SDA', 'uno:A4');
      wire('m:SCL', 'uno:A5');
    },
    `#include <Wire.h>
int16_t rd(uint8_t reg){ Wire.beginTransmission(0x68); Wire.write(reg); Wire.endTransmission(false); Wire.requestFrom(0x68, 2); return (Wire.read() << 8) | Wire.read(); }
void setup(){ Serial.begin(115200); Wire.begin();
  Wire.beginTransmission(0x68); Wire.write(0x75); Wire.endTransmission(false); Wire.requestFrom(0x68, 1); Serial.print(Wire.read(), HEX);
  Serial.print(' '); Serial.print(rd(0x3B)); Serial.print(' '); Serial.println(rd(0x3F)); }
void loop(){}`,
    0.3,
  );
  check('MPU6050 WHO_AM_I, ax, az raw', lastLine(r), '68 8192 16384');
}

// DS3231 with RTClib
{
  const r = await run(
    (add, wire) => {
      add('c', 'ds3231');
      power(wire, 'c');
      wire('c:SDA', 'uno:A4');
      wire('c:SCL', 'uno:A5');
    },
    `#include <RTClib.h>
RTC_DS3231 rtc;
void setup(){ Serial.begin(115200); if (!rtc.begin()) { Serial.println("none"); return; }
  rtc.adjust(DateTime(2030, 6, 15, 12, 30, 0)); delay(2000); DateTime n = rtc.now();
  Serial.print(n.year()); Serial.print('-'); Serial.print(n.month()); Serial.print('-'); Serial.print(n.day()); Serial.print(' ');
  Serial.print(n.hour()); Serial.print(':'); Serial.print(n.minute()); Serial.print(':'); Serial.println(n.second()); }
void loop(){}`,
    2.4,
  );
  check('DS3231 keeps time after adjust()', lastLine(r), '2030-6-15 12:30:2');
}

// Relay switching an LED from a 9 V supply
{
  const r = await run(
    (add, wire) => {
      add('rel', 'relay-module');
      add('psu', 'power-supply', { voltage: 9 });
      add('rl', 'resistor', { resistance: 1000 });
      add('led', 'led');
      power(wire, 'rel');
      wire('rel:IN', 'uno:7');
      wire('psu:+', 'rel:COM');
      wire('rel:NO', 'rl:1');
      wire('rl:2', 'led:A');
      wire('led:C', 'psu:-');
    },
    `void setup(){ pinMode(7, OUTPUT); digitalWrite(7, HIGH); } void loop(){}`,
    0.1,
  );
  check('Relay energised → LED via NO (mA)', r('led', 'current') * 1000, 7.1, 0.4);
}

// L298N driving a DC motor, then reversing
for (const forward of [true, false]) {
  const r = await run(
    (add, wire) => {
      add('drv', 'l298n');
      add('psu', 'power-supply', { voltage: 12 });
      add('m', 'dc-motor', { rpm: 200, ohms: 8 });
      wire('psu:+', 'drv:12V');
      wire('psu:-', 'drv:GND');
      wire('drv:GND', 'uno:GND.1');
      wire('drv:IN1', 'uno:8');
      wire('drv:IN2', 'uno:9');
      wire('drv:OUT1', 'm:+');
      wire('drv:OUT2', 'm:-');
    },
    `void setup(){ pinMode(8, OUTPUT); pinMode(9, OUTPUT); digitalWrite(8, ${forward ? 'HIGH' : 'LOW'}); digitalWrite(9, ${forward ? 'LOW' : 'HIGH'}); } void loop(){}`,
    1.0,
    0.05,
  );
  const rpm = r('m', 'rpm');
  check(`L298N ${forward ? 'forward' : 'reverse'}: motor spins ${forward ? '+' : '−'} (rpm > 250)`, (forward ? rpm : -rpm) > 250 ? 1 : 0, 1);
}

// 28BYJ-48 with the Stepper library: 512 of 2048 steps = 90°
{
  const r = await run(
    (add, wire) => {
      add('st', 'stepper-28byj48');
      wire('st:+', 'uno:5V');
      wire('st:-', 'uno:GND.1');
      ['IN1', 'IN2', 'IN3', 'IN4'].forEach((p, i) => wire(`st:${p}`, `uno:${8 + i}`));
    },
    `#include <Stepper.h>
Stepper s(2048, 8, 10, 9, 11);
void setup(){ s.setSpeed(15); s.step(512); } void loop(){}`,
    3.0,
  );
  check('28BYJ-48 quarter turn (°)', r('st', 'angle'), 90, 1);
}

// NEMA17 + A4988: 100 full steps = 180°
{
  const r = await run(
    (add, wire) => {
      add('nm', 'nema17-a4988');
      add('psu', 'power-supply', { voltage: 12 });
      wire('nm:VDD', 'uno:5V');
      wire('nm:GND', 'uno:GND.1');
      wire('psu:+', 'nm:VMOT');
      wire('psu:-', 'uno:GND.2');
      wire('nm:STEP', 'uno:3');
      wire('nm:DIR', 'uno:4');
      wire('nm:EN', 'uno:GND.3');
    },
    `void setup(){ pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(4, HIGH);
  for (int i = 0; i < 100; i++) { digitalWrite(3, HIGH); delayMicroseconds(500); digitalWrite(3, LOW); delayMicroseconds(500); } }
void loop(){}`,
    0.3,
  );
  check('NEMA17 100 steps (°)', r('nm', 'angle'), 180, 0.5);
}

// LM35 at 30 °C → analogRead ≈ 0.30 V × 1023 / 5
{
  const r = await run(
    (add, wire) => {
      add('t', 'lm35', { value: 30 });
      power(wire, 't');
      wire('t:AO', 'uno:A0');
    },
    `void setup(){ Serial.begin(115200); } void loop(){ Serial.println(analogRead(A0)); delay(20); }`,
    0.2,
  );
  check('LM35 30 °C analogRead', parseInt(lastLine(r), 10), 61, 1);
}

finish('module');
