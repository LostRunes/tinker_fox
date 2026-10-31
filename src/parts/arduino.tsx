import type { BoardSpec, ComponentDef, ElecContext, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';

const BLINK = `// Blink the on-board LED and print to the Serial Monitor
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hello from Tinker Fox!");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  Serial.println(millis());
}
`;

function atmega328Pins(): Record<string, McuPin> {
  const pins: Record<string, McuPin> = {};
  for (let i = 0; i < 8; i++) pins[`${i}`] = { port: 'D', bit: i };
  for (let i = 8; i < 14; i++) pins[`${i}`] = { port: 'B', bit: i - 8 };
  for (let i = 0; i < 6; i++) pins[`A${i}`] = { port: 'C', bit: i, adc: i };
  return pins;
}

/** Power rails and the built-in "L" LED (D13 → 1 kΩ → LED → GND). */
function boardElectrical(ctx: ElecContext) {
  ctx.add(new VoltageSource(ctx.node('5V'), -1, 5, 0.05));
  ctx.add(new VoltageSource(ctx.node('3.3V'), -1, 3.3, 0.5));
  const mid = ctx.internal();
  ctx.add(new Resistor(ctx.node('13'), mid, 1000));
  const led = new Diode(mid, -1, { vf: 1.9 });
  ctx.add(led);
  ctx.probe('ledL', (v) => led.current(v));
}

function PinHoles({ pins }: { pins: PinDef[] }) {
  const d = pins.map((p) => `M${p.x - 2.5} ${p.y - 2.5}h5v5h-5z`).join('');
  return (
    <>
      <path d={d} fill="#1a1a1a" stroke="#c9a74a" strokeWidth={0.8} />
    </>
  );
}

const board328: Omit<BoardSpec, 'fqbn'> = {
  mcu: 'atmega328p',
  clockHz: 16e6,
  vcc: 5,
  pins: atmega328Pins(),
  uart: [{ tx: '1', rx: '0' }],
  i2c: { sda: 'A4', scl: 'A5' },
  spi: { mosi: '11', miso: '12', sck: '13' },
  defaultCode: BLINK,
};

// ── Arduino Uno R3 ──────────────────────────────────────────────────────────
const unoTop1 = ['SCL', 'SDA', 'AREF', 'GND.1', '13', '12', '11', '10', '9', '8'];
const unoTop2 = ['7', '6', '5', '4', '3', '2', '1', '0'];
const unoPower = ['NC', 'IOREF', 'RESET', '3.3V', '5V', 'GND.2', 'GND.3', 'VIN'];
const unoAnalog = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
const label = (id: string) => (id.startsWith('GND') ? 'GND' : /^\d+$/.test(id) ? `D${id}` : id);
const unoPins: PinDef[] = [
  ...unoTop1.map((id, i) => ({ id, x: 84 + i * 10, y: 10 })),
  ...unoTop2.map((id, i) => ({ id, x: 190 + i * 10, y: 10 })),
  ...unoPower.map((id, i) => ({ id, x: 96 + i * 10, y: 200 })),
  ...unoAnalog.map((id, i) => ({ id, x: 186 + i * 10, y: 200 })),
].map((p) => ({ ...p, label: label(p.id), ground: p.id.startsWith('GND') || undefined }));

const pinLabel = (p: PinDef, top: boolean) => (
  <text
    key={p.id}
    x={0}
    y={0}
    transform={`translate(${p.x + 1.8} ${top ? 18 : 192}) rotate(-90)`}
    textAnchor={top ? 'end' : 'start'}
  >
    {p.id.startsWith('GND') ? 'GND' : p.id === 'NC' ? '' : p.id.replace(/^(\d+)$/, '$1')}
  </text>
);

export const arduinoUno: ComponentDef = {
  type: 'arduino-uno',
  name: 'Arduino Uno R3',
  category: 'Microcontrollers',
  pinLabels: false,
  description: 'ATmega328P, 16 MHz, 14 digital I/O, 6 analog inputs',
  width: 270,
  height: 210,
  pins: unoPins,
  internal: [
    ['GND.1', 'GND.2', 'GND.3'],
    ['A4', 'SDA'],
    ['A5', 'SCL'],
    ['5V', 'IOREF'],
  ],
  board: { ...board328, fqbn: 'arduino:avr:uno' },
  electrical: boardElectrical,
  Render: ({ state }) => (
    <g>
      <rect x={0} y={0} width={270} height={210} rx={6} fill="#00878f" stroke="#006469" />
      {[
        [14, 6],
        [264, 34],
        [264, 182],
        [15, 204],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.5} fill="#f4f1ea" stroke="#c9a74a" />
      ))}
      <rect x={-12} y={30} width={60} height={46} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={-6} y={150} width={54} height={38} rx={2} fill="#1e1e1e" />
      <rect x={60} y={10} width={14} height={14} rx={2} fill="#ddd" />
      <circle cx={67} cy={17} r={4} fill="#c43" />
      <rect x={78} y={4} width={102} height={12} fill="#141414" />
      <rect x={184} y={4} width={82} height={12} fill="#141414" />
      <rect x={90} y={194} width={82} height={12} fill="#141414" />
      <rect x={180} y={194} width={62} height={12} fill="#141414" />
      <PinHoles pins={unoPins.filter((p) => p.id !== 'NC')} />
      <g fontSize={5} fill="#fff" fontFamily="sans-serif">
        {unoPins.filter((p) => p.y < 100).map((p) => pinLabel(p, true))}
        {unoPins.filter((p) => p.y > 100).map((p) => pinLabel(p, false))}
      </g>
      <rect x={130} y={122} width={108} height={30} rx={2} fill="#202020" />
      <text x={184} y={140} fontSize={7} fill="#aaa" textAnchor="middle" fontFamily="monospace">
        ATMEGA328P
      </text>
      <ellipse cx={112} cy={136} rx={10} ry={5} fill="#d0d3d6" stroke="#999" />
      <text x={196} y={100} fontSize={22} fill="#fff" fontStyle="italic" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
        UNO
      </text>
      <text x={196} y={112} fontSize={7} fill="#e9f4f4" fontFamily="sans-serif" textAnchor="middle" letterSpacing={1.5}>
        ARDUINO
      </text>
      <BoardLed x={100} y={40} label="L" color="#ffcc33" on={Math.min(1, (state.ledL ?? 0) / 0.002)} />
      <BoardLed x={100} y={54} label="TX" color="#ffcc33" on={state.tx ?? 0} />
      <BoardLed x={100} y={66} label="RX" color="#ffcc33" on={state.rx ?? 0} />
      <BoardLed x={244} y={80} label="ON" color="#7dff6a" on={state.on ?? 0} />
    </g>
  ),
};

