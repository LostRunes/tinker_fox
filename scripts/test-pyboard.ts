// MicroPython Pyboard: pyb LEDs, Switch, Pin, ADC, Timer callbacks, Accel; machine Pin.irq and PWM; utime.
import { check, circuit, finish, measure } from './testkit';

const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

// Default sketch: greeting, accelerometer lines, LEDs toggling.
{
  const r = await measure(circuit((add) => add('pb', 'pyboard-v11', { tiltX: 0.5 })), 1.2);
  const out = lines(r);
  check('Pyboard default sketch greets', out[0], 'Hello from the Pyboard!');
  check('Pyboard Accel: x tilted 0.5 g reads ≈ 11, z ≈ 18', out[1], 'tilt x=11 y=0 z=18');
}

// pyb: Pin output to an LED, ADC on a divider, Timer callbacks during delay, DAC; machine Pin.irq.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('pb', 'pyboard-v11');
        add('rl', 'resistor', { resistance: 330 });
        add('led', 'led');
        add('r1', 'resistor', { resistance: 10000 });
        add('r2', 'resistor', { resistance: 10000 });
        add('fg', 'function-generator', { wave: 'square', frequency: 100, amplitude: 3.3, offset: 1.65 });
        add('dmm', 'multimeter');
        wire('pb:X1', 'rl:1');
        wire('rl:2', 'led:A');
        wire('led:C', 'pb:GND.1');
        wire('pb:3V3', 'r1:1');
        wire('r1:2', 'pb:X2');
        wire('pb:X2', 'r2:1');
        wire('r2:2', 'pb:GND.2');
        wire('fg:OUT', 'pb:Y1');
        wire('fg:COM', 'pb:GND.1');
        wire('dmm:V', 'pb:X5');
        wire('dmm:COM', 'pb:GND.1');
      },
      {
        pb: `import pyb, machine, utime
pyb.LED(2).on()
x1 = pyb.Pin('X1', pyb.Pin.OUT_PP)
x1.high()
adc = pyb.ADC(pyb.Pin('X2'))
ticks = [0]
tim = pyb.Timer(4, freq=100)
tim.callback(lambda t: ticks.__setitem__(0, ticks[0] + 1))
edges = [0]
y1 = machine.Pin('Y1', machine.Pin.IN)
y1.irq(lambda p: edges.__setitem__(0, edges[0] + 1), trigger=machine.Pin.IRQ_RISING)
dac = pyb.DAC(1)
dac.write(128)
t0 = utime.ticks_ms()
pyb.delay(500)
tim.callback(None)
print(adc.read(), ticks[0], edges[0], utime.ticks_diff(utime.ticks_ms(), t0))
`,
      },
    ),
    1,
  );
  const [adc, ticks, edges, ms] = (lines(r)[0] ?? '').split(' ').map(Number);
  check('Pyboard Pin X1 high lights an LED (mA)', r('led', 'current') * 1000, 4.2, 0.6);
  check('Pyboard LED(2) (green) on', r('pb', 'led1') > 0.001 ? 'on' : 'off', 'on');
  check('Pyboard ADC on X2 reads half of 3.3 V (12-bit)', adc, 2047, 10);
  check('Pyboard Timer(freq=100) calls back during pyb.delay(500)', ticks, 50, 1);
  check('machine.Pin.irq counts 100 Hz rising edges over 0.5 s', edges, 50, 2);
  check('utime.ticks_diff over pyb.delay(500) (ms)', ms, 500, 2);
  check('Pyboard DAC(1) on X5 writes half scale (V)', r('dmm', 'v'), 1.66, 0.05);
}

// USR switch ends the default sketch's loop.
{
  const r = await measure(circuit((add) => add('pb', 'pyboard-v11', { usr: true })), 0.6);
  check('Pyboard Switch(): USR pressed', lines(r).find((l) => l.startsWith('USR')) ?? lines(r).join('|'), 'USR pressed');
}

// MicroPython on the Raspberry Pi Pico: the default program, then ADC, PWM, I2C and time.ticks_ms.
{
  const r = await measure(circuit((add) => add('pico', 'rpi-pico-micropython')), 1.2, 1);
  const out = lines(r);
  check('Pico MicroPython: default program greets', out[0] ?? '', 'Hello from the Pico (MicroPython)!');
  check('Pico MicroPython: ADC(4) temperature sensor', out[1] ?? '', 'temperature 25.0 C');
  check('Pico MicroPython: Pin("LED") blinks GP25 (lit about half the time, mA)', r('pico', 'ledL') * 1000, 1.4, 0.6);
}
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('pico', 'rpi-pico-micropython');
        add('r1', 'resistor', { resistance: 10000 });
        add('r2', 'resistor', { resistance: 10000 });
        wire('pico:3V3', 'r1:1');
        wire('r1:2', 'pico:GP26');
        wire('pico:GP26', 'r2:1');
        wire('r2:2', 'pico:GND.6');
        add('pr', 'resistor', { resistance: 1000 });
        add('pc', 'electrolytic', { capacitance: 10e-6 });
        wire('pico:GP15', 'pr:1');
        wire('pr:2', 'pc:+');
        wire('pc:-', 'pico:GND.4');
        add('rtc', 'ds1307');
        wire('rtc:SDA', 'pico:GP4');
        wire('rtc:SCL', 'pico:GP5');
        wire('rtc:VCC', 'pico:3V3');
        wire('rtc:GND', 'pico:GND.2');
      },
      {
        pico: `from machine import Pin, ADC, PWM, I2C
import time

adc = ADC(0)                          # GP26
print("adc", adc.read_u16() >> 4)
pwm = PWM(Pin(15))
pwm.freq(1000)
pwm.duty_u16(49151)                   # 75 %
i2c = I2C(0, scl=Pin(5), sda=Pin(4), freq=400000)
print("i2c", [hex(a) for a in i2c.scan()])
t0 = time.ticks_ms()
time.sleep_ms(250)
print("ticks", time.ticks_diff(time.ticks_ms(), t0))
`,
      },
    ),
    0.8,
    0.2,
  );
  const out = lines(r);
  check('Pico MicroPython: ADC(0) on GP26 reads half of 3.3 V (12-bit)', Number((out[0] ?? '').replace('adc ', '')), 2047, 20);
  check('Pico MicroPython: I2C(0) scan finds the DS1307', out[1] ?? '', "i2c ['0x68']");
  check('Pico MicroPython: time.ticks_ms / sleep_ms', out[2] ?? '', 'ticks 250');
  check('Pico MicroPython: PWM duty_u16 75 % on GP15 filtered (V)', r('pc', 'v'), 2.475, 0.15);
}

finish('pyboard');
