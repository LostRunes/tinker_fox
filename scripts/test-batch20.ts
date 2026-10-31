// Batch 20: P10 HUB12 panel driven by DMD2 — hardware SPI (SPIDMD) and bit-banged (SoftDMD) on an Uno.
import { check, circuit, finish, measure } from './testkit';

const SKETCH = (kind: string) => `#include <SPI.h>
#include <DMD2.h>
${kind} dmd(1, 1);
void setup() {
  dmd.begin();
  dmd.drawFilledBox(0, 0, 7, 3);
  dmd.setPixel(31, 15);
  dmd.setPixel(20, 9);
}
void loop() {}`;

for (const kind of ['SPIDMD', 'SoftDMD']) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('p', 'p10-hub12');
        wire('p:VCC', 'uno:5V');
        wire('p:GND', 'uno:GND.1');
        for (const [a, b] of [['nOE', '9'], ['A', '6'], ['B', '7'], ['SCLK', '8'], ['R', '11'], ['CLK', '13']]) wire(`p:${a}`, `uno:${b}`);
      },
      { uno: SKETCH(kind) },
    ),
    0.3,
    0.1,
  );
  const lv = (r.view('p')?.levels as Uint8Array) ?? new Uint8Array(512);
  const at = (x: number, y: number) => lv[y * 32 + x];
  const lit = [...lv].filter((v) => v > 128).length;
  check(`${kind}: 8×4 box + 2 pixels lit`, lit, 34);
  check(`${kind}: corners of the box and the far pixel`, [at(0, 0), at(7, 3), at(31, 15), at(20, 9)].every((v) => v > 128) ? 'lit' : [at(0, 0), at(7, 3), at(31, 15), at(20, 9)].join(','), 'lit');
  check(`${kind}: neighbours stay dark`, [at(8, 0), at(0, 4), at(30, 15), at(20, 8)].every((v) => v < 20) ? 'dark' : [at(8, 0), at(0, 4), at(30, 15), at(20, 8)].join(','), 'dark');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('ph', 'ph-4in1-ttl', { ph: 6.85, temp: 22.4, ec: 1240 });
        wire('ph:VCC', 'uno:5V');
        wire('ph:GND', 'uno:GND.1');
        wire('ph:TX', 'uno:10');
        wire('ph:RX', 'uno:11');
      },
      {
        uno: `#include <SoftwareSerial.h>
SoftwareSerial probe(10, 11);
uint16_t crc(const uint8_t *b, int n) { uint16_t c = 0xFFFF; for (int i = 0; i < n; i++) { c ^= b[i]; for (int k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xA001 : c >> 1; } return c; }
void setup() {
  Serial.begin(115200); probe.begin(9600);
  uint8_t q[8] = {1, 3, 0, 0, 0, 4}; uint16_t c = crc(q, 6); q[6] = c & 0xFF; q[7] = c >> 8;
  probe.write(q, 8);
  uint8_t a[13]; int n = 0; unsigned long t = millis();
  while (n < 13 && millis() - t < 500) if (probe.available()) a[n++] = probe.read();
  bool ok = n == 13 && crc(a, 11) == (a[11] | (a[12] << 8));
  Serial.print(ok); for (int i = 0; i < 4; i++) { Serial.print(' '); Serial.print((a[3 + 2 * i] << 8) | a[4 + 2 * i]); }
  Serial.println();
}
void loop() {}`,
      },
    ),
    0.5,
  );
  check('4-in-1 probe: Modbus reply with valid CRC: ok pH×100 temp×10 EC TDS', r.serial().trim(), '1 685 224 1240 620');
}

