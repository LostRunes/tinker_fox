// ESP32 / ESP8266 boards with built-in peripherals: on-board TFTs and OLEDs, a SIM800L / SIM7000G
// modem, a LoRa radio with GPS, and the T-HiGrow plant sensors — each wired to its GPIOs inside the board.
import type { ElecContext } from './types';
import { Resistor, VoltageSource } from '../sim/solver';
import { CLASSIC_FLASH, classic, esp8266, espBoard, pinId } from './esp32-family';
import { SSD1306 } from './modules/displays';
import { TFTController } from './modules/tft';
import { GPS, SIM800L, Transcript } from './modules/uart';
import { SX1262, SX1278 } from './modules/sensors-wave8';
import { DHT } from './modules/sensors';
import { BME280 } from './modules/bus-devices';
import { BH1750 } from './modules/sensors-i2c';
import { CameraSensor, SCENE_PROP } from './modules/cameras';

const node = (ctx: ElecContext, gpio: number) => ctx.node(pinId(gpio));
const hidden = (...gpios: number[]) => Object.fromEntries(gpios.map((g) => [pinId(g), { bit: g }]));

/** An SPI TFT wired to board GPIOs, kept across rebuilds, published as the board's view. */
function onboardTft(ctx: ElecContext, v3: string, w: number, h: number, flipY: boolean, p: { cs: number; dc: number; rst: number; sck: number; mosi: number }, ram?: { w: number; h: number; x: number; y: number }) {
  const n = { CS: node(ctx, p.cs), DC: node(ctx, p.dc), RST: node(ctx, p.rst), SCK: node(ctx, p.sck), MOSI: node(ctx, p.mosi) };
  const st = ctx.state('tft', () => ({ fb: null as Uint16Array | null }));
  const dev = new TFTController(n, ctx.node(v3), -1, w, h, flipY, { cs: 'CS', dc: 'DC', rst: 'RST', sck: 'SCK', mosi: 'MOSI' }, st.fb, ram);
  st.fb = dev.fb;
  ctx.add(dev);
  ctx.view(() => dev.snapshot());
}

/** An SSD1306 (0.96" 128×64 unless sized otherwise) on the board's I²C pins. */
function onboardOled(ctx: ElecContext, v3: string, sda: number, scl: number, size = { height: 64, width: 128, colOffset: 0 }) {
  const n = { SDA: node(ctx, sda), SCL: node(ctx, scl) };
  const dev = new SSD1306(n, ctx.node(v3), -1, 0x3c, size.height, 128, size.colOffset, size.width);
  const st = ctx.state('oled', () => ({ ram: null as Uint8Array | null }));
  if (st.ram && st.ram.length === dev.ram.length) dev.ram.set(st.ram);
  st.ram = dev.ram;
  ctx.add(dev);
  ctx.view(() => dev.snapshot());
}

const tftHello = (chip: string, w: number, h: number, init: string, include: string, ctor: string) => `// Draw on the built-in screen and print to the Serial Monitor
#include <${include}>
#include <SPI.h>
${ctor}

void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ${chip}!");
  ${init}
  tft.fillScreen(0x0000);
  tft.fillRect(10, 10, ${Math.round(w / 3)}, ${Math.round(h / 4)}, 0xF800);
  tft.setTextColor(0xFFFF);
  tft.setCursor(10, ${Math.round(h / 2)});
  tft.print("Tinker Fox");
}

void loop() {
  delay(1000);
}
`;

const oledHello = (chip: string, sda: number, scl: number) => `// Write on the built-in 0.96" OLED (SSD1306 at 0x3C)
#include <Wire.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ${chip}!");
  Wire.begin(${sda}, ${scl});
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(0, 20);
  display.print("Hello!");
  display.display();
}

void loop() {
  delay(1000);
}
`;

// ── LILYGO TTGO T-Display (ESP32 + 1.14" ST7789 135×240) ──────────────────
export const ttgoTDisplay = espBoard({
  ...classic,
  type: 'ttgo-t-display',
  name: 'LILYGO TTGO T-Display (1.14" ST7789)',
  description: 'ESP32 with a 135×240 IPS ST7789 on SPI (MOSI 19, SCLK 18, CS 5, DC 16, RST 23; backlight on GPIO4) and two buttons on GPIO0 and GPIO35 (LOW when pressed). Works with Adafruit_ST7789 (init(135, 240)) or TFT_eSPI.',
  top: ['GND.1', 'GND.2', 21, 22, 17, 2, 15, 13, 12, 'GND.3', 'GND.4', '3V3'],
  bottom: ['3V3.2', 36, 37, 38, 39, 32, 33, 25, 26, 27, 'GND.5', '5V'],
  reserved: CLASSIC_FLASH,
  i2c: [21, 22],
  spi: [19, 12, 18],
  uart: [null, null, { tx: 17, rx: 16 }],
  leds: [],
  hiddenPins: hidden(5, 16, 23, 18, 19, 4),
  buttons: [
    { gpio: 0, label: 'IO0', x: 24, y: 30 },
    { gpio: 35, label: 'IO35', x: 24, y: 72 },
  ],
  height: 104,
  screen: { kind: 'tft', x: 70, y: 22, w: 34, h: 60, pw: 135, ph: 240 },
  extra: (ctx) => onboardTft(ctx, '3V3', 135, 240, false, { cs: 5, dc: 16, rst: 23, sck: 18, mosi: 19 }, { w: 240, h: 320, x: 52, y: 40 }),
  color: '#1b1b1f',
  module: '',
  defaultCode: tftHello('T-Display', 135, 240, 'tft.init(135, 240);', 'Adafruit_ST7789.h', 'Adafruit_ST7789 tft(5, 16, 23);'),
});

