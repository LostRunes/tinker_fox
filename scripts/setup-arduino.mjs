// Downloads arduino-cli into tools/arduino-cli and installs the board cores the
// simulator needs. Everything lives inside the project so it can be bundled.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, createWriteStream, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const root = resolve(import.meta.dirname, '..');
const toolsDir = join(root, 'tools');
const cliDir = join(toolsDir, 'arduino-cli');
const dataDir = join(toolsDir, 'arduino-data');
const isWin = process.platform === 'win32';
const exe = join(cliDir, isWin ? 'arduino-cli.exe' : 'arduino-cli');

/** Third-party board-package indexes. */
const BOARD_URLS = [
  'http://drazzy.com/package_drazzy.com_index.json', // ATTinyCore
  'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json', // Raspberry Pi Pico
  'https://espressif.github.io/arduino-esp32/package_esp32_index.json', // ESP32
  'https://mcudude.github.io/MiniCore/package_MCUdude_MiniCore_index.json', // ATmega8 and friends
  'https://mcudude.github.io/MightyCore/package_MCUdude_MightyCore_index.json', // ATmega16/32 (DIP-40)
  'https://mcudude.github.io/MegaCore/package_MCUdude_MegaCore_index.json', // ATmega128
];
/** Board cores; the large ESP32 core installs only with --esp32. */
const CORES = ['arduino:avr', 'ATTinyCore:avr', 'MiniCore:avr', 'MightyCore:avr', 'MegaCore:avr', 'rp2040:rp2040', ...(process.argv.includes('--esp32') ? ['esp32:esp32'] : [])];
/** Popular libraries bundled so sketches compile offline. */
const LIBRARIES = [
  'Servo',
  'Stepper',
  'AccelStepper',
  'LiquidCrystal',
  'LiquidCrystal I2C',
  'Adafruit GFX Library',
  'Adafruit SSD1306',
  'Adafruit BusIO',
  'Adafruit Unified Sensor',
  'DHT sensor library',
  'Adafruit NeoPixel',
  'LedControl',
  'TM1637',
  'Keypad',
  'RTClib',
  'MPU6050',
  'OneWire',
  'DallasTemperature',
  'IRremote',
  'Adafruit BMP280 Library',
  'HX711',
  'NewPing',
  'Adafruit PWM Servo Driver Library',
  'Adafruit ADS1X15',
  'Adafruit SH110X',
  'Adafruit ST7735 and ST7789 Library',
  'Adafruit ILI9341',
  'U8g2',
  'TinyGPSPlus',
  'DFRobotDFPlayerMini',
  'MFRC522',
  'RF24',
  'SD',
  'Adafruit INA219',
  'SparkFun MAX3010x Pulse and Proximity Sensor Library',
  'BH1750',
  'Adafruit AHTX0',
  'Adafruit SHT31 Library',
  'Adafruit MCP9808 Library',
  'Adafruit MLX90614 Library',
  'Adafruit ADXL345',
  'Adafruit HMC5883 Unified',
  'QMC5883LCompass',
  'INA226',
  'MAX6675 library',
  'Adafruit BME280 Library',
  'Adafruit BMP085 Library',
  'VL53L0X',
  'Encoder',
  'ArduinoJson',
  'PubSubClient',
  'Adafruit TSL2561',
  'Adafruit VEML7700 Library',
  'Adafruit TCS34725',
  'Adafruit MPR121',
  'Adafruit SGP30 Sensor',
  'Adafruit LIS3DH',
  'MPU9250',
  'MS5611',
  'Adafruit BMP3XX Library',
  'Adafruit MAX31865 library',
  'TM1638plus',
  'SevSeg',
  'Adafruit SHT4x Library',
  'Adafruit MPL3115A2 Library',
  'SparkFun MMA8452Q Accelerometer',
  'Adafruit LSM303 Accel',
  'Adafruit LSM303DLH Mag',
  'L3G',
  'DFRobot_ITG3200',
  'INA3221_RT',
  'MAX30100lib',
  'Adafruit_VL6180X',
  'DFRobot_BMI160',
  'Adafruit LSM6DS',
  'Adafruit MLX90393',
  'DFRobot_ENS160',
  'Adafruit MCP3008',
  'Adafruit MCP4725',
  'Adafruit MCP23017 Arduino Library',
  'PCF8574',
  'PCF8575',
  'PCF8591',
  'MCP_DAC',
  'X9C10X',
  'ADS1118 library',
  'CD74HC4067',
  'I2C_EEPROM',
  'SPIMemory',
  'Rtc by Makuna',
  'Adafruit MAX31855 library',
  'AS5600',
  'Adafruit BME680 Library',
  'Sensirion I2C SCD4x',
  'MH-Z19',
  'PMS Library',
  'Adafruit BNO055',
  'SparkFun 9DoF IMU Breakout - ICM 20948 - Arduino Library',
  'Adafruit LED Backpack Library',
  'Adafruit PCD8544 Nokia 5110 LCD library',
  'Adafruit PN532',
  'Radio',
  'rc-switch',
  'PZEM004Tv30',
  'Adafruit DotStar',
  'Adafruit APDS9960 Library',
  'Adafruit Fingerprint Sensor Library',
  'MKE_S17_AGS10',
  'LoRa',
  'Adafruit GC9A01A',
  'GxEPD2',
  'TFT_22_ILI9225',
  'SmartRC-CC1101-Driver-Lib@2.5.7',
  'Adafruit RGB LCD Shield Library',
  'Adafruit Motor Shield library',
  'Adafruit Motor Shield V2 Library',
  'CAN',
  'Adafruit DRV2605 Library',
  'Bitcraze PMW3901',
  'SparkFun AS726X',
  'Adafruit VS1053 Library',
  'MCUFRIEND_kbv',
  'XPT2046_Touchscreen',
  'Ethernet',
  'DMD2',
  'Arduino_LSM6DSOX',
  'RadioLib',
  'WiFiEsp',
  'Ch376msc',
  'EtherCard',
  'USB Host Shield Library 2.0',
  'Keyboard',
  'Mouse',
];

