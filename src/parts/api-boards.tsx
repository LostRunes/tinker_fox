// API-level boards on the WebAssembly core: Arduino Due, UNO R4 Minima / WiFi, UNO WiFi Rev2, Nano 33 IoT /
// BLE Sense, Nano Every, XIAO SAMD21, Teensy 4.0, Pico 2 W, RP2350A, CH32V203, nRF52840 / nRF51822 boards,
// CH582F and the MSP430 LaunchPad. Pin tables come from api-boards-data.ts (generated with the variants).
import type { BoardSpec, ComponentDef, McuPin, PinDef } from './types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { Glow } from './common';
import { interactive } from './modules/sensors';
import { LSM6DS3 } from './modules/sensors-i2c4';
import { APDS9960 } from './modules/sensors-wave8';
import { LIS3DH } from './modules/sensors-i2c3';
import { API_BOARDS, type ApiBoardData } from './api-boards-data';

const PER_ROW = 28;
const POWER = ['5V', '3V3', 'GND.1', 'GND.2'];
const COLORS: Record<ApiBoardData['shape'], string> = { uno: '#00878f', nano: '#00878f', mega: '#00878f', small: '#1b1b1f', pico: '#2e7d32', pill: '#1f4e9c' };

const code = (b: ApiBoardData) => {
  const led = b.leds[0];
  const greet = `Serial.begin(115200);\n  Serial.println("Hello from the ${b.chip}!");`;
  if (!led) return `// Print to the Serial Monitor\nvoid setup() {\n  ${greet}\n}\n\nvoid loop() {\n  Serial.println(millis());\n  delay(500);\n}\n`;
  const [on, off] = led.activeLow ? ['LOW', 'HIGH'] : ['HIGH', 'LOW'];
  return `// Blink ${led.label} and print to the Serial Monitor\nvoid setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n  ${greet}\n}\n\nvoid loop() {\n  digitalWrite(LED_BUILTIN, ${on});\n  delay(500);\n  digitalWrite(LED_BUILTIN, ${off});\n  delay(500);\n}\n`;
};