// ── Waveshare ESP32-S3 1.28" round LCD (GC9A01) ────────────────────────────
export const waveshareS3Round = espBoard({
  type: 'waveshare-s3-lcd-128',
  name: 'Waveshare ESP32-S3 1.28" round LCD (GC9A01)',
  description: 'Watch-style ESP32-S3 board with a 240×240 round GC9A01 on SPI (MOSI 11, SCLK 10, CS 9, DC 8, RST 14, backlight GPIO2). The QMI8658 IMU is not modelled. Works with Adafruit_GC9A01A.',
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  top: ['5V', 'GND', '3V3', 15, 16, 17, 18, 21, 33],
  bottom: [43, 44, 1, 3, 4, 5, 6, 7, 'GND.2'],
  labels: { 43: 'TX', 44: 'RX' },
  adc: [1, 3, 4, 5, 6, 7],
  uart: [null, { tx: 17, rx: 18 }, null],
  i2c: [6, 7],
  spi: [11, 12, 10],
  leds: [],
  hiddenPins: hidden(8, 9, 10, 11, 14, 2),
  height: 110,
  screen: { kind: 'tft', x: 64, y: 24, w: 62, h: 62, pw: 240, ph: 240 },
  extra: (ctx) => onboardTft(ctx, '3V3', 240, 240, true, { cs: 9, dc: 8, rst: 14, sck: 10, mosi: 11 }),
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: '',
  defaultCode: tftHello('ESP32-S3 round LCD', 240, 240, 'tft.begin();', 'Adafruit_GC9A01A.h', 'Adafruit_GC9A01A tft(9, 8, 14);'),
});

// ── Waveshare ESP32-C6 1.47" LCD (ST7789 172×320) ──────────────────────────
export const waveshareC6Lcd = espBoard({
  type: 'waveshare-c6-lcd-147',
  name: 'ESP32-C6 1.47" LCD board (172×320 ST7789)',
  description: 'Waveshare ESP32-C6 (Wi-Fi 6, BLE 5) with a 172×320 ST7789 on SPI (MOSI 6, SCLK 7, CS 14, DC 15, RST 21, backlight GPIO22). The RGB LED and SD slot are not modelled. Works with Adafruit_ST7789 (init(172, 320)).',
  fqbn: 'tinkerfox:wasm:esp32c6',
  clockHz: 160e6,
  top: ['5V', 'GND', '3V3', 0, 1, 2, 3, 4, 5],
  bottom: [16, 17, 18, 19, 20, 23, 'GND.2'],
  labels: { 16: 'TX', 17: 'RX' },
  adc: [0, 1, 2, 3, 4, 5],
  uart: [null, { tx: 16, rx: 17 }, null],
  i2c: [23, 22],
  spi: [6, 5, 7],
  leds: [],
  hiddenPins: hidden(6, 7, 14, 15, 21, 22),
  height: 120,
  screen: { kind: 'tft', x: 66, y: 24, w: 40, h: 74, pw: 172, ph: 320 },
  extra: (ctx) => onboardTft(ctx, '3V3', 172, 320, false, { cs: 14, dc: 15, rst: 21, sck: 7, mosi: 6 }, { w: 240, h: 320, x: 34, y: 0 }),
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: '',
  defaultCode: tftHello('ESP32-C6 LCD', 172, 320, 'tft.init(172, 320);', 'Adafruit_ST7789.h', 'Adafruit_ST7789 tft(14, 15, 21);'),
});

