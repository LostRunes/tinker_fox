// Wave 6 against the real libraries: MAX31855, AS5600, BME680, SCD41, BNO055, ICM-20948, PN532,
// TEA5767, MH-Z19B, PMS5003, HC-12 pair, HT16K33 7-segment, Nokia 5110, ST7920.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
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
const bits = (a: ArrayLike<number>) => Array.from(a).reduce((n, b) => n + b.toString(2).split('1').length - 1, 0);

for (const fault of ['0', '1']) {
  const r = await run((add, wire) => {
    add('t', 'max31855', { temperature: 250.25, internal: 25.0625, fault });
    wire('t:VIN', 'uno:5V');
    wire('t:GND', 'uno:GND.1');
    wire('t:CLK', 'uno:13');
    wire('t:CS', 'uno:10');
    wire('t:DO', 'uno:12');
  }, `#include <Adafruit_MAX31855.h>
Adafruit_MAX31855 tc(13, 10, 12);
void setup(){ Serial.begin(115200); tc.begin(); }
void loop(){ double c = tc.readCelsius(); ${P('isnan(c) ? -1.0 : c', 'tc.readInternal(), 4', 'tc.readError()')} delay(50); }`, 0.4);
  check(`MAX31855 (fault ${fault}): celsius, internal, error`, lastLine(r), fault === '0' ? '250.25 25.0625 0' : '-1.00 25.0625 1');
}

{
  const r = await run(i2c('as5600', { angle: 123.4 }), `#include <AS5600.h>
AS5600 as5600;
void setup(){ Serial.begin(115200); Wire.begin(); as5600.begin(); }
void loop(){ ${P('as5600.readAngle() * AS5600_RAW_TO_DEGREES', 'as5600.magnetDetected()')} delay(20); }`, 0.3);
  const [deg, md] = nums(r);
  check('AS5600 angle (°)', deg, 123.4, 0.09);
  check('AS5600 magnet detected', md, 1);
}

{
  const r = await run(i2c('bme680', { temperature: 23.5, pressure: 1013.25, humidity: 45, gas: 50 }), `#include <Adafruit_BME680.h>
Adafruit_BME680 bme(&Wire);
void setup(){ Serial.begin(115200); if (!bme.begin(0x77)) Serial.println("fail"); bme.setGasHeater(320, 150); }
void loop(){ if (bme.performReading()) { ${P('bme.temperature', 'bme.pressure', 'bme.humidity', 'bme.gas_resistance')} } else Serial.println("err"); }`, 1.5);
  const [t, p, h, g] = nums(r);
  check('BME680 temperature (°C)', t, 23.5, 0.01);
  check('BME680 pressure (Pa)', p, 101325, 1);
  check('BME680 humidity (%)', h, 45, 0.02);
  check('BME680 gas resistance (Ω)', g, 50000, 250);
}

{
  const r = await run(i2c('scd41', { co2: 812, temperature: 22.5, humidity: 51 }), `#include <SensirionI2cScd4x.h>
SensirionI2cScd4x s;
void setup(){ Serial.begin(115200); Wire.begin(); s.begin(Wire, SCD41_I2C_ADDR_62); s.wakeUp(); s.stopPeriodicMeasurement(); s.reinit();
  uint64_t sn = 0; s.getSerialNumber(sn); Serial.println((uint32_t)(sn & 0xffffffff), HEX); s.startPeriodicMeasurement(); }
void loop(){ bool ready = false; s.getDataReadyStatus(ready); if (ready) { uint16_t c; float t, h; s.readMeasurement(c, t, h); ${P('c', 't', 'h')} } delay(100); }`, 6.5);
  const [c, t, h] = nums(r);
  check('SCD41 serial number word order', r.serial().includes('12345678') ? 1 : 0, 1);
  check('SCD41 CO2 (ppm)', c, 812);
  check('SCD41 temperature (°C)', t, 22.5, 0.01);
  check('SCD41 humidity (%)', h, 51, 0.01);
}

{
  const r = await run(i2c('bno055', { heading: 30, roll: 10, pitch: -20 }), `#include <Adafruit_BNO055.h>
Adafruit_BNO055 bno(55, 0x28, &Wire);
void setup(){ Serial.begin(115200); if (!bno.begin()) Serial.println("fail"); bno.setExtCrystalUse(true); }
void loop(){ sensors_event_t e; bno.getEvent(&e); uint8_t s, g, a, m; bno.getCalibration(&s, &g, &a, &m); ${P('e.orientation.x', 'e.orientation.y', 'e.orientation.z', 's')} delay(50); }`, 1.6);
  const [hd, ro, pi, cal] = nums(r);
  check('BNO055 heading (°)', hd, 30, 0.07);
  check('BNO055 roll (°)', ro, 10, 0.07);
  check('BNO055 pitch (°)', pi, -20, 0.07);
  check('BNO055 system calibration', cal, 3);
}

