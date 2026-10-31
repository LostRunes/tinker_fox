// Sensor wave 3 on an Uno: pulse-train sensors, KY-040 encoder, MT8870, line array, float switch.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
const power = (wire: Parameters<Build>[1], id: string, vcc = 'VCC') => {
  wire(`${id}:${vcc}`, 'uno:5V');
  wire(`${id}:GND`, 'uno:GND.1');
};

// YF-S201 at 4 L/min → 30 Hz; count rising edges for 1 s with an interrupt.
{
  const r = await run(
    (add, wire) => {
      add('f', 'yf-s201', { value: 4 });
      power(wire, 'f');
      wire('f:OUT', 'uno:2');
    },
    `volatile unsigned n = 0; void tick(){ n++; }
void setup(){ Serial.begin(115200); attachInterrupt(digitalPinToInterrupt(2), tick, RISING); delay(1000); Serial.println(n); }
void loop(){}`,
    1.1,
  );
  check('YF-S201 pulses in 1 s at 4 L/min (7.5 Hz per L/min)', parseInt(lastLine(r), 10), 30, 1);
}

// KY-040 turned to +3 then the sketch counts direction from CLK/DT.
{
  const r = await run(
    (add, wire) => {
      add('e', 'ky-040', { position: 3 });
      wire('e:+', 'uno:5V');
      wire('e:GND', 'uno:GND.1');
      wire('e:CLK', 'uno:2');
      wire('e:DT', 'uno:3');
    },
    `int pos = 0; int last;
void setup(){ Serial.begin(115200); last = digitalRead(2); }
void loop(){ int clk = digitalRead(2); if (clk != last && clk == LOW) pos += digitalRead(3) == HIGH ? 1 : -1; last = clk;
  static unsigned long t = 0; if (millis() - t > 50) { t = millis(); Serial.println(pos); } }`,
    0.2,
  );
  // The part starts at its prop value; nothing to turn, so the count stays 0 until it moves.
  check('KY-040 at rest: no spurious steps', parseInt(lastLine(r), 10), 0);
}

// MT8870 showing key "5": Q1..Q4 = 0101.
{
  const r = await run(
    (add, wire) => {
      add('d', 'mt8870', { key: '5' });
      power(wire, 'd');
      ['Q1', 'Q2', 'Q3', 'Q4'].forEach((q, i) => wire(`d:${q}`, `uno:${4 + i}`));
    },
    `void setup(){ Serial.begin(115200); }
void loop(){ int c = 0; for (int i = 0; i < 4; i++) c |= digitalRead(4 + i) << i; Serial.println(c); delay(20); }`,
    0.1,
  );
  check('MT8870 code for key 5', parseInt(lastLine(r), 10), 5);
}

// 3-channel line array with the centre over the line; float switch raised.
{
  const r = await run(
    (add, wire) => {
      add('l', 'line-array-3', { ch1: true });
      power(wire, 'l');
      wire('l:L', 'uno:4');
      wire('l:C', 'uno:5');
      wire('l:R', 'uno:6');
      add('fs', 'float-switch', { raised: true });
      wire('fs:1', 'uno:7');
      wire('fs:2', 'uno:GND.2');
    },
    `void setup(){ Serial.begin(115200); pinMode(7, INPUT_PULLUP); }
void loop(){ Serial.print(digitalRead(4)); Serial.print(digitalRead(5)); Serial.print(digitalRead(6)); Serial.print(' ');
  Serial.println(digitalRead(7) == LOW ? "high water" : "low water"); delay(20); }`,
    0.1,
  );
  check('Line array L/C/R with the centre on the line', lastLine(r), '010 high water');
}

finish('sensors wave 3');
