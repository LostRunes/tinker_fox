// Batch 10: TCA9548A, 74HC595 module, 0.66" / SSD1309 OLEDs, RS-232/422/485 transceivers, MCP2515 CAN,
// DAC0808, APDS-9930, TSL2584, HX710B, CS1238, ISD1820, DRV2605L, IR2110, SG3525, ICL8038, LM723,
// lost-model alarm and the PWM motor speed controller.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
type Result = Awaited<ReturnType<typeof measure>>;
const run = (build: Build, code: string, seconds: number, window?: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds, window);
const solve = (build: Build, seconds = 0.02, window?: number) => measure(circuit(build), seconds, window);
const lastLine = (r: Result) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Result) => lastLine(r).split(/\s+/).map(Number);
const P = (...vals: string[]) => vals.map((v, i) => `Serial.print(${v}); Serial.print(${i === vals.length - 1 ? "'\\n'" : "' '"});`).join(' ');
const power = (wire: Connect, id: string, vcc = 'VCC', gnd = 'GND', board = 'uno') => {
  wire(`${id}:${vcc}`, `${board}:5V`);
  wire(`${id}:${gnd}`, `${board}:GND.1`);
};
const litBits = (ram: Uint8Array) => ram.reduce((n, b) => n + [...b.toString(2)].filter((c) => c === '1').length, 0);

{
  const r = await run((add, wire) => {
    add('mux', 'tca9548a');
    power(wire, 'mux', 'VIN');
    wire('mux:SDA', 'uno:A4');
    wire('mux:SCL', 'uno:A5');
    for (const ch of [0, 1]) {
      add(`e${ch}`, 'pcf8574');
      power(wire, `e${ch}`);
      wire(`e${ch}:SDA`, `mux:SD${ch}`);
      wire(`e${ch}:SCL`, `mux:SC${ch}`);
    }
  }, `#include <Wire.h>
void sel(byte ch){ Wire.beginTransmission(0x70); Wire.write(ch == 255 ? 0 : 1 << ch); Wire.endTransmission(); }
int rd(){ Wire.requestFrom(0x20, 1); return Wire.read(); }
void setup(){ Serial.begin(115200); Wire.begin();
  sel(255); Wire.beginTransmission(0x20); int none = Wire.endTransmission();
  sel(0); Wire.beginTransmission(0x20); Wire.write(0x0F); Wire.endTransmission();
  sel(1); Wire.beginTransmission(0x20); Wire.write(0xF0); Wire.endTransmission();
  sel(0); int a = rd(); sel(1); int b = rd();
  ${P('none', 'a', 'b')} }
void loop(){}`, 0.3);
  check('TCA9548A: same address on two channels (NACK with none selected, ch0, ch1)', lastLine(r), '2 15 240');
}

{
  const r = await run((add, wire) => {
    add('sr', '74hc595-module');
    power(wire, 'sr');
    wire('sr:SER', 'uno:10');
    wire('sr:SRCLK', 'uno:11');
    wire('sr:RCLK', 'uno:12');
    wire('sr:~OE', 'uno:GND.2');
    wire('sr:~SRCLR', 'uno:5V');
    ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'].forEach((q, i) => wire(`sr:${q}`, `uno:${i + 2}`));
  }, `void setup(){ Serial.begin(115200); pinMode(10, OUTPUT); pinMode(11, OUTPUT); pinMode(12, OUTPUT);
  shiftOut(10, 11, MSBFIRST, 0xA5); digitalWrite(12, HIGH); digitalWrite(12, LOW); delay(5);
  int v = 0; for (int i = 0; i < 8; i++) v |= digitalRead(2 + i) << i; ${P('v')} }
void loop(){}`, 0.2);
  check('74HC595 module latches 0xA5 onto QA–QH', nums(r)[0], 0xa5);
}