// MMA9555L: pedometer status through the mailbox.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('ped', 'mma9555l', { cadence: 120, start: 1000 });
        wire('ped:VCC', 'uno:5V');
        wire('ped:GND', 'uno:GND.1');
        wire('ped:SDA', 'uno:A4');
        wire('ped:SCL', 'uno:A5');
      },
      {
        uno: `#include <Wire.h>
void setup() {
  Serial.begin(115200); Wire.begin();
  Wire.beginTransmission(0x4C); Wire.write(0x00); Wire.write(0x15); Wire.write(0x30); Wire.write(0x00); Wire.write(12); Wire.endTransmission();
  Wire.requestFrom(0x4C, 16); uint8_t b[16]; for (int i = 0; i < 16; i++) b[i] = Wire.read();
  int activity = b[4] >> 5; unsigned steps = (b[6] << 8) | b[7]; unsigned dist = (b[8] << 8) | b[9]; unsigned cal = (b[12] << 8) | b[13];
  Serial.print(b[0], HEX); Serial.print(' '); Serial.print(b[1], HEX); Serial.print(' '); Serial.print(activity);
  Serial.print(' '); Serial.print(steps); Serial.print(' '); Serial.print(dist); Serial.print(' '); Serial.println(cal);
}
void loop() {}`,
      },
    ),
    0.2,
  );
  check('MMA9555L: pedometer app reply (app, COCO, walking, steps, distance m, kcal)', r.serial().trim(), '15 80 2 1000 700 40');
}

// HDPM01: HP03 formulas on the EEPROM coefficients and ADC readings; compass heading.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('hp', 'hdpm01', { pressure: 1005, temperature: 23.5, heading: 90 });
        wire('hp:VDD', 'uno:3.3V');
        wire('hp:GND', 'uno:GND.1');
        wire('hp:SDA', 'uno:A4');
        wire('hp:SCL', 'uno:A5');
        wire('hp:XCLR', 'uno:7');
      },
      {
        uno: `#include <Wire.h>
uint16_t rd16(uint8_t a, uint8_t r) { Wire.beginTransmission(a); Wire.write(r); Wire.endTransmission(); Wire.requestFrom(a, (uint8_t)2); uint16_t v = Wire.read() << 8; return v | Wire.read(); }
long adc(uint8_t cmd) { Wire.beginTransmission(0x77); Wire.write(0xFF); Wire.write(cmd); Wire.endTransmission(); delay(40); return rd16(0x77, 0xFD); }
void setup() {
  Serial.begin(115200); Wire.begin(); pinMode(7, OUTPUT);
  long C[8]; for (int i = 1; i <= 7; i++) C[i] = rd16(0x50, 0x10 + 2 * (i - 1));
  Wire.beginTransmission(0x50); Wire.write(0x1E); Wire.endTransmission(); Wire.requestFrom(0x50, 4);
  int A = Wire.read(), B = Wire.read(), Cc = Wire.read(), D = Wire.read();
  digitalWrite(7, HIGH); delay(5);
  long D1 = adc(0xF0), D2 = adc(0xE8);
  digitalWrite(7, LOW);
  long d = D2 - C[5];
  long dUT = d - ((((d >> 7) * (d >> 7)) * (d >= 0 ? A : B)) >> Cc);
  long OFF = (C[2] + (((C[4] - 1024) * dUT) >> 14)) * 4;
  long SENS = C[1] + ((C[3] * dUT) >> 10);
  long X = ((SENS * (D1 - 7168)) >> 14) - OFF;
  long P = ((X * 10) >> 5) + C[7];
  long T = 250 + ((dUT * C[6]) >> 16) - (dUT >> D);
  Wire.beginTransmission(0x30); Wire.write(0x00); Wire.write(0x01); Wire.endTransmission(); delay(10);
  Wire.beginTransmission(0x30); Wire.write(0x00); Wire.endTransmission(); Wire.requestFrom(0x30, 5); Wire.read();
  int x = (Wire.read() << 8) | Wire.read(); int y = (Wire.read() << 8) | Wire.read();
  float heading = atan2(-(y - 2048), x - 2048) * 180 / PI; if (heading < 0) heading += 360;
  Serial.print(P); Serial.print(' '); Serial.print(T); Serial.print(' '); Serial.println(heading, 0);
}
void loop() {}`,
      },
    ),
    0.4,
  );
  const [p, t, h] = r.serial().trim().split(' ').map(Number);
  check('HDPM01: HP03 pressure (0.1 hPa)', p, 10050, 3);
  check('HDPM01: HP03 temperature (0.1 °C)', t, 235, 2);
  check('HDPM01: compass heading (°)', h, 90, 1);
}

finish('batch 20');
