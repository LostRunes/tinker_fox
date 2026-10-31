// ESP32-family boards built from one factory: each is a header pinout (GPIO numbers or power pins),
// its bus pins, LEDs and a simple drawing. All run on the API-level WebAssembly core (see esp32.tsx).
import type { BoardSpec, ComponentDef, ElecContext, McuPin, PinDef } from './types';
import type { PartInstance } from '../types';
import { Diode, Resistor, VoltageSource } from '../sim/solver';
import { Regulator } from '../sim/devices';
import { useViews } from '../sim/traces';
import { NeoPixel, OledScreen } from './modules/displays';
import { TftScreen } from './modules/tft';
import { interactive } from './modules/sensors';
import { Glow } from './common';
import { CameraSensor, SCENE_PROP } from './modules/cameras';

/** A header entry: a GPIO number, or a non-GPIO pin id ('3V3', '5V', 'GND.1', 'EN'…). */
type Header = (number | string)[];

interface LedSpec {
  gpio: number;
  color: string;
  label: string;
  /** Lit when the pin is LOW (LED wired from 3V3 to the pin). */
  activeLow?: boolean;
  /** A WS2812 RGB LED rather than a plain one. */
  rgb?: boolean;
  x: number;
  y: number;
}

interface EspBoard {
  type: string;
  name: string;
  description: string;
  fqbn: string;
  clockHz: number;
  top: Header;
  bottom: Header;
  /** Label overrides for GPIO pins (e.g. 1 → 'TX'). */
  labels?: Record<number, string>;
  adc: number[];
  /** GPIOs that can't be used (flash, PSRAM); shown but not connected. */
  reserved?: number[];
  uart: ({ tx: number; rx: number } | null)[];
  i2c: [sda: number, scl: number];
  spi: [mosi: number, miso: number, sck: number];
  leds: LedSpec[];
  /** Pin fed by USB (5 V); omitted for boards powered externally (ESP-01). */
  usbPin?: string;
  v3Pin: string;
  /** Hidden MCU pins (e.g. the ESP8266's ADC behind a divider). */
  hiddenPins?: Record<string, McuPin>;
  /** Extra board circuitry (on-board displays, radios, sensors). */
  extra?: (ctx: ElecContext, part: PartInstance) => void;
  /** Board height when it carries a screen (default 96). */
  height?: number;
  /** A built-in display drawn from the part's view (the board then has no RGB LED). */
  screen?: { kind: 'tft' | 'oled'; x: number; y: number; w: number; h: number; pw: number; ph: number; color?: string };
  /** Push buttons to GND (with pull-ups) on GPIOs, pressed from the inspector or by clicking them. */
  buttons?: { gpio: number; label: string; x: number; y: number }[];
  props?: ComponentDef['props'];
  color: string;
  module: string;
  defaultCode: string;
  /** GPIO used in the default blink sketch. */
}

export const pinId = (p: number | string) => (typeof p === 'number' ? `IO${p}` : p);
export const blink = (chip: string, led: string, activeLow = false) => `// Blink the on-board LED and print to the Serial Monitor
void setup() {
  pinMode(${led}, OUTPUT);
  Serial.begin(115200);
  Serial.println("Hello from the ${chip}!");
}

void loop() {
  digitalWrite(${led}, ${activeLow ? 'LOW' : 'HIGH'});
  delay(500);
  digitalWrite(${led}, ${activeLow ? 'HIGH' : 'LOW'});
  delay(500);
  Serial.printf("millis = %lu\\n", millis());
}
`;

