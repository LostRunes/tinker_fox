// Actuator wave 3: servo tester, stepper kits (module and opto drivers), small H-bridges,
// solenoid coil current, linear actuator end stops, Peltier and TEG.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const solve = (build: Build, seconds: number, code: Record<string, string> = {}, window = 0.001) => measure(circuit(build, code), seconds, window);

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 5 });
    add('t', 'servo-tester', { mode: 'neutral' });
    add('s', 'servo-sg90');
    wire('t:V+', 'psu:+');
    wire('t:GND', 'psu:-');
    wire('s:V+', 'psu:+');
    wire('s:GND', 'psu:-');
    wire('t:S', 's:PWM');
  }, 0.2);
  check('Servo tester neutral (1.5 ms) centres an SG90 (°)', r('s', 'angle'), ((1.5e-3 - 544e-6) / (2400e-6 - 544e-6)) * 180, 1);
}

const STEPS = (pin1: number, pin2: number, n: number) => `void setup(){ pinMode(${pin1}, OUTPUT); pinMode(${pin2}, OUTPUT); digitalWrite(${pin2}, HIGH);
  for (int i = 0; i < ${n}; i++) { digitalWrite(${pin1}, HIGH); delayMicroseconds(500); digitalWrite(${pin1}, LOW); delayMicroseconds(500); } }
void loop(){}`;

{
  const r = await solve(
    (add, wire) => {
      add('uno', 'arduino-uno');
      add('psu', 'power-supply', { voltage: 12 });
      add('k', 'nema17-drv8825', { microstep: '4' });
      wire('k:STEP', 'uno:3');
      wire('k:DIR', 'uno:4');
      wire('k:VDD', 'uno:5V');
      wire('k:GND', 'uno:GND.1');
      wire('k:VMOT', 'psu:+');
      wire('psu:-', 'uno:GND.1');
    },
    0.3,
    { uno: STEPS(3, 4, 100) },
  );
  check('DRV8825 kit: 100 quarter-steps = 45°', r('k', 'angle'), 45, 0.01);
}

{
  const r = await solve(
    (add, wire) => {
      add('uno', 'arduino-uno');
      add('psu', 'power-supply', { voltage: 24 });
      add('k', 'nema23-tb6600', { microstep: '8' });
      wire('k:PUL+', 'uno:3');
      wire('k:DIR+', 'uno:4');
      wire('k:PUL-', 'uno:GND.1');
      wire('k:V+', 'psu:+');
      wire('k:V-', 'psu:-');
    },
    0.3,
    { uno: STEPS(3, 4, 100) },
  );
  check('TB6600 kit (common cathode): 100 eighth-steps = 22.5°', r('k', 'angle'), 22.5, 0.01);
}

/** A bridge with its inputs tied to the rails; returns the motor (resistor) current. */
const bridgeCurrent = async (type: string, power: [string, string], ties: Record<string, '+' | '-'>, outs: [string, string]) => {
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 6 });
    add('b', type);
    add('m', 'resistor', { resistance: 100 });
    wire(`b:${power[0]}`, 'psu:+');
    wire(`b:${power[1]}`, 'psu:-');
    for (const [pin, rail] of Object.entries(ties)) wire(`b:${pin}`, `psu:${rail}`);
    wire(`b:${outs[0]}`, 'm:1');
    wire(`b:${outs[1]}`, 'm:2');
  }, 0.01);
  return r('m', 'current') * 1000;
};

check('MX1508 IN1 high → forward (mA)', await bridgeCurrent('mx1508', ['+', '-'], { IN1: '+', IN2: '-' }, ['MA1', 'MA2']), 60, 2);
check('MX1508 IN2 high → reverse (mA)', await bridgeCurrent('mx1508', ['+', '-'], { IN1: '-', IN2: '+' }, ['MA1', 'MA2']), -60, 2);
check('L9110S A-IA high → forward (mA)', await bridgeCurrent('l9110s', ['VCC', 'GND'], { 'A-IA': '+', 'A-IB': '-' }, ['OA1', 'OA2']), 60, 3);
check('DRV8833 asleep (SLP low) → off (mA)', await bridgeCurrent('drv8833', ['VM', 'GND'], { AIN1: '+', AIN2: '-', SLP: '-' }, ['AOUT1', 'AOUT2']), 0, 0.5);
check('DRV8833 awake → forward (mA)', await bridgeCurrent('drv8833', ['VM', 'GND'], { AIN1: '+', AIN2: '-', SLP: '+' }, ['AOUT1', 'AOUT2']), 60, 2);
check('MDD3A M1B high → reverse (mA)', await bridgeCurrent('cytron-mdd3a', ['VB+', 'VB-'], { M1A: '-', M1B: '+' }, ['M1+', 'M1-']), -60, 2);
check('PWM/DIR driver DIR high → reverse (mA)', await bridgeCurrent('pwm-dir-driver', ['VB+', 'VB-'], { PWM1: '+', DIR1: '+' }, ['MA1', 'MB1']), -60, 2);
check('PWM/DIR driver PWM low → brake (mA)', await bridgeCurrent('pwm-dir-driver', ['VB+', 'VB-'], { PWM1: '-', DIR1: '+' }, ['MA1', 'MB1']), 0, 0.5);

{
  const coil = (seconds: number) =>
    solve((add, wire) => {
      add('psu', 'power-supply', { voltage: 12 });
      add('s', 'solenoid-push-pull');
      wire('s:+', 'psu:+');
      wire('s:-', 'psu:-');
    }, seconds, {}, 2e-5);
  const early = await coil(0.003);
  const late = await coil(0.05);
  check('Solenoid current after one L/R time constant (3 ms, A)', early('s', 'current'), 0.6 * (1 - Math.exp(-1)), 0.03);
  check('Solenoid settles at 12 V / 20 Ω (A)', late('s', 'current'), 0.6, 0.01);
  check('Solenoid plunger pulled in', late('s', 'on'), 1);
}

{
  const run = (seconds: number) =>
    solve((add, wire) => {
      add('psu', 'power-supply', { voltage: 12, limit: 5 });
      add('a', 'linear-actuator', { stroke: '50' });
      wire('a:+', 'psu:+');
      wire('a:-', 'psu:-');
    }, seconds);
  const mid = await run(2);
  const end = await run(8);
  check('Linear actuator: 2 s at 12 V extends 20 mm', mid('a', 'position'), 20, 0.5);
  check('Linear actuator stops at 50 mm stroke', end('a', 'position'), 50, 0.01);
  check('Linear actuator draws nothing at its end stop (A)', end('a', 'current'), 0, 0.001);
}

{
  const r = await solve((add, wire) => {
    add('psu', 'power-supply', { voltage: 12, limit: 10 });
    add('p', 'peltier');
    wire('p:+', 'psu:+');
    wire('p:-', 'psu:-');
  }, 0.01);
  check('TEC1-12706 at 12 V (A)', r('p', 'current'), 6, 0.05);
}

{
  const r = await solve((add, wire) => {
    add('g', 'teg-sp1848', { dt: 40 });
    add('load', 'resistor', { resistance: 2 });
    wire('g:+', 'load:1');
    wire('g:-', 'load:2');
  }, 0.01);
  check('TEG at ΔT = 40 K into a matched 2 Ω load (A)', r('load', 'current'), 0.45, 0.01);
}

finish('actuators 3');
