// Flight controllers: SBUS / CRSF / PPM / PWM receiver input, arming and failsafe, self-levelling mix to the
// motors (and an ESC spinning a motor), MSP and MAVLink telemetry.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, seconds: number, code: Record<string, string> = {}) => measure(circuit(build, code), seconds, 0.1);

/** A battery (via a power module) feeding the FC's 5 V and a receiver. */
const powered = (fc: string, fcType: string, props: Record<string, unknown> = {}) => (add: Add, wire: Connect) => {
  add('psu', 'power-supply', { voltage: 5 });
  add(fc, fcType, props);
  wire('psu:+', `${fc}:5V`);
  wire('psu:-', `${fc}:GND`);
};

// F405 + R12DS over SBUS: armed with AUX1 high and throttle low; tilt makes the low side's motors speed up.
{
  const r = await run((add, wire) => {
    powered('fc', 'fc-f405', { tiltRoll: 20 })(add, wire);
    add('rx', 'radiolink-r12ds', { ch3: -100, ch5: 100 });
    wire('rx:+', 'fc:5V');
    wire('rx:-', 'fc:GND');
    wire('rx:SBUS', 'fc:RX');
  }, 0.6);
  check('F405 + SBUS: arms with AUX1 high and throttle low', r('fc', 'armed'), 1);
  check('F405: rolled 20° right, the right motors push harder (M1 > M3, µs)', r('fc', 'm1') - r('fc', 'm3'), 111, 3);
  check('F405: armed idle on the left motors (µs)', r('fc', 'm3'), 1055, 2);
}
{
  const r = await run((add, wire) => {
    powered('fc', 'fc-f405')(add, wire);
    add('rx', 'radiolink-r12ds', { ch3: 0, ch5: 100 });
    wire('rx:+', 'fc:5V');
    wire('rx:-', 'fc:GND');
    wire('rx:SBUS', 'fc:RX');
  }, 0.5);
  check('F405: refuses to arm with throttle up (motors at 1000 µs)', `${r('fc', 'armed')} ${Math.round(r('fc', 'm1'))}`, '0 1000');
}

// ELRS (CRSF) into an F722; M1 drives a real ESC + motor.
{
  const r = await run((add, wire) => {
    powered('fc', 'fc-f722', { tiltPitch: -30, input: 'crsf' })(add, wire);
    add('rx', 'elrs-receiver', { ch3: -100, ch5: 100 });
    add('bat', 'power-supply', { voltage: 16.8 });
    add('esc', 'bldc-fpv');
    wire('rx:+', 'fc:5V');
    wire('rx:-', 'fc:GND');
    wire('rx:TX', 'fc:RX');
    wire('fc:M1', 'esc:S');
    wire('esc:BEC-', 'fc:GND');
    wire('bat:+', 'esc:B+');
    wire('bat:-', 'esc:B-');
    wire('bat:-', 'fc:GND');
  }, 1, { });
  check('F722 + CRSF: armed', r('fc', 'armed'), 1);
  check('F722: nose-down tilt raises M1 (rear right)', r('fc', 'm1') > 1100 ? 'up' : String(r('fc', 'm1')), 'up');
  check('F722: the ESC spins its motor from M1 (rpm)', r('esc', 'rpm') > 1000 ? 'spinning' : String(r('esc', 'rpm')), 'spinning');
}

// Failsafe: receiver unpowered → disarmed.
{
  const r = await run((add, wire) => {
    powered('fc', 'fc-f405')(add, wire);
    add('rx', 'radiolink-r12ds', { ch3: -100, ch5: 100 });
    wire('rx:SBUS', 'fc:RX');
  }, 0.5);
  check('F405: no receiver signal keeps it disarmed', r('fc', 'armed'), 0);
}

// PPM from an Uno into a Pixhawk.
{
  const r = await run((add, wire) => {
    powered('fc', 'pixhawk-248')(add, wire);
    add('uno', 'arduino-uno');
    wire('uno:8', 'fc:PPM');
    wire('uno:GND.1', 'fc:GND');
  }, 0.6, {
    uno: `const int ch[8] = {1500, 1500, 1000, 1500, 2000, 1500, 1500, 1500};
void setup() { pinMode(8, OUTPUT); }
void loop() {
  for (int i = 0; i < 8; i++) { digitalWrite(8, HIGH); delayMicroseconds(300); digitalWrite(8, LOW); delayMicroseconds(ch[i] - 300); }
  digitalWrite(8, HIGH); delayMicroseconds(300); digitalWrite(8, LOW); delay(6);
}`,
  });
  check('Pixhawk: arms from a PPM stream', r('fc', 'armed'), 1);
}