export function espBoard(b: EspBoard): ComponentDef {
  const n = Math.max(b.top.length, b.bottom.length);
  const width = 40 + n * 10 + 40;
  const height = b.height ?? 96;
  const reserved = new Set(b.reserved ?? []);
  const label = (p: number | string) => (typeof p === 'number' ? (b.labels?.[p] ?? String(p)) : p.replace(/\.\d+$/, ''));
  const pins: PinDef[] = [
    ...b.top.map((p, i) => ({ id: pinId(p), label: label(p), x: 40 + i * 10, y: 8 })),
    ...b.bottom.map((p, i) => ({ id: pinId(p), label: label(p), x: 40 + i * 10, y: height - 8 })),
  ].map((p) => ({ ...p, ground: p.id.startsWith('GND') || undefined }));
  const mcuPins: Record<string, McuPin> = {};
  const adc = new Set(b.adc);
  for (const p of [...b.top, ...b.bottom]) if (typeof p === 'number' && !reserved.has(p)) mcuPins[pinId(p)] = { bit: p, adc: adc.has(p) ? p : undefined };
  // LEDs on GPIOs without a header pin get hidden pins.
  for (const led of b.leds) mcuPins[pinId(led.gpio)] ??= { bit: led.gpio };
  for (const btn of b.buttons ?? []) mcuPins[pinId(btn.gpio)] ??= { bit: btn.gpio, adc: adc.has(btn.gpio) ? btn.gpio : undefined };
  // Header-less pins keep their ADC channel when the GPIO has one.
  for (const [id, pin] of Object.entries(b.hiddenPins ?? {})) mcuPins[id] = { ...pin, adc: pin.adc ?? (adc.has(pin.bit) ? pin.bit : undefined) };
  const grounds = pins.filter((p) => p.ground).map((p) => p.id);
  const rails = new Map<string, string[]>();
  for (const p of pins) {
    const m = /^(3V3|5V|VIN|VCC|VBUS)\.\d+$/.exec(p.id);
    if (m) rails.set(m[1], [...(rails.get(m[1]) ?? []), p.id]);
  }
  const powerGroups = [...(grounds.length > 1 ? [grounds] : []), ...[...rails.values()].filter((g) => g.length > 1)];
  const spec: BoardSpec = {
    fqbn: b.fqbn,
    mcu: 'esp32',
    clockHz: b.clockHz,
    vcc: 3.3,
    pins: mcuPins,
    uart: b.uart.map((u) => (u ? { tx: pinId(u.tx), rx: pinId(u.rx) } : null)),
    i2c: { sda: pinId(b.i2c[0]), scl: pinId(b.i2c[1]) },
    spi: { mosi: pinId(b.spi[0]), miso: pinId(b.spi[1]), sck: pinId(b.spi[2]) },
    defaultCode: b.defaultCode,
  };
  return {
    type: b.type,
    name: b.name,
    category: 'Microcontrollers',
    description: b.description,
    pinLabels: false,
    width,
    height,
    pins,
    // Power pins sharing a name (GND.1/GND.2, 3V3.1/3V3.2, …) are the same rail on the board.
    internal: powerGroups.length ? powerGroups : undefined,
    board: spec,
    props: {
      ...b.props,
      ...Object.fromEntries((b.buttons ?? []).map((btn) => [`btn${btn.gpio}`, { type: 'boolean' as const, label: `${btn.label} button (GPIO${btn.gpio}) pressed`, default: false }])),
    },
    electrical(ctx: ElecContext, part: PartInstance) {
      if (b.usbPin) {
        ctx.add(new VoltageSource(ctx.node(b.usbPin), -1, 5, 0.3));
        ctx.add(new Regulator(ctx.node(b.usbPin), -1, ctx.node(b.v3Pin), 3.3, 1.1, 0.005));
      }
      b.extra?.(ctx, part);
      for (const btn of b.buttons ?? []) {
        const pin = ctx.node(pinId(btn.gpio));
        ctx.add(new Resistor(pin, ctx.node(b.v3Pin), 10_000));
        if (part.props[`btn${btn.gpio}`]) ctx.add(new Resistor(pin, -1, 100));
      }
      for (const led of b.leds) {
        const pin = ctx.node(pinId(led.gpio));
        if (led.rgb) {
          const nodes = { DIN: pin, VCC: ctx.node(b.v3Pin), GND: -1 };
          const dev = new NeoPixel(nodes, ctx.node(b.usbPin ?? b.v3Pin), -1, 1);
          ctx.add(dev);
          ctx.view(() => dev.snapshot());
          continue;
        }
        const mid = ctx.internal();
        const d = led.activeLow ? new Diode(mid, pin, { vf: 2.6 }) : new Diode(mid, -1, { vf: 2.6 });
        ctx.add(led.activeLow ? new Resistor(ctx.node(b.v3Pin), mid, 1000) : new Resistor(pin, mid, 1000));
        ctx.add(d);
        ctx.probe(`led${led.gpio}`, (v) => d.current(v));
      }
    },
    Render: ({ part, state, running, setProp }) => {
      const view = useViews((s) => s.views.get(part.id)) as { colors?: number[] } | undefined;
      const scr = b.screen;
      return (
        <g>
          <rect x={10} y={0} width={width - 10} height={height} rx={4} fill={b.color} stroke="#000" />
          <rect x={-6} y={36} width={22} height={24} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
          <rect x={width * 0.42} y={20} width={width * 0.5} height={56} rx={2} fill="#9aa0a6" stroke="#6b7076" />
          <text x={width * 0.67} y={51} fontSize={6} fill="#2b2b2b" fontFamily="sans-serif" fontWeight="bold" textAnchor="middle">
            {b.module}
          </text>
          {pins.map((p) => (
            <g key={p.id} opacity={typeof p.label === 'string' && reserved.has(Number(p.id.slice(2))) ? 0.45 : 1}>
              <circle cx={p.x} cy={p.y} r={3.4} fill="#e9d48a" stroke="#b39a45" strokeWidth={0.6} />
              <circle cx={p.x} cy={p.y} r={1.5} fill="#1a1a1a" />
              <text x={p.x} y={p.y < 40 ? p.y + 10 : p.y - 7} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                {p.label}
              </text>
            </g>
          ))}
          {scr && (
            <>
              <rect x={scr.x - 3} y={scr.y - 3} width={scr.w + 6} height={scr.h + 6} rx={2} fill="#000" />
              {scr.kind === 'tft' ? (
                <TftScreen id={part.id} x={scr.x} y={scr.y} w={scr.w} h={scr.h} pw={scr.pw} ph={scr.ph} />
              ) : (
                <OledScreen id={part.id} x={scr.x} y={scr.y} w={scr.w} h={scr.h} color={scr.color ?? '#d8f6ff'} />
              )}
            </>
          )}
          {(b.buttons ?? []).map((btn) => {
            const key = `btn${btn.gpio}`;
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
                <rect x={btn.x - 5} y={btn.y - 4} width={10} height={8} rx={1} fill="#9e9e9e" stroke="#555" />
                <circle cx={btn.x} cy={btn.y} r={2.6} fill="#212121" opacity={part.props[key] ? 0.5 : 1} />
                <text x={btn.x} y={btn.y + 9} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                  {btn.label}
                </text>
              </g>
            );
          })}
          {b.leds.map((led) => {
            let color = led.color;
            let on = 0;
            if (led.rgb) {
              const grb = view?.colors?.[0] ?? 0;
              const [g, r, bl] = [(grb >> 16) & 255, (grb >> 8) & 255, grb & 255];
              on = Math.min(1, Math.max(r, g, bl) / 64);
              color = `rgb(${Math.min(255, r * 4)},${Math.min(255, g * 4)},${Math.min(255, bl * 4)})`;
            } else on = Math.min(1, (state[`led${led.gpio}`] ?? 0) / 0.0003);
            return (
              <g key={led.label}>
                {on > 0.02 && <Glow cx={led.x} cy={led.y} r={9} color={color} intensity={on} />}
                <rect x={led.x - 3} y={led.y - 2} width={6} height={4} fill={on > 0.02 ? color : '#e8e2c8'} opacity={0.5 + on * 0.5} />
                <text x={led.x} y={led.y + 9} fontSize={4} fill="#fff" textAnchor="middle" fontFamily="sans-serif">
                  {led.label}
                </text>
              </g>
            );
          })}
        </g>
      );
    },
  };
}

