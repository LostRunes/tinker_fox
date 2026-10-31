// Batch 19: I²S audio — MAX98357A class-D amplifier, PCM5102A and CS4344 stereo DACs (outputs), and the
// INMP441 MEMS microphone (input). Boards send and receive sample blocks over the HAL; these play them
// out sample by sample on their analog pins, or synthesise the sound the microphone hears.
import type { ComponentDef } from '../types';
import { PinDevice } from '../../sim/device';
import { Resistor, type Stamper } from '../../sim/solver';

import { simpleDef } from './batch9';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

/** Plays interleaved 16-bit blocks as voltages, one scheduled update per sample. */
abstract class I2SPlayer extends PinDevice {
  protected left = 0;
  protected right = 0;
  frames = 0;
  private playUntil = 0;
  constructor(n: N, vcc: number, gnd: number, opts: ConstructorParameters<typeof PinDevice>[3]) {
    super(n, vcc, gnd, opts);
    this.bus = { i2s: { bck: n.BCK, ws: n.WS, sd: n.SD } };
    this.i2s = {
      i2sWrite: (samples, channels, rate, t) => {
        const now = this.host.now();
        const frames = samples.length / channels;
        for (let i = 0; i < frames; i++) {
          const l = samples[i * channels] / 32768;
          const r = channels > 1 ? samples[i * channels + 1] / 32768 : l;
          this.after(Math.max(0, t + i / rate - now), () => {
            this.left = l;
            this.right = r;
            this.frames++;
            this.markChanged();
            this.flush();
          });
        }
        // Silence once the last block has played (DMA underrun), unless another block followed.
        this.playUntil = Math.max(this.playUntil, t + frames / rate);
        this.after(Math.max(0, t + frames / rate - now) + 2 / rate, () => {
          if (this.host.now() >= this.playUntil + 1 / rate) {
            this.left = 0;
            this.right = 0;
            this.markChanged();
            this.flush();
          }
        });
      },
    };
  }
  protected stateKey() {
    return `${this.left.toFixed(4)},${this.right.toFixed(4)}`;
  }
}

// ── MAX98357A ──────────────────────────────────────────────────────────────
class Max98357 extends I2SPlayer {
  constructor(n: N, readonly vpk: number, readonly channel: string) {
    super(n, n.VIN, n.GND, { inputs: ['SD_MODE'], vmin: 2.5, pullUps: { SD_MODE: 1e6 } });
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    if (!this.powered || !this.level('SD_MODE')) {
      s.conductance(n['OUT+'], n['OUT-'], 1e-6);
      return;
    }
    const x = this.channel === 'left' ? this.left : this.channel === 'right' ? this.right : (this.left + this.right) / 2;
    const v = Math.max(-this.supply, Math.min(this.supply, x * this.vpk));
    // Bridged (BTL) output around half the supply.
    s.source(n['OUT+'], this.gnd, this.supply / 2 + v / 2, 0.2);
    s.source(n['OUT-'], this.gnd, this.supply / 2 - v / 2, 0.2);
  }
}
const max98357 = simpleDef({
  type: 'max98357a',
  name: 'MAX98357A I²S class-D amplifier (3 W)',
  category: 'Audio',
  description: 'Filterless 3 W mono amplifier with an I²S input: BCLK, LRC (word select) and DIN from the board (ESP32 driver/i2s.h or ESP_I2S), speaker between OUT+ and OUT−. Plays (L+R)/2 by default; SD_MODE low shuts it down. Gain 3–15 dB (9 dB with GAIN open).',
  pins: ['LRC', 'BCLK', 'DIN', 'GAIN', 'SD_MODE', 'GND', 'VIN', 'OUT+', 'OUT-'],
  color: '#6a1b9a',
  props: {
    gain: { type: 'select', label: 'Gain (GAIN pin)', default: '9', options: ['3', '6', '9', '12', '15'].map((g) => option(g, `${g} dB`)) },
    channel: { type: 'select', label: 'Channel (SD_MODE resistor)', default: 'mix', options: [option('mix', '(L+R)/2'), option('left', 'Left'), option('right', 'Right')] },
  },
  summary: (p) => `MAX98357A ${p.gain} dB`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VIN, n.GND, 2000));
    // Full scale ≈ 3.5 V peak (bridged) at 9 dB.
    const vpk = 3.5 * Math.pow(10, (Number(p.gain) - 9) / 20);
    const dev = new Max98357({ ...n, BCK: n.BCLK, WS: n.LRC, SD: n.DIN }, vpk, p.channel);
    ctx.add(dev);
    ctx.probe('frames', () => dev.frames);
  },
});