function assetName() {
  const arch = process.arch === 'arm64' ? 'ARM64' : '64bit';
  if (isWin) return `arduino-cli_latest_Windows_${arch}.zip`;
  if (process.platform === 'darwin') return `arduino-cli_latest_macOS_${arch}.tar.gz`;
  return `arduino-cli_latest_Linux_${arch}.tar.gz`;
}

async function download() {
  const name = assetName();
  console.log(`Downloading ${name}…`);
  mkdirSync(cliDir, { recursive: true });
  const archive = join(cliDir, name);
  const res = await fetch(`https://downloads.arduino.cc/arduino-cli/${name}`);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(archive));
  execFileSync(isWin ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', archive, '-C', cliDir], { stdio: 'inherit' });
  rmSync(archive);
}

function cli(...args) {
  execFileSync(exe, ['--config-file', join(toolsDir, 'arduino-cli.yaml'), ...args], { stdio: 'inherit' });
}

/** Network steps retry, because some hosts (github.com) drop connections intermittently. */
function cliRetry(...args) {
  for (let attempt = 1; ; attempt++) {
    try {
      return cli(...args);
    } catch (e) {
      if (attempt >= 5) throw e;
      console.log(`Retrying (${attempt}/4): arduino-cli ${args.join(' ')}`);
    }
  }
}

/** Zig (clang + libc++ for wasm32-wasi) builds sketches for the API-level boards (ESP32, ESP8266…). */
const ZIG = {
  version: '0.15.2',
  win32: ['zig-x86_64-windows-0.15.2.zip', '3a0ed1e8799a2f8ce2a6e6290a9ff22e6906f8227865911fb7ddedc3cc14cb0c'],
};
const zigDir = join(toolsDir, 'zig');