const CLASSIC_ADC = [32, 33, 34, 35, 36, 39, 0, 2, 4, 12, 13, 14, 15, 25, 26, 27];
export const CLASSIC_FLASH = [6, 7, 8, 9, 10, 11];
export const classic = {
  fqbn: 'tinkerfox:wasm:esp32',
  clockHz: 240e6,
  adc: CLASSIC_ADC,
  i2c: [21, 22] as [number, number],
  spi: [23, 19, 18] as [number, number, number],
  usbPin: '5V',
  v3Pin: '3V3',
  labels: { 1: 'TX', 3: 'RX', 36: 'VP', 39: 'VN', 6: 'CLK', 7: 'D0', 8: 'D1', 9: 'D2', 10: 'D3', 11: 'CMD' },
};

// ESP32 DevKitC (38 pins), drawn with the USB end at the left.
const devkitcTop: Header = ['5V', 11, 10, 9, 13, 'GND.1', 12, 14, 27, 26, 25, 33, 32, 35, 34, 39, 36, 'EN', '3V3'];
const devkitcBottom: Header = [6, 7, 8, 15, 2, 0, 4, 16, 17, 5, 18, 19, 'GND.2', 21, 3, 1, 22, 23, 'GND.3'];

export const esp32DevKitC = espBoard({
  ...classic,
  type: 'esp32-devkitc',
  name: 'ESP32 DevKitC (38-pin, WROOM-32)',
  description: 'Espressif ESP32-DevKitC with every GPIO broken out (GPIO6–11 are the flash pins and stay unconnected). Blue LED on GPIO2 as on most clones.',
  top: devkitcTop,
  bottom: devkitcBottom,
  reserved: CLASSIC_FLASH,
  uart: [null, null, { tx: 17, rx: 16 }],
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30 }],
  color: '#1b1b1f',
  module: 'ESP32-WROOM-32',
  defaultCode: blink('ESP32', 'LED_BUILTIN'),
});

export const esp32WroverKit = espBoard({
  ...classic,
  type: 'esp32-wrover-devkit',
  name: 'ESP32-WROVER DevKit (PSRAM)',
  description: 'ESP32-WROVER-B module with 8 MB PSRAM on a 38-pin DevKitC board. GPIO16/17 belong to the PSRAM here, so Serial2 needs other pins.',
  top: devkitcTop,
  bottom: devkitcBottom,
  reserved: [...CLASSIC_FLASH, 16, 17],
  uart: [null, null, null],
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30 }],
  color: '#14213d',
  module: 'ESP32-WROVER-B',
  defaultCode: blink('ESP32-WROVER', 'LED_BUILTIN'),
});

export const esp32Cam = espBoard({
  ...classic,
  type: 'esp32-cam',
  name: 'ESP32-CAM (AI-Thinker)',
  description:
    'ESP32 with an OV2640 camera, microSD slot and a bright flash LED on GPIO4; the red status LED on GPIO33 is lit when LOW. The camera works with esp_camera and the AI-Thinker pin map (PWDN 32, XCLK 0, SIOD 26, SIOC 27, Y9–Y2 35/34/39/36/21/19/18/5, VSYNC 25, HREF 23, PCLK 22): esp_camera_fb_get() returns real JPEG / RGB565 / grayscale frames of the scene chosen in the inspector.',
  top: ['5V', 'GND.1', 12, 13, 15, 14, 2, 4],
  bottom: ['3V3', 16, 0, 'GND.2', 'VCC', 3, 1, 'GND.3'],
  uart: [null, null, null],
  leds: [
    { gpio: 4, color: '#fffbe8', label: 'FLASH', x: 30, y: 28 },
    { gpio: 33, color: '#ff4b4b', label: 'IO33', x: 30, y: 66, activeLow: true },
  ],
  hiddenPins: Object.fromEntries([26, 27, 32].map((g) => [pinId(g), { bit: g }])),
  props: { scene: SCENE_PROP },
  extra: (ctx, part) => {
    const n = { SIOD: ctx.node(pinId(26)), SIOC: ctx.node(pinId(27)), PWDN: ctx.node(pinId(32)) };
    ctx.add(new CameraSensor(n, ctx.node('3V3'), -1, 'ov2640', part.props.scene, { sda: 'SIOD', scl: 'SIOC' }, { pwdn: 'PWDN' }));
  },
  color: '#1a1a1a',
  module: 'OV2640 · ESP32-S',
  defaultCode: blink('ESP32-CAM', '33', true),
});