function BoardLed({ x, y, label, color, on }: { x: number; y: number; label: string; color: string; on: number }) {
  return (
    <g>
      {on > 0.02 && <Glow cx={x} cy={y} r={9} color={color} intensity={on} />}
      <rect x={x - 3} y={y - 2} width={6} height={4} fill={on > 0.02 ? color : '#e8e2c8'} opacity={0.5 + on * 0.5} />
      <text x={x + 6} y={y + 2} fontSize={5} fill="#fff" fontFamily="sans-serif">
        {label}
      </text>
    </g>
  );
}

// ── Arduino Nano ────────────────────────────────────────────────────────────
const nanoTop = ['13', '3.3V', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RESET.1', 'GND.1', 'VIN'];
const nanoBottom = ['12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', 'GND.2', 'RESET.2', '0', '1'];
const nanoPins: PinDef[] = [
  ...nanoTop.map((id, i) => ({ id, x: 20 + i * 10, y: 10 })),
  ...nanoBottom.map((id, i) => ({ id, x: 20 + i * 10, y: 70 })),
].map((p) => ({ ...p, label: label(p.id.replace(/\.\d$/, '')), ground: p.id.startsWith('GND') || undefined }));

export const arduinoNano: ComponentDef = {
  type: 'arduino-nano',
  name: 'Arduino Nano',
  category: 'Microcontrollers',
  pinLabels: false,
  description: 'ATmega328P, breadboard-friendly',
  width: 180,
  height: 80,
  pins: nanoPins,
  internal: [
    ['GND.1', 'GND.2'],
    ['RESET.1', 'RESET.2'],
  ],
  board: { ...board328, fqbn: 'arduino:avr:nano', adcOnly: { A6: 6, A7: 7 } },
  electrical: boardElectrical,
  Render: ({ state }) => (
    <g>
      <rect x={4} y={2} width={176} height={76} rx={3} fill="#1b5fa8" stroke="#123f70" />
      <rect x={-10} y={28} width={26} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={88} y={28} width={24} height={24} transform="rotate(45 100 40)" fill="#1e1e1e" />
      <rect x={56} y={34} width={12} height={12} rx={2} fill="#ddd" />
      <circle cx={62} cy={40} r={3.5} fill="#c43" />
      <PinHoles pins={nanoPins} />
      <g fontSize={4} fill="#fff" fontFamily="sans-serif" textAnchor="middle">
        {nanoPins.map((p) => (
          <text key={p.id} x={p.x} y={p.y < 40 ? p.y + 9 : p.y - 6}>
            {p.id.replace(/\.\d$/, '').replace('RESET', 'RST')}
          </text>
        ))}
      </g>
      <BoardLed x={140} y={34} label="L" color="#ffcc33" on={Math.min(1, (state.ledL ?? 0) / 0.002)} />
      <BoardLed x={140} y={46} label="ON" color="#7dff6a" on={state.on ?? 0} />
      <BoardLed x={30} y={34} label="TX" color="#ffcc33" on={state.tx ?? 0} />
      <BoardLed x={30} y={46} label="RX" color="#ffcc33" on={state.rx ?? 0} />
    </g>
  ),
};

// ── Arduino Mega 2560 ───────────────────────────────────────────────────────
/** Digital pin → port/bit, from the official Mega pins_arduino.h. */
const MEGA_DIGITAL: [McuPin['port'], number][] = [
  ['E', 0], ['E', 1], ['E', 4], ['E', 5], ['G', 5], ['E', 3], ['H', 3], ['H', 4], ['H', 5], ['H', 6],
  ['B', 4], ['B', 5], ['B', 6], ['B', 7], ['J', 1], ['J', 0], ['H', 1], ['H', 0], ['D', 3], ['D', 2],
  ['D', 1], ['D', 0], ['A', 0], ['A', 1], ['A', 2], ['A', 3], ['A', 4], ['A', 5], ['A', 6], ['A', 7],
  ['C', 7], ['C', 6], ['C', 5], ['C', 4], ['C', 3], ['C', 2], ['C', 1], ['C', 0], ['D', 7], ['G', 2],
  ['G', 1], ['G', 0], ['L', 7], ['L', 6], ['L', 5], ['L', 4], ['L', 3], ['L', 2], ['L', 1], ['L', 0],
  ['B', 3], ['B', 2], ['B', 1], ['B', 0],
];

function megaMcuPins(): Record<string, McuPin> {
  const pins: Record<string, McuPin> = {};
  MEGA_DIGITAL.forEach(([port, bit], i) => (pins[`${i}`] = { port, bit }));
  for (let i = 0; i < 8; i++) pins[`A${i}`] = { port: 'F', bit: i, adc: i };
  for (let i = 0; i < 8; i++) pins[`A${8 + i}`] = { port: 'K', bit: i, adc: 8 + i };
  return pins;
}

const megaTop1 = ['SCL', 'SDA', 'AREF', 'GND.1', '13', '12', '11', '10', '9', '8'];
const megaTop2 = ['7', '6', '5', '4', '3', '2', '1', '0'];
const megaComm = ['14', '15', '16', '17', '18', '19', '20', '21'];
const megaPower = ['NC', 'IOREF', 'RESET', '3.3V', '5V', 'GND.2', 'GND.3', 'VIN'];
const megaAnalog1 = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];
const megaAnalog2 = ['A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15'];
const megaDoubleLeft = ['5V.2', ...Array.from({ length: 16 }, (_, i) => `${22 + i * 2}`), 'GND.4'];
const megaDoubleRight = ['5V.3', ...Array.from({ length: 16 }, (_, i) => `${23 + i * 2}`), 'GND.5'];
const megaLabel = (id: string) => (id.startsWith('GND') ? 'GND' : id.startsWith('5V') ? '5V' : /^\d+$/.test(id) ? `D${id}` : id);
const megaPins: PinDef[] = [
  ...megaTop1.map((id, i) => ({ id, x: 84 + i * 10, y: 10 })),
  ...megaTop2.map((id, i) => ({ id, x: 190 + i * 10, y: 10 })),
  ...megaComm.map((id, i) => ({ id, x: 276 + i * 10, y: 10 })),
  ...megaPower.map((id, i) => ({ id, x: 96 + i * 10, y: 200 })),
  ...megaAnalog1.map((id, i) => ({ id, x: 186 + i * 10, y: 200 })),
  ...megaAnalog2.map((id, i) => ({ id, x: 276 + i * 10, y: 200 })),
  ...megaDoubleLeft.map((id, i) => ({ id, x: 370, y: 20 + i * 10 })),
  ...megaDoubleRight.map((id, i) => ({ id, x: 380, y: 20 + i * 10 })),
].map((p) => ({ ...p, label: megaLabel(p.id), ground: p.id.startsWith('GND') || undefined }));

