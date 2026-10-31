// STM32 Blue Pill / Black Pill on the API-level core: STM32duino pin names, PC13 LED, ADC, PWM, I²C, Serial1.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (type: string, build: Build, code: string | undefined, seconds: number, window = 0.001) =>
  measure(circuit((add, wire) => { add('b', type); build(add, wire); }, code ? { b: code } : {}), seconds, window);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

for (const type of ['stm32-bluepill', 'stm32-blackpill-f411']) {
  const r = await run(type, () => {}, undefined, 0.3);
  check(`${type} greets`, r.serial().split('\n')[0].trim(), 'Hello from the STM32!');
  check(`${type} PC13 LED (active low) lit`, r('b', 'ledL') > 0.0001 ? 1 : 0, 1);
}

// Blue Pill: PA0 reads 1.65 V (10-bit by default), PA8 PWM at 25 % filtered.
{
  const r = await run(
    'stm32-bluepill',
    (add, wire) => {
      add('r1', 'resistor', { resistance: 10000 });
      add('r2', 'resistor', { resistance: 10000 });
      add('r', 'resistor', { resistance: 1000 });
      add('c', 'electrolytic', { capacitance: 100e-6 });
      wire('b:3V3.1', 'r1:1');
      wire('r1:2', 'b:PA0');
      wire('b:PA0', 'r2:1');
      wire('r2:2', 'b:GND.1');
      wire('b:PA8', 'r:1');
      wire('r:2', 'c:+');
      wire('c:-', 'b:GND.2');
    },
    `void setup(){ Serial.begin(115200); analogWrite(PA8, 64); }
void loop(){ Serial.println(analogRead(PA0)); delay(20); }`,
    0.6,
    0.1,
  );
  check('Blue Pill analogRead(PA0) of 1.65 V (10-bit)', parseInt(lastLine(r), 10), 512, 4);
  check('Blue Pill analogWrite(PA8, 64) filtered (V)', r('c', 'v'), 0.825, 0.06);
}

// Black Pill: Wire on PB7/PB6 reads back DS1307 RAM; Serial1 (PA9) → USB-TTL.
{
  const r = await run(
    'stm32-blackpill-f411',
    (add, wire) => {
      add('rtc', 'ds1307');
      wire('rtc:SDA', 'b:PB7');
      wire('rtc:SCL', 'b:PB6');
      wire('rtc:VCC', 'b:3V3.1');
      wire('rtc:GND', 'b:GND.1');
      add('t', 'usb-ttl');
      wire('t:RXD', 'b:PA9');
      wire('t:GND', 'b:GND.2');
    },
    `#include <Wire.h>
void setup(){ Serial.begin(115200); Serial1.begin(9600); Serial1.println("from usart1"); Wire.begin(); }
void loop(){
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x77); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.endTransmission(false);
  Wire.requestFrom(0x68, 1); Serial.println(Wire.read() == 0x77 ? "ok" : "bad"); delay(20);
}`,
    0.15,
  );
  check('Black Pill I2C (PB7/PB6) read-back', lastLine(r), 'ok');
  check('Black Pill Serial1 (PA9) → terminal', ((r.view('t')?.text as string) ?? '').trim(), 'from usart1');
}

finish('stm32');