{
  const r = await run(i2c('icm20948', { ax: 0.25, gz: 45, mx: 30 }), `#include <ICM_20948.h>
ICM_20948_I2C icm;
void setup(){ Serial.begin(115200); Wire.begin(); icm.begin(Wire, 1); if (icm.status != ICM_20948_Stat_Ok) Serial.println("fail"); }
void loop(){ if (icm.dataReady()) { icm.getAGMT(); ${P('icm.accX()', 'icm.gyrZ()', 'icm.magX()')} } delay(30); }`, 0.8);
  const [ax, gz, mx] = nums(r);
  check('ICM-20948 accel X (mg)', ax, 250, 0.2);
  check('ICM-20948 gyro Z (°/s)', gz, 45, 0.01);
  check('ICM-20948 AK09916 field X (µT)', mx, 30, 0.1);
}

{
  const r = await run((add, wire) => {
    i2c('pn532', { present: true, uid: 'DEADBEEF' })(add, wire);
    wire('s:IRQ', 'uno:2');
  }, `#include <Adafruit_PN532.h>
Adafruit_PN532 nfc(2, 3);
void setup(){ Serial.begin(115200); nfc.begin(); uint32_t v = nfc.getFirmwareVersion(); Serial.println(v, HEX); nfc.SAMConfig(); }
void loop(){ uint8_t uid[7], len; if (nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &len, 100)) { for (int i = 0; i < len; i++) Serial.print(uid[i], HEX); Serial.println(); } delay(50); }`, 0.8);
  check('PN532 firmware version', r.serial().includes('32010607') ? 1 : 0, 1);
  check('PN532 card UID', lastLine(r), 'DEADBEEF');
}

{
  const r = await run(i2c('tea5767'), `#include <Wire.h>
#include <radio.h>
#include <TEA5767.h>
TEA5767 radio;
void setup(){ Serial.begin(115200); Wire.begin(); radio.initWire(Wire); radio.setBandFrequency(RADIO_BAND_FM, 8930); }
void loop(){ RADIO_INFO i; radio.getRadioInfo(&i); Serial.println(); ${P('radio.getFrequency()', 'i.stereo', 'i.rssi')} delay(100); }`, 0.6);
  const [f, stereo, rssi] = nums(r);
  check('TEA5767 frequency read back (10 kHz units)', f, 8929.5, 1);
  check('TEA5767 stereo pilot', stereo, 1);
  check('TEA5767 signal level', rssi, 10);
  check('TEA5767 tuned to 89.3 MHz', r('s', 'mhz'), 89.3, 0.01);
}

{
  const r = await run((add, wire) => {
    add('c', 'mh-z19b', { co2: 735, temperature: 26 });
    wire('c:VIN', 'uno:5V');
    wire('c:GND', 'uno:GND.1');
    wire('c:TX', 'uno:10');
    wire('c:RX', 'uno:11');
  }, `#include <MHZ19.h>
#include <SoftwareSerial.h>
MHZ19 m;
SoftwareSerial ss(10, 11);
void setup(){ Serial.begin(115200); ss.begin(9600); m.begin(ss); m.autoCalibration(); }
void loop(){ ${P('m.getCO2()', 'm.getTemperature()')} delay(200); }`, 2.5);
  const [co2, t] = nums(r);
  check('MH-Z19B CO2 over UART (ppm)', co2, 735);
  check('MH-Z19B temperature (°C)', t, 26);
}

{
  const r = await run((add, wire) => {
    add('p', 'pms5003', { pm1: 6, pm25: 17, pm10: 29 });
    wire('p:VCC', 'uno:5V');
    wire('p:GND', 'uno:GND.1');
    wire('p:TX', 'uno:10');
    wire('p:RX', 'uno:11');
  }, `#include <PMS.h>
#include <SoftwareSerial.h>
SoftwareSerial ss(10, 11);
PMS pms(ss);
PMS::DATA d;
void setup(){ Serial.begin(115200); ss.begin(9600); }
void loop(){ if (pms.read(d)) { ${P('d.PM_AE_UG_1_0', 'd.PM_AE_UG_2_5', 'd.PM_AE_UG_10_0')} } }`, 2.7);
  check('PMS5003 PM1.0 / PM2.5 / PM10 (µg/m³)', lastLine(r), '6 17 29');
}