{
  const r = await run((add, wire) => {
    add('o', 'ssd1306-64x48');
    power(wire, 'o');
    wire('o:SDA', 'uno:A4');
    wire('o:SCL', 'uno:A5');
  }, `#include <U8g2lib.h>
#include <Wire.h>
U8G2_SSD1306_64X48_ER_1_HW_I2C u8g2(U8G2_R0);
void setup(){ u8g2.begin(); u8g2.firstPage(); do { u8g2.drawBox(0, 0, 64, 48); } while (u8g2.nextPage()); }
void loop(){}`, 0.6);
  const v = r.view('o');
  const ram = v?.ram as Uint8Array;
  let inside = 0;
  for (let page = 0; page < 6; page++) for (let c = 32; c < 96; c++) inside += litBits(ram.slice(page * 128 + c, page * 128 + c + 1));
  check('0.66" OLED: U8g2 64×48 full box lands in RAM columns 32–95', `${inside} ${litBits(ram)}`, '3072 3072');
}

{
  const r = await run((add, wire) => {
    add('o', 'ssd1309-spi');
    power(wire, 'o');
    wire('o:SCK', 'uno:13');
    wire('o:SDA', 'uno:11');
    wire('o:CS', 'uno:10');
    wire('o:DC', 'uno:9');
    wire('o:RES', 'uno:8');
  }, `#include <Adafruit_SSD1306.h>
#include <SPI.h>
Adafruit_SSD1306 d(128, 64, &SPI, 9, 8, 10);
void setup(){ d.begin(SSD1306_SWITCHCAPVCC); d.clearDisplay(); d.fillRect(0, 0, 10, 8, SSD1306_WHITE); d.display(); }
void loop(){}`, 0.5);
  const v = r.view('o');
  check('SSD1309 SPI OLED: 10×8 box lit, panel on', `${litBits(v?.ram as Uint8Array)} ${v?.on}`, '80 true');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('u', 'max232');
    add('dmm', 'multimeter');
    add('dmm2', 'multimeter');
    wire('u:VCC', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('u:T1IN', 'psu:+');
    wire('u:T1OUT', 'u:R1IN');
    wire('dmm:V', 'u:T1OUT');
    wire('dmm:COM', 'psu:-');
    wire('dmm2:V', 'u:R1OUT');
    wire('dmm2:COM', 'psu:-');
  });
  check('MAX232: T1IN high → T1OUT at the negative rail into 5 kΩ (V)', r('dmm', 'v'), (-8.5 * 5000) / 5500, 0.1);
  check('MAX232: R1IN negative → R1OUT high (V)', r('dmm2', 'v'), 5, 0.1);
}

