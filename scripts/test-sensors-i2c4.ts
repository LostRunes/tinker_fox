// Fourth I²C sensor wave against the real libraries.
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
const P = (...vals: string[]) => vals.map((v, i) => `Serial.print(${v}); Serial.print(${i === vals.length - 1 ? "'\\n'" : "' '"});`).join(' ');

{
  const r = await run(i2c('sht4x', { temperature: 26.3, humidity: 41.7 }), `#include <Adafruit_SHT4x.h>
Adafruit_SHT4x sht;
void setup(){ Serial.begin(115200); if (!sht.begin()) Serial.println("fail"); }
void loop(){ sensors_event_t h, t; if (sht.getEvent(&h, &t)) { ${P('t.temperature', 'h.relative_humidity')} } delay(50); }`, 0.4);
  const [t, h] = nums(r);
  check('SHT4x temperature via Adafruit_SHT4x', t, 26.3, 0.01);
  check('SHT4x humidity', h, 41.7, 0.01);
}

{
  const r = await run(i2c('mpl3115a2', { temperature: 19.5, pressure: 950 }), `#include <Adafruit_MPL3115A2.h>
Adafruit_MPL3115A2 b;
void setup(){ Serial.begin(115200); if (!b.begin()) Serial.println("fail"); b.setSeaPressure(1013.25); }
void loop(){ ${P('b.getPressure()', 'b.getAltitude()', 'b.getTemperature()')} }`, 1.2);
  const [p, alt, t] = nums(r);
  check('MPL3115A2 pressure (hPa)', p, 950, 0.01);
  check('MPL3115A2 altitude (m)', alt, 44330.77 * (1 - Math.pow(950 / 1013.25, 0.1902632)), 0.2);
  check('MPL3115A2 temperature (°C)', t, 19.5, 0.07);
}

{
  const r = await run(i2c('mma8452q', { ax: 0.5, ay: -0.25, az: 1 }), `#include <Wire.h>
#include <SparkFun_MMA8452Q.h>
MMA8452Q a;
void setup(){ Serial.begin(115200); Wire.begin(); if (!a.begin()) Serial.println("fail"); }
void loop(){ if (a.available()) { ${P('a.getCalculatedX()', 'a.getCalculatedY()', 'a.getCalculatedZ()')} } delay(20); }`, 0.4);
  const [x, y, z] = nums(r);
  check('MMA8452Q X (g)', x, 0.5, 0.002);
  check('MMA8452Q Y (g)', y, -0.25, 0.002);
  check('MMA8452Q Z (g)', z, 1, 0.002);
}

{
  const r = await run(i2c('lsm303dlhc', { ax: 0.3, ay: 0, az: 1, mx: 30, my: 30, mz: -20 }), `#include <Adafruit_LSM303_Accel.h>
#include <Adafruit_LSM303DLH_Mag.h>
Adafruit_LSM303_Accel_Unified acc(54321);
Adafruit_LSM303DLH_Mag_Unified mag(12345);
void setup(){ Serial.begin(115200); if (!acc.begin() || !mag.begin()) Serial.println("fail"); }
void loop(){ sensors_event_t a, m; acc.getEvent(&a); mag.getEvent(&m);
  ${P('a.acceleration.x / 9.80665', 'a.acceleration.z / 9.80665', 'm.magnetic.x', 'atan2(m.magnetic.y, m.magnetic.x) * 180 / PI')} delay(30); }`, 0.5);
  const [ax, az, mx, heading] = nums(r);
  check('LSM303 accel X (g)', ax, 0.3, 0.01);
  check('LSM303 accel Z (g)', az, 1, 0.01);
  check('LSM303 mag X (µT)', mx, 30, 0.2);
  check('LSM303 heading (°)', heading, 45, 0.5);
}

