// Batch 17 displays: ILI9488 (RGB666 SPI) + XPT2046, Pi 3.5" LCD (16-bit SPI), MCUFRIEND parallel shield +
// resistive touch, DWIN HMI and a HUB75 panel.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const on = (board: string, id: string) => (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add(id, board); build(add, wire); }, { [id]: code }), seconds);
const esp = on('esp32-devkitc', 'b');
const uno = on('arduino-uno', 'uno');
const mega = on('arduino-mega', 'mega');
const red = (r: Result, id: string) => ((r.view(id)?.fb as Uint16Array) ?? new Uint16Array()).filter((c) => c === 0xf800).length;
const lastLine = (r: Result) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '';

const RAW = (wide: boolean) => `#include <SPI.h>
void cmd(uint8_t c){ digitalWrite(16, LOW); digitalWrite(5, LOW); ${wide ? 'SPI.transfer(0); ' : ''}SPI.transfer(c); digitalWrite(5, HIGH); }
void dat(uint8_t d){ digitalWrite(16, HIGH); digitalWrite(5, LOW); ${wide ? 'SPI.transfer(0); ' : ''}SPI.transfer(d); digitalWrite(5, HIGH); }`;

{
  const r = await esp((add, wire) => {
    add('t', 'ili9488-tft', { pressed: true, tx: 1234, ty: 3210 });
    for (const [p, q] of [['VCC', '3V3'], ['GND', 'GND.1'], ['CS', 'IO5'], ['DC', 'IO16'], ['RESET', 'IO17'], ['SDI', 'IO23'], ['SCK', 'IO18'], ['SDO', 'IO19'], ['T_CLK', 'IO18'], ['T_DIN', 'IO23'], ['T_DO', 'IO19'], ['T_CS', 'IO4'], ['T_IRQ', 'IO27']]) wire(`t:${p}`, `b:${q}`);
  }, `${RAW(false)}
void setup(){ Serial.begin(115200); pinMode(5, OUTPUT); pinMode(16, OUTPUT); pinMode(4, OUTPUT); digitalWrite(4, HIGH); pinMode(17, OUTPUT); digitalWrite(17, HIGH); pinMode(27, INPUT);
  SPI.begin(18, 19, 23); cmd(0x11); cmd(0x3A); dat(0x66); cmd(0x29);
  cmd(0x2A); dat(0); dat(0); dat(0); dat(9); cmd(0x2B); dat(0); dat(0); dat(0); dat(9); cmd(0x2C);
  digitalWrite(16, HIGH); digitalWrite(5, LOW); for (int i = 0; i < 100; i++) { SPI.transfer(0xFC); SPI.transfer(0); SPI.transfer(0); } digitalWrite(5, HIGH);
  digitalWrite(4, LOW); SPI.transfer(0xD0); unsigned x = SPI.transfer(0) << 5; x |= SPI.transfer(0) >> 3; digitalWrite(4, HIGH);
  Serial.print(x); Serial.print(' '); Serial.println(digitalRead(27)); }
void loop(){ delay(50); }`, 0.3);
  check('ILI9488: 10×10 block in RGB666 (red pixels)', red(r, 't'), 100);
  check('XPT2046: X reading and T_IRQ low while touched', lastLine(r), '1234 0');
}

{
  const r = await esp((add, wire) => {
    add('t', 'pi-spi-lcd-35');
    for (const [p, q] of [['5V', '5V'], ['GND', 'GND.1'], ['LCD_CS', 'IO5'], ['RS', 'IO16'], ['RST', 'IO17'], ['MOSI', 'IO23'], ['SCLK', 'IO18'], ['MISO', 'IO19'], ['TP_CS', 'IO4']]) wire(`t:${p}`, `b:${q}`);
  }, `${RAW(true)}
void setup(){ pinMode(5, OUTPUT); pinMode(16, OUTPUT); pinMode(4, OUTPUT); digitalWrite(4, HIGH); pinMode(17, OUTPUT); digitalWrite(17, HIGH);
  SPI.begin(18, 19, 23); cmd(0x11); cmd(0x3A); dat(0x55); cmd(0x29);
  cmd(0x2A); dat(0); dat(0); dat(0); dat(9); cmd(0x2B); dat(0); dat(0); dat(0); dat(4); cmd(0x2C);
  digitalWrite(16, HIGH); digitalWrite(5, LOW); for (int i = 0; i < 50; i++) { SPI.transfer(0xF8); SPI.transfer(0x00); } digitalWrite(5, HIGH); }
void loop(){ delay(50); }`, 0.3);
  check('Pi 3.5" LCD: 16-bit SPI commands and pixel words (red pixels)', red(r, 't'), 50);
}

