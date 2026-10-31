// ATtiny85 (bare DIP-8 at 8 MHz) and Digispark (16 MHz): GPIO, ADC, PWM, software Serial.
import { check, circuit, finish, measure } from './testkit';

const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

// Bare chip: PB3 drives an LED; A1 (PB2) reads a 2.5 V divider; Serial (TX on PB0) prints it.
{
  const r = await measure(
    circuit((add, wire) => {
      add('t', 'attiny85');
      add('vcc', 'power-supply', { voltage: 5 });
      add('rl', 'resistor', { resistance: 330 });
      add('led', 'led');
      add('r1', 'resistor', { resistance: 10000 });
      add('r2', 'resistor', { resistance: 10000 });
      wire('vcc:+', 't:VCC'); wire('vcc:-', 't:GND');
      wire('t:PB3', 'rl:1'); wire('rl:2', 'led:A'); wire('led:C', 't:GND');
      wire('t:VCC', 'r1:1'); wire('r1:2', 't:PB2'); wire('t:PB2', 'r2:1'); wire('r2:2', 't:GND');
    }, {
      t: `void setup(){ Serial.begin(9600); pinMode(3, OUTPUT); digitalWrite(3, HIGH); }
void loop(){ Serial.println(analogRead(A1)); delay(20); }`,
    }),
    0.3,
  );
  check('ATtiny85 PB3 lights LED (mA)', r('led', 'current') * 1000, 9.3, 0.6);
  check('ATtiny85 analogRead(A1) of 2.5 V via soft Serial', parseInt(lastLine(r), 10), 512, 3);
}

// Default sketch on the bare chip: greeting at 9600 baud, decoded from PB0.
{
  const r = await measure(circuit((add) => add('t', 'attiny85')), 0.1);
  check('ATtiny85 Serial greeting', r.serial().trim(), 'Hello from the ATtiny85!');
}

// Serial receive: Serial Monitor bytes are clocked onto PB1, where the analog comparator interrupt catches
// each start bit and TinySoftwareSerial samples the rest.
{
  const r = await measure(
    circuit((add, wire) => {
      add('t', 'attiny85');
      add('vcc', 'power-supply', { voltage: 5 });
      wire('vcc:+', 't:VCC');
      wire('vcc:-', 't:GND');
    }, {
      // Half duplex, as on the chip: sending turns interrupts off, so the line is collected first.
      t: `char line[16];
byte n = 0;
void setup() { Serial.begin(9600); Serial.println("ready"); }
void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    line[n++] = c >= 'a' && c <= 'z' ? c - 32 : c;
    if (c == '!' || n == 15) {
      line[n] = 0;
      Serial.print(line);
      n = 0;
    }
  }
}`,
    }),
    0.2,
    0.01,
    { board: 't', text: 'tiny rx!', at: 0.05 },
  );
  check('ATtiny85 Serial receives (comparator start bit) and echoes', r.serial().replace(/\r/g, ''), 'ready\nTINY RX!');
}

// Digispark: analogWrite on P0 (Timer0 OC0A) at 50 % → RC-filtered average; 115200 baud Serial.
{
  const r = await measure(
    circuit((add, wire) => {
      add('d', 'digispark');
      add('r', 'resistor', { resistance: 1000 });
      add('c', 'electrolytic', { capacitance: 10e-6 });
      wire('d:P4', 'r:1'); wire('r:2', 'c:+'); wire('c:-', 'd:GND');
    }, { d: `void setup(){ analogWrite(4, 128); Serial.begin(115200); Serial.println("spark"); } void loop(){}` }),
    0.5,
    0.2,
  );
  check('Digispark PWM 50 % on P4 filtered (V)', r('c', 'v'), 2.5, 0.12);
  check('Digispark Serial at 115200', r.serial().trim(), 'spark');
}

finish('attiny');
