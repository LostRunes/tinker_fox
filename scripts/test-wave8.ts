// Wave 8 against the libraries: APDS-9960, R307 fingerprint, AGS10, TTP229, VC-02, MAX485 + NPK
// soil sensor (common sketch pattern) and a two-board LoRa link.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number, board = 'arduino-uno') =>
  measure(circuit((add, wire) => { add('uno', board); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);
const P = (...vals: string[]) => vals.map((v, i) => `Serial.print(${v}); Serial.print(${i === vals.length - 1 ? "'\\n'" : "' '"});`).join(' ');
const i2c = (type: string, props: Record<string, unknown> = {}): Build => (add, wire) => {
  add('s', type, props);
  wire('s:VCC', 'uno:5V');
  wire('s:GND', 'uno:GND.1');
  wire('s:SDA', 'uno:A4');
  wire('s:SCL', 'uno:A5');
};

{
  const r = await run(i2c('apds9960', { proximity: 77, red: 1000, green: 500, blue: 250 }), `#include <Adafruit_APDS9960.h>
Adafruit_APDS9960 apds;
void setup(){ Serial.begin(115200); if (!apds.begin()) Serial.println("fail"); apds.enableProximity(true); apds.enableColor(true); }
void loop(){ uint16_t r, g, b, c; while (!apds.colorDataReady()) delay(5); apds.getColorData(&r, &g, &b, &c); ${P('apds.readProximity()', 'r', 'g', 'b')} delay(50); }`, 0.5);
  check('APDS-9960 proximity and RGB (counts at ATIME 252)', lastLine(r), '77 1000 500 250');
}

{
  const r = await run(i2c('apds9960', { gesture: 'left' }), `#include <Adafruit_APDS9960.h>
Adafruit_APDS9960 apds;
void setup(){ Serial.begin(115200); apds.begin(); apds.enableProximity(true); apds.enableGesture(true); }
void loop(){ uint8_t g = apds.readGesture(); if (g) Serial.println(g); }`, 1.2);
  check('APDS-9960 swipe left → readGesture() = 3', lastLine(r), '3');
}

for (const finger of ['3', 'none']) {
  const r = await run((add, wire) => {
    add('f', 'r307-fingerprint', { finger });
    wire('f:VCC', 'uno:5V');
    wire('f:GND', 'uno:GND.1');
    wire('f:TX', 'uno:2');
    wire('f:RX', 'uno:3');
  }, `#include <Adafruit_Fingerprint.h>
SoftwareSerial ss(2, 3);
Adafruit_Fingerprint f(&ss);
void setup(){ Serial.begin(115200); f.begin(57600); if (!f.verifyPassword()) Serial.println("no sensor"); f.getTemplateCount(); }
void loop(){ uint8_t p = f.getImage(); if (p == FINGERPRINT_OK && f.image2Tz() == FINGERPRINT_OK && f.fingerFastSearch() == FINGERPRINT_OK) { ${P('f.fingerID', 'f.confidence', 'f.templateCount')} }
  else { ${P('-(int)p', '0', 'f.templateCount')} } delay(50); }`, 1.8);
  check(`R307 with ${finger === 'none' ? 'no finger' : 'finger #3'} (id, confidence, templates)`, lastLine(r), finger === 'none' ? '-2 0 5' : '3 100 5');
}

{
  const r = await run(i2c('ags10', { tvoc: 321 }), `#include <Wire.h>
#include <AGS10.h>
AGS10 s;
bool ready;
void setup(){ Serial.begin(115200); Wire.begin(); s.begin(&Wire, 0x1A); delay(10); ready = s.isReady(); }
void loop(){ ${P('ready', 's.readTVOC()')} delay(100); }`, 0.6);
  check('AGS10 ready and TVOC (ppb)', lastLine(r), '1 321');
}

{
  const r = await run((add, wire) => {
    add('k', 'ttp229', { keys: (1 << 0) | (1 << 6) | (1 << 15) });
    wire('k:VCC', 'uno:5V');
    wire('k:GND', 'uno:GND.1');
    wire('k:SCL', 'uno:8');
    wire('k:SDO', 'uno:9');
  }, `void setup(){ Serial.begin(115200); pinMode(8, OUTPUT); digitalWrite(8, HIGH); pinMode(9, INPUT); }
void loop(){ delay(5); for (int i = 1; i <= 16; i++) { digitalWrite(8, LOW); delayMicroseconds(2); if (!digitalRead(9)) { Serial.print(i); Serial.print(' '); } digitalWrite(8, HIGH); delayMicroseconds(2); } Serial.println(); }`, 0.3);
  check('TTP229 touched keys 1, 7 and 16', lastLine(r), '1 7 16');
}

{
  const r = await run((add, wire) => {
    add('v', 'vc-02', { phrase: 'light-on', spoken: 1 });
    wire('v:VCC', 'uno:5V');
    wire('v:GND', 'uno:GND.1');
    wire('v:TX', 'uno:19');
    wire('v:RX', 'uno:18');
  }, `void setup(){ Serial.begin(115200); Serial1.begin(115200); }
void loop(){ if (Serial1.available() >= 5) { for (int i = 0; i < 5; i++) { Serial.print(Serial1.read(), HEX); Serial.print(' '); } Serial.println(); } }`, 0.5, 'arduino-mega');
  check('VC-02 frame for "turn on the light"', lastLine(r), '5A 27 0 0 81');
}

{
  const r = await run((add, wire) => {
    add('m', 'max485');
    add('s', 'soil-npk', { n: 42, p: 28, k: 48 });
    wire('m:VCC', 'uno:5V');
    wire('m:GND', 'uno:GND.1');
    wire('s:VCC', 'uno:5V');
    wire('s:GND', 'uno:GND.1');
    wire('m:A', 's:A');
    wire('m:B', 's:B');
    wire('m:RO', 'uno:10');
    wire('m:DI', 'uno:11');
    wire('m:DE', 'uno:8');
    wire('m:RE', 'uno:7');
  }, `#include <SoftwareSerial.h>
SoftwareSerial mod(10, 11);
const byte nitro[] = {0x01, 0x03, 0x00, 0x1E, 0x00, 0x01, 0xE4, 0x0C};
const byte phos[] = {0x01, 0x03, 0x00, 0x1F, 0x00, 0x01, 0xB5, 0xCC};
const byte pota[] = {0x01, 0x03, 0x00, 0x20, 0x00, 0x01, 0x85, 0xC0};
byte values[11];
byte ask(const byte *req){ digitalWrite(8, HIGH); digitalWrite(7, HIGH); delay(10);
  if (mod.write(req, 8) == 8) { digitalWrite(8, LOW); digitalWrite(7, LOW); delay(20); for (byte i = 0; i < 7; i++) values[i] = mod.read(); }
  return values[4]; }
void setup(){ Serial.begin(115200); mod.begin(9600); pinMode(8, OUTPUT); pinMode(7, OUTPUT); }
void loop(){ byte n = ask(nitro); delay(50); byte p = ask(phos); delay(50); byte k = ask(pota); ${P('n', 'p', 'k')} delay(100); }`, 1.2);
  check('NPK soil sensor over MAX485 (N P K mg/kg)', lastLine(r), '42 28 48');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        for (const id of ['a', 'b']) {
          add(id, 'arduino-uno');
          add(`${id}lora`, 'lora-sx1278', { rssi: -71 });
          wire(`${id}lora:3V3`, `${id}:3.3V`);
          wire(`${id}lora:GND`, `${id}:GND.1`);
          wire(`${id}lora:NSS`, `${id}:10`);
          wire(`${id}lora:MOSI`, `${id}:11`);
          wire(`${id}lora:MISO`, `${id}:12`);
          wire(`${id}lora:SCK`, `${id}:13`);
          wire(`${id}lora:RST`, `${id}:9`);
          wire(`${id}lora:DIO0`, `${id}:2`);
        }
      },
      {
        a: `#include <LoRa.h>
int n = 0;
void setup(){ LoRa.setPins(10, 9, 2); LoRa.begin(433E6); }
void loop(){ delay(100); LoRa.beginPacket(); LoRa.print("hello "); LoRa.print(n++); LoRa.endPacket(); }`,
        b: `#include <LoRa.h>
void setup(){ Serial.begin(115200); LoRa.setPins(10, 9, 2); if (!LoRa.begin(433E6)) Serial.println("fail"); }
void loop(){ int size = LoRa.parsePacket(); if (size) { String s; while (LoRa.available()) s += (char)LoRa.read(); Serial.print(s); Serial.print(' '); Serial.println(LoRa.packetRssi()); } }`,
      },
    ),
    0.9,
  );
  const line = lastLine(r);
  check('LoRa: board B receives board A packets', /^hello \d+ -71$/.test(line) ? 'ok' : line, 'ok');
}

finish('wave 8');
