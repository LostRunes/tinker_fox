// Raspberry Pi computers: the 40-pin header driven by a Python program (RPi.GPIO, gpiozero,
// smbus2, spidev, pyserial), running in Pyodide on the shared HAL runtime.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';

const PI_BLINK = `# Blink an LED on GPIO17 (header pin 11) and print to the terminal (Serial Monitor).
from gpiozero import LED
from time import sleep

led = LED(17)
print("Hello from the Raspberry Pi!")

while True:
    led.toggle()
    sleep(0.5)
`;

/** Physical header pins 1–40: a GPIO number or a power pin name. */
const HEADER: (number | string)[] = [
  '3V3', '5V', 2, '5V', 3, 'GND', 4, 14, 'GND', 15, 17, 18, 27, 'GND', 22, 23, '3V3', 24, 10, 'GND',
  9, 25, 11, 8, 'GND', 7, 0, 1, 5, 'GND', 6, 12, 13, 'GND', 19, 16, 26, 20, 'GND', 21,
];
const SPECIAL: Record<number, string> = { 2: 'SDA', 3: 'SCL', 14: 'TXD', 15: 'RXD', 10: 'MOSI', 9: 'MISO', 11: 'SCLK', 8: 'CE0', 7: 'CE1', 0: 'ID_SD', 1: 'ID_SC' };

/** Header pins as PinDefs: odd pins on the inner row, even on the board edge, pin 1 at the left. */
function headerPins(x0: number, yEdge: number, yInner: number): PinDef[] {
  const seen: Record<string, number> = {};
  return HEADER.map((p, i) => {
    const n = i + 1;
    let id: string;
    let label: string;
    if (typeof p === 'number') {
      id = `GPIO${p}`;
      label = SPECIAL[p] ? `${p} ${SPECIAL[p]}` : `${p}`;
    } else {
      seen[p] = (seen[p] ?? 0) + 1;
      id = `${p}.${seen[p]}`;
      label = p;
    }
    return { id, label: `${n}: ${label}`, x: x0 + Math.floor(i / 2) * 10, y: n % 2 ? yInner : yEdge, ground: p === 'GND' || undefined };
  });
}

function piSpec(clockHz: number): BoardSpec {
  const pins: Record<string, McuPin> = {};
  for (let g = 0; g <= 27; g++) pins[`GPIO${g}`] = { bit: g };
  return {
    fqbn: 'python:rpi',
    mcu: 'rpi',
    language: 'python',
    clockHz,
    vcc: 3.3,
    pins,
    // The terminal (print/input) is the Serial Monitor; /dev/serial0 is the UART on GPIO14/15.
    uart: [null, { tx: 'GPIO14', rx: 'GPIO15' }],
    i2c: { sda: 'GPIO2', scl: 'GPIO3' },
    spi: { mosi: 'GPIO10', miso: 'GPIO9', sck: 'GPIO11' },
    defaultCode: PI_BLINK,
  };
}

interface PiModel {
  type: string;
  name: string;
  description: string;
  clockHz: number;
  width: number;
  height: number;
  headerX: number;
  /** Draws the board under the header. */
  body: (w: number, h: number) => React.ReactNode;
}

