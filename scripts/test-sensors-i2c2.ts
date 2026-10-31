// Second I²C sensor wave against the real libraries: TCS34725, MPR121, SGP30, VL53L0X, TSL2561, VEML7700.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);
const i2c = (type: string, props: Record<string, unknown> = {}): Build => (add, wire) => {
  add('s', type, props);
  wire('s:VCC', 'uno:5V');
  wire('s:GND', 'uno:GND.1');
  wire('s:SDA', 'uno:A4');
  wire('s:SCL', 'uno:A5');
};

{
  const r = await run(i2c('tcs34725', { red: 255, green: 0, blue: 0, brightness: 600 }), `#include <Adafruit_TCS34725.h>
Adafruit_TCS34725 tcs;
void setup(){ Serial.begin(115200); if (!tcs.begin()) Serial.println("fail"); }
void loop(){ float r, g, b; tcs.getRGB(&r, &g, &b); Serial.print((int)r); Serial.print(' '); Serial.print((int)g); Serial.print(' '); Serial.println((int)b); }`, 0.3);
  check('TCS34725 sees red (getRGB)', lastLine(r), '255 0 0');
}

{
  const r = await run(i2c('mpr121', { t3: true, t7: true }), `#include <Adafruit_MPR121.h>
Adafruit_MPR121 cap;
void setup(){ Serial.begin(115200); if (!cap.begin(0x5A)) Serial.println("fail"); }
void loop(){ Serial.println(cap.touched(), BIN); delay(50); }`, 0.3);
  check('MPR121 touched mask (electrodes 3 and 7)', lastLine(r), '10001000');
}

{
  const r = await run(i2c('sgp30', { eco2: 812, tvoc: 145 }), `#include <Adafruit_SGP30.h>
Adafruit_SGP30 sgp;
void setup(){ Serial.begin(115200); if (!sgp.begin()) Serial.println("fail"); }
void loop(){ if (sgp.IAQmeasure()) { Serial.print(sgp.eCO2); Serial.print(' '); Serial.println(sgp.TVOC); } delay(100); }`, 0.4);
  check('SGP30 eCO2 / TVOC via Adafruit_SGP30', lastLine(r), '812 145');
}

{
  const r = await run(i2c('vl53l0x', { distance: 437 }), `#include <Wire.h>
#include <VL53L0X.h>
VL53L0X s;
void setup(){ Serial.begin(115200); Wire.begin(); s.setTimeout(500); if (!s.init()) Serial.println("fail"); }
void loop(){ Serial.println(s.readRangeSingleMillimeters()); }`, 0.5);
  check('VL53L0X single-shot range (mm)', nums(r)[0], 437);
}

{
  const r = await run(i2c('vl53l0x', { distance: 1250 }), `#include <Wire.h>
#include <VL53L0X.h>
VL53L0X s;
void setup(){ Serial.begin(115200); Wire.begin(); s.init(); s.setTimeout(500); s.startContinuous(); }
void loop(){ Serial.println(s.readRangeContinuousMillimeters()); }`, 0.5);
  check('VL53L0X continuous range (mm)', nums(r)[0], 1250);
}

{
  const r = await run(i2c('tsl2561', { lux: 850 }), `#include <Adafruit_TSL2561_U.h>
Adafruit_TSL2561_Unified tsl(TSL2561_ADDR_FLOAT, 1);
void setup(){ Serial.begin(115200); if (!tsl.begin()) Serial.println("fail"); tsl.enableAutoRange(true); tsl.setIntegrationTime(TSL2561_INTEGRATIONTIME_402MS); }
void loop(){ sensors_event_t e; tsl.getEvent(&e); Serial.println(e.light); }`, 1.5);
  check('TSL2561 lux via Adafruit_TSL2561 (402 ms)', nums(r)[0], 850, 1);
}

{
  const r = await run(i2c('veml7700', { lux: 1234 }), `#include <Adafruit_VEML7700.h>
Adafruit_VEML7700 veml;
void setup(){ Serial.begin(115200); if (!veml.begin()) Serial.println("fail"); }
void loop(){ Serial.println(veml.readLux()); }`, 1.0);
  check('VEML7700 lux via Adafruit_VEML7700', nums(r)[0], 1234, 0.5);
}

finish('i2c sensors 2');