{
  const r = await run(i2c('l3g4200d', { gx: 100, gy: -50, gz: 10 }), `#include <Wire.h>
#include <L3G.h>
L3G g;
void setup(){ Serial.begin(115200); Wire.begin(); if (!g.init()) Serial.println("fail"); g.enableDefault(); }
void loop(){ g.read(); ${P('g.g.x * 0.00875', 'g.g.y * 0.00875', 'g.g.z * 0.00875')} delay(20); }`, 0.3);
  const [x, y, z] = nums(r);
  check('L3G4200D X (°/s)', x, 100, 0.01);
  check('L3G4200D Y (°/s)', y, -50, 0.01);
  check('L3G4200D Z (°/s)', z, 10, 0.01);
}

{
  const r = await run(i2c('itg3205', { gx: 45, gy: -90, gz: 0 }), `#include <DFRobot_ITG3200.h>
DFRobot_ITG3200 gyro(&Wire, 0x68);
void setup(){ Serial.begin(115200); gyro.begin(); }
void loop(){ float xyz[3]; gyro.readGyro(xyz); ${P('xyz[0]', 'xyz[1]')} delay(20); }`, 0.4);
  const [x, y] = nums(r);
  check('ITG3205 X (°/s)', x, 45, 0.07);
  check('ITG3205 Y (°/s)', y, -90, 0.07);
}

{
  const r = await run(i2c('ina3221', { v2: 3.3, i2: 0.125 }), `#include <INA3221.h>
INA3221 ina(0x40);
void setup(){ Serial.begin(115200); Wire.begin(); if (!ina.begin()) Serial.println("fail"); }
void loop(){ ${P('ina.getBusVoltage(1)', 'ina.getCurrent_mA(1)')} delay(20); }`, 0.3);
  const [v, ma] = nums(r);
  check('INA3221 CH2 bus voltage (V)', v, 3.3, 0.008);
  check('INA3221 CH2 current (mA)', ma, 125, 0.4);
}

{
  const r = await run(i2c('vl6180x', { distance: 123, lux: 640 }), `#include <Adafruit_VL6180X.h>
Adafruit_VL6180X vl;
void setup(){ Serial.begin(115200); if (!vl.begin()) Serial.println("fail"); }
void loop(){ uint8_t mm = vl.readRange(); float lx = vl.readLux(VL6180X_ALS_GAIN_5); ${P('mm', 'vl.readRangeStatus()', 'lx')} delay(20); }`, 0.4);
  const [mm, status, lux] = nums(r);
  check('VL6180X range (mm)', mm, 123);
  check('VL6180X range status OK', status, 0);
  check('VL6180X lux (gain 5)', lux, 640, 0.2);
}

{
  const r = await run(i2c('bmi160', { ax: 0.5, ay: 0, az: 1, gx: 250, gy: 0, gz: -100 }), `#include <DFRobot_BMI160.h>
DFRobot_BMI160 b;
void setup(){ Serial.begin(115200); if (b.I2cInit(0x69) != BMI160_OK) Serial.println("fail"); }
void loop(){ int16_t d[6]; b.getAccelGyroData(d); ${P('d[0] / 16.4', 'd[2] / 16.4', 'd[3] / 16384.0', 'd[5] / 16384.0')} delay(30); }`, 0.6);
  const [gx, gz, ax, az] = nums(r);
  check('BMI160 gyro X (°/s)', gx, 250, 0.1);
  check('BMI160 gyro Z (°/s)', gz, -100, 0.1);
  check('BMI160 accel X (g)', ax, 0.5, 0.001);
  check('BMI160 accel Z (g)', az, 1, 0.001);
}

{
  const r = await run(i2c('lsm6ds3', { ax: -0.5, ay: 0, az: 1, gx: 0, gy: 120, gz: 0, temperature: 31 }), `#include <Adafruit_LSM6DS3TRC.h>
Adafruit_LSM6DS3TRC lsm;
void setup(){ Serial.begin(115200); if (!lsm.begin_I2C()) Serial.println("fail"); }
void loop(){ sensors_event_t a, g, t; lsm.getEvent(&a, &g, &t);
  ${P('a.acceleration.x / 9.80665', 'a.acceleration.z / 9.80665', 'g.gyro.y * 180 / PI', 't.temperature')} delay(20); }`, 0.4);
  const [ax, az, gy, t] = nums(r);
  check('LSM6DS3TR-C accel X (g)', ax, -0.5, 0.002);
  check('LSM6DS3TR-C accel Z (g)', az, 1, 0.002);
  check('LSM6DS3TR-C gyro Y (°/s)', gy, 120, 0.1);
  check('LSM6DS3TR-C temperature (°C)', t, 31, 0.01);
}