{
  // UART → MAX3232 (RS-232) → RS232/RS485 converter → RS-485 pair → MAX490 receiver → second board.
  const r = await measure(
    circuit(
      (add, wire) => {
        add('a', 'arduino-uno');
        add('b', 'arduino-uno');
        add('m', 'max3232-db9');
        add('c', 'rs232-rs485');
        add('x', 'max490');
        power(wire, 'm', 'VCC', 'GND', 'a');
        power(wire, 'c', 'VCC', 'GND', 'a');
        wire('a:GND.2', 'b:GND.1');
        wire('x:VCC', 'b:5V');
        wire('x:GND', 'b:GND.2');
        wire('m:DB9-GND', 'a:GND.1');
        wire('a:11', 'm:TXD');
        wire('m:DB9-TX', 'c:232-TX');
        wire('c:A', 'x:A');
        wire('c:B', 'x:B');
        wire('x:RO', 'b:10');
      },
      {
        a: `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void setup(){ s.begin(9600); }
void loop(){ s.println("RS485 OK"); delay(30); }`,
        b: `#include <SoftwareSerial.h>
SoftwareSerial s(10, 11);
void setup(){ Serial.begin(115200); s.begin(9600); }
void loop(){ if (s.available()) { String l = s.readStringUntil('\\n'); l.trim(); if (l.length()) { Serial.print("got:"); Serial.println(l); } } }`,
      },
    ),
    0.25,
  );
  check('UART → MAX3232 → RS232/485 converter → MAX490 → UART', lastLine(r), 'got:RS485 OK');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        for (const id of ['a', 'b']) {
          add(id, 'arduino-uno');
          add(`can${id}`, 'mcp2515-can');
          power(wire, `can${id}`, 'VCC', 'GND', id);
          for (const [p, q] of [['CS', '10'], ['SO', '12'], ['SI', '11'], ['SCK', '13'], ['INT', '2']]) wire(`can${id}:${p}`, `${id}:${q}`);
        }
        wire('a:GND.2', 'b:GND.2');
        wire('cana:CANH', 'canb:CANH');
        wire('cana:CANL', 'canb:CANL');
      },
      {
        a: `#include <CAN.h>
void setup(){ CAN.setClockFrequency(8E6); CAN.begin(500E3); }
void loop(){ CAN.beginPacket(0x12); CAN.write('h'); CAN.write('i'); CAN.write(42); CAN.endPacket();
  CAN.beginExtendedPacket(0x1abcdef); CAN.write(7); CAN.endPacket(); delay(20); }`,
        b: `#include <CAN.h>
void setup(){ Serial.begin(115200); CAN.setClockFrequency(8E6); if (!CAN.begin(500E3)) Serial.println("begin failed"); }
void loop(){ int n = CAN.parsePacket(); if (n) { Serial.print(CAN.packetExtended() ? 'X' : 'S'); Serial.print(CAN.packetId(), HEX);
  while (CAN.available()) { Serial.print(' '); Serial.print(CAN.read()); } Serial.println(); } }`,
      },
    ),
    0.3,
  );
  const lines = r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
  check('MCP2515 CAN: standard frame 0x12 between two boards', lines.find((l) => l.startsWith('S')) ?? lines.join('|'), 'S12 104 105 42');
  check('MCP2515 CAN: extended frame 0x1ABCDEF', lines.find((l) => l.startsWith('X')) ?? lines.join('|'), 'X1ABCDEF 7');
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('u', 'dac0808');
    add('rref', 'resistor', { resistance: 5000 });
    add('rl', 'resistor', { resistance: 1000 });
    add('dmm', 'multimeter');
    wire('u:VCC', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('u:VEE', 'psu:-');
    wire('psu:+', 'rref:1');
    wire('rref:2', 'u:VREF+');
    wire('u:VREF-', 'psu:-');
    for (let i = 1; i <= 8; i++) wire(`u:A${i}`, i === 1 || i === 8 ? 'psu:+' : 'psu:-');
    wire('psu:+', 'rl:1');
    wire('rl:2', 'u:IO');
    wire('dmm:V', 'psu:+');
    wire('dmm:COM', 'u:IO');
  });
  check('DAC0808 code 0x81, Iref ≈ 1 mA → 1 kΩ drop (V)', r('dmm', 'v'), (5 / 5010) * (129 / 256) * 1000, 0.002);
}

{
  const r = await run((add, wire) => {
    add('s', 'apds9930', { lux: 300, proximity: 200 });
    power(wire, 's');
    wire('s:SDA', 'uno:A4');
    wire('s:SCL', 'uno:A5');
  }, `#include <Wire.h>
void w(byte r, byte v){ Wire.beginTransmission(0x39); Wire.write(0x80 | r); Wire.write(v); Wire.endTransmission(); }
void setup(){ Serial.begin(115200); Wire.begin(); w(0x00, 0); w(0x01, 0xDB); w(0x0F, 0x20); w(0x00, 0x07); delay(120);
  Wire.beginTransmission(0x39); Wire.write(0x92); Wire.endTransmission(); Wire.requestFrom(0x39, 1); int id = Wire.read();
  Wire.beginTransmission(0x39); Wire.write(0xA0 | 0x14); Wire.endTransmission(); Wire.requestFrom(0x39, 6);
  unsigned ch0 = Wire.read(); ch0 |= Wire.read() << 8; unsigned ch1 = Wire.read(); ch1 |= Wire.read() << 8; unsigned p = Wire.read(); p |= Wire.read() << 8;
  float lpc = 0.49 * 52 / (2.73 * (256 - 0xDB));
  float lux = max(ch0 - 1.862 * ch1, 0.746 * ch0 - 1.291 * ch1) * lpc;
  ${P('id', 'lux', 'p')} }
void loop(){}`, 0.4);
  const [id, lux, p] = nums(r);
  check('APDS-9930 ID register', id, 0x39);
  check('APDS-9930 lux from CH0/CH1', lux, 300, 1.5);
  check('APDS-9930 proximity count', p, 200);
}

