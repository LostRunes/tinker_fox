// Data-conversion, I/O-expander, memory and RTC chips against their libraries on an Uno.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);
const P = (...vals: string[]) => vals.map((v, i) => `Serial.print(${v}); Serial.print(${i === vals.length - 1 ? "'\\n'" : "' '"});`).join(' ');
/** I²C module powered from 5 V on A4/A5. */
const i2c = (add: Add, wire: Connect, type: string, props: Record<string, unknown> = {}, vcc = 'VCC', gnd = 'GND') => {
  add('s', type, props);
  wire(`s:${vcc}`, 'uno:5V');
  wire(`s:${gnd}`, 'uno:GND.1');
  wire('s:SDA', 'uno:A4');
  wire('s:SCL', 'uno:A5');
};
/** A fixed voltage source referenced to the Uno ground. */
const source = (add: Add, wire: Connect, id: string, volts: number, to: string) => {
  add(id, 'power-supply', { voltage: volts });
  wire(`${id}:-`, 'uno:GND.2');
  wire(`${id}:+`, to);
};

{
  const r = await run((add, wire) => {
    i2c(add, wire, 'ads1015', {}, 'VDD');
    source(add, wire, 'v', 1.234, 's:A0');
  }, `#include <Adafruit_ADS1X15.h>
Adafruit_ADS1015 ads;
void setup(){ Serial.begin(115200); if (!ads.begin(0x48)) Serial.println("fail"); ads.setGain(GAIN_ONE); }
void loop(){ int16_t c = ads.readADC_SingleEnded(0); ${P('ads.computeVolts(c), 4')} delay(20); }`, 0.3);
  check('ADS1015 single-ended A0 (V)', nums(r)[0], 1.234, 0.003);
}

{
  const r = await run((add, wire) => {
    i2c(add, wire, 'pcf8591');
    wire('s:VREF', 'uno:5V');
    wire('s:AGND', 'uno:GND.1');
    source(add, wire, 'v', 2.5, 's:AIN0');
    wire('s:AOUT', 'uno:A0');
  }, `#include <PCF8591.h>
PCF8591 dev(0x48);
void setup(){ Serial.begin(115200); Wire.begin(); dev.begin(); dev.enableDAC(); dev.write(128); }
void loop(){ ${P('dev.read(0)', 'analogRead(A0)')} delay(20); }`, 0.3);
  const [adc, dac] = nums(r);
  check('PCF8591 AIN0 at 2.5 V (8-bit)', adc, 127.5, 1);
  check('PCF8591 DAC 128 read by the Uno (10-bit)', dac, 512, 3);
}

for (const sw of [false, true]) {
  const r = await run((add, wire) => {
    add('a', 'mcp3008');
    wire('a:VDD', 'uno:5V');
    wire('a:VREF', 'uno:5V');
    wire('a:DGND', 'uno:GND.1');
    wire('a:CLK', 'uno:13');
    wire('a:DOUT', 'uno:12');
    wire('a:DIN', 'uno:11');
    wire('a:CS', 'uno:10');
    source(add, wire, 'v', 3.3, 'a:CH3');
  }, `#include <Adafruit_MCP3008.h>
Adafruit_MCP3008 adc;
void setup(){ Serial.begin(115200); ${sw ? 'adc.begin(13, 11, 12, 10);' : 'adc.begin(10);'} }
void loop(){ ${P('adc.readADC(3)')} delay(20); }`, 0.3);
  check(`MCP3008 CH3 at 3.3 V (${sw ? 'software' : 'hardware'} SPI)`, nums(r)[0], Math.round((1023 * 3.3) / 5), 1);
}

{
  const r = await run((add, wire) => {
    i2c(add, wire, 'mcp4725', { address: String(0x62) });
    wire('s:VOUT', 'uno:A0');
  }, `#include <Adafruit_MCP4725.h>
Adafruit_MCP4725 dac;
void setup(){ Serial.begin(115200); if (!dac.begin(0x62)) Serial.println("fail"); dac.setVoltage(2048, false); }
void loop(){ ${P('analogRead(A0)')} delay(20); }`, 0.3);
  check('MCP4725 code 2048 → half of VCC (10-bit)', nums(r)[0], 512, 3);
}

{
  const r = await run((add, wire) => {
    add('d', 'mcp4921');
    wire('d:VDD', 'uno:5V');
    wire('d:VREF', 'uno:5V');
    wire('d:AVSS', 'uno:GND.1');
    wire('d:LDAC', 'uno:GND.1');
    wire('d:CS', 'uno:10');
    wire('d:SCK', 'uno:13');
    wire('d:SDI', 'uno:11');
    wire('d:VOUT', 'uno:A0');
  }, `#include <MCP_DAC.h>
MCP4921 dac;
void setup(){ Serial.begin(115200); SPI.begin(); dac.begin(10); dac.write(1024); }
void loop(){ ${P('analogRead(A0)')} delay(20); }`, 0.3);
  check('MCP4921 code 1024 → quarter of VREF (10-bit)', nums(r)[0], 256, 3);
}

