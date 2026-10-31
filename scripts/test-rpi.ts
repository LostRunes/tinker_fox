// Raspberry Pi boards: Python programs (Pyodide) driving the header through RPi.GPIO, gpiozero,
// smbus2; print()/input() on the Serial Monitor; tracebacks shown on errors.
import { check, circuit, finish, measure } from './testkit';

type Build = Parameters<typeof circuit>[0];
const run = (build: Build, code: string | undefined, seconds: number, window = 0.001, typed?: { text: string; at: number }) =>
  measure(circuit((add, wire) => { add('pi', 'rpi-4b'); build(add, wire); }, code ? { pi: code } : {}), seconds, window, typed && { board: 'pi', ...typed });
const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().replace(/\r/g, '').trim().split('\n').map((l) => l.trim());
const ledOn = (add: Parameters<Build>[0], wire: Parameters<Build>[1], pin: string) => {
  add('r', 'resistor', { resistance: 330 });
  add('led', 'led');
  wire(`pi:${pin}`, 'r:1');
  wire('r:2', 'led:A');
  wire('led:C', 'pi:GND.1');
};

// Default program: gpiozero LED on GPIO17 blinking, greeting printed.
{
  const r = await run((add, wire) => ledOn(add, wire, 'GPIO17'), undefined, 0.3);
  check('Pi default program greets', lines(r)[0] ?? '', 'Hello from the Raspberry Pi!');
  check('Pi gpiozero LED on GPIO17 lit (mA)', r('led', 'current') * 1000, 4.6, 1);
}

// RPi.GPIO: a button on GPIO27 (pull-up) copied to the LED on GPIO22, BOARD numbering.
{
  const r = await run(
    (add, wire) => {
      ledOn(add, wire, 'GPIO22');
      add('sw', 'slide-switch', { position: 'left' });
      wire('sw:2', 'pi:GPIO27');
      wire('sw:1', 'pi:GND.2');
    },
    `import RPi.GPIO as GPIO, time
GPIO.setmode(GPIO.BOARD)
GPIO.setup(13, GPIO.IN, pull_up_down=GPIO.PUD_UP)   # GPIO27
GPIO.setup(15, GPIO.OUT)                            # GPIO22
for _ in range(50):
    GPIO.output(15, not GPIO.input(13))
    time.sleep(0.005)
print("pressed" if not GPIO.input(13) else "released")
time.sleep(10)`,
    0.4,
  );
  check('RPi.GPIO reads the switch (pull-up, BOARD mode)', lines(r)[0] ?? '', 'pressed');
  check('RPi.GPIO drives the LED from the switch (mA)', r('led', 'current') * 1000, 4.6, 1);
}

// RPi.GPIO software PWM at 25 % through an RC filter.
{
  const r = await run(
    (add, wire) => {
      add('r', 'resistor', { resistance: 1000 });
      add('c', 'electrolytic', { capacitance: 100e-6 });
      wire('pi:GPIO18', 'r:1');
      wire('r:2', 'c:+');
      wire('c:-', 'pi:GND.1');
    },
    `import RPi.GPIO as GPIO, time
GPIO.setmode(GPIO.BCM)
GPIO.setup(18, GPIO.OUT)
p = GPIO.PWM(18, 1000)
p.start(25)
time.sleep(100)`,
    0.8,
    0.1,
  );
  check('RPi.GPIO PWM 25 % filtered (V)', r('c', 'v'), 0.825, 0.06);
}

// Edge callbacks: add_event_detect counts a 50 Hz clock for 0.5 s.
{
  const r = await run(
    (add, wire) => {
      add('clk', 'clock-generator', { frequency: '50' });
      wire('clk:CLK', 'pi:GPIO4');
      wire('clk:GND', 'pi:GND.1');
    },
    `import RPi.GPIO as GPIO, time
GPIO.setmode(GPIO.BCM)
GPIO.setup(4, GPIO.IN)
count = 0
def tick(ch):
    global count
    count += 1
GPIO.add_event_detect(4, GPIO.RISING, callback=tick)
time.sleep(0.5)
print(count)
time.sleep(10)`,
    0.7,
  );
  check('RPi.GPIO add_event_detect counts edges', parseInt(lines(r)[0] ?? '', 10), 25, 1);
}