{
  const r = await run((add, wire) => {
    add('s', 'tsl2584', { lux: 450 });
    power(wire, 's');
    wire('s:SDA', 'uno:A4');
    wire('s:SCL', 'uno:A5');
  }, `#include <Wire.h>
void w(byte r, byte v){ Wire.beginTransmission(0x39); Wire.write(0x80 | r); Wire.write(v); Wire.endTransmission(); }
void setup(){ Serial.begin(115200); Wire.begin(); w(0x01, 0xDB); w(0x07, 0x00); w(0x00, 0x03); delay(120);
  Wire.beginTransmission(0x39); Wire.write(0xA0 | 0x14); Wire.endTransmission(); Wire.requestFrom(0x39, 4);
  unsigned ch0 = Wire.read(); ch0 |= Wire.read() << 8; unsigned ch1 = Wire.read(); ch1 |= Wire.read() << 8;
  float lux = (ch0 - 2.0 * ch1) * 53 / (37 * 2.7); ${P('lux')} }
void loop(){}`, 0.4);
  check('TSL2584 lux from CH0/CH1', nums(r)[0], 450, 2);
}

{
  const r = await run((add, wire) => {
    add('p', 'hx710b-pressure', { pressure: 10 });
    power(wire, 'p');
    wire('p:OUT', 'uno:3');
    wire('p:SCK', 'uno:2');
    add('c', 'cs1238', { gain: '128' });
    add('ref', 'power-supply', { voltage: 0.01 });
    power(wire, 'c');
    wire('c:DOUT', 'uno:5');
    wire('c:SCLK', 'uno:4');
    wire('ref:+', 'c:AINP');
    wire('ref:-', 'c:AINN');
    wire('c:AINN', 'uno:GND.2');
  }, `#include <HX711.h>
HX711 p, c;
void setup(){ Serial.begin(115200); p.begin(3, 2); c.begin(5, 4); }
void loop(){ ${P('p.read()', 'c.read()')} delay(150); }`, 0.6);
  const [p, c] = nums(r);
  check('HX710B pressure module raw at 10 kPa (offset + 10 × scale)', p, 500_000 + 10 * 150_000);
  check('CS1238 10 mV × 128 / 5 V × 2²³', c, Math.round((0.01 * 128 / 5) * 0x800000), 3000);
}

{
  const r = await run((add, wire) => {
    add('rec', 'isd1820', { tone: 800 });
    add('spk', 'speaker', { impedance: '8' });
    power(wire, 'rec');
    wire('rec:REC', 'uno:7');
    wire('rec:PLAYE', 'uno:6');
    wire('rec:SP+', 'spk:+');
    wire('rec:SP-', 'spk:-');
  }, `void setup(){ pinMode(7, OUTPUT); pinMode(6, OUTPUT); digitalWrite(7, HIGH); delay(300); digitalWrite(7, LOW); delay(20);
  digitalWrite(6, HIGH); delay(10); digitalWrite(6, LOW); }
void loop(){}`, 0.55, 0.05);
  check('ISD1820 recorded message length (s)', r('rec', 'message'), 0.3, 0.01);
  check('ISD1820 plays the message through the speaker (Hz)', r('spk', 'voltageFreq'), 800, 20);
}