// ── ESP8266 1.28" round TFT board ──────────────────────────────────────────
const D8266: Record<number, string> = { 16: 'D0', 5: 'D1', 4: 'D2', 0: 'D3', 2: 'D4', 14: 'D5', 12: 'D6', 13: 'D7', 15: 'D8', 3: 'RX', 1: 'TX' };
export const esp8266RoundTft = espBoard({
  ...esp8266,
  type: 'esp8266-round-tft',
  name: 'ESP8266 1.28" round TFT board (GC9A01)',
  description: 'ESP-12F "smart clock" board with a 240×240 round GC9A01 wired as in TFT_eSPI\'s ESP8266 setup: SCK D5 (GPIO14), MOSI D7 (GPIO13), CS D8 (GPIO15), DC D3 (GPIO0), RST D4 (GPIO2). Works with Adafruit_GC9A01A.',
  fqbn: 'tinkerfox:wasm:d1_mini',
  top: ['5V', 'GND', '3V3', 'A0', 16, 5, 4],
  bottom: [12, 3, 1, 'RST', 'GND.2'],
  labels: D8266,
  leds: [],
  hiddenPins: { ...esp8266.hiddenPins, ...hidden(14, 13, 15, 0, 2) },
  height: 110,
  screen: { kind: 'tft', x: 52, y: 24, w: 62, h: 62, pw: 240, ph: 240 },
  extra: (ctx) => {
    esp8266.extra(ctx);
    onboardTft(ctx, '3V3', 240, 240, true, { cs: 15, dc: 0, rst: 2, sck: 14, mosi: 13 });
  },
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: '',
  defaultCode: tftHello('ESP8266 round TFT', 240, 240, 'tft.begin();', 'Adafruit_GC9A01A.h', 'Adafruit_GC9A01A tft(15, 0, 2);'),
});

// ── ESP32 + 0.96" OLED (WEMOS Lolin32 OLED style) ──────────────────────────
export const esp32Oled = espBoard({
  ...classic,
  type: 'esp32-oled',
  name: 'ESP32D + 0.96" OLED board (WEMOS-style)',
  description: 'ESP32-WROOM board with a 128×64 SSD1306 on I²C SDA GPIO5 / SCL GPIO4 (address 0x3C) — call Wire.begin(5, 4). Works with Adafruit_SSD1306 and U8g2.',
  top: ['3V3', 'GND.1', 'EN', 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 'GND.2'],
  bottom: ['5V', 'GND.3', 23, 22, 1, 3, 21, 19, 18, 5, 17, 16, 4, 0, 2, 15],
  reserved: CLASSIC_FLASH,
  uart: [null, null, { tx: 17, rx: 16 }],
  i2c: [5, 4],
  leds: [],
  height: 110,
  screen: { kind: 'oled', x: 104, y: 28, w: 72, h: 36, pw: 128, ph: 64 },
  extra: (ctx) => onboardOled(ctx, '3V3', 5, 4),
  color: '#1b1b1f',
  module: '',
  defaultCode: oledHello('ESP32 OLED board', 5, 4),
});

// ── NodeMCU ESP8266 + 0.96" OLED (HW-364A) ─────────────────────────────────
export const nodemcuOled = espBoard({
  ...esp8266,
  type: 'nodemcu-oled',
  name: 'NodeMCU ESP8266 + 0.96" OLED board (HW-364A)',
  description: 'ESP-12F board with a 128×64 SSD1306 on I²C SDA D5 (GPIO14) / SCL D6 (GPIO12), address 0x3C — call Wire.begin(14, 12). Works with Adafruit_SSD1306 and U8g2.',
  fqbn: 'tinkerfox:wasm:nodemcuv2',
  top: ['VIN', 'GND.1', 'RST', '3V3', 'A0', 16, 5, 4],
  bottom: [0, 2, 14, 12, 13, 15, 3, 1, 'GND.2'],
  labels: D8266,
  i2c: [14, 12],
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30, activeLow: true }],
  height: 110,
  screen: { kind: 'oled', x: 100, y: 28, w: 64, h: 32, pw: 128, ph: 64 },
  extra: (ctx) => {
    esp8266.extra(ctx);
    onboardOled(ctx, '3V3', 14, 12);
  },
  usbPin: 'VIN',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: '',
  defaultCode: oledHello('NodeMCU OLED board', 14, 12),
});

// ── LILYGO T-Call / T-SIM7000G (ESP32 + cellular modem) ────────────────────
const modemBoard = (o: { type: string; name: string; description: string; modem: string; led: number }) =>
  espBoard({
    ...classic,
    type: o.type,
    name: o.name,
    description: o.description,
    top: ['3V3', 'GND.1', 36, 39, 34, 35, 32, 33, 25, 'GND.2'],
    bottom: ['5V', 'GND.3', 21, 22, 19, 18, 15, 14, 13, 2, 0, 'GND.4'],
    reserved: CLASSIC_FLASH,
    uart: [null, { tx: 27, rx: 26 }, null],
    leds: [{ gpio: o.led, color: '#4aa3ff', label: `IO${o.led}`, x: 26, y: 30 }],
    hiddenPins: hidden(26, 27, 4, 5, 23),
    props: { signal: { type: 'range', label: 'Network signal (CSQ)', default: 20, min: 0, max: 31, step: 1, unit: '' } },
    extra: (ctx, part) => {
      // The modem has its own 4 V supply from the board's regulator/battery.
      const v4 = ctx.internal();
      ctx.add(new VoltageSource(v4, -1, 4, 0.1));
      const st = ctx.state('gsm', () => ({ log: new Transcript() }));
      ctx.add(new SIM800L({ RXD: node(ctx, 27), TXD: node(ctx, 26) }, v4, -1, st.log, part.props.signal));
    },
    color: '#1b1b1f',
    module: o.modem,
    defaultCode: `// Talk to the on-board modem (Serial1: TX GPIO27, RX GPIO26)
void setup() {
  Serial.begin(115200);
  Serial1.begin(9600, SERIAL_8N1, 26, 27);
  delay(500);
  Serial1.println("AT");
}

void loop() {
  while (Serial1.available()) Serial.write(Serial1.read());
  delay(10);
}
`,
  });
