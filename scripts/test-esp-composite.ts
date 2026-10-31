// ESP32 / ESP8266 boards with built-in screens, modems, LoRa + GPS and plant sensors.
import { check, circuit, finish, measure } from './testkit';

type Result = Awaited<ReturnType<typeof measure>>;
const boot = (type: string, code?: string, seconds = 1.6, props: Record<string, unknown> = {}) => measure(circuit((add) => add('b', type, props), code ? { b: code } : {}), seconds);
const lines = (r: Result) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
const redPixels = (r: Result) => ((r.view('b')?.fb as Uint16Array) ?? new Uint16Array()).filter((c) => c === 0xf800).length;
const litBits = (r: Result) => ((r.view('b')?.ram as Uint8Array) ?? new Uint8Array()).reduce((n, b) => n + [...b.toString(2)].filter((c) => c === '1').length, 0);

for (const [type, greeting, w, h] of [
  ['ttgo-t-display', 'T-Display', 135, 240],
  ['waveshare-s3-lcd-128', 'ESP32-S3 round LCD', 240, 240],
  ['waveshare-c6-lcd-147', 'ESP32-C6 LCD', 172, 320],
  ['esp8266-round-tft', 'ESP8266 round TFT', 240, 240],
  ['lilygo-t-qt-pro', 'T-QT Pro', 128, 128],
] as const) {
  const r = await boot(type);
  check(`${type} greets`, lines(r)[0], `Hello from the ${greeting}!`);
  // The default sketch fills a w/3 × h/4 red rectangle at (10, 10).
  check(`${type} built-in TFT shows the red rectangle (pixels)`, redPixels(r), Math.round(w / 3) * Math.round(h / 4));
}

for (const [type, greeting] of [
  ['esp32-oled', 'ESP32 OLED board'],
  ['nodemcu-oled', 'NodeMCU OLED board'],
] as const) {
  const r = await boot(type);
  check(`${type} greets`, lines(r)[0], `Hello from the ${greeting}!`);
  check(`${type} built-in OLED shows text`, litBits(r) > 200 ? 'drawn' : String(litBits(r)), 'drawn');
}

for (const type of ['ttgo-t-call', 'ttgo-t-sim7000g']) {
  const r = await boot(type, `void setup(){ Serial.begin(115200); Serial1.begin(9600, SERIAL_8N1, 26, 27); delay(200); Serial1.println("AT+CSQ"); }
void loop(){ while (Serial1.available()) Serial.write(Serial1.read()); delay(5); }`, 0.6, { signal: 17 });
  check(`${type}: on-board modem answers AT+CSQ`, lines(r).find((l) => l.startsWith('+CSQ')) ?? lines(r).join('|'), '+CSQ: 17,0');
}

{
  const r = await boot('ttgo-t-beam', `#include <SPI.h>
#include <LoRa.h>
void setup(){ Serial.begin(115200); Serial1.begin(9600, SERIAL_8N1, 34, 12); SPI.begin(5, 19, 27, 18); LoRa.setPins(18, 23, 26);
  Serial.println(LoRa.begin(433E6) ? "lora ok" : "lora fail"); }
void loop(){ while (Serial1.available()) Serial.write(Serial1.read()); delay(5); }`, 1.0);
  const out = lines(r);
  check('T-Beam: on-board SX127x answers LoRa.begin', out[0], 'lora ok');
  check('T-Beam: on-board GPS streams NMEA on Serial1', out.some((l) => l.startsWith('$GPGGA')) ? 'nmea' : out.slice(0, 3).join('|'), 'nmea');
}

{
  const r = await boot('ttgo-t-higrow', `#include <Wire.h>
#include <BH1750.h>
#include <DHT.h>
BH1750 light; DHT dht(16, DHT11);
void setup(){ Serial.begin(115200); Wire.begin(25, 26); light.begin(); dht.begin(); delay(1200);
  Serial.print(analogReadMilliVolts(32)); Serial.print(' '); Serial.print(analogReadMilliVolts(33) * 2); Serial.print(' ');
  Serial.print(light.readLightLevel(), 0); Serial.print(' '); Serial.println(dht.readHumidity(), 0); }
void loop(){ delay(50); }`, 1.6, { moisture: 40, battery: 3.9, lux: 800, humidity: 55 });
  const [soil, bat, lux, rh] = lines(r)[0].split(' ').map(Number);
  check('T-HiGrow soil probe at 40 % (mV)', soil, 2040, 30);
  check('T-HiGrow battery ÷ 2 (mV ×2)', bat, 3900, 40);
  check('T-HiGrow BH1750 light (lx)', lux, 800, 3);
  check('T-HiGrow DHT11 humidity (%)', rh, 55);
}

{
  const r = await boot('esp8266-weather-station', undefined, 2.5, { temperature: 19.5, humidity: 72, pressure: 998, lux: 1000 });
  const line = lines(r).find((l) => l.startsWith('t=')) ?? lines(r).join('|');
  const m = /t=([\d.]+) p=(\d+) h=(\d+) light=(\d+)/.exec(line);
  check('Weather station: BME280 temperature / pressure and DHT11 humidity', m ? `${m[1]} ${m[2]} ${m[3]}` : line, '19.5 998 72');
  check('Weather station: bright light reads high on A0', m ? (Number(m[4]) > 900 ? 'bright' : m[4]) : line, 'bright');
  check('Weather station: OLED shows the readings', litBits(r) > 200 ? 'drawn' : String(litBits(r)), 'drawn');
}

{
  const r = await boot('esp32-s3-cam', undefined, 1.5, { model: 'ov3660' });
  check('ESP32-S3 CAM default sketch grabs VGA JPEG frames', /Camera ready[\s\S]*640x480 JPEG, \d+ bytes/.test(r.serial()) ? 'ok' : r.serial().slice(0, 160), 'ok');
}

finish('ESP composite boards');