{
  const r = await run((add, wire) => {
    add('h', 'drv2605l');
    add('m', 'resistor', { resistance: 20 });
    power(wire, 'h', 'VIN');
    wire('h:SDA', 'uno:A4');
    wire('h:SCL', 'uno:A5');
    wire('h:OUT+', 'm:1');
    wire('h:OUT-', 'm:2');
  }, `#include <Adafruit_DRV2605.h>
Adafruit_DRV2605 drv;
void setup(){ Serial.begin(115200); drv.begin(); drv.selectLibrary(1); drv.setMode(DRV2605_MODE_INTTRIG);
  drv.setWaveform(0, 47); drv.setWaveform(1, 0); unsigned long t = millis(); drv.go(); while (drv.readRegister8(DRV2605_REG_GO) & 1);
  Serial.println(millis() - t); drv.setMode(DRV2605_MODE_REALTIME); drv.setRealtimeValue(64); }
void loop(){}`, 0.6, 0.05);
  check('DRV2605L effect 47 (buzz) plays for its length (ms)', nums(r)[0], 200, 3);
  check('DRV2605L real-time value 64 drives the motor (A)', r('m', 'current'), ((64 / 127) * 5 * 0.9) / 22, 0.004);
}

{
  const r = await solve((add, wire) => {
    add('vcc', 'power-supply', { voltage: 12 });
    add('vdd', 'power-supply', { voltage: 5 });
    add('u', 'ir2110');
    add('gh', 'resistor', { resistance: 10000 });
    add('gl', 'resistor', { resistance: 10000 });
    add('dmm', 'multimeter');
    add('dmm2', 'multimeter');
    wire('vdd:-', 'vcc:-');
    wire('u:VCC', 'vcc:+');
    wire('u:VB', 'vcc:+');
    wire('u:COM', 'vcc:-');
    wire('u:VS', 'vcc:-');
    wire('u:VDD', 'vdd:+');
    wire('u:VSS', 'vdd:-');
    wire('u:HIN', 'vdd:+');
    wire('u:LIN', 'vdd:-');
    wire('u:SD', 'vdd:-');
    wire('u:HO', 'gh:1');
    wire('gh:2', 'vcc:-');
    wire('u:LO', 'gl:1');
    wire('gl:2', 'vcc:-');
    wire('dmm:V', 'u:HO');
    wire('dmm:COM', 'vcc:-');
    wire('dmm2:V', 'u:LO');
    wire('dmm2:COM', 'vcc:-');
  });
  check('IR2110 HIN high → HO at VB (V)', r('dmm', 'v'), 12 * 10000 / 10005, 0.05);
  check('IR2110 LIN low → LO at COM (V)', r('dmm2', 'v'), 0, 0.05);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('ref', 'power-supply', { voltage: 2.1 });
    add('u', 'sg3525');
    add('rt', 'resistor', { resistance: 10000 });
    add('ct', 'capacitor', { capacitance: 10e-9 });
    add('load', 'resistor', { resistance: 1000 });
    add('dmm', 'multimeter');
    add('scope', 'oscilloscope', { timeDiv: '0.0001', trigLevel: 6 });
    wire('u:VCC', 'psu:+');
    wire('u:VC', 'psu:+');
    wire('u:GND', 'psu:-');
    wire('ref:-', 'psu:-');
    wire('ref:+', 'u:NI');
    wire('u:INV', 'u:COMP');
    wire('u:SD', 'psu:-');
    wire('u:RT', 'rt:1');
    wire('rt:2', 'psu:-');
    wire('u:CT', 'ct:1');
    wire('ct:2', 'psu:-');
    wire('u:DISCH', 'u:CT');
    wire('u:OUTA', 'load:1');
    wire('load:2', 'psu:-');
    wire('dmm:V', 'u:OUTA');
    wire('dmm:COM', 'psu:-');
    wire('scope:CH1', 'u:OUTA');
    wire('scope:GND', 'psu:-');
  }, 0.024, 0.02);
  check('SG3525 OUTA frequency = half of 1 / (0.7·RT·CT) (Hz)', r('scope', 'ch1Freq'), 1 / (2 * 0.7 * 10000 * 10e-9), 250);
  check('SG3525 OUTA average with COMP = 2.1 V (≈ 25 % duty)', r('dmm', 'v'), 12 * (1000 / 1010) * 0.25, 0.25);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('u', 'icl8038');
    add('ra', 'resistor', { resistance: 10000 });
    add('rb', 'resistor', { resistance: 10000 });
    add('c', 'capacitor', { capacitance: 10e-9 });
    add('pu', 'resistor', { resistance: 10000 });
    add('scope', 'oscilloscope', { timeDiv: '0.0005', trigLevel: 6 });
    wire('u:V+', 'psu:+');
    wire('u:V-', 'psu:-');
    wire('psu:+', 'ra:1');
    wire('ra:2', 'u:RA');
    wire('psu:+', 'rb:1');
    wire('rb:2', 'u:RB');
    wire('u:C', 'c:1');
    wire('c:2', 'psu:-');
    wire('u:FMB', 'u:FMS');
    wire('psu:+', 'pu:1');
    wire('pu:2', 'u:SQ');
    wire('scope:CH1', 'u:SQ');
    wire('scope:GND', 'psu:-');
  }, 0.02, 0.01);
  check('ICL8038 square output f ≈ 0.3 / (R·C) (Hz)', r('scope', 'ch1Freq'), 3000, 90);
}