const MEGA_SERIAL: Record<string, string> = { '0': 'RX0', '1': 'TX0', '14': 'TX3', '15': 'RX3', '16': 'TX2', '17': 'RX2', '18': 'TX1', '19': 'RX1', '20': 'SDA', '21': 'SCL' };

export const arduinoMega: ComponentDef = {
  type: 'arduino-mega',
  name: 'Arduino Mega 2560',
  category: 'Microcontrollers',
  description: 'ATmega2560, 16 MHz, 54 digital I/O (15 PWM), 16 analog inputs, 4 hardware serial ports, 256 KB flash.',
  pinLabels: false,
  width: 400,
  height: 210,
  pins: megaPins,
  internal: [
    ['GND.1', 'GND.2', 'GND.3', 'GND.4', 'GND.5'],
    ['5V', '5V.2', '5V.3', 'IOREF'],
    ['20', 'SDA'],
    ['21', 'SCL'],
  ],
  board: {
    fqbn: 'arduino:avr:mega',
    mcu: 'atmega2560',
    clockHz: 16e6,
    vcc: 5,
    pins: megaMcuPins(),
    uart: [
      { tx: '1', rx: '0' },
      { tx: '18', rx: '19' },
      { tx: '16', rx: '17' },
      { tx: '14', rx: '15' },
    ],
    i2c: { sda: '20', scl: '21' },
    spi: { mosi: '51', miso: '50', sck: '52' },
    defaultCode: BLINK,
  },
  electrical: boardElectrical,
  Render: ({ state }) => (
    <g>
      <rect x={0} y={0} width={400} height={210} rx={6} fill="#00878f" stroke="#006469" />
      {[
        [14, 6],
        [394, 34],
        [394, 182],
        [15, 204],
        [250, 182],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.5} fill="#f4f1ea" stroke="#c9a74a" />
      ))}
      <rect x={-12} y={30} width={60} height={46} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={-6} y={150} width={54} height={38} rx={2} fill="#1e1e1e" />
      <rect x={60} y={10} width={14} height={14} rx={2} fill="#ddd" />
      <circle cx={67} cy={17} r={4} fill="#c43" />
      <rect x={78} y={4} width={102} height={12} fill="#141414" />
      <rect x={184} y={4} width={82} height={12} fill="#141414" />
      <rect x={270} y={4} width={82} height={12} fill="#141414" />
      <rect x={90} y={194} width={82} height={12} fill="#141414" />
      <rect x={180} y={194} width={82} height={12} fill="#141414" />
      <rect x={270} y={194} width={82} height={12} fill="#141414" />
      <rect x={364} y={14} width={22} height={182} fill="#141414" />
      <PinHoles pins={megaPins.filter((p) => p.id !== 'NC')} />
      <g fontSize={4.5} fill="#fff" fontFamily="sans-serif">
        {megaPins
          .filter((p) => p.y === 10 || p.y === 200)
          .map((p) => (
            <text key={p.id} x={0} y={0} transform={`translate(${p.x + 1.6} ${p.y < 100 ? 18 : 192}) rotate(-90)`} textAnchor={p.y < 100 ? 'end' : 'start'}>
              {p.id === 'NC' ? '' : MEGA_SERIAL[p.id] ? `${p.id} ${MEGA_SERIAL[p.id]}` : megaLabel(p.id).replace(/^D/, '')}
            </text>
          ))}
        {megaPins
          .filter((p) => p.x >= 370)
          .map((p) => (
            <text key={p.id} x={p.x === 370 ? 362 : 388} y={p.y + 1.6} textAnchor={p.x === 370 ? 'end' : 'start'} fontSize={4}>
              {megaLabel(p.id).replace(/^D/, '')}
            </text>
          ))}
      </g>
      <rect x={170} y={92} width={60} height={60} transform="rotate(45 200 122)" fill="#202020" />
      <text x={200} y={124} fontSize={6} fill="#aaa" textAnchor="middle" fontFamily="monospace">
        ATMEGA2560
      </text>
      <text x={110} y={110} fontSize={20} fill="#fff" fontStyle="italic" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
        MEGA
      </text>
      <text x={110} y={124} fontSize={8} fill="#e9f4f4" fontFamily="sans-serif" textAnchor="middle" letterSpacing={1.5}>
        2560
      </text>
      <BoardLed x={100} y={40} label="L" color="#ffcc33" on={Math.min(1, (state.ledL ?? 0) / 0.002)} />
      <BoardLed x={100} y={54} label="TX" color="#ffcc33" on={state.tx ?? 0} />
      <BoardLed x={100} y={66} label="RX" color="#ffcc33" on={state.rx ?? 0} />
      <BoardLed x={300} y={80} label="ON" color="#7dff6a" on={state.on ?? 0} />
    </g>
  ),
};

