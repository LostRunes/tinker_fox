// Larger STM32 boards (Nucleo, Discovery, F407VE, high-density F103, F0/G0 minimum boards) on the
// API-level WebAssembly core. Pin tables come from stm32-boards-data.ts, generated together with the
// platform variants; Nucleo boards use Arduino pin numbers through the HAL's pin remap.
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';
import { interactive } from './modules/sensors';
import { STM32_BOARDS, type Stm32BoardData } from './stm32-boards-data';

const PER_ROW = 30;
const POWER = ['5V', '3V3', 'GND.1', 'GND.2', 'NRST'];

const code = (b: Stm32BoardData) => {
  const led = b.leds[0];
  if (!led) {
    return `// Print to the Serial Monitor
void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ${b.chip}!");
}

void loop() {
  Serial.println(millis());
  delay(500);
}
`;
  }
  return `// Blink ${led.label} and print to the Serial Monitor
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  Serial.println("Hello from the ${b.chip}!");
}

void loop() {
  digitalWrite(LED_BUILTIN, ${led.activeLow ? 'LOW' : 'HIGH'});
  delay(500);
  digitalWrite(LED_BUILTIN, ${led.activeLow ? 'HIGH' : 'LOW'});
  delay(500);
}
`;
};

function stm32Board(b: Stm32BoardData): ComponentDef {
  // Arduino header pins first (in D/A order), then the rest of the ports, then power.
  const header = b.arduino ? [...b.arduino.D, ...b.arduino.A] : [];
  const ids = [...header, ...Object.keys(b.pins).filter((p) => !header.includes(p)), ...POWER];
  const rows = Math.ceil(ids.length / PER_ROW);
  const width = 40 + Math.min(PER_ROW, ids.length) * 10;
  const topRows = Math.ceil(rows / 2);
  const height = 70 + rows * 14;
  const arduinoLabel = (p: string) => {
    if (!b.arduino) return undefined;
    const d = b.arduino.D.indexOf(p);
    if (d >= 0) return `D${d}`;
    const a = b.arduino.A.indexOf(p);
    return a >= 0 ? `A${a}` : undefined;
  };
  const pins: PinDef[] = ids.map((id, i) => {
    const row = Math.floor(i / PER_ROW);
    const col = i % PER_ROW;
    const y = row < topRows ? 8 + row * 14 : height - 8 - (rows - 1 - row) * 14;
    return { id, x: 30 + col * 10, y, label: arduinoLabel(id) ?? id.replace(/\.\d+$/, '').replace(/^P/, ''), ground: id.startsWith('GND') || undefined };
  });
  const mcuPins: Record<string, McuPin> = {};
  for (const [id, bit] of Object.entries(b.pins)) mcuPins[id] = { bit, adc: b.adc.includes(id) ? bit : undefined };
  const spec: BoardSpec = {
    fqbn: `tinkerfox:wasm:${b.key}`,
    mcu: 'stm32',
    clockHz: b.clockHz,
    vcc: 3.3,
    pins: mcuPins,
    // Serial is the Serial Monitor (the ST-LINK virtual COM port or USB); Serial1/Serial2 on pins.
    uart: [null, ...b.uart],
    i2c: b.i2c,
    spi: b.spi,
    defaultCode: code(b),
  };
  const props: ComponentDef['props'] = Object.fromEntries(b.buttons.map((btn, i) => [`btn${i}`, { type: 'boolean' as const, label: `${btn.label} (${btn.pin}) pressed`, default: false }]));
  return {
    type: b.type,
    name: b.name,
    category: 'Microcontrollers',
    description: b.description,
    pinLabels: false,
    width,
    height,
    pins,
    internal: [['GND.1', 'GND.2']],
    board: spec,
    props,
    electrical(ctx, part) {
      ctx.add(new VoltageSource(ctx.node('5V'), -1, 5, 0.3));
      ctx.add(new Regulator(ctx.node('5V'), -1, ctx.node('3V3'), 3.3, 1.1, 0.005));
      ctx.add(new Resistor(ctx.node('NRST'), ctx.node('3V3'), 40_000));
      const v3 = ctx.node('3V3');
      b.leds.forEach((led, i) => {
        const pin = ctx.node(led.pin);
        const mid = ctx.internal();
        const d = led.activeLow ? new Diode(mid, pin, { vf: 2.1 }) : new Diode(mid, -1, { vf: 2.1 });
        ctx.add(led.activeLow ? new Resistor(v3, mid, 1000) : new Resistor(pin, mid, 1000));
        ctx.add(d);
        ctx.probe(`led${i}`, (v) => d.current(v));
      });
      b.buttons.forEach((btn, i) => {
        const pin = ctx.node(btn.pin);
        const pressed = !!part.props[`btn${i}`];
        // Active-low buttons have a pull-up and short to GND; active-high ones a pull-down and short to 3.3 V.
        ctx.add(new Resistor(pin, btn.activeLow ? v3 : -1, 10_000));
        if (pressed) ctx.add(new Resistor(pin, btn.activeLow ? -1 : v3, 100));
      });
    },
    Render: ({ part, state, running, setProp }) => (
      <g>
        <rect x={10} y={0} width={width - 10} height={height} rx={4} fill={b.arduino ? '#f5f5f5' : '#1f4e9c'} stroke="#333" />
        <rect x={-6} y={height / 2 - 12} width={22} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
        <rect x={width / 2 - 18} y={height / 2 - 18} width={36} height={36} fill="#1e1e1e" transform={`rotate(45 ${width / 2} ${height / 2})`} />
        <text x={width / 2} y={height / 2 + 2} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily="monospace">
          {b.chip}
        </text>
        {pins.map((pin) => (
          <g key={pin.id}>
            <circle cx={pin.x} cy={pin.y} r={3.2} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
            <circle cx={pin.x} cy={pin.y} r={1.3} fill="#1a1a1a" />
            <text x={pin.x} y={pin.y < height / 2 ? pin.y + 9 : pin.y - 6} fontSize={3.6} fill={b.arduino ? '#222' : '#fff'} textAnchor="middle" fontFamily="sans-serif">
              {pin.label}
            </text>
          </g>
        ))}
        {b.leds.map((led, i) => {
          const on = Math.min(1, (state[`led${i}`] ?? 0) / 0.0008);
          const x = 30 + i * 14;
          const y = height / 2 - 4;
          return (
            <g key={led.pin}>
              {on > 0.02 && <Glow cx={x} cy={y} r={8} color={led.color} intensity={on} />}
              <rect x={x - 3} y={y - 2} width={6} height={4} fill={on > 0.02 ? led.color : '#e8e2c8'} opacity={0.5 + on * 0.5} />
              <text x={x} y={y + 9} fontSize={3.6} fill={b.arduino ? '#222' : '#fff'} textAnchor="middle" fontFamily="sans-serif">
                {led.label}
              </text>
            </g>
          );
        })}
        {b.buttons.map((btn, i) => {
          const x = width - 30 - i * 18;
          const y = height / 2 + 10;
          const pressed = !!part.props[`btn${i}`];
          return (
            <g
              key={btn.pin}
              {...interactive(running)}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                setProp(`btn${i}`, true);
              }}
              onPointerUp={() => running && setProp(`btn${i}`, false)}
            >
              <rect x={x - 6} y={y - 6} width={12} height={12} rx={1} fill="#9e9e9e" stroke="#555" />
              <circle cx={x} cy={y} r={3.6} fill={btn.label.includes('USER') || btn.label.startsWith('B') ? '#1565c0' : '#212121'} opacity={pressed ? 0.6 : 1} />
              <text x={x} y={y + 12} fontSize={3.6} fill={b.arduino ? '#222' : '#fff'} textAnchor="middle" fontFamily="sans-serif">
                {btn.label}
              </text>
            </g>
          );
        })}
      </g>
    ),
  };
}

export const STM32_BOARD_PARTS: ComponentDef[] = STM32_BOARDS.map(stm32Board);
