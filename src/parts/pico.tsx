import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';

const PICO_BLINK = `// Blink the Pico's on-board LED (GP25) and print over USB serial
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  Serial.print("Hello from the Pico! millis = ");
  Serial.println(millis());
}
`;

// Header pins 1–20 run along one edge and 21–40 back along the other (USB end at the left).
const picoBottom = ['GP0', 'GP1', 'GND.1', 'GP2', 'GP3', 'GP4', 'GP5', 'GND.2', 'GP6', 'GP7', 'GP8', 'GP9', 'GND.3', 'GP10', 'GP11', 'GP12', 'GP13', 'GND.4', 'GP14', 'GP15'];
const picoTop = ['VBUS', 'VSYS', 'GND.5', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND.6', 'GP21', 'GP20', 'GP19', 'GP18', 'GND.7', 'GP17', 'GP16'];
const picoPins: PinDef[] = [
  ...picoTop.map((id, i) => ({ id, x: 15 + i * 10, y: 8 })),
  ...picoBottom.map((id, i) => ({ id, x: 15 + i * 10, y: 76 })),
].map((p) => ({ ...p, label: p.id.replace(/\.\d$/, ''), ground: p.id.startsWith('GND') || p.id === 'AGND' || undefined }));

function rp2040Pins(): Record<string, McuPin> {
  const pins: Record<string, McuPin> = {};
  for (const i of [...Array(23).keys(), 26, 27, 28]) pins[`GP${i}`] = { bit: i, adc: i >= 26 ? i - 26 : undefined };
  // GP25 drives the on-board LED and has no header pin.
  pins.GP25 = { bit: 25 };
  return pins;
}

const boardPico: BoardSpec = {
  fqbn: 'rp2040:rp2040:rpipico:freq=125',
  mcu: 'rp2040',
  clockHz: 125e6,
  vcc: 3.3,
  pins: rp2040Pins(),
  // Serial is USB; Serial1 = UART0 (GP0/GP1), Serial2 = UART1 (GP8/GP9).
  uart: [null, { tx: 'GP0', rx: 'GP1' }, { tx: 'GP8', rx: 'GP9' }],
  i2c: { sda: 'GP4', scl: 'GP5' },
  spi: { mosi: 'GP19', miso: 'GP16', sck: 'GP18' },
  defaultCode: PICO_BLINK,
};

export const raspberryPiPico: ComponentDef = {
  type: 'rpi-pico',
  name: 'Raspberry Pi Pico',
  category: 'Microcontrollers',
  description: 'RP2040 (dual Cortex-M0+, 125 MHz), 26 GPIO, 3 ADC inputs, 3.3 V logic. Serial goes over USB; Serial1/Serial2 use GP0/GP1 and GP8/GP9.',
  pinLabels: false,
  width: 220,
  height: 84,
  pins: picoPins,
  internal: [['GND.1', 'GND.2', 'GND.3', 'GND.4', 'GND.5', 'GND.6', 'GND.7', 'AGND']],
  board: boardPico,
  electrical(ctx) {
    // USB supplies VBUS; VSYS feeds the 3.3 V buck regulator.
    ctx.add(new VoltageSource(ctx.node('VBUS'), -1, 5, 0.1));
    ctx.add(new Resistor(ctx.node('VBUS'), ctx.node('VSYS'), 0.3));
    ctx.add(new Regulator(ctx.node('VSYS'), -1, ctx.node('3V3'), 3.3, 0.1, 0));
    ctx.add(new Resistor(ctx.node('3V3'), ctx.node('ADC_VREF'), 200));
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('GP25'), mid, 470));
    const led = new Diode(mid, -1, { vf: 1.9 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
  },
  Render: ({ state }) => {
    const on = Math.min(1, (state.ledL ?? 0) / 0.002);
    return (
      <g>
        <rect x={0} y={0} width={220} height={84} rx={4} fill="#1f7a3a" stroke="#145228" />
        {picoPins.map((p) => (
          <g key={p.id}>
            <circle cx={p.x} cy={p.y} r={3.6} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
            <circle cx={p.x} cy={p.y} r={1.6} fill="#1a1a1a" />
          </g>
        ))}
        <rect x={-8} y={30} width={22} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
        <rect x={84} y={24} width={36} height={36} rx={2} fill="#202020" />
        <text x={102} y={44} fontSize={5} fill="#bbb" textAnchor="middle" fontFamily="monospace">
          RP2-B2
        </text>
        <rect x={130} y={32} width={26} height={20} rx={1} fill="#2a2a2a" />
        <circle cx={30} cy={42} r={5} fill="#f4f1ea" stroke="#999" />
        <text x={30} y={56} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          BOOTSEL
        </text>
        <g fontSize={4.2} fill="#fff" fontFamily="sans-serif" textAnchor="middle">
          {picoPins.map((p) => (
            <text key={p.id} x={p.x} y={p.y < 40 ? p.y + 10 : p.y - 7}>
              {p.label}
            </text>
          ))}
        </g>
        <text x={186} y={46} fontSize={8} fill="#fff" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
          Pico
        </text>
        {on > 0.02 && <Glow cx={52} cy={34} r={9} color="#7dff6a" intensity={on} />}
        <rect x={49} y={32} width={6} height={4} fill={on > 0.02 ? '#7dff6a' : '#e8e2c8'} opacity={0.5 + on * 0.5} />
        <text x={58} y={36} fontSize={4} fill="#fff" fontFamily="sans-serif">
          LED
        </text>
      </g>
    );
  },
};

const PICO_MICROPYTHON = `# Blink the Pico's LED and read its temperature sensor (MicroPython)
from machine import Pin, ADC
import time

led = Pin("LED", Pin.OUT)
sensor = ADC(4)                      # the RP2040's internal temperature sensor

print("Hello from the Pico (MicroPython)!")
while True:
    led.toggle()
    volts = sensor.read_u16() * 3.3 / 65535
    print("temperature %.1f C" % (27 - (volts - 0.706) / 0.001721))
    time.sleep_ms(500)
`;

/** The same board running MicroPython: the program is Python with machine, time and the utime functions. */
export const raspberryPiPicoMicroPython: ComponentDef = {
  ...raspberryPiPico,
  type: 'rpi-pico-micropython',
  name: 'Raspberry Pi Pico (MicroPython)',
  description:
    'The Pico running MicroPython: machine.Pin (Pin("LED") is GP25), ADC (ADC(0)–ADC(2) on GP26–GP28, ADC(4) the temperature sensor), PWM, I2C / SoftI2C, SPI, UART(0) on GP0/GP1 and UART(1) on GP8/GP9, Timer, and time.sleep_ms / ticks_ms. print() and input() use the REPL on the Serial Monitor.',
  board: {
    ...boardPico,
    fqbn: 'python:pico',
    mcu: 'rpi',
    language: 'python',
    // Python boards read analog inputs by GPIO number.
    pins: Object.fromEntries(Object.entries(rp2040Pins()).map(([id, p]) => [id, p.adc !== undefined ? { ...p, adc: p.bit } : p])),
    defaultCode: PICO_MICROPYTHON,
  },
};

const PICO_W_MICROPYTHON = `# Pico W: join Wi-Fi, then fetch a web page (MicroPython)
import network
import requests
import time
from machine import Pin

led = Pin("LED", Pin.OUT)
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect("TinkerFox-WiFi", "password")
while not wlan.isconnected():
    led.toggle()
    time.sleep_ms(100)
led.on()
print("connected, ip", wlan.ifconfig()[0])

r = requests.get("http://example.com/")
print("HTTP", r.status_code, len(r.text), "bytes")
r.close()
`;

/** The Pico W running MicroPython, with Wi-Fi on the simulator's virtual access point. */
export const raspberryPiPicoWMicroPython: ComponentDef = {
  ...raspberryPiPicoMicroPython,
  type: 'rpi-pico-w-micropython',
  name: 'Raspberry Pi Pico W (MicroPython)',
  description:
    'The Pico W running MicroPython, with Wi-Fi: network.WLAN joins a virtual access point (any name and password, 192.168.1.60), and socket, ssl, requests and umqtt.simple reach the real network (a server on the board is forwarded to this computer). Otherwise the same as the Pico: machine.Pin (Pin("LED")), ADC, PWM, I2C, SPI, UART, Timer, time.sleep_ms / ticks_ms.',
  board: { ...raspberryPiPicoMicroPython.board!, fqbn: 'python:picow', defaultCode: PICO_W_MICROPYTHON },
};
