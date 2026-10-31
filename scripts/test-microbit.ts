// BBC micro:bit V2: LED matrix (Adafruit_Microbit), buttons, touch logo, microphone level and the
// LSM303AGR accelerometer (LIS3DH-compatible at 0x19).
import { check, circuit, finish, measure } from './testkit';

const lit = (r: Awaited<ReturnType<typeof measure>>) => Array.from({ length: 25 }, (_, i) => (r('mb', `m${i}`) > 0.001 ? 1 : 0));

{
  const r = await measure(
    circuit((add) => add('mb', 'bbc-microbit-v2', { btnA: true, logo: true, sound: 70, tiltX: 0.5 }), {
      mb: `#include <Adafruit_Microbit.h>
#include <Adafruit_LIS3DH.h>
Adafruit_Microbit_Matrix matrix;
Adafruit_LIS3DH lis;
void setup() {
  Serial.begin(115200);
  matrix.begin();
  matrix.scrollText("Hi", 10);
  matrix.show(matrix.HEART);
  bool ok = lis.begin(0x19);
  sensors_event_t e; lis.getEvent(&e);
  Serial.print(ok); Serial.print(' ');
  Serial.print(digitalRead(BUTTON_A)); Serial.print(' ');
  Serial.print(digitalRead(BUTTON_B)); Serial.print(' ');
  Serial.print(digitalRead(PIN_LOGO)); Serial.print(' ');
  Serial.print(analogRead(PIN_MIC)); Serial.print(' ');
  Serial.println(e.acceleration.x, 2);
}
void loop() {}`,
    }),
    1,
    0.1,
  );
  const [ok, a, b, logo, mic, ax] = (r.serial().trim().split('\n').pop() ?? '').trim().split(' ').map(Number);
  check('micro:bit: show(HEART) lights its 16 LEDs', lit(r).join(''), '0101011111111110111000100');
  check('micro:bit: accelerometer found at 0x19', ok, 1);
  check('micro:bit: button A pressed reads LOW, B released HIGH', `${a}${b}`, '01');
  check('micro:bit: touch logo reads LOW when touched', logo, 0);
  check('micro:bit: microphone level at 70 dB (counts)', mic, (1.7 / 3.3) * 1023, 8);
  check('micro:bit: tilt 0.5 g on x (m/s²)', ax, 4.9, 0.15);
}

{
  const r = await measure(circuit((add) => add('mb', 'bbc-microbit-v2')), 3);
  check('micro:bit default sketch scrolls, then greets', r.serial().trim(), 'Hello from the micro:bit!');
  check('micro:bit default sketch shows the empty heart', lit(r).join(''), '0101010101100010101000100');
}

finish('micro:bit');