function piBoard(m: PiModel): ComponentDef {
  // The 40-pin header, plus the camera (CSI), HDMI and display (DSI) connectors as one pin each.
  const mid = Math.round(m.height / 2);
  const pins = [
    ...headerPins(m.headerX, 8, 18),
    { id: 'CSI', label: 'CSI (camera)', x: 0, y: mid },
    { id: 'HDMI', label: 'HDMI (monitor)', x: 0, y: mid - 20 },
    { id: 'DSI', label: 'DSI (display)', x: 0, y: mid + 20 },
  ];
  const ids = (name: string) => pins.filter((p) => p.id.startsWith(`${name}.`)).map((p) => p.id);
  return {
    type: m.type,
    name: m.name,
    category: 'Microcontrollers',
    description: m.description,
    pinLabels: false,
    width: m.width,
    height: m.height,
    pins,
    internal: [ids('GND'), ids('5V'), ids('3V3')],
    board: piSpec(m.clockHz),
    electrical(ctx) {
      // USB-C 5 V in; the on-board regulator makes 3.3 V. GPIO2/3 have 1.8 kΩ pull-ups.
      ctx.add(new VoltageSource(ctx.node('5V.1'), -1, 5.1, 0.05));
      ctx.add(new Regulator(ctx.node('5V.1'), -1, ctx.node('3V3.1'), 3.3, 1, 0.05));
      ctx.add(new Resistor(ctx.node('3V3.1'), ctx.node('GPIO2'), 1800));
      ctx.add(new Resistor(ctx.node('3V3.1'), ctx.node('GPIO3'), 1800));
    },
    Render: () => (
      <g>
        {m.body(m.width, m.height)}
        <rect x={m.headerX - 6} y={2} width={206} height={22} rx={1.5} fill="#121212" />
        {[-20, 0, 20].map((dy) => (
          <rect key={dy} x={0} y={Math.round(m.height / 2) + dy - 7} width={6} height={14} rx={1} fill={dy === 0 ? '#efe6c9' : dy < 0 ? '#c9ccd1' : '#e6dcc0'} stroke="#8a7f5a" />
        ))}
        {pins.map((p) => (
          <rect key={p.id} x={p.x - 2.6} y={p.y - 2.6} width={5.2} height={5.2} fill={p.ground ? '#555' : '#d8b65a'} />
        ))}
        <Glow cx={m.width - 22} cy={m.height - 12} r={7} color="#ff3b30" intensity={0.8} />
        <circle cx={m.width - 22} cy={m.height - 12} r={2} fill="#ff6b60" />
        <text x={m.width - 22} y={m.height - 3} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
          PWR
        </text>
      </g>
    ),
  };
}

const port = (x: number, y: number, w: number, h: number, fill = '#c9ccd1') => <rect x={x} y={y} width={w} height={h} rx={1.5} fill={fill} stroke="#8a8f96" />;
const chip = (x: number, y: number, s: number, label: string) => (
  <g>
    <rect x={x} y={y} width={s} height={s} rx={2} fill="#9aa0a6" stroke="#6b7076" />
    <text x={x + s / 2} y={y + s / 2 + 2} fontSize={5} fill="#2b2b2b" textAnchor="middle" fontFamily="sans-serif" fontWeight="bold">
      {label}
    </text>
  </g>
);

export const raspberryPi4 = piBoard({
  type: 'rpi-4b',
  name: 'Raspberry Pi 4 Model B',
  description:
    'Raspberry Pi 4 running a Python program: GPIO with RPi.GPIO or gpiozero, I²C (smbus2) on GPIO2/3, SPI (spidev) on GPIO9–11, the UART (pyserial, /dev/serial0) on GPIO14/15, Adafruit Blinka (board, digitalio, busio, pwmio, adafruit_bus_device) for CircuitPython code, and requests and paho-mqtt on the real network; other packages (numpy…) load when imported. print() and input() use the Serial Monitor as the terminal. Pins are 3.3 V.',
  clockHz: 1.5e9,
  width: 290,
  height: 190,
  headerX: 40,
  body: (w, h) => (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={10} fill="#2e8b3d" stroke="#1d5e28" />
      {[
        [12, 12],
        [w - 12, 12],
        [12, h - 12],
        [w - 12, h - 12],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={5} fill="#f4f1ea" stroke="#c9a74a" />
      ))}
      {chip(95, 70, 46, 'BCM2711')}
      <rect x={160} y={74} width={34} height={38} rx={1} fill="#222" />
      {port(w - 50, 40, 56, 34)}
      {port(w - 50, 84, 56, 34)}
      {port(w - 46, 128, 52, 40, '#bfc3c8')}
      {port(30, h - 18, 22, 16)}
      {port(70, h - 16, 18, 14)}
      {port(100, h - 16, 18, 14)}
      <text x={120} y={150} fontSize={9} fill="#e9f4ea" fontWeight="bold" fontFamily="sans-serif">
        Raspberry Pi 4 Model B
      </text>
    </g>
  ),
});