async function downloadZig() {
  const entry = ZIG[process.platform];
  if (!entry) {
    console.log(`No bundled Zig for ${process.platform}; install Zig ${ZIG.version} into tools/zig manually.`);
    return;
  }
  const [name, sha256] = entry;
  console.log(`Downloading ${name}…`);
  mkdirSync(toolsDir, { recursive: true });
  const archive = join(toolsDir, name);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`https://ziglang.org/download/${ZIG.version}/${name}`);
      if (!res.ok) throw new Error(`Zig download failed: HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(archive));
      break;
    } catch (e) {
      if (attempt >= 5) throw e;
      console.log(`Retrying Zig download (${attempt}/4): ${e.cause?.code ?? e.message}`);
    }
  }
  const hash = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (hash !== sha256) throw new Error(`Zig checksum mismatch: ${hash}`);
  execFileSync(isWin ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', archive, '-C', toolsDir], { stdio: 'inherit' });
  rmSync(archive);
  // tools/zig points at the versioned folder (renaming it right after extraction often fails
  // while antivirus scanners hold the new files).
  symlinkSync(join(toolsDir, name.replace(/\.(zip|tar\.xz)$/, '')), zigDir, 'junction');
}

/**
 * SDCC compiles plain-C programs for the 8051 and STM8 parts. Only snapshot builds come as portable archives,
 * so the newest one is found through SourceForge's RSS feed.
 */
const SDCC_FEEDS = {
  win32: 'x86_64-w64-mingw32',
  linux: 'amd64-unknown-linux2.5',
  darwin: 'x86_64-apple-macosx',
};
const sdccDir = join(toolsDir, 'sdcc');

async function downloadSdcc() {
  const feed = SDCC_FEEDS[process.platform];
  if (!feed) {
    console.log(`No SDCC download for ${process.platform}; install SDCC into tools/sdcc manually.`);
    return;
  }
  const rss = await (await fetch(`https://sourceforge.net/projects/sdcc/rss?path=/snapshot_builds/${feed}`)).text();
  const url = /<link>(https:\/\/sourceforge\.net\/projects\/sdcc\/files\/snapshot_builds\/[^<]+\.(?:zip|tar\.bz2)\/download)<\/link>/.exec(rss)?.[1];
  if (!url) {
    console.log('Could not find an SDCC snapshot; 8051/STM8 programs will not compile until SDCC is in tools/sdcc.');
    return;
  }
  const archive = join(toolsDir, isWin ? 'sdcc.zip' : 'sdcc.tar.bz2');
  console.log(`Downloading ${url.split('/').slice(-2, -1)[0]}…`);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`SDCC download failed: HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(archive));
      break;
    } catch (e) {
      if (attempt >= 5) throw e;
      console.log(`Retrying SDCC download (${attempt}/4): ${e.cause?.code ?? e.message}`);
    }
  }
  // The archives hold a top-level sdcc/ folder.
  execFileSync(isWin ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', archive, '-C', toolsDir], { stdio: 'inherit' });
  rmSync(archive);
}

if (!existsSync(join(zigDir, isWin ? 'zig.exe' : 'zig'))) await downloadZig();
if (!existsSync(join(sdccDir, 'bin', isWin ? 'sdcc.exe' : 'sdcc'))) await downloadSdcc();
if (!existsSync(exe)) await download();

writeFileSync(
  join(toolsDir, 'arduino-cli.yaml'),
  `directories:\n  data: ${JSON.stringify(dataDir)}\n  downloads: ${JSON.stringify(join(dataDir, 'staging'))}\n  user: ${JSON.stringify(join(dataDir, 'user'))}\n` +
    `board_manager:\n  additional_urls:\n${BOARD_URLS.map((u) => `    - ${u}\n`).join('')}` +
    `network:\n  connection_timeout: 600s\n`,
);

// Tinker Fox's own platform (boards built to WebAssembly) lives in the repo; arduino-cli finds it
// through a directory junction in the sketchbook's hardware folder.
const platformLink = join(dataDir, 'user', 'hardware', 'tinkerfox', 'wasm');
if (!existsSync(platformLink)) {
  mkdirSync(join(platformLink, '..'), { recursive: true });
  symlinkSync(join(root, 'platform', 'tinkerfox-wasm'), platformLink, 'junction');
}

cliRetry('core', 'update-index');
for (const core of CORES) cliRetry('core', 'install', core);
cliRetry('lib', 'update-index');
for (const lib of LIBRARIES) cliRetry('lib', 'install', lib);
// Downloaded core archives are no longer needed once installed.
rmSync(join(dataDir, 'staging'), { recursive: true, force: true });
console.log('arduino-cli ready.');