// WEMOS D1 R32: Uno-shaped; header pins keep their GPIO numbers.
export const wemosD1R32 = espBoard({
  ...classic,
  type: 'wemos-d1-r32',
  name: 'WEMOS D1 R32 (ESP32, Uno form factor)',
  description:
    'ESP32 on an Arduino Uno-shaped board. Pins are labelled with GPIO numbers: D0=RX(3), D1=TX(1), D2=26, D3=25, D4=17, D5=16, D6=27, D7=14, D8=12, D9=13, D10=5, D11=23, D12=19, D13=18; A0=2, A1=4, A2=35, A3=34, A4=36, A5=39.',
  top: [22, 21, 'GND.1', 18, 19, 23, 5, 13, 12, 14, 27, 16, 17, 25, 26, 1, 3],
  bottom: ['3V3', '5V', 'GND.2', 'GND.3', 'VIN', 2, 4, 35, 34, 36, 39],
  uart: [null, null, { tx: 17, rx: 16 }],
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30 }],
  color: '#0a5c8a',
  module: 'ESP32-WROOM-32',
  defaultCode: blink('D1 R32', 'LED_BUILTIN'),
});

export const esp32S3DevKitC = espBoard({
  type: 'esp32-s3-devkitc',
  name: 'ESP32-S3 DevKitC-1',
  description:
    'ESP32-S3 (dual-core 240 MHz, USB-OTG) with an RGB LED (WS2812) on GPIO48: use rgbLedWrite(RGB_BUILTIN, r, g, b) or digitalWrite(RGB_BUILTIN, …). Serial is USB; I²C defaults to GPIO8/9.',
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  top: ['3V3.1', '3V3.2', 'RST', 4, 5, 6, 7, 15, 16, 17, 18, 8, 3, 46, 9, 10, 11, 12, 13, 14, '5V', 'GND.1'],
  bottom: ['GND.2', 43, 44, 1, 2, 42, 41, 40, 39, 38, 37, 36, 35, 0, 45, 48, 47, 21, 20, 19, 'GND.3', 'GND.4'],
  labels: { 43: 'TX', 44: 'RX' },
  adc: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  reserved: [35, 36, 37],
  uart: [null, { tx: 17, rx: 18 }, null],
  i2c: [8, 9],
  spi: [11, 13, 12],
  leds: [{ gpio: 48, color: '#ffffff', label: 'RGB', x: 26, y: 30, rgb: true }],
  usbPin: '5V',
  v3Pin: '3V3.1',
  color: '#1b1b1f',
  module: 'ESP32-S3-WROOM-1',
  defaultCode: `// Cycle the S3's RGB LED and print to the Serial Monitor
void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ESP32-S3!");
}

void loop() {
  rgbLedWrite(RGB_BUILTIN, 64, 0, 0);
  delay(500);
  rgbLedWrite(RGB_BUILTIN, 0, 64, 0);
  delay(500);
  rgbLedWrite(RGB_BUILTIN, 0, 0, 64);
  delay(500);
}
`,
});