{
  const r = await run(i2c('mlx90393', { mx: 300, my: -150, mz: 75 }), `#include <Adafruit_MLX90393.h>
Adafruit_MLX90393 m;
void setup(){ Serial.begin(115200); if (!m.begin_I2C()) Serial.println("fail"); }
void loop(){ float x, y, z; if (m.readData(&x, &y, &z)) { ${P('x', 'y', 'z')} } }`, 1.0);
  const [x, y, z] = nums(r);
  check('MLX90393 X (µT)', x, 300, 0.15);
  check('MLX90393 Y (µT)', y, -150, 0.15);
  check('MLX90393 Z (µT)', z, 75, 0.25);
}

{
  const r = await run(i2c('ens160-aht21', { aqi: 3, tvoc: 456, eco2: 987, temperature: 22.2, humidity: 44.4 }), `#include <DFRobot_ENS160.h>
#include <Adafruit_AHTX0.h>
DFRobot_ENS160_I2C ens(&Wire, 0x53);
Adafruit_AHTX0 aht;
void setup(){ Serial.begin(115200); if (ens.begin() != 0) Serial.println("fail"); ens.setPWRMode(ENS160_STANDARD_MODE); if (!aht.begin()) Serial.println("fail aht"); }
void loop(){ sensors_event_t h, t; aht.getEvent(&h, &t); ${P('ens.getAQI()', 'ens.getTVOC()', 'ens.getECO2()', 't.temperature')} delay(50); }`, 0.6);
  const [aqi, tvoc, eco2, t] = nums(r);
  check('ENS160 AQI', aqi, 3);
  check('ENS160 TVOC (ppb)', tvoc, 456);
  check('ENS160 eCO2 (ppm)', eco2, 987);
  check('AHT21 on the same board (°C)', t, 22.2, 0.05);
}

{
  const r = await run(i2c('gy-85', { ax: 0, ay: 0.5, az: 1, gx: 0, gy: 0, gz: 30, mx: 0, my: 25, mz: 0 }), `#include <Adafruit_ADXL345_U.h>
#include <Adafruit_HMC5883_U.h>
#include <DFRobot_ITG3200.h>
Adafruit_ADXL345_Unified acc(1);
Adafruit_HMC5883_Unified mag(2);
DFRobot_ITG3200 gyro(&Wire, 0x68);
void setup(){ Serial.begin(115200); acc.begin(); mag.begin(); gyro.begin(); }
void loop(){ sensors_event_t a, m; acc.getEvent(&a); mag.getEvent(&m); float g[3]; gyro.readGyro(g);
  ${P('a.acceleration.y / 9.80665', 'g[2]', 'm.magnetic.y')} delay(30); }`, 0.5);
  const [ay, gz, my] = nums(r);
  check('GY-85 ADXL345 Y (g)', ay, 0.5, 0.02);
  check('GY-85 ITG3205 Z (°/s)', gz, 30, 0.07);
  check('GY-85 HMC5883L Y (µT)', my, 25, 0.2);
}

{
  // Heart rate needs several seconds of 100 Hz samples (the beat detector arms after 2 s).
  const r = await run(i2c('max30100', { bpm: 75, spo2: 97 }), `#include <MAX30100_PulseOximeter.h>
PulseOximeter po;
uint32_t last = 0;
void setup(){ Serial.begin(115200); if (!po.begin()) Serial.println("fail"); }
void loop(){ po.update(); if (millis() - last > 500) { last = millis(); ${P('po.getHeartRate()', 'po.getSpO2()')} } }`, 9);
  const [bpm, spo2] = nums(r);
  check('MAX30100 heart rate via PulseOximeter (bpm)', bpm, 75, 3);
  check('MAX30100 SpO2 via PulseOximeter (%)', spo2, 97, 1);
}

finish('i2c sensors 4');