// KK 2.1.5 with an FS-iA6B on PWM.
{
  const r = await run((add, wire) => {
    powered('fc', 'kk215')(add, wire);
    add('rx', 'flysky-fs-ia6b', { ch3: -100, ch5: 100 });
    wire('rx:+', 'fc:5V');
    wire('rx:-', 'fc:GND');
    for (let i = 1; i <= 5; i++) wire(`rx:CH${i}`, `fc:IN${i}`);
  }, 0.6);
  check('KK 2.1.5: arms from five PWM inputs', r('fc', 'armed'), 1);
}

// MSP from an ESP32 on the F405's UART2.
{
  const r = await run((add, wire) => {
    powered('fc', 'fc-f405')(add, wire);
    add('rx', 'radiolink-r12ds', { ch1: 50, ch3: -100, ch5: 100 });
    add('esp', 'esp32-devkitc');
    wire('rx:+', 'fc:5V');
    wire('rx:-', 'fc:GND');
    wire('rx:SBUS', 'fc:RX');
    wire('esp:IO17', 'fc:RX2');
    wire('esp:IO16', 'fc:TX2');
    wire('esp:GND.1', 'fc:GND');
  }, 0.8, {
    esp: `void msp(uint8_t cmd) { uint8_t f[6] = {'$', 'M', '<', 0, cmd, cmd}; Serial2.write(f, 6); }
int readMsp(uint8_t *out) { unsigned long t = millis(); uint8_t h[5]; int n = 0;
  while (millis() - t < 200 && n < 5) if (Serial2.available()) h[n++] = Serial2.read();
  int size = h[3]; n = 0; while (millis() - t < 200 && n <= size) if (Serial2.available()) out[n++] = Serial2.read();
  return size; }
void setup() {
  Serial.begin(115200); Serial2.begin(115200, SERIAL_8N1, 16, 17);
  delay(300);
  uint8_t p[64];
  msp(2); int n = readMsp(p); Serial.print("variant "); for (int i = 0; i < n; i++) Serial.print((char)p[i]); Serial.println();
  msp(105); n = readMsp(p); Serial.printf("rc %d %d %d\\n", p[0] | p[1] << 8, p[4] | p[5] << 8, p[8] | p[9] << 8);
  msp(101); n = readMsp(p); Serial.printf("armed %d\\n", p[6] & 1);
}
void loop() {}`,
  });
  const out = r.serial();
  check('F405 MSP: FC variant', /variant BTFL/.test(out) ? 'ok' : out, 'ok');
  check('F405 MSP: RC channels (roll 50% right, throttle low, AUX1 high)', /rc 1750 1000 2000/.test(out) ? 'ok' : out, 'ok');
  check('F405 MSP: STATUS shows armed', /armed 1/.test(out) ? 'ok' : out, 'ok');
}

// MAVLink HEARTBEAT from a Cube Orange+ on TELEM1.
{
  const r = await run((add, wire) => {
    powered('fc', 'cube-orange-plus')(add, wire);
    add('esp', 'esp32-devkitc');
    wire('esp:IO16', 'fc:TX2');
    wire('esp:GND.1', 'fc:GND');
  }, 1.5, {
    esp: `void setup() {
  Serial.begin(115200); Serial2.begin(57600, SERIAL_8N1, 16, 17);
  unsigned long t = millis(); uint8_t f[20]; int n = 0;
  while (millis() - t < 1300) {
    if (!Serial2.available()) continue;
    uint8_t b = Serial2.read();
    if (n == 0 && b != 0xFE) continue;
    f[n++] = b;
    if (n == 6 && f[5] != 0) { n = 0; continue; }
    if (n == 17) { Serial.printf("heartbeat type %d autopilot %d armed %d\\n", f[10], f[11], f[12] >> 7); break; }
  }
}
void loop() {}`,
  });
  check('Cube Orange+: MAVLink heartbeat (quad, ArduPilot, disarmed)', r.serial().trim(), 'heartbeat type 2 autopilot 3 armed 0');
}

// AIO stack: the BEC makes 5 V from a 4S battery.
{
  const r = await run((add, wire) => {
    add('bat', 'power-supply', { voltage: 16.8 });
    add('fc', 'fc-stack-f405');
    add('m', 'multimeter');
    wire('bat:+', 'fc:BAT+');
    wire('bat:-', 'fc:BAT-');
    wire('m:V', 'fc:5V');
    wire('m:COM', 'fc:GND');
  }, 0.2);
  check('F405 stack: 5 V BEC from the battery (V)', r('m', 'v'), 5, 0.15);
}

finish('flight controllers');