export const raspberryPi5 = piBoard({
  type: 'rpi-5',
  name: 'Raspberry Pi 5',
  description:
    'Raspberry Pi 5 running a Python program, with the same 40-pin header and libraries as the Pi 4 (RPi.GPIO, gpiozero, smbus2, spidev, pyserial, Blinka). print() and input() use the Serial Monitor.',
  clockHz: 2.4e9,
  width: 290,
  height: 190,
  headerX: 40,
  body: (w, h) => (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={10} fill="#2d7a37" stroke="#1d5e28" />
      {chip(90, 66, 50, 'BCM2712')}
      {chip(150, 70, 30, 'RP1')}
      {port(w - 50, 40, 56, 34)}
      {port(w - 50, 84, 56, 34)}
      {port(w - 46, 128, 52, 40, '#bfc3c8')}
      {port(30, h - 18, 22, 16)}
      <text x={130} y={150} fontSize={10} fill="#e9f4ea" fontWeight="bold" fontFamily="sans-serif">
        Raspberry Pi 5
      </text>
    </g>
  ),
});

export const raspberryPi3 = piBoard({
  type: 'rpi-3bplus',
  name: 'Raspberry Pi 3 Model B+',
  description: 'Raspberry Pi 3 B+ running a Python program; same header and libraries as the other Pi boards. print()/input() use the Serial Monitor.',
  clockHz: 1.4e9,
  width: 290,
  height: 190,
  headerX: 40,
  body: (w, h) => (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={10} fill="#2e8b3d" stroke="#1d5e28" />
      {chip(100, 72, 44, 'BCM2837B0')}
      {port(w - 50, 30, 56, 34)}
      {port(w - 50, 74, 56, 34)}
      {port(w - 46, 118, 52, 40, '#bfc3c8')}
      {port(26, h - 16, 20, 14)}
      {port(100, h - 18, 40, 16)}
      <text x={110} y={150} fontSize={9} fill="#e9f4ea" fontWeight="bold" fontFamily="sans-serif">
        Raspberry Pi 3 Model B+
      </text>
    </g>
  ),
});

export const raspberryPiZero2W = piBoard({
  type: 'rpi-zero-2w',
  name: 'Raspberry Pi Zero 2 W',
  description: 'Tiny Raspberry Pi running a Python program, with the standard 40-pin header (RPi.GPIO, gpiozero, smbus2, spidev, pyserial).',
  clockHz: 1e9,
  width: 250,
  height: 110,
  headerX: 22,
  body: (w, h) => (
    <g>
      <rect x={0} y={0} width={w} height={h} rx={8} fill="#2e8b3d" stroke="#1d5e28" />
      {chip(100, 46, 40, 'RP3A0')}
      {port(30, h - 14, 22, 12)}
      {port(150, h - 14, 16, 12)}
      {port(180, h - 14, 16, 12)}
      <text x={w - 70} y={64} fontSize={7} fill="#e9f4ea" fontWeight="bold" fontFamily="sans-serif">
        Zero 2 W
      </text>
    </g>
  ),
});

const simpleBody = (color: string, chipLabel: string, title: string) => (w: number, h: number) => (
  <g>
    <rect x={0} y={0} width={w} height={h} rx={8} fill={color} stroke="#111" />
    {chip(w / 2 - 25, h / 2 - 20, 44, chipLabel)}
    {port(w - 50, 40, 56, 34)}
    {port(w - 46, h - 60, 52, 40, '#bfc3c8')}
    <text x={w / 2} y={h - 16} fontSize={8} fill="#fff" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
      {title}
    </text>
  </g>
);

const JETSON_BLINK = `# Blink an LED on header pin 12 with Jetson.GPIO and print to the terminal.
import Jetson.GPIO as GPIO
import time

GPIO.setmode(GPIO.BOARD)
GPIO.setup(12, GPIO.OUT)
print("Hello from the Jetson Nano!")

while True:
    GPIO.output(12, GPIO.HIGH)
    time.sleep(0.5)
    GPIO.output(12, GPIO.LOW)
    time.sleep(0.5)
`;

