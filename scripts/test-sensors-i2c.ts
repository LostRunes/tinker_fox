// I²C/SPI sensor models against their usual Arduino libraries, on an Uno.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
/** Adds an I²C part wired to A4/A5 and 5 V. */
const i2c = (type: string, props: Record<string, unknown> = {}): Build => (add, wire) => {
  add('s', type, props);
  wire('s:VCC', 'uno:5V');
  wire('s:GND', 'uno:GND.1');
  wire('s:SDA', 'uno:A4');
  wire('s:SCL', 'uno:A5');
};
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);

{
  const r = await run(i2c('bh1750', { lux: 420 }), `#include <Wire.h>
#include <BH1750.h>
BH1750 m;
void setup(){ Serial.begin(115200); Wire.begin(); m.begin(); }
void loop(){ Serial.println(m.readLightLevel()); delay(200); }`, 0.6);
  check('BH1750 via BH1750 library (lx)', nums(r)[0], 420, 1);
}

{
  const r = await run(i2c('aht20', { temperature: 23.4, humidity: 61.5 }), `#include <Adafruit_AHTX0.h>
Adafruit_AHTX0 aht;
void setup(){ Serial.begin(115200); if (!aht.begin()) Serial.println("fail"); }
void loop(){ sensors_event_t h, t; aht.getEvent(&h, &t); Serial.print(t.temperature, 1); Serial.print(' '); Serial.println(h.relative_humidity, 1); delay(200); }`, 0.8);
  const [t, h] = nums(r);
  check('AHT20 temperature via Adafruit_AHTX0', t, 23.4, 0.1);
  check('AHT20 humidity via Adafruit_AHTX0', h, 61.5, 0.1);
}

{
  const r = await run(i2c('sht31', { temperature: 21.7, humidity: 48 }), `#include <Adafruit_SHT31.h>
Adafruit_SHT31 sht;
void setup(){ Serial.begin(115200); if (!sht.begin(0x44)) Serial.println("fail"); }
void loop(){ Serial.print(sht.readTemperature(), 1); Serial.print(' '); Serial.println(sht.readHumidity(), 1); delay(100); }`, 0.5);
  const [t, h] = nums(r);
  check('SHT31 temperature via Adafruit_SHT31', t, 21.7, 0.1);
  check('SHT31 humidity via Adafruit_SHT31', h, 48, 0.1);
}

{
  const r = await run(i2c('mcp9808', { temperature: 26.25 }), `#include <Adafruit_MCP9808.h>
Adafruit_MCP9808 m;
void setup(){ Serial.begin(115200); if (!m.begin(0x18)) Serial.println("fail"); m.wake(); }
void loop(){ Serial.println(m.readTempC(), 4); delay(300); }`, 0.8);
  check('MCP9808 via Adafruit_MCP9808 (°C)', nums(r)[0], 26.25, 0.07);
}

{
  const r = await run(i2c('lm75', { temperature: 31.5 }), `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); }
void loop(){ Wire.beginTransmission(0x48); Wire.write(0); Wire.endTransmission(); Wire.requestFrom(0x48, 2);
  int16_t v = (Wire.read() << 8) | Wire.read(); Serial.println(v / 256.0); delay(50); }`, 0.2);
  check('LM75 temperature register (°C)', nums(r)[0], 31.5, 0.01);
}

{
  const r = await run(i2c('mlx90614', { object: 36.6, ambient: 22 }), `#include <Adafruit_MLX90614.h>
Adafruit_MLX90614 mlx;
void setup(){ Serial.begin(115200); mlx.begin(); }
void loop(){ Serial.print(mlx.readObjectTempC(), 1); Serial.print(' '); Serial.println(mlx.readAmbientTempC(), 1); delay(100); }`, 0.4);
  const [o, a] = nums(r);
  check('MLX90614 object temperature', o, 36.6, 0.05);
  check('MLX90614 ambient temperature', a, 22, 0.05);
}

{
  const r = await run(i2c('adxl345', { ax: 0.5, ay: -0.25, az: 1 }), `#include <Adafruit_ADXL345_U.h>
Adafruit_ADXL345_Unified accel(12345);
void setup(){ Serial.begin(115200); if (!accel.begin()) Serial.println("fail"); }
void loop(){ sensors_event_t e; accel.getEvent(&e); Serial.print(e.acceleration.x / 9.80665, 2); Serial.print(' ');
  Serial.print(e.acceleration.y / 9.80665, 2); Serial.print(' '); Serial.println(e.acceleration.z / 9.80665, 2); delay(100); }`, 0.4);
  const [x, y, z] = nums(r);
  check('ADXL345 X (g)', x, 0.5, 0.02);
  check('ADXL345 Y (g)', y, -0.25, 0.02);
  check('ADXL345 Z (g)', z, 1, 0.02);
}