// ── Arduino Pro Mini (5 V, 16 MHz) ──────────────────────────────────────────
const proTop = ['TXO', 'RXI', 'RST.1', 'GND.1', '2', '3', '4', '5', '6', '7', '8', '9'];
const proBottom = ['RAW', 'GND.2', 'RST.2', 'VCC', 'A3', 'A2', 'A1', 'A0', '13', '12', '11', '10'];
const proPins: PinDef[] = [
  ...proTop.map((id, i) => ({ id, x: 10 + i * 10, y: 10 })),
  ...proBottom.map((id, i) => ({ id, x: 10 + i * 10, y: 70 })),
].map((p) => ({ ...p, label: p.id.replace(/\.\d$/, ''), ground: p.id.startsWith('GND') || undefined }));

const proMcuPins: Record<string, McuPin> = { ...atmega328Pins() };
delete proMcuPins['0'];
delete proMcuPins['1'];
delete proMcuPins['A4'];
delete proMcuPins['A5'];
proMcuPins.RXI = { port: 'D', bit: 0 };
proMcuPins.TXO = { port: 'D', bit: 1 };

export const arduinoProMini: ComponentDef = {
  type: 'arduino-pro-mini',
  name: 'Arduino Pro Mini (5 V, 16 MHz)',
  category: 'Microcontrollers',
  description: 'Minimal ATmega328P board without USB: power it through VCC (5 V) or RAW (6–12 V). Fits a breadboard with 0.6-inch row spacing.',
  pinLabels: false,
  width: 130,
  height: 80,
  pins: proPins,
  internal: [
    ['GND.1', 'GND.2'],
    ['RST.1', 'RST.2'],
  ],
  board: {
    ...board328,
    fqbn: 'arduino:avr:pro:cpu=16MHzatmega328',
    pins: proMcuPins,
    uart: [{ tx: 'TXO', rx: 'RXI' }],
    i2c: undefined,
  },
  electrical(ctx) {
    // No USB: the board runs from VCC, or from RAW through its regulator.
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node('13'), mid, 1000));
    const led = new Diode(mid, -1, { vf: 1.9 });
    ctx.add(led);
    ctx.probe('ledL', (v) => led.current(v));
    ctx.add(new Regulator(ctx.node('RAW'), -1, ctx.node('VCC'), 5, 1.2, 0));
  },
  Render: ({ state }) => (
    <g>
      <rect x={2} y={2} width={126} height={76} rx={3} fill="#1b5fa8" stroke="#123f70" />
      <rect x={52} y={26} width={26} height={26} transform="rotate(45 65 39)" fill="#1e1e1e" />
      <PinHoles pins={proPins} />
      <g fontSize={4} fill="#fff" fontFamily="sans-serif" textAnchor="middle">
        {proPins.map((p) => (
          <text key={p.id} x={p.x} y={p.y < 40 ? p.y + 9 : p.y - 6}>
            {p.id.replace(/\.\d$/, '')}
          </text>
        ))}
      </g>
      <text x={104} y={42} fontSize={6} fill="#fff" fontFamily="sans-serif" fontWeight="bold" textAnchor="middle">
        Pro Mini
      </text>
      <BoardLed x={20} y={40} label="L" color="#ffcc33" on={Math.min(1, (state.ledL ?? 0) / 0.002)} />
    </g>
  ),
};

