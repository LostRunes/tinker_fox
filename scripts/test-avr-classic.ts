// Classic AVRs (ATmega8, ATmega16/32, ATtiny2313A): millis on the shared TIMSK/TIFR timers, Serial through the
// URSEL-shared UCSRC, ADC, PWM on the combined-TCCR timers, and INT0.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Pins = { vcc: string; gnd: string; adc?: string; int0: string; pwm: [string, number][] };

async function run(label: string, type: string, pins: Pins, sketch: string) {
  const r = await measure(
    circuit((add: Add, wire: Connect) => {
      add('u', type);
      add('vcc', 'power-supply', { voltage: 5 });
      wire('vcc:+', `u:${pins.vcc}`);
      wire('vcc:-', `u:${pins.gnd}`);
      if (pins.adc) {
        add('r1', 'resistor', { resistance: 10000 });
        add('r2', 'resistor', { resistance: 30000 });
        wire(`u:${pins.vcc}`, 'r1:1');
        wire('r1:2', `u:${pins.adc}`);
        wire(`u:${pins.adc}`, 'r2:1');
        wire('r2:2', `u:${pins.gnd}`);
      }
      add('fg', 'function-generator', { wave: 'square', frequency: 1000, amplitude: 5, offset: 2.5 });
      wire('fg:OUT', `u:${pins.int0}`);
      wire('fg:COM', `u:${pins.gnd}`);
      pins.pwm.forEach(([pin], i) => {
        add(`pr${i}`, 'resistor', { resistance: 1000 });
        add(`pc${i}`, 'electrolytic', { capacitance: 10e-6 });
        wire(`u:${pin}`, `pr${i}:1`);
        wire(`pr${i}:2`, `pc${i}:+`);
        wire(`pc${i}:-`, `u:${pins.gnd}`);
      });
    }, { u: sketch }),
    0.6,
    0.2,
  );
  const [ms, adc, edges] = (r.serial().trim().split('\n').pop() ?? '').trim().split(' ').map(Number);
  check(`${label}: delay(200) measured by millis() (ms)`, ms, 200, 2);
  check(`${label}: INT0 counts 1 kHz rising edges over 200 ms`, edges, 200, 3);
  if (pins.adc) check(`${label}: analogRead of a 3.75 V divider`, adc, 767, 4);
  pins.pwm.forEach(([pin, duty], i) => check(`${label}: analogWrite(${duty}) on ${pin} filtered (V)`, r(`pc${i}`, 'v'), (5 * duty) / 255, 0.15));
}

const SKETCH = (adc: string | null, pwm: [number, number][]) => `volatile unsigned n = 0;
void isr() { n++; }
// Small-buffer number printing: Print's 33-byte buffer overflows the ATtiny2313's 128 bytes of RAM.
void pr(unsigned v, char end) { char b[6]; int i = 0; do { b[i++] = '0' + v % 10; v /= 10; } while (v); while (i) Serial.write(b[--i]); Serial.write(end); }
void setup() {
  Serial.begin(9600);
  ${pwm.map(([pin, duty]) => `analogWrite(${pin}, ${duty});`).join(' ')}
  attachInterrupt(0, isr, RISING);
  unsigned long t = millis(); n = 0; delay(200);
  unsigned long d = millis() - t;
  noInterrupts(); unsigned c = n; interrupts();
  pr(d, ' '); pr(${adc ?? '0'}, ' '); pr(c, '\\n');
}
void loop() {}`;

await run('ATmega8', 'atmega8-dip', { vcc: 'VCC', gnd: 'GND.1', adc: 'PC0', int0: 'PD2', pwm: [['PB1', 64], ['PB3', 192]] }, SKETCH('analogRead(A0)', [[9, 64], [11, 192]]));
for (const [label, type] of [['ATmega16', 'atmega16-dip'], ['ATmega32', 'atmega32-dip']]) {
  await run(label, type, { vcc: 'VCC', gnd: 'GND.1', adc: 'PA0', int0: 'PD2', pwm: [['PB3', 64], ['PD5', 128], ['PD7', 192]] }, SKETCH('analogRead(A0)', [[3, 64], [13, 128], [15, 192]]));
}
await run('ATtiny2313A', 'attiny2313', { vcc: 'VCC', gnd: 'GND', int0: 'PD2', pwm: [['PB2', 64]] }, SKETCH(null, [[11, 64]]));

await run('ATmega128 board', 'atmega128-board', { vcc: '5V', gnd: 'GND.1', adc: 'PF0', int0: 'PD0', pwm: [['PB4', 64], ['PB6', 128], ['PE3', 192]] }, SKETCH('analogRead(A0)', [[12, 64], [14, 128], [3, 192]]));

{
  const r = await measure(circuit((add) => add('u', 'atmega16-dip')), 0.1);
  check('ATmega16 default sketch greets over Serial', r.serial().trim(), 'Hello from the ATmega16!');
}

finish('classic AVR');