export const esp32C3SuperMini = espBoard({
  type: 'esp32-c3-supermini',
  name: 'ESP32-C3 SuperMini',
  description: 'Tiny RISC-V ESP32-C3 (160 MHz) board. Blue LED on GPIO8 (lit when LOW). Serial is USB; I²C defaults to GPIO8/9, SPI to 4/5/6.',
  fqbn: 'tinkerfox:wasm:esp32c3',
  clockHz: 160e6,
  top: [5, 6, 7, 8, 9, 10, 20, 21],
  bottom: ['5V', 'GND', '3V3', 4, 3, 2, 1, 0],
  labels: { 20: 'RX', 21: 'TX' },
  adc: [0, 1, 2, 3, 4, 5],
  uart: [null, { tx: 21, rx: 20 }, null],
  i2c: [8, 9],
  spi: [6, 5, 4],
  leds: [{ gpio: 8, color: '#4aa3ff', label: 'IO8', x: 26, y: 30, activeLow: true }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#202020',
  module: 'ESP32-C3',
  defaultCode: blink('ESP32-C3', 'LED_BUILTIN', true),
});

export const xiaoEsp32C3 = espBoard({
  type: 'xiao-esp32c3',
  name: 'Seeed XIAO ESP32C3',
  description: 'Thumb-sized RISC-V ESP32-C3 board. D0–D10 map to GPIO2–10/20/21; I²C on D4/D5 (GPIO6/7), SPI on D8–D10. No user LED.',
  fqbn: 'tinkerfox:wasm:xiao_esp32c3',
  clockHz: 160e6,
  top: [2, 3, 4, 5, 6, 7, 21],
  bottom: ['5V', 'GND', '3V3', 10, 9, 8, 20],
  labels: { 2: 'D0', 3: 'D1', 4: 'D2', 5: 'D3', 6: 'D4', 7: 'D5', 21: 'D6', 20: 'D7', 8: 'D8', 9: 'D9', 10: 'D10' },
  adc: [2, 3, 4, 5],
  uart: [null, { tx: 21, rx: 20 }, null],
  i2c: [6, 7],
  spi: [10, 9, 8],
  leds: [],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1e3a5f',
  module: 'ESP32-C3',
  defaultCode: `// Print to the Serial Monitor (the XIAO has no user LED)
void setup() {
  Serial.begin(115200);
}

void loop() {
  Serial.printf("Hello from the XIAO ESP32C3! millis = %lu\\n", millis());
  delay(1000);
}
`,
});

// ── ESP8266 ─────────────────────────────────────────────────────────────────
const ESP8266_FLASH = [6, 7, 8, 9, 10, 11];
const d = { 16: 'D0', 5: 'D1', 4: 'D2', 0: 'D3', 2: 'D4', 14: 'D5', 12: 'D6', 13: 'D7', 15: 'D8', 3: 'RX', 1: 'TX' };
/** The ESP8266 ADC reads 0–1 V; NodeMCU and D1 mini put 220 kΩ / 100 kΩ in front of A0 (3.2 V full scale). */
const a0Divider = (ctx: ElecContext) => {
  ctx.add(new Resistor(ctx.node('A0'), ctx.node('ADC'), 220_000));
  ctx.add(new Resistor(ctx.node('ADC'), -1, 100_000));
};
export const esp8266 = {
  clockHz: 80e6,
  adc: [] as number[],
  uart: [null, null, null] as ({ tx: number; rx: number } | null)[],
  i2c: [4, 5] as [number, number],
  spi: [13, 12, 14] as [number, number, number],
  hiddenPins: { ADC: { bit: 17, adc: 17 } },
  extra: a0Divider,
};

export const nodeMcu = espBoard({
  ...esp8266,
  type: 'nodemcu-esp8266',
  name: 'NodeMCU ESP8266 (ESP-12E)',
  description:
    'ESP8266 at 80 MHz with Wi-Fi, on the classic NodeMCU v3 board. D0–D8 are GPIO16/5/4/0/2/14/12/13/15; A0 reads 0–3.2 V. Two blue LEDs, both lit when LOW: GPIO2 (module) and GPIO16 (board).',
  fqbn: 'tinkerfox:wasm:nodemcuv2',
  top: ['VIN', 'GND.1', 'RST', 'EN', '3V3.1', 'GND.2', 6, 7, 11, 8, 9, 10, 'RSV.1', 'RSV.2', 'A0'],
  bottom: ['3V3.2', 'GND.3', 1, 3, 15, 13, 12, 14, 'GND.4', '3V3.3', 2, 0, 4, 5, 16],
  labels: { ...d, 6: 'CLK', 7: 'SD0', 8: 'SD1', 9: 'SD2', 10: 'SD3', 11: 'CMD' },
  reserved: ESP8266_FLASH,
  leds: [
    { gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30, activeLow: true },
    { gpio: 16, color: '#4aa3ff', label: 'IO16', x: 26, y: 66, activeLow: true },
  ],
  usbPin: 'VIN',
  v3Pin: '3V3.1',
  color: '#1f3a5a',
  module: 'ESP-12E',
  defaultCode: blink('ESP8266', 'LED_BUILTIN', true),
});

export const wemosD1Mini = espBoard({
  ...esp8266,
  type: 'wemos-d1-mini',
  name: 'Wemos D1 mini (ESP8266)',
  description: 'Compact ESP8266 board with Wi-Fi. D0–D8 are GPIO16/5/4/0/2/14/12/13/15; A0 reads 0–3.2 V. Blue LED on GPIO2 (D4), lit when LOW.',
  fqbn: 'tinkerfox:wasm:d1_mini',
  top: ['3V3', 15, 13, 12, 14, 16, 'A0', 'RST'],
  bottom: ['5V', 'GND', 2, 0, 4, 5, 3, 1],
  labels: d,
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'D4', x: 26, y: 30, activeLow: true }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#2b5f8f',
  module: 'ESP-12F',
  defaultCode: blink('D1 mini', 'LED_BUILTIN', true),
});

export const esp01 = espBoard({
  ...esp8266,
  type: 'esp-01',
  name: 'ESP-01S (ESP8266 module)',
  description:
    'Tiny ESP8266 Wi-Fi module with GPIO0, GPIO2 and TX/RX. Power it from 3.3 V on VCC (not 5 V) and tie EN high. Blue LED on GPIO2, lit when LOW.',
  fqbn: 'tinkerfox:wasm:esp01',
  top: ['GND', 2, 0, 3],
  bottom: [1, 'EN', 'RST', 'VCC'],
  labels: { 3: 'RX', 1: 'TX', 2: 'IO2', 0: 'IO0' },
  i2c: [0, 2],
  hiddenPins: {},
  extra: undefined,
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30, activeLow: true }],
  usbPin: undefined,
  v3Pin: 'VCC',
  color: '#151515',
  module: 'ESP8266EX',
  defaultCode: blink('ESP-01S', 'LED_BUILTIN', true),
});