// ── ATmega32U4 boards: Leonardo, Micro, Pro Micro ───────────────────────────
const LEO_BLINK = `// Blink the on-board LED and print over native USB.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  while (!Serial);  // wait for the Serial Monitor (USB) to connect
  Serial.println("Hello from the 32U4!");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  Serial.println(millis());
}
`;

/** Leonardo digital pins → port/bit (and ADC channel for A6–A11), from its pins_arduino.h. */
function atmega32u4Pins(): Record<string, McuPin> {
  const d: [McuPin['port'], number, number?][] = [
    ['D', 2], ['D', 3], ['D', 1], ['D', 0], ['D', 4, 8], ['C', 6], ['D', 7, 10], ['E', 6],
    ['B', 4, 11], ['B', 5, 12], ['B', 6, 13], ['B', 7], ['D', 6, 9], ['C', 7],
  ];
  const pins: Record<string, McuPin> = {};
  d.forEach(([port, bit, adc], i) => (pins[`${i}`] = { port, bit, adc }));
  [7, 6, 5, 4, 1, 0].forEach((bit, i) => (pins[`A${i}`] = { port: 'F', bit, adc: bit }));
  // SPI lives on the ICSP header; RX/TX LEDs (active low) have no header pin.
  pins.MISO = { port: 'B', bit: 3 };
  pins.SCK = { port: 'B', bit: 1 };
  pins.MOSI = { port: 'B', bit: 2 };
  pins.RXLED = { port: 'B', bit: 0 };
  pins.TXLED = { port: 'D', bit: 5 };
  return pins;
}