{
  const r = await run((add, wire) => {
    for (const [id, rx, tx, set] of [['a', 2, 3, 6], ['b', 4, 5, 7]] as const) {
      add(id, 'hc-12', { channel: 5 });
      wire(`${id}:VCC`, 'uno:5V');
      wire(`${id}:GND`, 'uno:GND.1');
      wire(`${id}:TXD`, `uno:${rx}`);
      wire(`${id}:RXD`, `uno:${tx}`);
      wire(`${id}:SET`, `uno:${set}`);
    }
  }, `#include <SoftwareSerial.h>
SoftwareSerial A(2, 3), B(4, 5);
String got;
void setup(){ Serial.begin(115200); pinMode(6, OUTPUT); pinMode(7, OUTPUT); digitalWrite(6, HIGH); digitalWrite(7, HIGH);
  A.begin(9600); B.begin(9600); delay(100);
  B.listen(); A.print("ping"); delay(100); while (B.available()) got += (char)B.read();
  digitalWrite(6, LOW); delay(50); A.listen(); A.print("AT+RC"); delay(100); String at; while (A.available()) at += (char)A.read();
  at.trim(); Serial.print(got); Serial.print(' '); Serial.println(at); }
void loop(){}`, 0.8);
  check('HC-12 pair on channel 5 relays bytes; AT+RC reply', lastLine(r), 'ping OK+RC005');
}

{
  const r = await run((add, wire) => {
    add('d', 'ht16k33-7seg');
    wire('d:VCC', 'uno:5V');
    wire('d:GND', 'uno:GND.1');
    wire('d:SDA', 'uno:A4');
    wire('d:SCL', 'uno:A5');
  }, `#include <Adafruit_LEDBackpack.h>
Adafruit_7segment s;
void setup(){ s.begin(0x70); s.print(1234); s.drawColon(true); s.writeDisplay(); }
void loop(){}`, 0.3);
  const ram: number[] = r.view('d')?.ram ?? [];
  check('HT16K33 7-segment shows 12:34', [ram[0], ram[2], ram[6], ram[8], ram[4] & 2].map((x) => x?.toString(16)).join(' '), '6 5b 4f 66 2');
  check('HT16K33 display on', r.view('d')?.on ? 1 : 0, 1);
}

{
  const r = await run((add, wire) => {
    add('lcd', 'nokia-5110');
    wire('lcd:VCC', 'uno:5V');
    wire('lcd:GND', 'uno:GND.1');
    wire('lcd:BL', 'uno:GND.1');
    wire('lcd:CLK', 'uno:7');
    wire('lcd:DIN', 'uno:6');
    wire('lcd:DC', 'uno:5');
    wire('lcd:CE', 'uno:4');
    wire('lcd:RST', 'uno:3');
  }, `#include <Adafruit_PCD8544.h>
Adafruit_PCD8544 d(7, 6, 5, 4, 3);
void setup(){ d.begin(); d.setContrast(50); d.clearDisplay(); d.fillRect(10, 8, 8, 8, BLACK); d.display(); }
void loop(){}`, 0.5);
  const v = r.view('lcd') ?? {};
  check('Nokia 5110: 8×8 block = 64 lit pixels in normal mode', `${bits(v.ram ?? [])} ${v.mode}`, '64 2');
  check('Nokia 5110: block at bank 1, columns 10–17', v.ram?.[84 + 10] ?? -1, 0xff);
}

{
  const r = await run((add, wire) => {
    add('lcd', 'st7920');
    wire('lcd:VCC', 'uno:5V');
    wire('lcd:GND', 'uno:GND.1');
    wire('lcd:PSB', 'uno:GND.1');
    wire('lcd:E', 'uno:13');
    wire('lcd:RW', 'uno:11');
    wire('lcd:RS', 'uno:10');
    wire('lcd:RST', 'uno:8');
  }, `#include <U8g2lib.h>
U8G2_ST7920_128X64_1_SW_SPI u8g2(U8G2_R0, 13, 11, 10, 8);
void setup(){ u8g2.begin(); u8g2.firstPage(); do { u8g2.drawBox(0, 0, 16, 8); u8g2.drawBox(120, 60, 8, 4); } while (u8g2.nextPage()); }
void loop(){}`, 1.5);
  const v = r.view('lcd') ?? {};
  const gd: number[] = Array.from(v.gdram ?? []);
  check('ST7920: two boxes = 160 lit pixels', bits(gd), 160);
  check('ST7920: top-left box in row 0, word 0', `${gd[0]?.toString(16)} ${gd[1]?.toString(16)}`, 'ff ff');
  check('ST7920 graphics mode on', v.graphics && v.on ? 1 : 0, 1);
}

finish('wave 6');
