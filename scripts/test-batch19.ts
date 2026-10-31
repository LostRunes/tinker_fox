// Batch 19: I²S on the ESP32 — MAX98357A (legacy driver/i2s.h), PCM5102A and CS4344 (ESP_I2S), INMP441 microphone.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const esp = (build: Build, code: string, seconds: number, window?: number) =>
  measure(circuit((add, wire) => { add('b', 'esp32-devkitc'); build(add, wire); }, { b: code }), seconds, window);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '';

const LEGACY_TONE = (hz: number) => `#include <driver/i2s.h>
const int RATE = 16000;
int16_t buf[2 * 256];
float phase = 0;
void setup(){
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX);
  cfg.sample_rate = RATE;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  cfg.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
  cfg.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  cfg.dma_buf_count = 8; cfg.dma_buf_len = 64;
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_pin_config_t pins = {};
  pins.bck_io_num = 26; pins.ws_io_num = 25; pins.data_out_num = 22; pins.data_in_num = I2S_PIN_NO_CHANGE;
  i2s_set_pin(I2S_NUM_0, &pins);
}
void loop(){
  for (int i = 0; i < 256; i++) { int16_t v = 16000 * sin(phase); phase += 2 * PI * ${hz} / RATE; buf[2 * i] = v; buf[2 * i + 1] = v; }
  size_t w; i2s_write(I2S_NUM_0, buf, sizeof buf, &w, portMAX_DELAY);
}`;

{
  const r = await esp((add, wire) => {
    add('amp', 'max98357a');
    add('spk', 'speaker', { impedance: '8' });
    wire('amp:VIN', 'b:5V');
    wire('amp:GND', 'b:GND.1');
    wire('amp:BCLK', 'b:IO26');
    wire('amp:LRC', 'b:IO25');
    wire('amp:DIN', 'b:IO22');
    wire('amp:OUT+', 'spk:+');
    wire('amp:OUT-', 'spk:-');
  }, LEGACY_TONE(1000), 0.3, 0.1);
  check('MAX98357A plays a 1 kHz I²S tone on the speaker (Hz)', r('spk', 'voltageFreq'), 1000, 30);
  check('MAX98357A drives the speaker (W)', r('spk', 'power') > 0.05 ? 'loud' : String(r('spk', 'power')), 'loud');
}

const ESPI2S_TONE = (hz: number) => `#include <ESP_I2S.h>
I2SClass i2s;
int16_t buf[2 * 256];
float phase = 0;
void setup(){ i2s.setPins(26, 25, 22); i2s.begin(I2S_MODE_STD, 16000, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO); }
void loop(){ for (int i = 0; i < 256; i++) { int16_t v = 16384 * sin(phase); phase += 2 * PI * ${hz} / 16000; buf[2 * i] = v; buf[2 * i + 1] = 0; }
  i2s.write((uint8_t *)buf, sizeof buf); }`;

for (const [type, pins, out, rms, avg] of [
  ['pcm5102a', { VIN: '5V', GND: 'GND.1', BCK: 'IO26', LCK: 'IO25', DIN: 'IO22', SCK: 'GND.2' }, 'L', 0.5 * 2.1, 0],
  ['cs4344', { VA: '5V', GND: 'GND.1', SCLK: 'IO26', LRCK: 'IO25', SDIN: 'IO22' }, 'L', (0.5 * 0.275 * 5) / Math.SQRT2, 2.5],
] as const) {
  const r = await esp((add, wire) => {
    add('dac', type);
    add('scope', 'oscilloscope', { timeDiv: '0.001', trigLevel: avg });
    add('dmm', 'multimeter');
    for (const [p, q] of Object.entries(pins)) wire(`dac:${p}`, `b:${q}`);
    wire('scope:CH1', `dac:${out}`);
    wire('scope:GND', 'b:GND.1');
    wire('dmm:V', `dac:${out}`);
    wire('dmm:COM', 'b:GND.1');
  }, ESPI2S_TONE(440), 0.3, 0.1);
  check(`${type}: left output follows a 440 Hz tone (Hz)`, r('scope', 'ch1Freq'), 440, 15);
  const ac = Math.sqrt(Math.max(0, r('dmm', 'v2') - r('dmm', 'v') ** 2));
  check(`${type}: half-scale amplitude (V rms)`, ac, rms, rms * 0.06);
  check(`${type}: output centre (V)`, r('dmm', 'v'), avg, 0.05);
}

{
  const r = await esp((add, wire) => {
    add('mic', 'inmp441', { hz: 1000, spl: 94 });
    wire('mic:VDD', 'b:3V3');
    wire('mic:GND', 'b:GND.1');
    wire('mic:SCK', 'b:IO32');
    wire('mic:WS', 'b:IO25');
    wire('mic:SD', 'b:IO33');
    wire('mic:L/R', 'b:GND.2');
  }, `#include <driver/i2s.h>
int32_t buf[2 * 512];
void setup(){ Serial.begin(115200);
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX); cfg.sample_rate = 16000; cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  cfg.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT; cfg.communication_format = I2S_COMM_FORMAT_STAND_I2S; cfg.dma_buf_count = 4; cfg.dma_buf_len = 256;
  i2s_driver_install(I2S_NUM_0, &cfg, 0, NULL);
  i2s_pin_config_t pins = {}; pins.bck_io_num = 32; pins.ws_io_num = 25; pins.data_out_num = I2S_PIN_NO_CHANGE; pins.data_in_num = 33;
  i2s_set_pin(I2S_NUM_0, &pins);
  size_t got; i2s_read(I2S_NUM_0, buf, sizeof buf, &got, portMAX_DELAY);
  int cross = 0; long peak = 0; long rightPeak = 0;
  for (int i = 1; i < 512; i++) { long a = buf[2 * (i - 1)] >> 8, b = buf[2 * i] >> 8; if (a < 0 && b >= 0) cross++; if (labs(b) > peak) peak = labs(b); if (labs(buf[2 * i + 1]) > rightPeak) rightPeak = labs(buf[2 * i + 1]); }
  Serial.print(got); Serial.print(' '); Serial.print(cross * 16000 / 512); Serial.print(' '); Serial.print(peak); Serial.print(' '); Serial.println(rightPeak); }
void loop(){ delay(50); }`, 0.2);
  const [got, hz, peak, right] = lastLine(r).split(' ').map(Number);
  check('INMP441: bytes read', got, 4096);
  check('INMP441: hears the 1 kHz tone (Hz from zero crossings)', hz, 1000, 40);
  check('INMP441: 94 dB SPL is −26 dBFS (24-bit peak)', peak, Math.round(0x7fffff * Math.pow(10, -26 / 20)), 3000);
  check('INMP441: L/R low leaves the right slot empty', right, 0);
}

finish('batch 19');
