// Arduino Nano RP2040 Connect: Nano pin mapping on the RP2040 emulator, LSM6DSOX IMU over I²C.
import { check, circuit, finish, measure } from './testkit';

const r = await measure(
  circuit(
    (add, wire) => {
      add('n', 'arduino-nano-rp2040-connect', { ax: 0.5, az: 0.8, gz: 90 });
      add('r', 'resistor', { resistance: 330 });
      add('led', 'led');
      add('r1', 'resistor', { resistance: 10000 });
      add('r2', 'resistor', { resistance: 10000 });
      wire('n:D2', 'r:1');
      wire('r:2', 'led:A');
      wire('led:C', 'n:GND.1');
      wire('n:3V3', 'r1:1');
      wire('r1:2', 'n:A1');
      wire('n:A1', 'r2:1');
      wire('r2:2', 'n:GND.2');
    },
    {
      n: `#include <Arduino_LSM6DSOX.h>
bool ok;
void setup() {
  Serial.begin(115200);
  pinMode(D2, OUTPUT);
  digitalWrite(D2, HIGH);
  ok = IMU.begin();
}
void loop() {
  float x, y, z, gx, gy, gz;
  IMU.readAcceleration(x, y, z);
  IMU.readGyroscope(gx, gy, gz);
  Serial.print(ok); Serial.print(' ');
  Serial.print(analogRead(A1)); Serial.print(' ');
  Serial.print(x, 2); Serial.print(' '); Serial.print(z, 2); Serial.print(' '); Serial.println(gz, 0);
  delay(50);
}`,
    },
  ),
  0.6,
);
const [ok, adc, x, z, gz] = (r.serial().trim().split('\n').pop() ?? '').trim().split(' ').map(Number);
check('Nano RP2040: D2 (GP25) lights an LED (mA)', r('led', 'current') * 1000, 4.4, 0.6);
check('Nano RP2040: LSM6DSOX found at 0x6A', ok, 1);
check('Nano RP2040: analogRead(A1) of half 3.3 V (10-bit)', adc, 512, 6);
check('Nano RP2040: acceleration x / z (g)', `${x} ${z}`, '0.5 0.8');
// Arduino_LSM6DSOX scales ±2000 °/s data by 2000/32768 (61 mdps/LSB); the sensor's sensitivity is 70 mdps/LSB,
// so 90 °/s reads ≈ 78.5 there just as on the real board.
check('Nano RP2040: turn rate z, as the library scales it (°/s)', gz, (90 * 2000) / 32768 / 0.07, 1);
finish('nano rp2040 connect');