export const ttgoTCall = modemBoard({
  type: 'ttgo-t-call',
  name: 'LILYGO TTGO T-Call (ESP32 + SIM800L)',
  description: 'ESP32 with an on-board SIM800L GSM/GPRS modem on Serial1 (ESP TX GPIO27 → modem RX, modem TX → GPIO26; PWRKEY 4, RST 5, POWER_ON 23 are tied active here). AT commands, calls and SMS behave as on the stand-alone SIM800L. Blue LED on GPIO13. Covers V1.3 / V1.4.',
  modem: 'SIM800L',
  led: 13,
});
export const ttgoTSim7000g = modemBoard({
  type: 'ttgo-t-sim7000g',
  name: 'LILYGO T-SIM7000G (ESP32-WROVER + SIM7000G)',
  description: 'ESP32-WROVER with an LTE-M / NB-IoT SIM7000G on Serial1 (TX GPIO27, RX GPIO26, PWRKEY 4). The modem answers the common AT set like the SIM800L model (network, SMS); LTE data and its GNSS are not simulated. LED on GPIO12; 18650 holder and solar input.',
  modem: 'SIM7000G',
  led: 12,
});

// ── LILYGO TTGO T-Beam (ESP32 + SX127x LoRa + NEO-6M GPS) ──────────────────
export const ttgoTBeam = espBoard({
  ...classic,
  type: 'ttgo-t-beam',
  name: 'LILYGO TTGO T-Beam (ESP32 + LoRa + GPS)',
  description: 'ESP32 with an SX1276/78 LoRa radio on SPI (SCK 5, MISO 19, MOSI 27, NSS 18, RST 23, DIO0 26) and a NEO-6M GPS on Serial1 (GPS TX → GPIO34, GPIO12 → GPS RX, 9600 baud). Works with the LoRa library (LoRa.setPins(18, 23, 26)) and TinyGPSPlus; packets reach every other LoRa radio on the same frequency. The AXP192 power chip is not modelled.',
  top: ['3V3', 'GND.1', 36, 39, 32, 33, 25, 35, 'GND.2'],
  bottom: ['5V', 'GND.3', 21, 22, 4, 0, 2, 13, 14, 15, 'GND.4'],
  reserved: CLASSIC_FLASH,
  spi: [27, 19, 5],
  uart: [null, { tx: 12, rx: 34 }, null],
  leds: [{ gpio: 14, color: '#ff3b2f', label: 'IO14', x: 26, y: 30 }],
  hiddenPins: hidden(5, 19, 27, 18, 23, 26, 12, 34),
  props: {
    lat: { type: 'number', label: 'GPS latitude', default: 20.2961, unit: '°' },
    lon: { type: 'number', label: 'GPS longitude', default: 85.8245, unit: '°' },
    alt: { type: 'number', label: 'GPS altitude', default: 45, unit: 'm' },
    speed: { type: 'number', label: 'GPS speed', default: 0, unit: 'km/h' },
    sats: { type: 'range', label: 'Satellites', default: 8, min: 0, max: 16, step: 1, unit: '' },
    rssi: { type: 'range', label: 'LoRa RSSI', default: -60, min: -137, max: -20, step: 1, unit: 'dBm' },
  },
  extra: (ctx, part) => {
    const v3 = ctx.node('3V3');
    ctx.add(new SX1278({ SCK: node(ctx, 5), MISO: node(ctx, 19), MOSI: node(ctx, 27), NSS: node(ctx, 18), RST: node(ctx, 23), DIO0: node(ctx, 26) }, v3, -1, part.props.rssi));
    const st = ctx.state('gps', () => ({ epoch: Math.floor(Date.now() / 1000) }));
    ctx.add(new GPS({ RX: node(ctx, 12), TX: node(ctx, 34) }, v3, -1, part.props as never, st.epoch));
  },
  color: '#1b1b1f',
  module: 'ESP32 + SX1278',
  defaultCode: `// Print GPS sentences from the on-board NEO-6M (Serial1, RX GPIO34)
void setup() {
  Serial.begin(115200);
  Serial1.begin(9600, SERIAL_8N1, 34, 12);
}

void loop() {
  while (Serial1.available()) Serial.write(Serial1.read());
  delay(10);
}
`,
});