const board32u4: Omit<BoardSpec, 'fqbn'> = {
  mcu: 'atmega32u4',
  clockHz: 16e6,
  vcc: 5,
  pins: atmega32u4Pins(),
  // Serial is native USB; Serial1 is the hardware USART on pins 0/1.
  uart: [null, { tx: '1', rx: '0' }],
  i2c: { sda: '2', scl: '3' },
  spi: { mosi: 'MOSI', miso: 'MISO', sck: 'SCK' },
  defaultCode: LEO_BLINK,
};

/** The USB activity LEDs: 5 V → 1 kΩ → LED → pin (lit while the firmware pulls the pin low). */
function usbLeds(ctx: ElecContext, vcc: string) {
  for (const [pin, probe] of [
    ['RXLED', 'rxLed'],
    ['TXLED', 'txLed'],
  ] as const) {
    const mid = ctx.internal();
    ctx.add(new Resistor(ctx.node(vcc), mid, 1000));
    const led = new Diode(mid, ctx.node(pin), { vf: 1.9 });
    ctx.add(led);
    ctx.probe(probe, (v) => led.current(v));
  }
}
const ledOn = (amps: number | undefined) => Math.min(1, (amps ?? 0) / 0.002);

// Arduino Leonardo: Uno R3 headers, plus the ICSP SPI pins.
const leoPins: PinDef[] = [...unoPins, ...['MISO', 'SCK', 'MOSI'].map((id, i) => ({ id, label: id, x: 258, y: 100 + i * 10 }))];