// ── More boards on the same cores ───────────────────────────────────────────
export const lolin32 = espBoard({
  ...classic,
  type: 'wemos-lolin32',
  name: 'WeMos LOLIN32 (ESP32)',
  description: 'Battery-ready ESP32 board (WROOM-32) with a LiPo connector and charger (charging not modelled). Blue LED on GPIO5, lit when LOW.',
  top: ['3V3', 'EN', 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 'GND.1'],
  bottom: ['5V', 'GND.2', 23, 22, 1, 3, 21, 19, 18, 5, 17, 16, 4, 0, 2, 15],
  uart: [null, null, { tx: 17, rx: 16 }],
  leds: [{ gpio: 5, color: '#4aa3ff', label: 'IO5', x: 26, y: 30, activeLow: true }],
  color: '#1b1b1f',
  module: 'ESP32-WROOM-32',
  defaultCode: blink('LOLIN32', '5', true),
});

export const ttgoT8 = espBoard({
  ...classic,
  type: 'ttgo-t8',
  name: 'LILYGO TTGO T8 (ESP32-WROVER + 18650)',
  description: 'ESP32-WROVER board with PSRAM and an 18650 holder on the back (battery not modelled — power it from USB/5 V). GPIO16/17 belong to the PSRAM. LED on GPIO21.',
  top: ['3V3', 'EN', 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 'GND.1'],
  bottom: ['5V', 'GND.2', 23, 22, 1, 3, 21, 19, 18, 5, 4, 0, 2, 15],
  reserved: [...CLASSIC_FLASH, 16, 17],
  uart: [null, null, null],
  leds: [{ gpio: 21, color: '#4aff7a', label: 'IO21', x: 26, y: 30 }],
  color: '#111111',
  module: 'ESP32-WROVER-B',
  defaultCode: blink('TTGO T8', '21'),
});

export const esp32S3SuperMini = espBoard({
  type: 'esp32-s3-supermini',
  name: 'ESP32-S3 SuperMini',
  description: 'Thumb-size ESP32-S3 with native USB (Serial over USB) and a WS2812 RGB LED on GPIO48. GPIO1–13 broken out.',
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  top: ['5V', 'GND', '3V3', 13, 12, 11, 10, 9, 8],
  bottom: [43, 44, 1, 2, 3, 4, 5, 6, 7],
  labels: { 43: 'TX', 44: 'RX' },
  adc: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  uart: [null, { tx: 17, rx: 18 }, null],
  i2c: [8, 9],
  spi: [11, 13, 12],
  leds: [{ gpio: 48, color: '#ffffff', label: 'RGB', x: 26, y: 30, rgb: true }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1565c0',
  module: 'ESP32-S3FH4R2',
  defaultCode: `// Cycle the on-board RGB LED and print to the Serial Monitor
void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ESP32-S3 SuperMini!");
}

void loop() {
  rgbLedWrite(RGB_BUILTIN, 32, 0, 0);
  delay(400);
  rgbLedWrite(RGB_BUILTIN, 0, 32, 0);
  delay(400);
  rgbLedWrite(RGB_BUILTIN, 0, 0, 32);
  delay(400);
}
`,
});

export const esp32C3DevKitM = espBoard({
  type: 'esp32-c3-devkitm',
  name: 'ESP32-C3 DevKitM-1',
  description: 'Espressif RISC-V ESP32-C3 devkit with a WS2812 RGB LED on GPIO8 (also the C3-M-1 dual USB-C clones).',
  fqbn: 'tinkerfox:wasm:esp32c3',
  clockHz: 160e6,
  top: ['GND.1', '3V3', 2, 3, 'RST', 0, 1, 10, '5V', 'GND.2'],
  bottom: ['GND.3', 21, 20, 9, 8, 7, 6, 5, 4, 18, 19, 'GND.4'],
  labels: { 21: 'TX', 20: 'RX' },
  adc: [0, 1, 2, 3, 4, 5],
  uart: [null, { tx: 21, rx: 20 }, null],
  i2c: [8, 9],
  spi: [6, 5, 4],
  leds: [{ gpio: 8, color: '#ffffff', label: 'RGB', x: 26, y: 30, rgb: true }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: 'ESP32-C3-MINI-1',
  defaultCode: `// Blink the on-board RGB LED and print to the Serial Monitor
void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ESP32-C3 DevKitM-1!");
}

void loop() {
  rgbLedWrite(8, 0, 0, 40);
  delay(500);
  rgbLedWrite(8, 0, 0, 0);
  delay(500);
}
`,
});

export const esp12e = espBoard({
  ...esp8266,
  type: 'esp-12e',
  name: 'ESP-12E / ESP-12F module (bare)',
  description: 'The bare SMD ESP8266 module behind NodeMCU and D1 mini boards. Power 3.3 V on VCC, tie EN high and GPIO15 low, GPIO0/2 high to boot. Blue LED on GPIO2, lit when LOW.',
  fqbn: 'tinkerfox:wasm:nodemcuv2',
  top: ['RST', 'A0', 'EN', 16, 14, 12, 13, 'VCC'],
  bottom: ['GND', 15, 2, 0, 4, 5, 3, 1],
  labels: { 3: 'RX', 1: 'TX' },
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30, activeLow: true }],
  usbPin: undefined,
  v3Pin: 'VCC',
  color: '#1f3a5a',
  module: 'ESP-12E',
  defaultCode: blink('ESP-12E', 'LED_BUILTIN', true),
});

