import type { ScopeConfig } from '../parts/types';
import { at } from './solver';
import type { Trace } from './traces';

const CAPACITY = 8192;
const BUCKETS_PER_WINDOW = 1000;

/** Ring buffer of min/max buckets for one oscilloscope, plus triggering. */
export class Recorder {
  private readonly bucket: number;
  private readonly t = new Float64Array(CAPACITY);
  private readonly min: Float32Array[];
  private readonly max: Float32Array[];
  private head = 0;
  private count = 0;
  private current = -Infinity;
  private last: number[];
  private lastTrace: Trace | null = null;

  constructor(readonly part: string, public config: ScopeConfig) {
    this.bucket = config.window / BUCKETS_PER_WINDOW;
    const ch = config.channels.length;
    this.min = Array.from({ length: ch }, () => new Float32Array(CAPACITY));
    this.max = Array.from({ length: ch }, () => new Float32Array(CAPACITY));
    this.last = new Array(ch).fill(0);
  }

  private readonly sample: number[] = [];

  record(t: number, v: Float64Array) {
    const ch = this.config.channels;
    for (let i = 0; i < ch.length; i++) this.sample[i] = at(v, ch[i][0]) - at(v, ch[i][1]);
    this.push(t, this.sample);
  }

  /** Extends the last values to `t` (signals that haven't changed since the last solve). */
  hold(t: number) {
    this.push(t, this.last);
  }

  private append(t: number, vals: number[]) {
    const i = this.head;
    this.t[i] = t;
    vals.forEach((v, c) => {
      this.min[c][i] = v;
      this.max[c][i] = v;
    });
    this.head = (i + 1) % CAPACITY;
    this.count = Math.min(this.count + 1, CAPACITY);
  }

  private push(t: number, vals: number[]) {
    const b = Math.floor(t / this.bucket);
    if (b === this.current && this.count) {
      const i = (this.head - 1 + CAPACITY) % CAPACITY;
      vals.forEach((v, c) => {
        if (v < this.min[c][i]) this.min[c][i] = v;
        if (v > this.max[c][i]) this.max[c][i] = v;
      });
    } else {
      // Keep step edges sharp when the signal was held across empty buckets.
      if (this.count && b > this.current + 1) this.append(t - this.bucket * 0.01, this.last);
      this.append(t, vals);
      this.current = b;
    }
    for (let i = 0; i < vals.length; i++) this.last[i] = vals[i];
  }

  trace(now: number): Trace | null {
    const { window, trigger } = this.config;
    const idx = (k: number) => (this.head - 1 - k + CAPACITY) % CAPACITY; // k = 0 is newest
    let start = now - window;
    let triggered = false;
    const ch = this.max[trigger.channel] ?? this.max[0];
    for (let k = 0; k < this.count - 1; k++) {
      const i = idx(k);
      if (this.t[i] > now - window * 0.9) continue;
      if (this.t[i] < now - window * 4) break;
      const prev = idx(k + 1);
      const crossed =
        trigger.edge === 'rising'
          ? ch[prev] < trigger.level && ch[i] >= trigger.level
          : ch[prev] > trigger.level && ch[i] <= trigger.level;
      if (crossed) {
        start = this.t[i] - window * 0.1;
        triggered = true;
        break;
      }
    }
    if (!triggered && trigger.mode === 'normal' && this.lastTrace) return this.lastTrace;

    const channels = this.config.channels.map(() => [] as number[]);
    for (let k = this.count - 1; k >= 0; k--) {
      const i = idx(k);
      const x = (this.t[i] - start) / window;
      if (x < -0.01 || x > 1.01) continue;
      channels.forEach((arr, c) => arr.push(x, this.min[c][i], this.max[c][i]));
    }
    this.lastTrace = { window, triggered, channels: channels.map((a) => Float32Array.from(a)) };
    return this.lastTrace;
  }
}
