// Arduino Mega 2560: high pins, MUX5 analog channels, Serial1, Timer5 PWM, INT4.
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string, seconds: number, window = 0.001) =>
  measure(circuit((add, wire) => { add('mega', 'arduino-mega'); build(add, wire); }, { mega: code }), seconds, window);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

// D52 drives an LED; A12 reads a 2.0 V divider; Serial prints the reading.
{
  const r = await run((add, wire) => {
    add('rl', 'resistor', { resistance: 330 });
    add('led', 'led');
    add('r1', 'resistor', { resistance: 1500 });
    add('r2', 'resistor', { resistance: 1000 });
    wire('mega:52', 'rl:1'); wire('rl:2', 'led:A'); wire('led:C', 'mega:GND.1');
    wire('mega:5V', 'r1:1'); wire('r1:2', 'mega:A12'); wire('mega:A12', 'r2:1'); wire('r2:2', 'mega:GND.2');
  }, `void setup(){ Serial.begin(115200); pinMode(52, OUTPUT); digitalWrite(52, HIGH); }
void loop(){ Serial.println(analogRead(A12)); delay(20); }`, 0.2);
  check('Mega D52 lights LED (mA)', r('led', 'current') * 1000, 9.3, 0.5);
  check('Mega analogRead(A12) of 2.0 V', parseInt(lastLine(r), 10), 409, 2);
}

// Serial1 (pins 18/19) → USB-TTL terminal
{
  const r = await run((add, wire) => {
    add('t', 'usb-ttl');
    wire('t:RXD', 'mega:18');
    wire('t:GND', 'mega:GND.1');
  }, `void setup(){ Serial1.begin(9600); Serial1.println("from serial1"); } void loop(){}`, 0.1);
  check('Mega Serial1 → terminal', ((r.view('t')?.text as string) ?? '').trim(), 'from serial1');
}

// analogWrite on pin 44 (Timer5 OC5C) at 25 % → scope frequency and RC-filtered average
{
  const r = await run((add, wire) => {
    add('r', 'resistor', { resistance: 1000 });
    add('c', 'electrolytic', { capacitance: 10e-6 });
    add('scope', 'oscilloscope', { trigLevel: 2.5, timeDiv: '0.002' });
    wire('mega:44', 'r:1'); wire('r:2', 'c:+'); wire('c:-', 'mega:GND.1');
    wire('scope:CH1', 'mega:44'); wire('scope:GND', 'mega:GND.2');
  }, `void setup(){ analogWrite(44, 64); } void loop(){}`, 0.5, 0.2);
  check('Mega Timer5 PWM frequency (Hz)', r('scope', 'ch1Freq'), 490, 10);
  check('Mega PWM 25 % filtered (V)', r('c', 'v'), 1.25, 0.08);
}

// attachInterrupt on pin 2 (INT4): a 50 Hz clock counts ~25 rising edges in 0.5 s
{
  const r = await run((add, wire) => {
    add('clk', 'clock-generator', { frequency: '50' });
    wire('clk:CLK', 'mega:2'); wire('clk:GND', 'mega:GND.1');
  }, `volatile int n = 0; void tick(){ n++; }
void setup(){ Serial.begin(115200); attachInterrupt(digitalPinToInterrupt(2), tick, RISING); delay(500); Serial.println(n); } void loop(){}`, 0.6);
  check('Mega INT4 edge count in 0.5 s', parseInt(lastLine(r), 10), 25, 1);
}

finish('mega');
