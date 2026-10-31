// Popular Arduino libraries on the ESP32 core, against simulated parts: SSD1306, LCD I²C, DHT22,
// DS18B20 (OneWire via GPIO registers), NeoPixel (via RMT), servo (LEDC), BMP280, IR remote.
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string, seconds: number, window = 0.001) =>
  measure(circuit((add, wire) => { add('esp', 'esp32-devkit'); build(add, wire); }, { esp: code }), seconds, window);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
type Wire = Parameters<Parameters<typeof circuit>[0]>[1];
const power = (wire: Wire, id: string, vcc = 'VCC') => {
  wire(`${id}:${vcc}`, 'esp:3V3');
  wire(`${id}:GND`, 'esp:GND.1');
};

// SSD1306 over I²C (GPIO21/22)
{
  const r = await run(
    (add, wire) => {
      add('o', 'ssd1306-64');
      power(wire, 'o');
      wire('o:SDA', 'esp:D21');
      wire('o:SCL', 'esp:D22');
    },
    `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 d(128, 64, &Wire, -1);
void setup(){ Serial.begin(115200); Serial.println(d.begin(SSD1306_SWITCHCAPVCC, 0x3C) ? "ok" : "fail");
  d.clearDisplay(); d.fillRect(0, 0, 8, 8, SSD1306_WHITE); d.display(); }
void loop(){ delay(100); }`,
    0.5,
  );
  const v = r.view('o');
  const lit = v ? Array.from(v.ram as Uint8Array).reduce((a, b) => a + [...b.toString(2)].filter((c) => c === '1').length, 0) : 0;
  check('ESP32 SSD1306 begin()', lastLine(r), 'ok');
  check('ESP32 SSD1306 8×8 block = 64 lit pixels', lit, 64);
}

// DHT22 on GPIO4
{
  const r = await run(
    (add, wire) => {
      add('d', 'dht22', { temperature: 24.5, humidity: 61.2 });
      power(wire, 'd');
      wire('d:DATA', 'esp:D4');
    },
    `#include <DHT.h>
DHT dht(4, DHT22);
void setup(){ Serial.begin(115200); dht.begin(); delay(2100); Serial.print(dht.readTemperature(), 1); Serial.print(' '); Serial.println(dht.readHumidity(), 1); }
void loop(){ delay(100); }`,
    2.4,
  );
  check('ESP32 DHT22 via Adafruit DHT', lastLine(r), '24.5 61.2');
}

// DS18B20 on GPIO4 (OneWire drives the ESP32 GPIO registers directly)
{
  const r = await run(
    (add, wire) => {
      add('t', 'ds18b20', { temperature: 27.25 });
      add('pu', 'resistor', { resistance: 4700 });
      wire('t:VDD', 'esp:3V3');
      wire('t:GND', 'esp:GND.2');
      wire('t:DQ', 'esp:D4');
      wire('pu:1', 'esp:3V3');
      wire('pu:2', 'esp:D4');
    },
    `#include <OneWire.h>
#include <DallasTemperature.h>
OneWire ow(4);
DallasTemperature sensors(&ow);
void setup(){ Serial.begin(115200); sensors.begin(); Serial.print(sensors.getDeviceCount()); Serial.print(' ');
  sensors.requestTemperatures(); Serial.println(sensors.getTempCByIndex(0), 2); }
void loop(){ delay(100); }`,
    1.2,
  );
  check('ESP32 DS18B20 count + temperature', lastLine(r), '1 27.25');
}

// NeoPixel stick on GPIO5 (Adafruit_NeoPixel → RMT)
{
  const r = await run(
    (add, wire) => {
      add('n', 'neopixel-strip-8');
      // WS2812s need 5 V; their 0.6 × VDD input threshold still takes the ESP32's 3.3 V data.
      wire('n:VCC', 'esp:VIN');
      wire('n:GND', 'esp:GND.1');
      wire('n:DIN', 'esp:D5');
    },
    `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel px(8, 5, NEO_GRB + NEO_KHZ800);
void setup(){ px.begin(); px.setPixelColor(0, px.Color(255, 0, 0)); px.setPixelColor(1, px.Color(0, 255, 0)); px.setPixelColor(7, px.Color(0, 0, 255)); px.show(); }
void loop(){ delay(100); }`,
    0.3,
  );
  const c = (r.view('n')?.colors as number[]) ?? [];
  check('ESP32 NeoPixel 0 = red (GRB 0x00FF00)', c[0] ?? -1, 0x00ff00);
  check('ESP32 NeoPixel 1 = green (GRB 0xFF0000)', c[1] ?? -1, 0xff0000);
  check('ESP32 NeoPixel 7 = blue (GRB 0x0000FF)', c[7] ?? -1, 0x0000ff);
}

// Servo driven by a 50 Hz LEDC pulse of 1.5 ms (16-bit duty) → 90°
{
  const r = await run(
    (add, wire) => {
      add('s', 'servo-sg90');
      wire('s:V+', 'esp:VIN');
      wire('s:GND', 'esp:GND.1');
      wire('s:PWM', 'esp:D13');
    },
    `void setup(){ ledcAttach(13, 50, 16); ledcWrite(13, 65536 * 15 / 200); }
void loop(){ delay(100); }`,
    0.5,
  );
  check('ESP32 LEDC servo pulse 1.5 ms → angle (°)', r('s', 'angle'), 90, 3);
}

// LCD 16×2 with I²C backpack
{
  const r = await run(
    (add, wire) => {
      add('l', 'lcd16x2-i2c');
      wire('l:VCC', 'esp:VIN');
      wire('l:GND', 'esp:GND.1');
      wire('l:SDA', 'esp:D21');
      wire('l:SCL', 'esp:D22');
    },
    `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup(){ lcd.init(); lcd.backlight(); lcd.print("ESP32 says hi"); }
void loop(){ delay(100); }`,
    1.5,
  );
  const lines = (r.view('l')?.lines as number[][]) ?? [];
  check('ESP32 LCD I2C line 1', lines[0] ? String.fromCharCode(...lines[0]).trimEnd() : '', 'ESP32 says hi');
}

finish('esp32 libs');
