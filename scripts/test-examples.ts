// Every built-in example must build, run, and (for the counter) count.
import { EXAMPLES } from '../src/examples';
import { check, finish, measure } from './testkit';

for (const ex of EXAMPLES) {
  const r = await measure(ex.build(), 0.25, 0.01);
  check(`example "${ex.id}" runs`, Number.isNaN(r('__none__', 'x')) ? 1 : 0, 1);
}
const r = await measure(EXAMPLES.find((e) => e.id === 'counter')!.build(), 0.75, 0.001);
const hi = (k: string) => (r('kit', k) > 2.5 ? 1 : 0);
// 10 Hz clock: falling edges at 50, 150, …, 650 ms → 7 counts by 0.75 s.
check('counter example: BCD display value', hi('A1') + 2 * hi('B1') + 4 * hi('C1') + 8 * hi('D1'), 7);
// The kit examples do what they say.
const kit = async (id: string, seconds: number) => (await measure(EXAMPLES.find((e) => e.id === id)!.build(), seconds, 0.01)).serial();
check('37-in-1 kit sampler prints its sensor tour', /joy \d+,\d+ {2}enc -?\d+ {2}light \d+ {2}sound \d+ {2}temp 24 {2}tilt [01]/.test(await kit('kit-37in1', 1.2)) ? 'ok' : 'no', 'ok');
check('Uno starter kit runs the light sequence', /GREEN[\s\S]*YELLOW/.test(await kit('kit-uno-starter', 2.5)) ? 'ok' : 'no', 'ok');
check('ESP8266 IoT kit reads the DHT11 and switches the lamp in the dark', /t=29\.0 h=65 light=\d+ lamp=1/.test(await kit('kit-esp8266-iot', 4.5)) ? 'ok' : 'no', 'ok');
check('micro:bit GO kit starts the reaction game', /get ready/.test(await kit('kit-microbit-go', 0.5)) ? 'ok' : 'no', 'ok');
check('micro:bit climate kit reads DHT11 and soil, runs the pump', /t=26\.0 h=58 soil=\d+ pump=1/.test(await kit('kit-microbit-climate', 2.5)) ? 'ok' : 'no', 'ok');
check('micro:bit sensor-block kit raises the alarm in the dark', /motion=1 dark=1 alarm=1/.test(await kit('kit-microbit-blocks', 0.6)) ? 'ok' : 'no', 'ok');
check('STM8 dimmer reads the knob at mid-travel', /knob 5\d\d/.test(await kit('stm8-pwm', 0.3)) ? 'ok' : 'no', 'ok');
check('USB keyboard example prints the typed text', /Hello from a USB keyboard!/.test(await kit('usb-keyboard', 4)) ? 'ok' : 'no', 'ok');
finish('example');