// ── LILYGO T-HiGrow (plant monitor) ────────────────────────────────────────
export const ttgoTHiGrow = espBoard({
  ...classic,
  type: 'ttgo-t-higrow',
  name: 'LILYGO T-HiGrow plant monitor (ESP32)',
  description: 'Stake-shaped ESP32 board for pots: capacitive soil moisture on GPIO32 (wetter = lower voltage), soil salt / fertiliser on GPIO34, battery ÷ 2 on GPIO33, DHT11 on GPIO16, and a BME280 (0x77) and BH1750 (0x23) on I²C SDA 25 / SCL 26. GPIO4 powers the sensors (ignored here), button on GPIO35.',
  top: ['3V3', 'GND.1', 0, 2, 13, 14, 15, 'GND.2'],
  bottom: ['5V', 'GND.3', 17, 18, 19, 21, 22, 23, 'GND.4'],
  reserved: CLASSIC_FLASH,
  uart: [null, null, { tx: 17, rx: 18 }],
  i2c: [25, 26],
  leds: [],
  hiddenPins: hidden(32, 34, 33, 16, 25, 26, 4),
  buttons: [{ gpio: 35, label: 'IO35', x: 24, y: 70 }],
  props: {
    moisture: { type: 'range', label: 'Soil moisture', default: 40, min: 0, max: 100, step: 1, unit: '%' },
    salt: { type: 'range', label: 'Soil salt / fertiliser', default: 30, min: 0, max: 100, step: 1, unit: '%' },
    battery: { type: 'range', label: 'Battery', default: 3.9, min: 3, max: 4.2, step: 0.01, unit: 'V' },
    temperature: { type: 'range', label: 'Air temperature', default: 26, min: -10, max: 50, step: 0.5, unit: '°C' },
    humidity: { type: 'range', label: 'Air humidity', default: 55, min: 5, max: 95, step: 1, unit: '%' },
    pressure: { type: 'range', label: 'Air pressure', default: 1008, min: 900, max: 1080, step: 1, unit: 'hPa' },
    lux: { type: 'range', label: 'Light', default: 800, min: 0, max: 50_000, step: 10, unit: 'lx' },
  },
  extra: (ctx, part) => {
    const p = part.props;
    const v3 = ctx.node('3V3');
    // Capacitive probe: ≈ 2.6 V dry → 1.2 V wet; salt probe rises with conductivity.
    ctx.add(new VoltageSource(node(ctx, 32), -1, 2.6 - 0.014 * p.moisture, 1000));
    ctx.add(new VoltageSource(node(ctx, 34), -1, 0.1 + 0.025 * p.salt, 1000));
    ctx.add(new VoltageSource(node(ctx, 33), -1, p.battery / 2, 1000));
    ctx.add(new DHT({ DATA: node(ctx, 16) }, v3, -1, 'dht11', p.temperature, p.humidity));
    const bus = { SDA: node(ctx, 25), SCL: node(ctx, 26) };
    ctx.add(new BME280(bus, v3, -1, 0x77, p.temperature, p.pressure, p.humidity));
    ctx.add(new BH1750(bus, v3, -1, 0x23, p.lux));
    ctx.add(new Resistor(node(ctx, 4), -1, 1e6));
  },
  color: '#2e7d32',
  module: 'ESP32',
  defaultCode: `// Read the T-HiGrow soil and battery sensors
void setup() {
  Serial.begin(115200);
}

void loop() {
  Serial.printf("soil %d mV, salt %d mV, battery %.2f V\\n", analogReadMilliVolts(32), analogReadMilliVolts(34), analogReadMilliVolts(33) * 2 / 1000.0);
  delay(1000);
}
`,
});