{
  const r = await run((add, wire) => {
    add('a', 'ads1118', { temperature: 31.25 });
    wire('a:VDD', 'uno:5V');
    wire('a:GND', 'uno:GND.1');
    wire('a:CS', 'uno:10');
    wire('a:SCLK', 'uno:13');
    wire('a:DIN', 'uno:11');
    wire('a:DOUT', 'uno:12');
    source(add, wire, 'v', 1, 'a:AIN0');
    wire('a:AIN1', 'uno:GND.1');
  }, `#include <ADS1118.h>
ADS1118 ads(10);
void setup(){ Serial.begin(115200); ads.begin(); ads.setFullScaleRange(ads.FSR_2048); }
void loop(){ ${P('ads.getMilliVolts(ads.DIFF_0_1)', 'ads.getTemperature()')} }`, 1.2);
  const [mv, t] = nums(r);
  check('ADS1118 AIN0−AIN1 at 1 V (mV)', mv, 1000, 0.2);
  check('ADS1118 die temperature (°C)', t, 31.25, 0.04);
}

{
  const r = await run((add, wire) => {
    add('x', 'mcp23017');
    wire('x:VDD', 'uno:5V');
    wire('x:VSS', 'uno:GND.1');
    wire('x:SDA', 'uno:A4');
    wire('x:SCL', 'uno:A5');
    wire('x:GPA0', 'uno:7');
    wire('x:GPB0', 'uno:8');
  }, `#include <Adafruit_MCP23X17.h>
Adafruit_MCP23X17 mcp;
void setup(){ Serial.begin(115200); if (!mcp.begin_I2C(0x20)) Serial.println("fail"); mcp.pinMode(0, OUTPUT); mcp.pinMode(8, INPUT_PULLUP);
  pinMode(7, INPUT); pinMode(8, OUTPUT); }
void loop(){ mcp.digitalWrite(0, HIGH); digitalWrite(8, LOW); delay(5); int a = digitalRead(7), b = mcp.digitalRead(8);
  digitalWrite(8, HIGH); delay(5); int c = mcp.digitalRead(8); mcp.digitalWrite(0, LOW); delay(5); ${P('a', 'b', 'c', 'digitalRead(7)')} delay(20); }`, 0.4);
  check('MCP23017 GPA0 out / GPB0 in (high, low, high, low)', lastLine(r), '1 0 1 0');
}

{
  const r = await run((add, wire) => {
    i2c(add, wire, 'pcf8574');
    wire('s:P0', 'uno:7');
    wire('s:P7', 'uno:8');
  }, `#include <PCF8574.h>
PCF8574 pcf(0x20);
void setup(){ Serial.begin(115200); Wire.begin(); pcf.begin(); pinMode(7, INPUT); pinMode(8, OUTPUT); digitalWrite(8, LOW); }
void loop(){ pcf.write(0, LOW); delay(2); int a = digitalRead(7); pcf.write(0, HIGH); delay(2); ${P('a', 'digitalRead(7)', 'pcf.read(7)', 'pcf.read(6)')} delay(20); }`, 0.3);
  check('PCF8574 P0 low/high, P7 pulled low, P6 idle high', lastLine(r), '0 1 0 1');
}

{
  const r = await run((add, wire) => {
    add('p', 'x9c103');
    wire('p:VCC', 'uno:5V');
    wire('p:GND', 'uno:GND.1');
    wire('p:INC', 'uno:8');
    wire('p:UD', 'uno:9');
    wire('p:CS', 'uno:10');
    wire('p:VH', 'uno:5V');
    wire('p:VL', 'uno:GND.1');
    wire('p:VW', 'uno:A0');
  }, `#include <X9C10X.h>
X9C103 pot(10000);
void setup(){ Serial.begin(115200); pot.begin(8, 9, 10); pot.setPosition(25, true); }
void loop(){ ${P('analogRead(A0)')} delay(20); }`, 0.3);
  check('X9C103 at position 25 of 99 (10-bit)', nums(r)[0], Math.round((1023 * 25) / 99), 6);
}

