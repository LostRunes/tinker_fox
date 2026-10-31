// Sensor wave 2 on an Uno: ultrasonic variant, Sharp IR ranger, LM335, ZMPT101B AC waveform,
// pulse sensor heartbeat, a digital proximity switch.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';
const power = (wire: Parameters<Build>[1], id: string) => {
  wire(`${id}:VCC`, 'uno:5V');
  wire(`${id}:GND`, 'uno:GND.1');
};

// RCWL-1670 at 150 cm, timed with pulseIn.
{
  const r = await run(
    (add, wire) => {
      add('u', 'rcwl-1670', { distance: 150 });
      power(wire, 'u');
      wire('u:TRIG', 'uno:9');
      wire('u:ECHO', 'uno:10');
    },
    `void setup(){ Serial.begin(115200); pinMode(9, OUTPUT); }
void loop(){ digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);
  Serial.println(pulseIn(10, HIGH) / 58.0); delay(60); }`,
    0.3,
  );
  check('RCWL-1670 distance (cm)', parseFloat(lastLine(r)), 150, 2);
}

// Sharp GP2Y0A21 at 30 cm → distance from the voltage; LM335 at 25 °C.
{
  const r = await run(
    (add, wire) => {
      add('s', 'gp2y0a21', { value: 30 });
      add('t', 'lm335', { value: 25 });
      power(wire, 's');
      wire('s:AO', 'uno:A0');
      wire('t:VCC', 'uno:5V');
      wire('t:GND', 'uno:GND.2');
      wire('t:AO', 'uno:A1');
    },
    `void setup(){ Serial.begin(115200); }
void loop(){ float v = analogRead(A0) * 5.0 / 1023; float t = analogRead(A1) * 500.0 / 1023 - 273.15;
  Serial.print(27.86 * pow(v, -1.15)); Serial.print(' '); Serial.println(t); delay(20); }`,
    0.1,
  );
  const [d, t] = lastLine(r).split(' ').map(Number);
  check('Sharp GP2Y0A21 distance from voltage (cm)', d, 30, 1);
  check('LM335 temperature (°C)', t, 25, 0.6);
}

// ZMPT101B at 230 V: the AC swing around 2.5 V is about ±1 V (≈ 409 counts peak to peak).
{
  const r = await run(
    (add, wire) => {
      add('z', 'zmpt101b', { value: 230 });
      power(wire, 'z');
      wire('z:OUT', 'uno:A0');
    },
    `void setup(){ Serial.begin(115200); }
void loop(){ int lo = 1023, hi = 0; unsigned long t = millis();
  while (millis() - t < 40) { int v = analogRead(A0); lo = min(lo, v); hi = max(hi, v); }
  Serial.println(hi - lo); }`,
    0.2,
  );
  check('ZMPT101B 230 V peak-to-peak (counts)', parseInt(lastLine(r), 10), 409, 25);
}

// Pulse sensor at 90 BPM: count rising crossings of a threshold over 4 s → ~6 beats.
{
  const r = await run(
    (add, wire) => {
      add('p', 'pulse-sensor', { value: 90 });
      power(wire, 'p');
      wire('p:S', 'uno:A0');
    },
    `void setup(){ Serial.begin(115200);
  int beats = 0; bool above = false; unsigned long t = millis();
  while (millis() - t < 4000) { int v = analogRead(A0); if (!above && v > 640) { beats++; above = true; } if (v < 580) above = false; delay(5); }
  Serial.println(beats); }
void loop(){}`,
    4.2,
  );
  check('Pulse sensor beats in 4 s at 90 BPM', parseInt(lastLine(r), 10), 6, 1);
}

// KY-032 obstacle: OUT LOW while an obstacle is present.
{
  const r = await run(
    (add, wire) => {
      add('k', 'ky-032', { value: true });
      power(wire, 'k');
      wire('k:DO', 'uno:7');
    },
    `void setup(){ Serial.begin(115200); pinMode(7, INPUT); }
void loop(){ Serial.println(digitalRead(7) == LOW ? "obstacle" : "clear"); delay(20); }`,
    0.1,
  );
  check('KY-032 reports an obstacle', lastLine(r), 'obstacle');
}

finish('sensors wave 2');