// ── ESP8266 weather-station board (IoT dev kit) ────────────────────────────
export const esp8266WeatherStation = espBoard({
  ...esp8266,
  type: 'esp8266-weather-station',
  name: 'ESP8266 weather-station dev board (IoT kit)',
  description: 'All-in-one ESP-12F learning board: a 0.96" SSD1306 OLED (0x3C) and a BME280 (0x76) on I²C SDA D2 (GPIO4) / SCL D1 (GPIO5), a DHT11 hygrometer on D5 (GPIO14) and a light sensor (LDR divider) on A0 — brighter reads higher. Blue LED on GPIO2 (lit LOW). Set the weather in the inspector.',
  fqbn: 'tinkerfox:wasm:nodemcuv2',
  top: ['VIN', 'GND.1', 'RST', '3V3', 'A0', 16, 0],
  bottom: [2, 12, 13, 15, 3, 1, 'GND.2'],
  labels: D8266,
  i2c: [4, 5],
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30, activeLow: true }],
  hiddenPins: { ...esp8266.hiddenPins, ...hidden(4, 5, 14) },
  height: 116,
  screen: { kind: 'oled', x: 100, y: 28, w: 64, h: 32, pw: 128, ph: 64 },
  props: {
    temperature: { type: 'range', label: 'Temperature', default: 24, min: -10, max: 50, step: 0.5, unit: '°C' },
    humidity: { type: 'range', label: 'Humidity', default: 60, min: 5, max: 95, step: 1, unit: '%' },
    pressure: { type: 'range', label: 'Air pressure', default: 1012, min: 900, max: 1080, step: 1, unit: 'hPa' },
    lux: { type: 'range', label: 'Light', default: 300, min: 1, max: 20_000, step: 1, unit: 'lx' },
  },
  extra: (ctx, part) => {
    esp8266.extra(ctx);
    const p = part.props;
    const v3 = ctx.node('3V3');
    onboardOled(ctx, '3V3', 4, 5);
    const bus = { SDA: node(ctx, 4), SCL: node(ctx, 5) };
    ctx.add(new BME280(bus, v3, -1, 0x76, p.temperature, p.pressure, p.humidity));
    ctx.add(new DHT({ DATA: node(ctx, 14) }, v3, -1, 'dht11', p.temperature, p.humidity));
    // LDR (≈ 10 kΩ at 10 lx, γ 0.7) from 3V3 to A0, 10 kΩ to GND.
    ctx.add(new Resistor(v3, ctx.node('A0'), 10_000 * Math.pow(10 / Math.max(1, p.lux), 0.7)));
    ctx.add(new Resistor(ctx.node('A0'), -1, 10_000));
  },
  usbPin: 'VIN',
  v3Pin: '3V3',
  color: '#0d47a1',
  module: '',
  defaultCode: `// Weather station: BME280 + DHT11 + light on the OLED and the Serial Monitor
#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_BME280.h>
#include <DHT.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_BME280 bme;
DHT dht(14, DHT11);

void setup() {
  Serial.begin(115200);
  Wire.begin(4, 5);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
  bme.begin(0x76);
  dht.begin();
}

void loop() {
  float t = bme.readTemperature();
  float p = bme.readPressure() / 100;
  float h = dht.readHumidity();
  int light = analogRead(A0);
  display.clearDisplay();
  display.setCursor(0, 0);
  display.printf("%.1f C\\n%.0f hPa\\n%.0f %%RH\\nlight %d", t, p, h, light);
  display.display();
  Serial.printf("t=%.1f p=%.0f h=%.0f light=%d\\n", t, p, h, light);
  delay(2000);
}
`,
});

// ── ESP32-S3 camera dev board (Freenove ESP32-S3-WROOM CAM style, N16R8) ───
export const esp32S3Cam = espBoard({
  type: 'esp32-s3-cam',
  name: 'ESP32-S3 camera dev board (N16R8, OV2640 / OV3660 / OV5640)',
  description:
    'ESP32-S3-WROOM-1 N16R8 with a DVP camera, microSD and an LED on GPIO2. The camera follows the Freenove ESP32-S3 CAM map (SIOD 4, SIOC 5, XCLK 15, Y9–Y2 16/17/18/12/10/8/9/11, VSYNC 6, HREF 7, PCLK 13, no PWDN/RESET): esp_camera_fb_get() returns real frames of the scene chosen in the inspector. Pick the sensor fitted (OV2640, OV3660 or OV5640).',
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  top: ['3V3', 'GND.1', 1, 3, 14, 21, 47, 48, 45, 0, 35, 36, 37, 38, 39, 40, 41, 42],
  bottom: ['5V', 'GND.2', 43, 44, 19, 20, 46, 'GND.3'],
  labels: { 43: 'TX', 44: 'RX' },
  adc: [1, 3, 14],
  uart: [null, { tx: 43, rx: 44 }, null],
  i2c: [41, 42],
  spi: [38, 40, 39],
  leds: [{ gpio: 2, color: '#4aa3ff', label: 'IO2', x: 26, y: 30 }],
  hiddenPins: hidden(2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18),
  props: {
    model: { type: 'select', label: 'Camera sensor', default: 'ov2640', options: ['ov2640', 'ov3660', 'ov5640'].map((m) => ({ value: m, label: m.toUpperCase() })) },
    scene: SCENE_PROP,
  },
  extra: (ctx, part) => {
    const n = { SIOD: node(ctx, 4), SIOC: node(ctx, 5) };
    ctx.add(new CameraSensor(n, ctx.node('3V3'), -1, String(part.props.model), part.props.scene, { sda: 'SIOD', scl: 'SIOC' }));
  },
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: 'ESP32-S3 · CAM',
  defaultCode: `// Grab a JPEG frame every second and print its size
#include "esp_camera.h"

void setup() {
  Serial.begin(115200);
  camera_config_t c = {};
  c.pin_pwdn = -1; c.pin_reset = -1; c.pin_xclk = 15;
  c.pin_sccb_sda = 4; c.pin_sccb_scl = 5;
  c.pin_d7 = 16; c.pin_d6 = 17; c.pin_d5 = 18; c.pin_d4 = 12;
  c.pin_d3 = 10; c.pin_d2 = 8; c.pin_d1 = 9; c.pin_d0 = 11;
  c.pin_vsync = 6; c.pin_href = 7; c.pin_pclk = 13;
  c.xclk_freq_hz = 20000000;
  c.pixel_format = PIXFORMAT_JPEG;
  c.frame_size = FRAMESIZE_VGA;
  c.jpeg_quality = 12;
  c.fb_count = 2;
  if (esp_camera_init(&c) != ESP_OK) {
    Serial.println("Camera init failed");
    return;
  }
  Serial.println("Camera ready");
}

void loop() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (fb) {
    Serial.printf("%ux%u JPEG, %u bytes\\n", fb->width, fb->height, fb->len);
    esp_camera_fb_return(fb);
  }
  delay(1000);
}
`,
});

