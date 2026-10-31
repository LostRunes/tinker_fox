// Batch 2 devices with real libraries: PCA9685, ADS1115, BMP280, HX711, DS18B20, converters, drivers.
import { check, circuit, finish, measure } from './testkit';
import type { Add, Connect } from './testkit';

const run = (build: (add: Add, wire: Connect) => void, code: string, seconds: number, window = 0.001) =>
  measure(circuit((add, wire) => {
    add('uno', 'arduino-uno');
    build(add, wire);
  }, { uno: code }), seconds, window);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
const i2c = (wire: Connect, id: string, vcc = 'VCC') => {
  wire(`${id}:${vcc}`, 'uno:5V');
  wire(`${id}:GND`, 'uno:GND.2');
  wire(`${id}:SDA`, 'uno:A4');
  wire(`${id}:SCL`, 'uno:A5');
};

// PCA9685 driving a servo on channel 0 to 120°
{
  const r = await run(
    (add, wire) => {
      add('pca', 'pca9685');
      add('s', 'servo-sg90');
      i2c(wire, 'pca');
      wire('s:PWM', 'pca:PWM0');
      wire('s:V+', 'uno:5V');
      wire('s:GND', 'uno:GND.1');
    },
    `#include <Adafruit_PWMServoDriver.h>
Adafruit_PWMServoDriver pwm;
void setup(){ pwm.begin(); pwm.setOscillatorFrequency(25000000); pwm.setPWMFreq(50); delay(10);
  pwm.writeMicroseconds(0, 544 + (2400 - 544) * 120L / 180); }
void loop(){}`,
    0.4,
  );
  check('PCA9685 → servo angle (°)', r('s', 'angle'), 120, 3);
}

// ADS1115 reading a 1.234 V divider on A2 (gain 1 → ±4.096 V)
{
  const r = await run(
    (add, wire) => {
      add('adc', 'ads1115');
      add('psu', 'power-supply', { voltage: 1.234 });
      i2c(wire, 'adc', 'VDD');
      wire('psu:+', 'adc:A2');
      wire('psu:-', 'uno:GND.3');
    },
    `#include <Adafruit_ADS1X15.h>
Adafruit_ADS1115 ads;
void setup(){ Serial.begin(115200); ads.begin(); ads.setGain(GAIN_ONE); int16_t v = ads.readADC_SingleEnded(2); Serial.println(ads.computeVolts(v), 3); }
void loop(){}`,
    0.3,
  );
  check('ADS1115 single-ended A2 (V)', parseFloat(lastLine(r)), 1.234, 0.002);
}

// BMP280 temperature and pressure through Adafruit_BMP280
{
  const r = await run(
    (add, wire) => {
      add('b', 'bmp280', { temperature: 21.7, pressure: 1002.5 });
      i2c(wire, 'b');
    },
    `#include <Adafruit_BMP280.h>
Adafruit_BMP280 bmp;
void setup(){ Serial.begin(115200); if (!bmp.begin(0x76)) { Serial.println("none"); return; }
  Serial.print(bmp.readTemperature(), 1); Serial.print(' '); Serial.println(bmp.readPressure() / 100.0, 1); }
void loop(){}`,
    0.4,
  );
  const [t, p] = lastLine(r).split(' ').map(parseFloat);
  check('BMP280 temperature (°C)', t, 21.7, 0.15);
  check('BMP280 pressure (hPa)', p, 1002.5, 0.5);
}

// HX711: 250 g with scale 420 counts/g and offset 8400
{
  const r = await run(
    (add, wire) => {
      add('hx', 'hx711', { weight: 250 });
      wire('hx:VCC', 'uno:5V');
      wire('hx:GND', 'uno:GND.2');
      wire('hx:DT', 'uno:3');
      wire('hx:SCK', 'uno:2');
    },
    `#include <HX711.h>
HX711 scale;
void setup(){ Serial.begin(115200); scale.begin(3, 2); scale.set_scale(420); scale.set_offset(8400); Serial.println(scale.get_units(5), 1); }
void loop(){}`,
    0.5,
  );
  check('HX711 weight (g)', parseFloat(lastLine(r)), 250, 0.2);
}

// DS18B20 through OneWire + DallasTemperature (bus search, convert, read scratchpad)
{
  const r = await run(
    (add, wire) => {
      add('t', 'ds18b20', { temperature: 27.25 });
      wire('t:VDD', 'uno:5V');
      wire('t:GND', 'uno:GND.2');
      wire('t:DQ', 'uno:4');
    },
    `#include <OneWire.h>
#include <DallasTemperature.h>
OneWire ow(4);
DallasTemperature sensors(&ow);
void setup(){ Serial.begin(115200); sensors.begin(); Serial.print(sensors.getDeviceCount()); Serial.print(' ');
  sensors.requestTemperatures(); Serial.println(sensors.getTempCByIndex(0), 2); }
void loop(){}`,
    1.2,
  );
  check('DS18B20 device count + temperature', lastLine(r), '1 27.25');
}