export const raspberryPiCm5 = piBoard({
  type: 'rpi-cm5',
  name: 'Raspberry Pi Compute Module 5 (on the CM5 IO board)',
  description: 'The CM5 needs a carrier; on the official IO board it exposes the standard 40-pin header, used exactly like a Pi 5 from Python (RPi.GPIO, gpiozero, smbus2, spidev, pyserial).',
  clockHz: 2.4e9,
  width: 290,
  height: 190,
  headerX: 40,
  body: simpleBody('#1b5e20', 'CM5', 'CM5 IO Board'),
});
export const bananaPi = piBoard({
  type: 'banana-pi',
  name: 'Banana Pi (M2 Berry / M4 / M5)',
  description: 'Pi-compatible single-board computer with the same 40-pin header; its RPi.GPIO port (and gpiozero) work the same way here. print()/input() use the Serial Monitor.',
  clockHz: 1.2e9,
  width: 290,
  height: 190,
  headerX: 40,
  body: simpleBody('#212121', 'H3 / S905', 'Banana Pi'),
});
export const orangePi = piBoard({
  type: 'orange-pi',
  name: 'Orange Pi (PC / 3 LTS)',
  description: 'Allwinner H3/H6 board with a Pi-style 40-pin header, programmed in Python with OPi.GPIO (the RPi.GPIO API, BOARD numbering) or RPi.GPIO / gpiozero.',
  clockHz: 1.3e9,
  width: 290,
  height: 190,
  headerX: 40,
  body: simpleBody('#e65100', 'H3 / H6', 'Orange Pi'),
});
export const jetsonNano = {
  ...piBoard({
    type: 'jetson-nano',
    name: 'NVIDIA Jetson Nano / Orin Nano (40-pin header)',
    description: 'AI edge computer whose 40-pin header follows the Raspberry Pi layout; Jetson.GPIO (same API as RPi.GPIO, BOARD or BCM numbering) drives it from Python, and smbus2 / spidev / pyserial work on the usual pins. The GPU is not simulated.',
    clockHz: 1.43e9,
    width: 300,
    height: 200,
    headerX: 44,
    body: simpleBody('#33691e', 'Tegra', 'Jetson Nano'),
  }),
};
jetsonNano.board = { ...jetsonNano.board!, defaultCode: JETSON_BLINK };