// ── LILYGO T-QT Pro (ESP32-S3, 0.85" 128×128 GC9107) ───────────────────────
export const lilygoTQtPro = espBoard({
  type: 'lilygo-t-qt-pro',
  name: 'LILYGO T-QT Pro (ESP32-S3, 0.85" LCD)',
  description: 'Keychain-size ESP32-S3 with a 0.85" 128×128 GC9107 IPS screen on SPI (MOSI 2, SCLK 3, CS 5, DC 6, RST 1; backlight GPIO10) and two buttons on GPIO0 and GPIO47 (LOW when pressed). The panel answers the ST7735 command set: Adafruit_ST7735 with initR(INITR_144GREENTAB) lines up with it (TFT_eSPI works too).',
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  top: ['5V', 'GND.1', '3V3', 43, 44, 18, 17, 16],
  bottom: ['GND.2', 33, 34, 35, 36, 37, 38, 39, 40],
  labels: { 43: 'TX', 44: 'RX' },
  adc: [16, 17, 18],
  uart: [null, { tx: 43, rx: 44 }, null],
  i2c: [17, 18],
  spi: [2, 4, 3],
  leds: [],
  hiddenPins: hidden(1, 2, 3, 5, 6, 10),
  buttons: [
    { gpio: 0, label: 'IO0', x: 24, y: 30 },
    { gpio: 47, label: 'IO47', x: 24, y: 72 },
  ],
  height: 104,
  screen: { kind: 'tft', x: 70, y: 24, w: 56, h: 56, pw: 128, ph: 128 },
  extra: (ctx) => onboardTft(ctx, '3V3', 128, 128, false, { cs: 5, dc: 6, rst: 1, sck: 3, mosi: 2 }, { w: 132, h: 162, x: 2, y: 3 }),
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: '',
  defaultCode: tftHello('T-QT Pro', 128, 128, 'SPI.begin(3, -1, 2, 5);\n  tft.initR(INITR_144GREENTAB);', 'Adafruit_ST7735.h', 'Adafruit_ST7735 tft(5, 6, 1);'),
});

// ── Heltec WiFi LoRa 32 V3 / Wireless Stick V3 (ESP32-S3 + SX1262) ─────────
const HELTEC_LORA = 'SX1262 on SPI (NSS 8, SCK 9, MOSI 10, MISO 11, RST 12, BUSY 13, DIO1 14) — RadioLib: SX1262 radio = new Module(8, 14, 12, 13), after SPI.begin(9, 11, 10, 8)';
const heltecLoraCode = (chip: string, oled: boolean) => `// Send a LoRa packet every two seconds with RadioLib${oled ? ' and show the count on the OLED' : ''}
#include <RadioLib.h>
${oled ? '#include <Wire.h>\n#include <Adafruit_SSD1306.h>\n' : ''}
SX1262 radio = new Module(8, 14, 12, 13);
${oled ? 'Adafruit_SSD1306 display(128, 64, &Wire, -1);\n' : ''}int count = 0;

void setup() {
  Serial.begin(115200);
  Serial.println("Hello from the ${chip}!");
  SPI.begin(9, 11, 10, 8);
  int state = radio.begin(868.0);
  Serial.println(state == RADIOLIB_ERR_NONE ? "LoRa ready" : "LoRa failed");
${oled ? '  Wire.begin(17, 18);\n  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);\n  display.setTextColor(SSD1306_WHITE);\n' : ''}}

void loop() {
  String msg = "hello #" + String(count++);
  radio.transmit(msg);
  Serial.println("sent " + msg);
${oled ? '  display.clearDisplay();\n  display.setTextSize(2);\n  display.setCursor(0, 20);\n  display.print(msg);\n  display.display();\n' : ''}  delay(2000);
}
`;
const heltecBase = {
  fqbn: 'tinkerfox:wasm:esp32s3',
  clockHz: 240e6,
  top: ['5V', 'GND.1', '3V3', 7, 6, 5, 4, 3, 2, 1, 38, 39, 40, 41, 42, 45, 46],
  bottom: ['GND.2', 44, 43, 0, 19, 20, 26, 48, 47, 33, 34, 37],
  labels: { 43: 'TX', 44: 'RX' },
  adc: [1, 2, 3, 4, 5, 6, 7],
  uart: [null, { tx: 43, rx: 44 }, null],
  i2c: [17, 18] as [number, number],
  spi: [10, 11, 9] as [number, number, number],
  leds: [{ gpio: 35, color: '#ffffff', label: 'LED', x: 26, y: 30 }],
  usbPin: '5V',
  v3Pin: '3V3',
  color: '#1b1b1f',
  module: '',
  props: { rssi: { type: 'range' as const, label: 'LoRa RSSI', default: -60, min: -137, max: -20, step: 1, unit: 'dBm' } },
};
const heltecRadio = (ctx: ElecContext, rssi: number) =>
  ctx.add(new SX1262({ NSS: node(ctx, 8), SCK: node(ctx, 9), MOSI: node(ctx, 10), MISO: node(ctx, 11), RST: node(ctx, 12), BUSY: node(ctx, 13), DIO1: node(ctx, 14) }, ctx.node('3V3'), -1, rssi));