export const arduinoLeonardo: ComponentDef = {
  type: 'arduino-leonardo',
  name: 'Arduino Leonardo',
  category: 'Microcontrollers',
  pinLabels: false,
  description: 'ATmega32U4 with native USB: Serial is USB (use while (!Serial)), Serial1 is pins 0/1, I²C on 2/3, SPI on the ICSP header.',
  width: 270,
  height: 210,
  pins: leoPins,
  internal: [
    ['GND.1', 'GND.2', 'GND.3'],
    ['2', 'SDA'],
    ['3', 'SCL'],
    ['5V', 'IOREF'],
  ],
  board: { ...board32u4, fqbn: 'arduino:avr:leonardo' },
  electrical(ctx) {
    boardElectrical(ctx);
    usbLeds(ctx, '5V');
  },
  Render: ({ state }) => (
    <g>
      <rect x={0} y={0} width={270} height={210} rx={6} fill="#00878f" stroke="#006469" />
      {[
        [14, 6],
        [264, 34],
        [264, 182],
        [15, 204],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.5} fill="#f4f1ea" stroke="#c9a74a" />
      ))}
      <rect x={-8} y={36} width={34} height={28} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={-6} y={150} width={54} height={38} rx={2} fill="#1e1e1e" />
      <rect x={78} y={4} width={102} height={12} fill="#141414" />
      <rect x={184} y={4} width={82} height={12} fill="#141414" />
      <rect x={90} y={194} width={82} height={12} fill="#141414" />
      <rect x={180} y={194} width={62} height={12} fill="#141414" />
      <rect x={252} y={94} width={12} height={32} fill="#141414" />
      <PinHoles pins={leoPins.filter((p) => p.id !== 'NC')} />
      <g fontSize={5} fill="#fff" fontFamily="sans-serif">
        {unoPins.filter((p) => p.y < 100).map((p) => pinLabel(p, true))}
        {unoPins.filter((p) => p.y > 100).map((p) => pinLabel(p, false))}
      </g>
      <g fontSize={4} fill="#fff" fontFamily="sans-serif" textAnchor="end">
        {leoPins.slice(unoPins.length).map((p) => (
          <text key={p.id} x={p.x - 7} y={p.y + 1.5}>
            {p.id}
          </text>
        ))}
      </g>
      <rect x={140} y={112} width={34} height={34} transform="rotate(45 157 129)" fill="#202020" />
      <text x={157} y={131} fontSize={5} fill="#aaa" textAnchor="middle" fontFamily="monospace">
        32U4
      </text>
      <text x={196} y={100} fontSize={15} fill="#fff" fontStyle="italic" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
        LEONARDO
      </text>
      <BoardLed x={100} y={40} label="L" color="#ffcc33" on={ledOn(state.ledL)} />
      <BoardLed x={100} y={54} label="TX" color="#ffcc33" on={ledOn(state.txLed)} />
      <BoardLed x={100} y={66} label="RX" color="#ffcc33" on={ledOn(state.rxLed)} />
      <BoardLed x={234} y={80} label="ON" color="#7dff6a" on={state.on ?? 0} />
    </g>
  ),
};