for (const [label, rsc, rload, want] of [
  ['LM723 regulates VREF / 2 into 100 Ω (V)', 0.001, 100, 7.15 / 2],
  ['LM723 current limit 0.65 V / 10 Ω into 10 Ω (A)', 10, 10, 0.065],
] as const) {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12 });
    add('u', 'lm723');
    add('r1', 'resistor', { resistance: 4700 });
    add('r2', 'resistor', { resistance: 4700 });
    add('rsc', 'resistor', { resistance: rsc });
    add('load', 'resistor', { resistance: rload });
    add('dmm', 'multimeter');
    wire('u:V+', 'psu:+');
    wire('u:VC', 'psu:+');
    wire('u:V-', 'psu:-');
    wire('u:VREF', 'r1:1');
    wire('r1:2', 'u:NI');
    wire('u:NI', 'r2:1');
    wire('r2:2', 'psu:-');
    wire('u:VOUT', 'rsc:1');
    wire('u:CL', 'rsc:1');
    wire('rsc:2', 'u:CS');
    wire('u:CS', 'u:INV');
    wire('u:CS', 'load:1');
    wire('load:2', 'psu:-');
    wire('dmm:V', 'u:CS');
    wire('dmm:COM', 'psu:-');
  });
  check(label, rsc > 1 ? r('load', 'current') : r('dmm', 'v'), want, rsc > 1 ? 0.004 : 0.03);
}

for (const [label, code, at, want] of [
  ['Lost-model alarm silent while pulses arrive', 'void setup(){ pinMode(9, OUTPUT); } void loop(){ digitalWrite(9, HIGH); delayMicroseconds(1500); digitalWrite(9, LOW); delay(18); }', 1.5, 0],
  ['Lost-model alarm beeps 1 s after pulses stop', 'void setup(){ pinMode(9, OUTPUT); for (int i = 0; i < 20; i++) { digitalWrite(9, HIGH); delayMicroseconds(1500); digitalWrite(9, LOW); delay(18); } } void loop(){}', 1.8, 1],
  ['Lost-model alarm on demand (channel at 2 ms)', 'void setup(){ pinMode(9, OUTPUT); } void loop(){ digitalWrite(9, HIGH); delayMicroseconds(2000); digitalWrite(9, LOW); delay(18); }', 0.5, 1],
] as const) {
  const r = await run((add, wire) => {
    add('al', 'rc-lost-alarm');
    wire('al:+', 'uno:5V');
    wire('al:-', 'uno:GND.1');
    wire('al:S', 'uno:9');
  }, code, at);
  check(label, r('al', 'beeping'), want);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 24 });
    add('pwm', 'pwm-motor-controller', { speed: 25 });
    add('m', 'resistor', { resistance: 12 });
    wire('pwm:VIN+', 'psu:+');
    wire('pwm:VIN-', 'psu:-');
    wire('pwm:M+', 'm:1');
    wire('pwm:M-', 'm:2');
  });
  check('PWM speed controller at 25 % on 24 V into 12 Ω (A)', r('m', 'current'), (0.25 * 24) / 12, 0.01);
  check('PWM speed controller supply current = duty × motor current (A)', r('psu', 'i'), 0.25 * 0.5, 0.01);
}

finish('batch 10');