export const heltecLora32V3 = espBoard({
  ...heltecBase,
  type: 'heltec-wifi-lora-32-v3',
  name: 'Heltec WiFi LoRa 32 V3 (ESP32-S3 + SX1262 + 0.96" OLED)',
  description: `Meshtastic favourite: ESP32-S3 with an ${HELTEC_LORA}. The 128×64 SSD1306 OLED is on I²C SDA 17 / SCL 18 (0x3C; Wire.begin(17, 18)); LED on GPIO35, PRG button on GPIO0. Packets reach every other LoRa radio (SX127x or SX126x) on the same frequency, SF, bandwidth and sync word. Vext (GPIO36) and the battery ADC are not modelled.`,
  hiddenPins: hidden(8, 9, 10, 11, 12, 13, 14, 17, 18, 21, 35, 36),
  height: 110,
  screen: { kind: 'oled', x: 104, y: 28, w: 72, h: 36, pw: 128, ph: 64 },
  extra: (ctx, part) => {
    heltecRadio(ctx, part.props.rssi);
    onboardOled(ctx, '3V3', 17, 18);
  },
  defaultCode: heltecLoraCode('Heltec LoRa 32 V3', true),
});

export const heltecWirelessStickV3 = espBoard({
  ...heltecBase,
  type: 'heltec-wireless-stick-v3',
  name: 'Heltec Wireless Stick V3 (ESP32-S3 + SX1262 + 0.49" OLED)',
  description: `Stick-shaped ESP32-S3 LoRa node with an ${HELTEC_LORA}. A tiny 64×32 SSD1306 (0.49", I²C SDA 17 / SCL 18, 0x3C, columns 32–95 of the controller — U8g2's 64x32 driver handles the offset); LED on GPIO35.`,
  hiddenPins: hidden(8, 9, 10, 11, 12, 13, 14, 17, 18, 21, 35, 36),
  height: 100,
  screen: { kind: 'oled', x: 110, y: 30, w: 48, h: 24, pw: 64, ph: 32 },
  extra: (ctx, part) => {
    heltecRadio(ctx, part.props.rssi);
    onboardOled(ctx, '3V3', 17, 18, { height: 32, width: 64, colOffset: 32 });
  },
  defaultCode: heltecLoraCode('Heltec Wireless Stick V3', false),
});

export const heltecWirelessStickLiteV3 = espBoard({
  ...heltecBase,
  type: 'heltec-wireless-stick-lite-v3',
  name: 'Heltec Wireless Stick Lite V3 (ESP32-S3 + SX1262)',
  description: `The screenless Wireless Stick: ESP32-S3 with an ${HELTEC_LORA}. LED on GPIO35.`,
  hiddenPins: hidden(8, 9, 10, 11, 12, 13, 14, 35),
  extra: (ctx, part) => heltecRadio(ctx, part.props.rssi),
  defaultCode: heltecLoraCode('Heltec Wireless Stick Lite V3', false),
});

export const ESP32_COMPOSITE = [ttgoTDisplay, waveshareS3Round, waveshareC6Lcd, esp8266RoundTft, esp32Oled, nodemcuOled, ttgoTCall, ttgoTSim7000g, ttgoTBeam, ttgoTHiGrow, heltecLora32V3, heltecWirelessStickV3, heltecWirelessStickLiteV3, lilygoTQtPro, esp8266WeatherStation, esp32S3Cam];