{
  const r = await uno((add, wire) => {
    add('t', 'tft-shield-24', { pressed: true, fx: 0.25, fy: 0.75 });
    for (const p of ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'A0', 'A1', 'A2', 'A3', 'A4']) wire(`t:${p}`, `uno:${p.replace(/^D/, '')}`);
    wire('t:5V', 'uno:5V');
    wire('t:GND', 'uno:GND.1');
  }, `#include <MCUFRIEND_kbv.h>
#include <TouchScreen.h>
MCUFRIEND_kbv tft;
TouchScreen ts(8, A3, A2, 9, 300);
void setup(){ Serial.begin(115200); uint16_t id = tft.readID(); tft.begin(id); tft.fillRect(0, 0, 20, 10, 0xF800);
  TSPoint p = ts.getPoint(); pinMode(A2, OUTPUT); pinMode(A3, OUTPUT);
  Serial.print(id, HEX); Serial.print(' '); Serial.print(p.x); Serial.print(' '); Serial.print(p.y); Serial.print(' '); Serial.println(p.z > 0 ? 1 : 0); }
void loop(){}`, 2.5);
  const [id, x, y, z] = lastLine(r).split(' ');
  check('MCUFRIEND shield: readID() over the parallel bus', id, '9341');
  check('MCUFRIEND shield: 20×10 rectangle drawn (red pixels)', red(r, 't'), 200);
  // The Uno's pin drive resistance loads the 300 Ω plate a little, as on real shields before calibration.
  check('Shield touch X ≈ 1023 × 0.25', Number(x), 256, 45);
  check('Shield touch Y ≈ 1023 × 0.75', Number(y), 767, 45);
  check('Shield touch pressure detected', z, '1');
}

{
  const r = await mega((add, wire) => {
    add('d', 'dwin-hmi-24', { touch: { text: '3', id: 1 } });
    wire('d:5V', 'mega:5V');
    wire('d:GND', 'mega:GND.1');
    wire('mega:18', 'd:RX');
    wire('d:TX', 'mega:19');
  }, `byte buf[16];
int frame(){ unsigned long t = millis(); int n = 0; while (millis() - t < 100) { if (Serial1.available()) { buf[n++] = Serial1.read(); if (n >= 3 && n == 3 + buf[2]) return n; } } return n; }
void setup(){ Serial.begin(115200); Serial1.begin(115200);
  int k = frame(); Serial.print("key "); Serial.println(k >= 9 ? buf[8] : -1);
  byte w[] = {0x5A, 0xA5, 0x05, 0x82, 0x10, 0x00, 0x00, 0x64}; Serial1.write(w, 8); frame(); Serial.print("ack "); Serial.print((char)buf[4]); Serial.println((char)buf[5]);
  byte q[] = {0x5A, 0xA5, 0x04, 0x83, 0x10, 0x00, 0x01}; Serial1.write(q, 7); frame(); Serial.print("value "); Serial.println((buf[7] << 8) | buf[8]); }
void loop(){}`, 0.6);
  const out = r.serial();
  check('DWIN: touch key 3 arrives as 5A A5 06 83 50 00 01 00 03', /key 3/.test(out) ? 'key 3' : out, 'key 3');
  check('DWIN: write VP answers OK', /ack OK/.test(out) ? 'OK' : out, 'OK');
  check('DWIN: read VP 0x1000 returns 100', lastLine(r), 'value 100');
}

{
  const r = await uno((add, wire) => {
    add('p', 'hub75-32x16');
    for (const [p, q] of [['R1', '2'], ['G1', '3'], ['B1', '4'], ['R2', '5'], ['G2', '6'], ['B2', '7'], ['A', 'A0'], ['B', 'A1'], ['C', 'A2'], ['CLK', '8'], ['LAT', '10'], ['OE', '9'], ['GND', 'GND.1'], ['VCC', '5V']]) wire(`p:${p}`, `uno:${q}`);
  }, `void setup(){ for (int i = 2; i <= 10; i++) pinMode(i, OUTPUT); pinMode(A0, OUTPUT); pinMode(A1, OUTPUT); pinMode(A2, OUTPUT); digitalWrite(9, HIGH);
  for (int x = 0; x < 32; x++) { digitalWrite(2, x % 2 == 0); digitalWrite(6, HIGH); digitalWrite(8, HIGH); digitalWrite(8, LOW); }
  digitalWrite(10, HIGH); digitalWrite(10, LOW); digitalWrite(9, LOW); }
void loop(){}`, 0.2);
  const c = (r.view('p')?.colors as Uint32Array) ?? new Uint32Array();
  check('HUB75: row 0 shows red on even columns only', `${c[0].toString(16)} ${c[1].toString(16)}`, 'ff0000 0');
  check('HUB75: row 8 (lower half, same address) shows green', (c[8 * 32] ?? 0).toString(16), 'ff00');
}

finish('batch 17');