export const wemosD1R2 = espBoard({
  ...esp8266,
  type: 'wemos-d1-r2',
  name: 'Wemos D1 R2 (ESP8266, Uno form)',
  description: 'ESP8266 on an Uno-shaped board: D0–D8 are GPIO3/1/16/5/4/14/12/13/0, D9 GPIO2, D10 GPIO15; A0 reads 0–3.2 V. Blue LED on GPIO2, lit when LOW. Logic is 3.3 V.',
  fqbn: 'tinkerfox:wasm:d1_mini',
  top: [3, 1, 16, 5, 4, 14, 12, 13, 0, 2, 15, 'GND.1'],
  bottom: ['A0', 'RST', '3V3', '5V', 'GND.2', 'GND.3', 'VIN'],
  labels: { 3: 'D0/RX', 1: 'D1/TX', 16: 'D2', 5: 'D3', 4: 'D4', 14: 'D5', 12: 'D6', 13: 'D7', 0: 'D8', 2: 'D9', 15: 'D10' },
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30, activeLow: true }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1f4fa0',
  module: 'ESP-12F',
  defaultCode: blink('D1 R2', 'LED_BUILTIN', true),
});

export const wittyCloud = espBoard({
  ...esp8266,
  type: 'witty-cloud',
  name: 'Witty Cloud (ESP-12F + RGB LED)',
  description: 'Beginner ESP8266 board with an RGB LED (red GPIO15, green GPIO12, blue GPIO13), a button on GPIO4 and an LDR on A0 (the LDR and button are not modelled here). Blue module LED on GPIO2.',
  fqbn: 'tinkerfox:wasm:d1_mini',
  top: ['A0', 'RST', 16, 14, 12, 13, 'VCC'],
  bottom: ['GND', 3, 1, 5, 4, 0, 2, 15],
  labels: { 3: 'RX', 1: 'TX' },
  leds: [
    { gpio: 15, color: '#ff3b2f', label: 'R', x: 22, y: 26 },
    { gpio: 12, color: '#3dff6a', label: 'G', x: 22, y: 46 },
    { gpio: 13, color: '#4aa8ff', label: 'B', x: 22, y: 66 },
  ],
  usbPin: undefined,
  v3Pin: 'VCC',
  color: '#2e7d32',
  module: 'ESP-12F',
  defaultCode: `// Fade through the RGB LED and print to the Serial Monitor
void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the Witty Cloud!");
}

void loop() {
  for (int pin : {15, 12, 13}) {
    analogWrite(pin, 200);
    delay(400);
    analogWrite(pin, 0);
  }
}
`,
});