// Arduino Micro: a Nano-sized stick with the full 32U4 pin set.
const microTop = ['MOSI', 'SCK', '13', '3.3V', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'NC.1', 'NC.2', '5V', 'RESET.1', 'GND.1', 'VIN'];
const microBottom = ['MISO', 'SS', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', 'GND.2', 'RESET.2', '0', '1'];
const microPins: PinDef[] = [
  ...microTop.map((id, i) => ({ id, x: 20 + i * 10, y: 10 })),
  ...microBottom.map((id, i) => ({ id, x: 20 + i * 10, y: 70 })),
].map((p) => ({ ...p, label: label(p.id.replace(/\.\d$/, '')), ground: p.id.startsWith('GND') || undefined }));

export const arduinoMicro: ComponentDef = {
  type: 'arduino-micro',
  name: 'Arduino Micro',
  category: 'Microcontrollers',
  pinLabels: false,
  description: 'ATmega32U4 stick with native USB, breadboard-friendly. Serial is USB; Serial1 on 0/1; I²C on 2/3.',
  width: 200,
  height: 80,
  pins: microPins,
  internal: [
    ['GND.1', 'GND.2'],
    ['RESET.1', 'RESET.2'],
  ],
  board: { ...board32u4, fqbn: 'arduino:avr:micro', pins: { ...board32u4.pins, SS: { port: 'B', bit: 0 } } },
  electrical(ctx) {
    boardElectrical(ctx);
    usbLeds(ctx, '5V');
  },
  Render: ({ state }) => (
    <g>
      <rect x={4} y={2} width={196} height={76} rx={3} fill="#1a7f86" stroke="#0f5a5f" />
      <rect x={-10} y={30} width={22} height={20} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={96} y={28} width={24} height={24} transform="rotate(45 108 40)" fill="#1e1e1e" />
      <PinHoles pins={microPins} />
      <g fontSize={4} fill="#fff" fontFamily="sans-serif" textAnchor="middle">
        {microPins.map((p) => (
          <text key={p.id} x={p.x} y={p.y < 40 ? p.y + 9 : p.y - 6}>
            {p.id.replace(/\.\d$/, '').replace('RESET', 'RST')}
          </text>
        ))}
      </g>
      <text x={160} y={43} fontSize={7} fill="#fff" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
        MICRO
      </text>
      <BoardLed x={30} y={30} label="L" color="#ffcc33" on={ledOn(state.ledL)} />
      <BoardLed x={30} y={40} label="TX" color="#ffcc33" on={ledOn(state.txLed)} />
      <BoardLed x={30} y={50} label="RX" color="#ffcc33" on={ledOn(state.rxLed)} />
    </g>
  ),
};

// SparkFun Pro Micro (5 V, 16 MHz): no D13 LED; RAW feeds the regulator.
const proMicroTop = ['TX0', 'RX1', 'GND.1', 'GND.2', '2', '3', '4', '5', '6', '7', '8', '9'];
const proMicroBottom = ['RAW', 'GND.3', 'RST', 'VCC', 'A3', 'A2', 'A1', 'A0', '15', '14', '16', '10'];
const proMicroPins: PinDef[] = [
  ...proMicroTop.map((id, i) => ({ id, x: 20 + i * 10, y: 10 })),
  ...proMicroBottom.map((id, i) => ({ id, x: 20 + i * 10, y: 70 })),
].map((p) => ({ ...p, label: p.id.replace(/\.\d$/, ''), ground: p.id.startsWith('GND') || undefined }));

const proMicroMcu: Record<string, McuPin> = { ...board32u4.pins };
proMicroMcu.RX1 = proMicroMcu['0'];
proMicroMcu.TX0 = proMicroMcu['1'];
proMicroMcu['14'] = proMicroMcu.MISO;
proMicroMcu['15'] = proMicroMcu.SCK;
proMicroMcu['16'] = proMicroMcu.MOSI;
for (const id of ['0', '1', '11', '12', '13', 'A4', 'A5', 'MISO', 'SCK', 'MOSI']) delete proMicroMcu[id];

export const proMicro: ComponentDef = {
  type: 'pro-micro',
  name: 'Pro Micro (ATmega32U4, 5 V)',
  category: 'Microcontrollers',
  pinLabels: false,
  description:
    'SparkFun-style ATmega32U4 board with native USB. Serial is USB; Serial1 on TX0/RX1; I²C on 2/3; SPI on 14/15/16. Powered from USB, or RAW through the regulator.',
  width: 150,
  height: 80,
  pins: proMicroPins,
  internal: [['GND.1', 'GND.2', 'GND.3']],
  board: {
    ...board32u4,
    fqbn: 'arduino:avr:leonardo',
    pins: proMicroMcu,
    uart: [null, { tx: 'TX0', rx: 'RX1' }],
    spi: { mosi: '16', miso: '14', sck: '15' },
  },
  electrical(ctx) {
    ctx.add(new VoltageSource(ctx.node('VCC'), -1, 5, 0.1));
    ctx.add(new Regulator(ctx.node('RAW'), -1, ctx.node('VCC'), 5, 1.2, 0));
    usbLeds(ctx, 'VCC');
  },
  Render: ({ state }) => (
    <g>
      <rect x={4} y={2} width={146} height={76} rx={3} fill="#c62828" stroke="#8e1b1b" />
      <rect x={-10} y={30} width={22} height={20} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <rect x={72} y={28} width={24} height={24} transform="rotate(45 84 40)" fill="#1e1e1e" />
      <PinHoles pins={proMicroPins} />
      <g fontSize={4} fill="#fff" fontFamily="sans-serif" textAnchor="middle">
        {proMicroPins.map((p) => (
          <text key={p.id} x={p.x} y={p.y < 40 ? p.y + 9 : p.y - 6}>
            {p.label}
          </text>
        ))}
      </g>
      <text x={124} y={43} fontSize={6} fill="#fff" fontWeight="bold" fontFamily="sans-serif" textAnchor="middle">
        Pro Micro
      </text>
      <BoardLed x={30} y={36} label="TX" color="#ffcc33" on={ledOn(state.txLed)} />
      <BoardLed x={30} y={46} label="RX" color="#ffcc33" on={ledOn(state.rxLed)} />
    </g>
  ),
};
