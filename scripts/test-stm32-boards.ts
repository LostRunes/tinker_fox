// Larger STM32 boards: every default sketch boots; Nucleo Arduino numbering (LED, A0, button, I²C on D14/D15),
// F407VE / Discovery / G030 LEDs and keys.
import { check, circuit, finish, measure } from './testkit';

const run = (type: string, code: string | undefined, seconds = 0.2, props: Record<string, unknown> = {}, build?: (wire: (a: string, b: string) => void, add: (id: string, type: string, props?: Record<string, unknown>) => void) => void) =>
  measure(circuit((add, wire) => { add('b', type, props); build?.(wire, add); }, code ? { b: code } : {}), seconds);
const first = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n')[0].trim();

for (const [type, chip] of [
  ['stm32f103-large', 'STM32F103VET6'],
  ['stm32-f4ve', 'STM32F407VET6'],
  ['nucleo-f103rb', 'STM32F103RB'],
  ['nucleo-f401re', 'STM32F401RE'],
  ['nucleo-f446re', 'STM32F446RE'],
  ['nucleo-f756zg', 'STM32F756ZG'],
  ['stm32f4-discovery', 'STM32F407VG'],
  ['stm32f0-discovery', 'STM32F051R8'],
  ['stm32f030f4-core', 'STM32F030F4P6'],
  ['stm32g030f6-mini', 'STM32G030F6P6'],
] as const) {
  const r = await run(type, undefined, 0.3);
  check(`${type} default sketch greets`, first(r), `Hello from the ${chip}!`);
}

{
  const r = await run(
    'nucleo-f401re',
    `void setup(){ Serial.begin(115200); pinMode(13, OUTPUT); digitalWrite(13, HIGH); pinMode(USER_BTN, INPUT);
  Serial.print(analogRead(A0)); Serial.print(' '); Serial.println(digitalRead(USER_BTN)); }
void loop(){ delay(20); }`,
    0.1,
    { btn0: true },
    (wire, add) => {
      add('psu', 'power-supply', { voltage: 1.65 });
      wire('psu:+', 'b:PA0');
      wire('psu:-', 'b:GND.1');
    },
  );
  const [adc, btn] = first(r).split(' ').map(Number);
  check('Nucleo-64: digitalWrite(13) lights LD2 (PA5)', r('b', 'led0') > 0.0001 ? 1 : 0, 1);
  check('Nucleo-64: A0 is PA0 (10-bit, 1.65 V)', adc, 512, 2);
  check('Nucleo-64: B1 USER pressed reads LOW', btn, 0);
}

{
  const r = await run(
    'nucleo-f446re',
    `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.write(0x5A); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x08); Wire.endTransmission(false); Wire.requestFrom(0x68, 1);
  Serial.println(Wire.read() == 0x5A ? "i2c ok" : "i2c bad"); }
void loop(){}`,
    0.1,
    {},
    (wire, add) => {
      add('rtc', 'ds1307');
      wire('rtc:SDA', 'b:PB9');
      wire('rtc:SCL', 'b:PB8');
      wire('rtc:VCC', 'b:5V');
      wire('rtc:GND', 'b:GND.1');
    },
  );
  check('Nucleo-64: I²C on D14/D15 (PB9/PB8) reaches a DS1307', first(r), 'i2c ok');
}

{
  const r = await run('nucleo-f756zg', 'void setup(){ pinMode(LED_BLUE, OUTPUT); digitalWrite(LED_BLUE, HIGH); pinMode(PB14, OUTPUT); digitalWrite(PB14, HIGH); } void loop(){ delay(20); }');
  check('Nucleo-144: LD2 blue (PB7) and LD3 red (PB14) lit, LD1 off', `${r('b', 'led0') > 0.0001 ? 1 : 0}${r('b', 'led1') > 0.0001 ? 1 : 0}${r('b', 'led2') > 0.0001 ? 1 : 0}`, '011');
}

{
  const r = await run('stm32-f4ve', 'void setup(){ Serial.begin(115200); pinMode(PE4, INPUT); pinMode(PA0, INPUT); Serial.print(digitalRead(PE4)); Serial.println(digitalRead(PA0)); pinMode(PA7, OUTPUT); digitalWrite(PA7, LOW); } void loop(){ delay(20); }', 0.1, { btn0: true, btn2: true });
  check('F407VE: K0 pressed reads LOW, WK_UP pressed reads HIGH', first(r), '01');
  check('F407VE: D3 (PA7) lit LOW', r('b', 'led1') > 0.0001 ? 1 : 0, 1);
}

{
  const r = await run('stm32f4-discovery', 'const int leds[] = {PD12, PD13, PD14, PD15}; void setup(){ for (int p : leds) { pinMode(p, OUTPUT); digitalWrite(p, HIGH); } } void loop(){ delay(20); }');
  check('F4 Discovery: all four LEDs lit', [0, 1, 2, 3].map((i) => (r('b', `led${i}`) > 0.0001 ? 1 : 0)).join(''), '1111');
}

finish('STM32 boards');