// Converters: LM2596 12 V → 5 V into 10 Ω; XL6009 5 V → 12 V into 100 Ω (input current ≈ 1.44 W / 0.88 / 5 V)
{
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 12, limit: 3 });
      add('buck', 'lm2596', { vout: 5 });
      add('rl', 'resistor', { resistance: 10 });
      wire('psu:+', 'buck:IN+');
      wire('psu:-', 'buck:IN-');
      wire('buck:OUT+', 'rl:1');
      wire('rl:2', 'buck:OUT-');
    }),
    0.01,
  );
  check('LM2596 output (V)', r('buck', 'vout'), 5, 0.02);
  check('LM2596 input current (A) ≈ 2.5 W / 0.88 / 12 V', r('psu', 'i'), 2.5 / 0.88 / 12, 0.01);
}
{
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5, limit: 3 });
      add('boost', 'xl6009', { vout: 12 });
      add('rl', 'resistor', { resistance: 100 });
      wire('psu:+', 'boost:IN+');
      wire('psu:-', 'boost:IN-');
      wire('boost:OUT+', 'rl:1');
      wire('rl:2', 'boost:OUT-');
    }),
    0.01,
  );
  check('XL6009 boost output (V)', r('boost', 'vout'), 12, 0.02);
  check('XL6009 input current (A)', r('psu', 'i'), 1.44 / 0.88 / 5, 0.01);
}

// TB6612FNG driving a motor forward at full PWM
{
  const r = await run(
    (add, wire) => {
      add('drv', 'tb6612fng');
      add('psu', 'power-supply', { voltage: 6 });
      add('m', 'n20-motor');
      wire('drv:VCC', 'uno:5V');
      wire('drv:GND', 'uno:GND.1');
      wire('psu:+', 'drv:VM');
      wire('psu:-', 'drv:GND3');
      wire('drv:AO1', 'm:+');
      wire('drv:AO2', 'm:-');
      wire('drv:AIN1', 'uno:7');
      wire('drv:AIN2', 'uno:8');
      wire('drv:PWMA', 'uno:9');
      wire('drv:STBY', 'uno:10');
    },
    `void setup(){ for (int p = 7; p <= 10; p++) pinMode(p, OUTPUT); digitalWrite(7, HIGH); digitalWrite(8, LOW); digitalWrite(9, HIGH); digitalWrite(10, HIGH); } void loop(){}`,
    1.0,
    0.05,
  );
  check('TB6612FNG: N20 motor near rated speed (rpm)', r('m', 'rpm'), 280, 40);
}

// L293D (DIP) channel 1 high, channel 2 low → motor between 1Y and 2Y spins
{
  const r = await run(
    (add, wire) => {
      add('u', 'l293d');
      add('psu', 'power-supply', { voltage: 9 });
      add('m', 'toy-motor');
      wire('u:VCC1', 'uno:5V');
      wire('u:GND1', 'uno:GND.1');
      wire('psu:+', 'u:VCC2');
      wire('psu:-', 'u:GND2');
      wire('u:1,2EN', 'uno:5V');
      wire('u:1A', 'uno:2');
      wire('u:2A', 'uno:3');
      wire('u:1Y', 'm:+');
      wire('u:2Y', 'm:-');
    },
    `void setup(){ pinMode(2, OUTPUT); pinMode(3, OUTPUT); digitalWrite(2, HIGH); digitalWrite(3, LOW); } void loop(){}`,
    0.5,
    0.05,
  );
  check('L293D drives toy motor (rpm > 1000)', r('m', 'rpm') > 1000 ? 1 : 0, 1);
}

// 2-channel relay (active low): IN2 low energises K2 → COM2-NO2 closes
{
  const r = await run(
    (add, wire) => {
      add('rel', 'relay-2ch-5v');
      add('psu', 'power-supply', { voltage: 5 });
      add('rl', 'resistor', { resistance: 330 });
      add('led', 'led');
      wire('rel:VCC', 'uno:5V');
      wire('rel:GND', 'uno:GND.1');
      wire('rel:IN1', 'uno:6');
      wire('rel:IN2', 'uno:7');
      wire('psu:+', 'rel:COM2');
      wire('rel:NO2', 'rl:1');
      wire('rl:2', 'led:A');
      wire('led:C', 'psu:-');
    },
    `void setup(){ pinMode(6, OUTPUT); pinMode(7, OUTPUT); digitalWrite(6, HIGH); digitalWrite(7, LOW); } void loop(){}`,
    0.05,
  );
  check('Relay board K2 closes (LED mA)', r('led', 'current') * 1000, 9.4, 0.5);
}

finish('batch-2');