{
  const r = await run(i2c('hmc5883l', { mx: 30, my: 30, mz: -40 }), `#include <Adafruit_HMC5883_U.h>
Adafruit_HMC5883_Unified mag(12345);
void setup(){ Serial.begin(115200); if (!mag.begin()) Serial.println("fail"); }
void loop(){ sensors_event_t e; mag.getEvent(&e); Serial.print(e.magnetic.x, 1); Serial.print(' '); Serial.println(atan2(e.magnetic.y, e.magnetic.x) * 180 / PI, 0); delay(100); }`, 0.4);
  const [mx, heading] = nums(r);
  check('HMC5883L X field (µT)', mx, 30, 1);
  check('HMC5883L heading (°)', heading, 45, 1);
}

{
  const r = await run(i2c('qmc5883l', { mx: 10, my: -10, mz: 5 }), `#include <QMC5883LCompass.h>
QMC5883LCompass c;
void setup(){ Serial.begin(115200); c.init(); }
void loop(){ c.read(); Serial.print(c.getX()); Serial.print(' '); Serial.println(c.getY()); delay(100); }`, 0.4);
  const [x, y] = nums(r);
  check('QMC5883L X raw (12000 LSB/G)', x, 1200, 2);
  check('QMC5883L Y raw', y, -1200, 2);
}

{
  const r = await run(i2c('ina226', { volts: 12.34, amps: 0.25 }), `#include <INA226.h>
INA226 ina(0x40);
void setup(){ Serial.begin(115200); Wire.begin(); if (!ina.begin()) Serial.println("fail"); ina.setMaxCurrentShunt(0.8, 0.1); }
void loop(){ Serial.print(ina.getBusVoltage(), 2); Serial.print(' '); Serial.println(ina.getCurrent(), 3); delay(100); }`, 0.4);
  const [v, a] = nums(r);
  check('INA226 bus voltage (V)', v, 12.34, 0.01);
  check('INA226 current (A)', a, 0.25, 0.005);
}

{
  const r = await run(
    (add, wire) => {
      add('t', 'max6675', { temperature: 247.5 });
      wire('t:VCC', 'uno:5V');
      wire('t:GND', 'uno:GND.1');
      wire('t:SCK', 'uno:6');
      wire('t:CS', 'uno:5');
      wire('t:SO', 'uno:4');
    },
    `#include <max6675.h>
MAX6675 tc(6, 5, 4);
void setup(){ Serial.begin(115200); delay(250); }
void loop(){ Serial.println(tc.readCelsius()); delay(250); }`,
    0.8,
  );
  check('MAX6675 via MAX6675 library (°C)', nums(r)[0], 247.5, 0.01);
}

{
  const r = await run(
    (add, wire) => {
      add('s', 'bme280', { temperature: 22.5, pressure: 1005.5, humidity: 63.2 });
      wire('s:VCC', 'uno:5V');
      wire('s:GND', 'uno:GND.1');
      wire('s:SDA', 'uno:A4');
      wire('s:SCL', 'uno:A5');
    },
    `#include <Adafruit_BME280.h>
Adafruit_BME280 bme;
void setup(){ Serial.begin(115200); if (!bme.begin(0x76)) Serial.println("fail"); }
void loop(){ Serial.print(bme.readTemperature(), 1); Serial.print(' '); Serial.print(bme.readPressure() / 100.0, 1); Serial.print(' ');
  Serial.println(bme.readHumidity(), 1); delay(100); }`,
    0.5,
  );
  const [t, p, h] = nums(r);
  check('BME280 temperature via Adafruit_BME280', t, 22.5, 0.1);
  check('BME280 pressure (hPa)', p, 1005.5, 0.2);
  check('BME280 humidity (%)', h, 63.2, 0.2);
}

{
  const r = await run(i2c('bmp180', { temperature: 18.3, pressure: 990 }), `#include <Adafruit_BMP085.h>
Adafruit_BMP085 bmp;
void setup(){ Serial.begin(115200); if (!bmp.begin()) Serial.println("fail"); }
void loop(){ Serial.print(bmp.readTemperature(), 1); Serial.print(' '); Serial.println(bmp.readPressure() / 100.0, 1); delay(100); }`, 0.6);
  const [t, p] = nums(r);
  check('BMP180 temperature via Adafruit_BMP085', t, 18.3, 0.1);
  check('BMP180 pressure (hPa)', p, 990, 0.2);
}

finish('i2c sensors');