{
  const r = await run((add, wire) => {
    add('m', 'cd74hc4067');
    wire('m:VCC', 'uno:5V');
    wire('m:GND', 'uno:GND.1');
    wire('m:EN', 'uno:GND.1');
    ['S0', 'S1', 'S2', 'S3'].forEach((p, i) => wire(`m:${p}`, `uno:${4 + i}`));
    wire('m:SIG', 'uno:A0');
    source(add, wire, 'v', 2, 'm:C5');
    source(add, wire, 'w', 4, 'm:C6');
  }, `#include <CD74HC4067.h>
CD74HC4067 mux(4, 5, 6, 7);
void setup(){ Serial.begin(115200); }
void loop(){ mux.channel(5); int a = analogRead(A0); mux.channel(6); ${P('a', 'analogRead(A0)')} delay(20); }`, 0.3);
  const [a, b] = nums(r);
  check('CD74HC4067 channel 5 at 2 V', a, 409, 3);
  check('CD74HC4067 channel 6 at 4 V', b, 818, 3);
}

{
  const r = await run((add, wire) => i2c(add, wire, 'at24c256', { address: String(0x50) }), `#include <I2C_eeprom.h>
I2C_eeprom ee(0x50, I2C_DEVICESIZE_24LC256);
void setup(){ Serial.begin(115200); Wire.begin(); ee.begin(); ee.writeByte(1000, 42);
  uint8_t buf[100]; for (int i = 0; i < 100; i++) buf[i] = i * 2; ee.writeBlock(30, buf, 100);
  uint8_t back[100]; ee.readBlock(30, back, 100); int ok = 1; for (int i = 0; i < 100; i++) if (back[i] != i * 2) ok = 0;
  ${P('ee.readByte(1000)', 'ok', 'ee.readByte(129)')} }
void loop(){}`, 0.5);
  check('AT24C256 byte, 100-byte block across pages', lastLine(r), '42 1 198');
}

{
  const r = await run((add, wire) => {
    add('f', 'w25q64');
    wire('f:VCC', 'uno:5V');
    wire('f:GND', 'uno:GND.1');
    wire('f:CS', 'uno:10');
    wire('f:CLK', 'uno:13');
    wire('f:DI', 'uno:11');
    wire('f:DO', 'uno:12');
  }, `#include <SPIMemory.h>
SPIFlash flash(10);
void setup(){ Serial.begin(115200); if (!flash.begin()) Serial.println("fail");
  uint32_t id = flash.getJEDECID(); flash.eraseSector(0); bool w = flash.writeByte(100, 0x5A);
  Serial.print(id, HEX); Serial.print(' '); ${P('w', 'flash.readByte(100)', 'flash.readByte(101)')} }
void loop(){}`, 0.8);
  check('W25Q64 JEDEC ID, write, read back, erased byte', lastLine(r), 'EF4017 1 90 255');
}

{
  const r = await run((add, wire) => {
    add('rtc', 'ds1302');
    wire('rtc:VCC', 'uno:5V');
    wire('rtc:GND', 'uno:GND.1');
    wire('rtc:DAT', 'uno:4');
    wire('rtc:CLK', 'uno:5');
    wire('rtc:RST', 'uno:2');
  }, `#include <ThreeWire.h>
#include <RtcDS1302.h>
ThreeWire w(4, 5, 2);
RtcDS1302<ThreeWire> rtc(w);
void setup(){ Serial.begin(115200); rtc.Begin(); rtc.SetIsWriteProtected(false); rtc.SetIsRunning(true);
  rtc.SetDateTime(RtcDateTime(2024, 5, 6, 7, 8, 9)); rtc.SetMemory((uint8_t)3, (uint8_t)77); }
void loop(){ RtcDateTime n = rtc.GetDateTime(); ${P('n.Year()', 'n.Month()', 'n.Day()', 'n.Hour()', 'n.Minute()', 'n.Second()', 'rtc.GetMemory(3)')} delay(200); }`, 2.3);
  check('DS1302 keeps time (set 07:08:09, ~2 s later)', lastLine(r), '2024 5 6 7 8 11 77');
}

{
  const r = await run((add, wire) => i2c(add, wire, 'pcf8563'), `#include <RTClib.h>
RTC_PCF8563 rtc;
bool lost;
void setup(){ Serial.begin(115200); if (!rtc.begin()) Serial.println("fail"); lost = rtc.lostPower(); rtc.adjust(DateTime(2024, 1, 2, 3, 4, 5)); rtc.start(); }
void loop(){ DateTime t = rtc.now(); ${P('lost', 'rtc.lostPower()', 't.year()', 't.month()', 't.day()', 't.hour()', 't.minute()', 't.second()')} delay(200); }`, 1.7);
  check('PCF8563 VL flag, then time set and ticking', lastLine(r), '1 0 2024 1 2 3 4 6');
}

finish('io chips');