function apiBoard(b: ApiBoardData): ComponentDef {
  const virtualIds = new Set(['LED']);
  const header = b.pins.filter((p) => !virtualIds.has(p.id));
  const ids = [...header.map((p) => p.id), ...POWER];
  const rows = Math.ceil(ids.length / PER_ROW);
  const topRows = Math.ceil(rows / 2);
  const matrixH = b.matrix ? b.matrix.h * 7 + 10 : 0;
  const width = 40 + Math.min(PER_ROW, ids.length) * 10;
  const height = 74 + rows * 14 + matrixH;
  const pins: PinDef[] = ids.map((id, i) => {
    const row = Math.floor(i / PER_ROW);
    const col = i % PER_ROW;
    const y = row < topRows ? 8 + row * 14 : height - 8 - (rows - 1 - row) * 14;
    return { id, x: 30 + col * 10, y, label: id.replace(/\.\d+$/, '').replace(/_/g, '.'), ground: id.startsWith('GND') || undefined };
  });
  const mcuPins: Record<string, McuPin> = {};
  for (const p of b.pins) mcuPins[p.id] = { bit: p.gpio, adc: b.adc.includes(p.id) ? p.gpio : undefined };
  const cells = b.matrix ? b.matrix.w * b.matrix.h : 0;
  for (let i = 0; i < cells; i++) mcuPins[`M${i}`] = { bit: b.matrix!.base + i };
  const spec: BoardSpec = {
    fqbn: `tinkerfox:wasm:${b.key}`,
    mcu: 'esp32',
    clockHz: b.clockHz,
    vcc: b.vcc,
    pins: mcuPins,
    uart: [null, ...b.uart],
    i2c: b.i2c,
    spi: b.spi,
    defaultCode: code(b),
  };
  const io = b.vcc >= 5 ? '5V' : '3V3';
  const matrixTop = 30 + topRows * 14;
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
    props: Object.fromEntries(b.buttons.map((btn, i) => [`btn${i}`, { type: 'boolean' as const, label: `${btn.label} (${btn.pin}) pressed`, default: false }])),
    electrical(ctx, part) {
      ctx.add(new VoltageSource(ctx.node('5V'), -1, 5, 0.1));
      ctx.add(new Regulator(ctx.node('5V'), -1, ctx.node('3V3'), 3.3, 1.1, 0.005));
      const vio = ctx.node(io);
      b.leds.forEach((led, i) => {
        const pin = ctx.node(led.pin);
        const mid = ctx.internal();
        const d = led.activeLow ? new Diode(mid, pin, { vf: 2 }) : new Diode(mid, -1, { vf: 2 });
        ctx.add(led.activeLow ? new Resistor(vio, mid, 1000) : new Resistor(pin, mid, 1000));
        ctx.add(d);
        ctx.probe(`led${i}`, (v) => d.current(v));
      });
      for (let i = 0; i < cells; i++) {
        const mid = ctx.internal();
        const d = new Diode(mid, -1, { vf: 1.8 });
        ctx.add(new Resistor(ctx.node(`M${i}`), mid, 1000));
        ctx.add(d);
        ctx.probe(`m${i}`, (v) => d.current(v));
      }
      b.buttons.forEach((btn, i) => {
        const pin = ctx.node(btn.pin);
        ctx.add(new Resistor(pin, btn.activeLow ? vio : -1, 20_000));
        if (part.props[`btn${i}`]) ctx.add(new Resistor(pin, btn.activeLow ? -1 : vio, 100));
      });
      const v3 = ctx.node('3V3');
      const bus = { SDA: ctx.node(b.i2c.sda), SCL: ctx.node(b.i2c.scl) };
      for (const dev of b.devices) {
        if (dev === 'lsm6ds3') ctx.add(new LSM6DS3(bus, v3, -1, 0x6a, false, [0, 0, 1], [0, 0, 0], 25));
        else if (dev === 'apds9960') ctx.add(new APDS9960(bus, v3, -1, { prox: 0, rgbc: [120, 160, 140, 420], gesture: 'none' }));
        else if (dev === 'lis3dh') ctx.add(new LIS3DH(bus, v3, -1, 0x18, [0, 0, 1]));
      }
    },
    Render: ({ part, state, running, setProp }) => (
      <g>
        <rect x={10} y={0} width={width - 10} height={height} rx={4} fill={COLORS[b.shape]} stroke="#111" />
        <rect x={-6} y={height / 2 - 12} width={22} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
        <rect x={width - 60} y={matrixTop} width={34} height={34} rx={2} fill="#1e1e1e" />
        <text x={width - 43} y={matrixTop + 19} fontSize={4.2} fill="#ccc" textAnchor="middle" fontFamily="monospace">
          {b.chip.slice(0, 11)}
        </text>
        {pins.map((pin) => (
          <g key={pin.id}>
            <circle cx={pin.x} cy={pin.y} r={3.2} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
            <circle cx={pin.x} cy={pin.y} r={1.3} fill="#1a1a1a" />
            <text x={pin.x} y={pin.y < height / 2 ? pin.y + 9 : pin.y - 6} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
              {pin.label}
            </text>
          </g>
        ))}
        {b.leds.map((led, i) => {
          const on = Math.min(1, (state[`led${i}`] ?? 0) / 0.0008);
          const x = 30 + i * 14;
          const y = matrixTop + 6;
          return (
            <g key={led.pin}>
              {on > 0.02 && <Glow cx={x} cy={y} r={8} color={led.color} intensity={on} />}
              <rect x={x - 3} y={y - 2} width={6} height={4} fill={on > 0.02 ? led.color : '#e8e2c8'} opacity={0.5 + on * 0.5} />
              <text x={x} y={y + 9} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                {led.label}
              </text>
            </g>
          );
        })}
        {b.matrix &&
          Array.from({ length: cells }, (_, i) => {
            const on = (state[`m${i}`] ?? 0) > 0.0005;
            return <rect key={i} x={30 + (i % b.matrix!.w) * 7} y={matrixTop + 20 + Math.floor(i / b.matrix!.w) * 7} width={4} height={4} rx={1} fill={on ? b.matrix!.color : '#2a2a2a'} />;
          })}
        {b.buttons.map((btn, i) => {
          const key = `btn${i}`;
          const x = width - 80 - i * 18;
          const y = matrixTop + 6;
          return (
            <g
              key={key}
              {...interactive(running)}
              onPointerDown={(e) => {
                if (!running) return;
                e.stopPropagation();
                setProp(key, true);
              }}
              onPointerUp={() => running && setProp(key, false)}
            >
              <rect x={x - 6} y={y - 6} width={12} height={12} rx={1} fill="#9e9e9e" stroke="#555" />
              <circle cx={x} cy={y} r={3.6} fill="#212121" opacity={part.props[key] ? 0.6 : 1} />
              <text x={x} y={y + 12} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                {btn.label}
              </text>
            </g>
          );
        })}
      </g>
    ),
  };
}

export const API_BOARD_PARTS: ComponentDef[] = API_BOARDS.map(apiBoard);