export const lolinS2Mini = espBoard({
  type: 'lolin-s2-mini',
  name: 'ESP32-S2 Mini (WEMOS LOLIN S2 Mini)',
  description: 'Single-core ESP32-S2 (Wi-Fi, no Bluetooth) with native USB-OTG: Serial is the USB port. Blue LED on GPIO15; I²C on 33/35, SPI on 11/9/7; Serial1 on GPIO17 (TX) / 18 (RX).',
  fqbn: 'tinkerfox:wasm:lolin_s2_mini',
  clockHz: 240e6,
  top: ['VBUS', 'GND.1', '3V3', 'EN', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  bottom: [16, 17, 18, 21, 33, 34, 35, 36, 37, 38, 39, 40, 'GND.2'],
  adc: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  uart: [null, { tx: 17, rx: 18 }, null],
  i2c: [33, 35],
  spi: [11, 9, 7],
  leds: [{ gpio: 15, color: '#4aa3ff', label: 'IO15', x: 26, y: 30 }],
  usbPin: 'VBUS',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: 'ESP32-S2FN4R2',
  defaultCode: blink('ESP32-S2 Mini', 'LED_BUILTIN'),
});

const c6 = {
  fqbn: 'tinkerfox:wasm:esp32c6',
  clockHz: 160e6,
  adc: [0, 1, 2, 3, 4, 5, 6],
  uart: [null, { tx: 16, rx: 17 }, null] as ({ tx: number; rx: number } | null)[],
  usbPin: '5V',
  v3Pin: '3V3',
};
const rgbBlink = (chip: string, gpio: number) => `// Blink the on-board RGB LED and print to the Serial Monitor
void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ${chip}!");
}

void loop() {
  rgbLedWrite(${gpio}, 0, 40, 0);
  delay(500);
  rgbLedWrite(${gpio}, 0, 0, 0);
  delay(500);
}
`;

export const esp32C6DevKit = espBoard({
  ...c6,
  type: 'esp32-c6-devkitc',
  name: 'ESP32-C6 DevKitC-1 (WROOM-1)',
  description: 'RISC-V ESP32-C6 with Wi-Fi 6, BLE 5 and an 802.15.4 radio (Thread / Zigbee; only Wi-Fi is simulated). WS2812 RGB LED on GPIO8; I²C on 23/22, SPI on 19/20/21.',
  top: ['3V3', 'RST', 4, 5, 6, 7, 0, 1, 8, 10, 11, 2, 3, '5V', 'GND.1'],
  bottom: ['GND.2', 16, 17, 15, 23, 22, 21, 20, 19, 18, 9, 'GND.3', 13, 12, 'GND.4'],
  labels: { 16: 'TX', 17: 'RX' },
  i2c: [23, 22],
  spi: [19, 20, 21],
  leds: [{ gpio: 8, color: '#ffffff', label: 'RGB', x: 26, y: 30, rgb: true }],
  color: '#1b1b1f',
  module: 'ESP32-C6-WROOM-1',
  defaultCode: rgbBlink('ESP32-C6', 8),
});

export const esp32C6SuperMini = espBoard({
  ...c6,
  fqbn: 'tinkerfox:wasm:esp32c6_supermini',
  type: 'esp32-c6-supermini',
  name: 'ESP32-C6 SuperMini (incl. 7Semi C6 mini)',
  description: 'Thumb-size ESP32-C6 (Wi-Fi 6, BLE 5, Thread/Zigbee radio not simulated) with native USB: LED on GPIO15 and a WS2812 on GPIO8. I²C on 20/19, SPI on 22/21/23.',
  top: ['5V', 'GND', '3V3', 20, 19, 18, 15, 14],
  bottom: [16, 17, 0, 1, 2, 3, 4, 5, 6, 7],
  labels: { 16: 'TX', 17: 'RX' },
  i2c: [20, 19],
  spi: [22, 21, 23],
  hiddenPins: { IO21: { bit: 21 }, IO22: { bit: 22 }, IO23: { bit: 23 } },
  leds: [
    { gpio: 15, color: '#ffd54f', label: 'IO15', x: 22, y: 26 },
    { gpio: 8, color: '#ffffff', label: 'RGB', x: 22, y: 60, rgb: true },
  ],
  color: '#1565c0',
  module: 'ESP32-C6FH4',
  defaultCode: blink('ESP32-C6 SuperMini', 'LED_BUILTIN'),
});

export const esp32H2DevKit = espBoard({
  type: 'esp32-h2-devkitm',
  name: 'ESP32-H2 DevKitM-1',
  description: 'RISC-V ESP32-H2 for Thread / Zigbee and BLE 5 — it has no Wi-Fi radio, so WiFi.h refuses to compile (802.15.4 and BLE are not simulated). WS2812 RGB LED on GPIO8; I²C on 12/22, SPI on 25/11/10.',
  fqbn: 'tinkerfox:wasm:esp32h2',
  clockHz: 96e6,
  top: ['3V3', 'RST', 0, 1, 2, 3, 13, 14, 4, 5, 'NC', '5V', 'GND.1'],
  bottom: ['GND.2', 24, 23, 'NC.2', 'NC.3', 10, 11, 12, 22, 25, 26, 27, 8, 9, 'GND.3'],
  labels: { 24: 'TX', 23: 'RX' },
  adc: [1, 2, 3, 4, 5],
  uart: [null, { tx: 24, rx: 23 }, null],
  i2c: [12, 22],
  spi: [25, 11, 10],
  leds: [{ gpio: 8, color: '#ffffff', label: 'RGB', x: 26, y: 30, rgb: true }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: 'ESP32-H2-MINI-1',
  defaultCode: rgbBlink('ESP32-H2', 8),
});

export const arduinoNanoEsp32 = espBoard({
  type: 'arduino-nano-esp32',
  name: 'Arduino Nano ESP32 (ESP32-S3)',
  description: 'Official Nano-size ESP32-S3 board with Arduino pin numbering: D0–D13 and A0–A7 as on a classic Nano (digitalWrite(13) is the orange LED on GPIO48), LED_RED / LED_GREEN / LED_BLUE (lit LOW). Serial is USB, Serial0 is D0/D1. I²C on A4/A5, SPI on D11/D12/D13. Logic is 3.3 V.',
  fqbn: 'tinkerfox:wasm:nano_esp32',
  clockHz: 240e6,
  top: [48, '3V3', 'B0', 1, 2, 3, 4, 11, 12, 13, 14, 'VBUS', 'B1', 'GND.1', 'VIN'],
  bottom: [47, 38, 21, 18, 17, 10, 9, 8, 7, 6, 5, 'GND.2', 'RST', 44, 43],
  labels: { 48: 'D13', 1: 'A0', 2: 'A1', 3: 'A2', 4: 'A3', 11: 'A4', 12: 'A5', 13: 'A6', 14: 'A7', 47: 'D12', 38: 'D11', 21: 'D10', 18: 'D9', 17: 'D8', 10: 'D7', 9: 'D6', 8: 'D5', 7: 'D4', 6: 'D3', 5: 'D2', 44: 'D0/RX', 43: 'D1/TX' },
  adc: [1, 2, 3, 4, 11, 12, 13, 14],
  uart: [null, { tx: 43, rx: 44 }, null],
  i2c: [11, 12],
  spi: [38, 47, 48],
  leds: [
    { gpio: 48, color: '#ff9800', label: 'L', x: 22, y: 22 },
    { gpio: 46, color: '#ff3b2f', label: 'R', x: 22, y: 42, activeLow: true },
    { gpio: 0, color: '#3dff6a', label: 'G', x: 22, y: 56, activeLow: true },
    { gpio: 45, color: '#4aa8ff', label: 'B', x: 22, y: 70, activeLow: true },
  ],
  usbPin: 'VBUS',
  v3Pin: '3V3',
  color: '#00878f',
  module: 'NORA-W106',
  defaultCode: blink('Nano ESP32', 'LED_BUILTIN'),
});

export const ESP32_FAMILY = [esp32DevKitC, esp32WroverKit, wemosD1R32, esp32Cam, esp32S3DevKitC, esp32C3SuperMini, xiaoEsp32C3, nodeMcu, wemosD1Mini, esp01, lolin32, ttgoT8, esp32S3SuperMini, esp32C3DevKitM, esp12e, wemosD1R2, wittyCloud, lolinS2Mini, esp32C6DevKit, esp32C6SuperMini, esp32H2DevKit, arduinoNanoEsp32];
