// Pi-compatible single-board computers on the Python runtime: CM5 IO board, Banana Pi, Orange Pi (OPi.GPIO),
// Jetson Nano (Jetson.GPIO), BeagleBone Black (Adafruit_BBIO names).
import { check, circuit, finish, measure } from './testkit';

const led = async (type: string, pin: string, gnd: string, code?: string) => {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('b', type);
        add('res', 'resistor', { resistance: 220 });
        add('led', 'led');
        wire(`b:${pin}`, 'res:1');
        wire('res:2', 'led:A');
        wire('led:C', `b:${gnd}`);
      },
      code ? { b: code } : {},
    ),
    3,
    1,
  );
  return { lit: r('led', 'current') > 0.0005, text: r.serial().trim().split('\n')[0]?.trim() };
};

const HOLD = (setup: string) => `${setup}\nimport time\nwhile True:\n    time.sleep(0.1)\n`;

for (const [type, label] of [
  ['rpi-cm5', 'CM5 IO board'],
  ['banana-pi', 'Banana Pi'],
] as const) {
  const r = await led(type, 'GPIO17', 'GND.1', HOLD('from gpiozero import LED\nled = LED(17)\nled.on()\nprint("on")'));
  check(`${label}: gpiozero LED on GPIO17`, `${r.text} ${r.lit ? 'lit' : 'off'}`, 'on lit');
}

{
  const r = await led('orange-pi', 'GPIO17', 'GND.1', HOLD('import OPi.GPIO as GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(11, GPIO.OUT)\nGPIO.output(11, GPIO.HIGH)\nprint("opi")'));
  check('Orange Pi: OPi.GPIO (BOARD pin 11 = GPIO17)', `${r.text} ${r.lit ? 'lit' : 'off'}`, 'opi lit');
}

{
  const r = await led('jetson-nano', 'GPIO18', 'GND.1');
  check('Jetson Nano: default Jetson.GPIO sketch greets and drives header pin 12 (GPIO18)', `${r.text} ${r.lit ? 'lit' : 'off'}`, 'Hello from the Jetson Nano! lit');
}

{
  const r = await led('beaglebone-black', 'P8_10', 'P9_1', HOLD('import Adafruit_BBIO.GPIO as GPIO\nGPIO.setup("P8_10", GPIO.OUT)\nGPIO.output("P8_10", GPIO.HIGH)\nprint("bbb")'));
  check('BeagleBone Black: Adafruit_BBIO drives P8_10', `${r.text} ${r.lit ? 'lit' : 'off'}`, 'bbb lit');
}

finish('single-board computers');