// smbus2 on I²C1 (GPIO2/3): write and read back DS1307 RAM.
{
  const r = await run(
    (add, wire) => {
      add('rtc', 'ds1307');
      wire('rtc:SDA', 'pi:GPIO2');
      wire('rtc:SCL', 'pi:GPIO3');
      wire('rtc:VCC', 'pi:3V3.1');
      wire('rtc:GND', 'pi:GND.1');
    },
    `from smbus2 import SMBus
with SMBus(1) as bus:
    bus.write_byte_data(0x68, 0x08, 0x5A)
    print(hex(bus.read_byte_data(0x68, 0x08)))
    try:
        bus.read_byte(0x50)
    except OSError as e:
        print("no device at 0x50")`,
    0.2,
  );
  check('smbus2 read back over I2C', lines(r)[0] ?? '', '0x5a');
  check('smbus2 raises OSError for a missing device', lines(r)[1] ?? '', 'no device at 0x50');
}

// input() reads from the Serial Monitor; errors print a traceback.
{
  const r = await run(() => {}, `name = input("Name? ")
print("Hi " + name)
1 / 0`, 0.3, 0.001, { text: 'Fox\n', at: 0.1 });
  const out = lines(r);
  check('input() from the Serial Monitor', out.find((l) => l.startsWith('Hi ')) ?? '', 'Hi Fox');
  check('Traceback shown on error', out.some((l) => l.includes('ZeroDivisionError')) ? 1 : 0, 1);
}

// Packages beyond the standard library load from Pyodide's repository when imported (cached after the
// first download; offline, the program is told why the import fails).
{
  const r = await run(() => {}, `import numpy as np
a = np.arange(10)
print("numpy", a.sum(), float(np.mean(a)), np.sqrt(np.array([4.0, 9.0])).tolist())
`, 2);
  const text = r.serial();
  check(
    'Pi program imports numpy (or explains it needs the internet)',
    /numpy 45 4\.5 \[2\.0, 3\.0\]/.test(text) ? 'ok' : /Couldn't load numpy/.test(text) ? 'ok' : text,
    'ok',
  );
}

// Adafruit Blinka (CircuitPython API): digitalio LED and button, busio I2C scan and I2CDevice, pwmio.
{
  const r = await run(
    (add, wire) => {
      ledOn(add, wire, 'GPIO17');
      add('sw', 'slide-switch', { position: 'left' });
      wire('sw:2', 'pi:GPIO27');
      wire('sw:1', 'pi:GND.2');
      add('rtc', 'ds1307');
      wire('rtc:SDA', 'pi:GPIO2');
      wire('rtc:SCL', 'pi:GPIO3');
      wire('rtc:VCC', 'pi:3V3.1');
      wire('rtc:GND', 'pi:GND.3');
      add('pr', 'resistor', { resistance: 1000 });
      add('pc', 'electrolytic', { capacitance: 10e-6 });
      wire('pi:GPIO18', 'pr:1');
      wire('pr:2', 'pc:+');
      wire('pc:-', 'pi:GND.4');
    },
    `import time
import board
import busio
import digitalio
import pwmio
from adafruit_bus_device.i2c_device import I2CDevice

led = digitalio.DigitalInOut(board.D17)
led.direction = digitalio.Direction.OUTPUT
button = digitalio.DigitalInOut(board.D27)
button.switch_to_input(pull=digitalio.Pull.UP)
led.value = not button.value          # switch closed -> pin low -> LED on

i2c = busio.I2C(board.SCL, board.SDA)
while not i2c.try_lock():
    pass
print("scan", [hex(a) for a in i2c.scan()])
i2c.unlock()

rtc = I2CDevice(board.I2C(), 0x68)
with rtc:
    rtc.write(bytes([0x08, 0x42]))      # RAM byte
    buf = bytearray(1)
    rtc.write_then_readinto(bytes([0x08]), buf)
print("ram", hex(buf[0]))

pwm = pwmio.PWMOut(board.D18, frequency=1000, duty_cycle=16384)   # 25 %
time.sleep(0.4)
print("led", led.value)
`,
    0.8,
    0.1,
  );
  const out = lines(r);
  check('Blinka busio.I2C scan finds the DS1307', out.find((l) => l.startsWith('scan')) ?? out.join('|'), "scan ['0x68']");
  check('Blinka I2CDevice write / write_then_readinto', out.find((l) => l.startsWith('ram')) ?? out.join('|'), 'ram 0x42');
  check('Blinka digitalio: button (pull-up) drives the LED', out.find((l) => l.startsWith('led')) ?? out.join('|'), 'led True');
  check('Blinka digitalio LED on GPIO17 lit (mA)', r('led', 'current') * 1000, 4.6, 1);
  check('Blinka pwmio 25 % on GPIO18 filtered (V)', r('pc', 'v'), 0.825, 0.12);
}

finish('rpi');
