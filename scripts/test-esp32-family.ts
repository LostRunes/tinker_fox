// ESP32-family boards: every default sketch boots and greets; board LEDs (RGB, active-low) and buses work.
import { check, circuit, finish, measure } from './testkit';

const boot = async (type: string, seconds = 0.3) => measure(circuit((add) => add('b', type)), seconds);

for (const [type, greeting] of [
  ['esp32-devkitc', 'Hello from the ESP32!'],
  ['esp32-wrover-devkit', 'Hello from the ESP32-WROVER!'],
  ['wemos-d1-r32', 'Hello from the D1 R32!'],
  ['esp32-cam', 'Hello from the ESP32-CAM!'],
  ['esp32-c3-supermini', 'Hello from the ESP32-C3!'],
] as const) {
  const r = await boot(type);
  check(`${type} default sketch greets`, r.serial().split('\n')[0].trim(), greeting);
}

// DevKitC: blue LED on GPIO2 lit in the first half second.
{
  const r = await boot('esp32-devkitc');
  check('DevKitC GPIO2 LED lit', r('b', 'led2') > 0.0001 ? 1 : 0, 1);
}

// C3 SuperMini: LED on GPIO8 is active-low — the default sketch writes LOW first, so it is lit.
{
  const r = await boot('esp32-c3-supermini');
  check('C3 SuperMini active-low LED lit', r('b', 'led8') > 0.0001 ? 1 : 0, 1);
}

// ESP32-CAM: flash LED on GPIO4.
{
  const r = await measure(circuit((add) => add('b', 'esp32-cam'), { b: 'void setup(){ pinMode(4, OUTPUT); digitalWrite(4, HIGH); } void loop(){ delay(100); }' }), 0.1);
  check('ESP32-CAM flash LED (GPIO4) lit', r('b', 'led4') > 0.0001 ? 1 : 0, 1);
}

// S3 DevKitC: default sketch sets the RGB LED to red after boot.
{
  const r = await measure(circuit((add) => add('b', 'esp32-s3-devkitc')), 0.3);
  check('S3 greeting', r.serial().split('\n')[0].trim(), 'Hello from the ESP32-S3!');
  check('S3 RGB LED red (GRB)', ((r.view('b')?.colors as number[]) ?? [])[0] ?? -1, 0x004000);
}

// XIAO ESP32C3: prints; I²C on D4/D5 (GPIO6/7) reads back DS1307 RAM.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('b', 'xiao-esp32c3');
        add('rtc', 'ds1307');
        wire('rtc:SDA', 'b:IO6');
        wire('rtc:SCL', 'b:IO7');
        wire('rtc:VCC', 'b:3V3');
        wire('rtc:GND', 'b:GND');
      },
      {
        b: `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); }
void loop(){
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x42); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.endTransmission(false);
  Wire.requestFrom(0x68, 1); Serial.println(Wire.read() == 0x42 ? "ok" : "bad"); delay(20);
}`,
      },
    ),
    0.1,
  );
  check('XIAO C3 I2C on D4/D5', r.serial().trim().split('\n').pop()?.trim() ?? '', 'ok');
}

finish('esp32 family');
