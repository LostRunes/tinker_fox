// Third sensor wave against the real libraries: LIS3DH, MPU9250 (+AK8963), MS5611, BMP388, MAX31865.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
/** The last complete line (a run can end part-way through printing one). */
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);
const i2c = (type: string, props: Record<string, unknown> = {}): Build => (add, wire) => {
  add('s', type, props);
  wire('s:VCC', 'uno:5V');
  wire('s:GND', 'uno:GND.1');
  wire('s:SDA', 'uno:A4');
  wire('s:SCL', 'uno:A5');
};

{
  const r = await run(i2c('lis3dh', { ax: 0.5, ay: -0.25, az: 1 }), `#include <Adafruit_LIS3DH.h>
Adafruit_LIS3DH lis;
void setup(){ Serial.begin(115200); if (!lis.begin(0x18)) Serial.println("fail"); lis.setRange(LIS3DH_RANGE_4_G); }
void loop(){ sensors_event_t e; lis.getEvent(&e); Serial.print(e.acceleration.x / 9.80665, 2); Serial.print(' ');
  Serial.print(e.acceleration.y / 9.80665, 2); Serial.print(' '); Serial.println(e.acceleration.z / 9.80665, 2); delay(50); }`, 0.4);
  const [x, y, z] = nums(r);
  check('LIS3DH X (g)', x, 0.5, 0.02);
  check('LIS3DH Y (g)', y, -0.25, 0.02);
  check('LIS3DH Z (g)', z, 1, 0.02);
}

{
  const r = await run(i2c('mpu9250', { ax: 0.25, ay: 0, az: 1, gx: 90, gy: 0, gz: -45, mx: 20, my: 0, mz: -40 }), `#include <MPU9250.h>
MPU9250 mpu;
void setup(){ Serial.begin(115200); Wire.begin(); delay(100); if (!mpu.setup(0x68)) Serial.println("fail"); }
void loop(){ if (mpu.update()) { Serial.print(mpu.getAccX(), 2); Serial.print(' '); Serial.print(mpu.getGyroX(), 1); Serial.print(' ');
  Serial.print(mpu.getGyroZ(), 1); Serial.print(' '); Serial.println(mpu.getMagX(), 0); } delay(20); }`, 1.2);
  const [ax, gx, gz, mx] = nums(r);
  check('MPU9250 accel X (g)', ax, 0.25, 0.01);
  check('MPU9250 gyro X (°/s)', gx, 90, 0.5);
  check('MPU9250 gyro Z (°/s)', gz, -45, 0.5);
  check('MPU9250 AK8963 field X (mG)', mx, 200, 3);
}

{
  const r = await run(i2c('ms5611', { temperature: 23.5, pressure: 1002.3 }), `#include <MS5611.h>
MS5611 ms(0x77);
void setup(){ Serial.begin(115200); Wire.begin(); if (!ms.begin()) Serial.println("fail"); }
void loop(){ ms.read(); Serial.print(ms.getTemperature(), 2); Serial.print(' '); Serial.println(ms.getPressure(), 2); delay(50); }`, 0.5);
  const [t, p] = nums(r);
  check('MS5611 temperature (°C)', t, 23.5, 0.05);
  check('MS5611 pressure (mbar)', p, 1002.3, 0.1);
}

{
  const r = await run(i2c('bmp388', { temperature: 21.4, pressure: 987.6 }), `#include <Adafruit_BMP3XX.h>
Adafruit_BMP3XX bmp;
void setup(){ Serial.begin(115200); if (!bmp.begin_I2C()) Serial.println("fail"); }
void loop(){ if (bmp.performReading()) { Serial.print(bmp.temperature, 2); Serial.print(' '); Serial.println(bmp.pressure / 100.0, 2); } else Serial.println("err"); delay(50); }`, 0.6);
  const [t, p] = nums(r);
  check('BMP388 temperature via Adafruit_BMP3XX', t, 21.4, 0.05);
  check('BMP388 pressure (hPa)', p, 987.6, 0.1);
}

const rtd = (probe: string, temperature: number, hw: boolean): Build => (add, wire) => {
  add('t', 'max31865', { temperature, probe });
  wire('t:VIN', 'uno:5V');
  wire('t:GND', 'uno:GND.1');
  wire('t:CS', 'uno:10');
  wire('t:SDI', 'uno:11');
  wire('t:SDO', 'uno:12');
  wire('t:CLK', 'uno:13');
  void hw;
};
for (const [probe, temp, hw] of [['pt100', 125.5, false], ['pt1000', -30, true]] as const) {
  const [r0, rref] = probe === 'pt100' ? [100, 430] : [1000, 4300];
  const r = await run(rtd(probe, temp, hw), `#include <Adafruit_MAX31865.h>
Adafruit_MAX31865 thermo${hw ? '(10)' : '(10, 11, 12, 13)'};
void setup(){ Serial.begin(115200); thermo.begin(MAX31865_3WIRE); }
void loop(){ Serial.println(thermo.temperature(${r0}, ${rref}), 2); }`, 0.6);
  check(`MAX31865 ${probe} via Adafruit_MAX31865 (${hw ? 'hardware' : 'software'} SPI)`, nums(r)[0], temp, 0.1);
}

finish('i2c sensors 3');