// ── BeagleBone Black ───────────────────────────────────────────────────────
/** Supported header pins (Adafruit_BBIO names) and the simulator GPIO each one uses. */
const BBB_GPIO: [string, number][] = [
  ['P8_7', 4], ['P8_8', 5], ['P8_9', 6], ['P8_10', 7], ['P8_11', 12], ['P8_12', 13], ['P8_13', 16], ['P8_14', 17], ['P8_15', 18],
  ['P8_16', 19], ['P8_17', 20], ['P8_18', 21], ['P8_19', 22], ['P8_26', 23], ['P9_12', 24], ['P9_15', 25], ['P9_23', 26], ['P9_27', 27],
  ['P9_20', 2], ['P9_19', 3], ['P9_24', 14], ['P9_26', 15], ['P9_17', 8], ['P9_18', 10], ['P9_21', 9], ['P9_22', 11],
];
const BBB_LABEL: Record<string, string> = { P9_20: 'SDA', P9_19: 'SCL', P9_24: 'TX1', P9_26: 'RX1', P9_17: 'CS0', P9_18: 'MOSI', P9_21: 'MISO', P9_22: 'SCLK' };
const BBB_POWER = ['P9_1', 'P9_3', 'P9_5'];
const BBB_BLINK = `# Blink an LED on P8_10 with Adafruit_BBIO and print to the terminal.
import Adafruit_BBIO.GPIO as GPIO
import time

GPIO.setup("P8_10", GPIO.OUT)
print("Hello from the BeagleBone Black!")

while True:
    GPIO.output("P8_10", GPIO.HIGH)
    time.sleep(0.5)
    GPIO.output("P8_10", GPIO.LOW)
    time.sleep(0.5)
`;
const bbbPins: PinDef[] = [
  ...BBB_GPIO.filter(([id]) => id.startsWith('P8')).map(([id], i) => ({ id, label: id, x: 30 + i * 12, y: 10 })),
  ...[...BBB_GPIO.filter(([id]) => id.startsWith('P9')).map(([id]) => id), ...BBB_POWER].map((id, i) => ({
    id,
    label: BBB_LABEL[id] ? `${id} ${BBB_LABEL[id]}` : id === 'P9_1' ? 'P9_1 GND' : id === 'P9_3' ? 'P9_3 3V3' : id === 'P9_5' ? 'P9_5 5V' : id,
    x: 30 + i * 12,
    y: 150,
    ground: id === 'P9_1' || undefined,
  })),
];
export const beagleboneBlack: ComponentDef = {
  type: 'beaglebone-black',
  name: 'BeagleBone Black Rev C',
  category: 'Microcontrollers',
  description: 'AM335x Linux board with two 46-pin headers (P8, P9), programmed in Python with Adafruit_BBIO.GPIO and pin names like "P8_10"; I²C2 on P9_20/P9_19 (smbus2 bus 2), UART1 on P9_24/P9_26, SPI0 on P9_17/18/21/22. The supported GPIO pins are shown; the PRUs, ADC (1.8 V) and eMMC are not simulated. 3.3 V logic.',
  pinLabels: false,
  width: 260,
  height: 160,
  pins: bbbPins,
  board: {
    fqbn: 'python:rpi',
    mcu: 'rpi',
    language: 'python',
    clockHz: 1e9,
    vcc: 3.3,
    pins: Object.fromEntries(BBB_GPIO.map(([id, bit]) => [id, { bit }])),
    uart: [null, { tx: 'P9_24', rx: 'P9_26' }],
    i2c: { sda: 'P9_20', scl: 'P9_19' },
    spi: { mosi: 'P9_18', miso: 'P9_21', sck: 'P9_22' },
    defaultCode: BBB_BLINK,
  },
  electrical(ctx) {
    ctx.add(new VoltageSource(ctx.node('P9_5'), -1, 5, 0.05));
    ctx.add(new Regulator(ctx.node('P9_5'), -1, ctx.node('P9_3'), 3.3, 1, 0.05));
    ctx.add(new Resistor(ctx.node('P9_3'), ctx.node('P9_20'), 4700));
    ctx.add(new Resistor(ctx.node('P9_3'), ctx.node('P9_19'), 4700));
  },
  Render: () => (
    <g>
      <rect x={0} y={0} width={260} height={160} rx={10} fill="#212121" stroke="#000" />
      {chip(100, 55, 46, 'AM3358')}
      {port(210, 60, 50, 30)}
      {bbbPins.map((p) => (
        <g key={p.id}>
          <rect x={p.x - 2.6} y={p.y - 2.6} width={5.2} height={5.2} fill={p.ground ? '#555' : '#d8b65a'} />
          <text x={p.x} y={p.y < 80 ? p.y + 9 : p.y - 6} fontSize={2.8} fill="#ddd" textAnchor="middle" fontFamily="sans-serif">
            {p.id.replace('P8_', '').replace('P9_', '')}
          </text>
        </g>
      ))}
      <text x={20} y={30} fontSize={6} fill="#ddd" fontFamily="sans-serif">P8</text>
      <text x={20} y={140} fontSize={6} fill="#ddd" fontFamily="sans-serif">P9</text>
      <text x={130} y={125} fontSize={8} fill="#fff" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
        BeagleBone Black
      </text>
    </g>
  ),
};

export const RASPBERRY_PIS = [raspberryPi4, raspberryPi5, raspberryPi3, raspberryPiZero2W, raspberryPiCm5, bananaPi, orangePi, jetsonNano, beagleboneBlack];