// ── PCM5102A and CS4344 line-out DACs ──────────────────────────────────────
class LineDac extends I2SPlayer {
  constructor(n: N, vcc: number, readonly vpk: number, readonly bias: number, readonly mute: string | null) {
    super(n, vcc, n.GND, { inputs: mute ? [mute] : [], vmin: 2.5, pullUps: mute ? { [mute]: 10_000 } : {} });
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    const on = this.powered && (!this.mute || this.level(this.mute));
    const bias = this.bias * this.supply;
    s.source(n.L, this.gnd, bias + (on ? this.left * this.vpk : 0), 100);
    s.source(n.R, this.gnd, bias + (on ? this.right * this.vpk : 0), 100);
  }
}
const pcm5102 = simpleDef({
  type: 'pcm5102a',
  name: 'PCM5102A I²S stereo DAC',
  category: 'Audio',
  description: '32-bit stereo DAC with a ground-centred 2.1 V rms line output (no coupling capacitors needed): BCK, LCK (word select) and DIN from the board; SCK to GND selects its internal PLL. XSMT (soft mute) is pulled high on the board — pull it low to mute.',
  pins: ['VIN', 'GND', 'BCK', 'DIN', 'LCK', 'SCK', 'XSMT', 'FMT', 'L', 'R'],
  color: '#1565c0',
  summary: () => 'PCM5102A',
  build: (ctx, n) => {
    ctx.add(new Resistor(n.VIN, n.GND, 1000));
    const dev = new LineDac({ ...n, BCK: n.BCK, WS: n.LCK, SD: n.DIN }, n.VIN, 2.1 * Math.SQRT2, 0, 'XSMT');
    ctx.add(dev);
    ctx.probe('frames', () => dev.frames);
  },
});
const cs4344 = simpleDef({
  type: 'cs4344',
  name: 'CS4344 stereo DAC (CJMCU-4344)',
  category: 'Audio',
  description: '24-bit stereo DAC: SCLK, LRCK and SDIN from the board (MCLK too on real hardware; not needed here), outputs AOUTL / AOUTR around VA/2 with ≈ 0.55·VA peak-to-peak full scale — AC-couple them into an amplifier.',
  pins: ['VA', 'GND', 'MCLK', 'SCLK', 'LRCK', 'SDIN', 'L', 'R'],
  color: '#2e7d32',
  summary: () => 'CS4344',
  build: (ctx, n) => {
    ctx.add(new Resistor(n.VA, n.GND, 2000));
    const dev = new LineDac({ ...n, BCK: n.SCLK, WS: n.LRCK, SD: n.SDIN }, n.VA, 0.275 * 5, 0.5, null);
    ctx.add(dev);
    ctx.probe('frames', () => dev.frames);
  },
});

// ── INMP441 MEMS microphone ────────────────────────────────────────────────
class Inmp441 extends PinDevice {
  constructor(n: N, readonly hz: number, readonly spl: number) {
    super(n, n.VDD, n.GND, { inputs: ['L/R'], vmin: 1.6 });
    this.bus = { i2s: { bck: n.SCK, ws: n.WS, sd: n.SD } };
    this.i2s = {
      i2sRead: (frames, channels, rate, t) => {
        const out = new Int32Array(frames * channels);
        if (!this.powered) return out;
        // −26 dBFS at 94 dB SPL; 24-bit samples left-justified in 32-bit slots.
        const amp = Math.min(1, Math.pow(10, (this.spl - 94 - 26) / 20));
        const slot = channels > 1 && this.level('L/R') ? 1 : 0;
        for (let i = 0; i < frames; i++) {
          const v = Math.round(amp * Math.sin(2 * Math.PI * this.hz * (t + i / rate)) * 0x7fffff) * 256;
          out[i * channels + (channels > 1 ? slot : 0)] = v;
        }
        return out;
      },
    };
  }
}
const inmp441 = simpleDef({
  type: 'inmp441',
  name: 'INMP441 I²S MEMS microphone',
  category: 'Audio',
  description: 'Omnidirectional digital microphone: 24-bit samples left-justified in 32-bit I²S slots on SD, clocked by SCK and WS from the board. L/R low puts it on the left slot (high: right). It hears a tone you set (frequency and sound level; −26 dBFS at 94 dB SPL).',
  pins: ['VDD', 'GND', 'SD', 'WS', 'SCK', 'L/R'],
  color: '#1b5e20',
  props: {
    hz: { type: 'range', label: 'Sound frequency', default: 1000, min: 50, max: 8000, step: 10, unit: 'Hz' },
    spl: { type: 'range', label: 'Sound level', default: 94, min: 30, max: 120, step: 1, unit: 'dB SPL' },
  },
  summary: (p) => `${p.hz} Hz · ${p.spl} dB`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VDD, n.GND, 2000));
    ctx.add(new Inmp441(n, p.hz, p.spl));
  },
});

export const BATCH_19: ComponentDef[] = [max98357, pcm5102, cs4344, inmp441];
