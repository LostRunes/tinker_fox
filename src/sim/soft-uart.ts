// Decodes a bit-banged UART TX line (8N1) from pin edges, detecting the baud rate from the
// pulse widths. Used for MCUs whose Serial is software-only (ATtiny85).

const BAUDS = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000];
/** One-bit pulses needed before a baud rate is trusted (start-up glitches give one or two). */
const CONFIRM = 3;

export class SoftUartDecoder {
  /** Edges since the oldest undecoded falling edge: time in cycles and the new level. */
  private readonly times: number[] = [];
  private readonly levels: boolean[] = [];
  private level = true;
  private lastEdge = -1;
  private readonly hits = new Array<number>(BAUDS.length).fill(0);
  private bit = 0;

  constructor(
    private readonly clockHz: number,
    private readonly onByte: (byte: number) => void,
  ) {}

  /** Cycles per bit once the baud rate has been recognised (0 before). */
  get bitCycles() {
    return this.bit;
  }

  /** Records the line level at time `t` (in cycles); idle is high. */
  edge(t: number, high: boolean) {
    if (high === this.level) return;
    this.level = high;
    if (this.lastEdge >= 0) this.count(t - this.lastEdge);
    this.lastEdge = t;
    if (this.times.length || !high) {
      this.times.push(t);
      this.levels.push(high);
    }
  }

  /** Counts a pulse that is one bit long at some standard baud rate. */
  private count(width: number) {
    const baud = this.clockHz / width;
    for (let i = BAUDS.length - 1; i >= 0; i--) {
      if (Math.abs(BAUDS[i] / baud - 1) >= 0.06) continue;
      // The fastest confirmed rate wins: longer pulses of a fast stream look like bits of slower ones.
      if (++this.hits[i] >= CONFIRM && this.clockHz / BAUDS[i] < (this.bit || Infinity)) this.bit = this.clockHz / BAUDS[i];
      return;
    }
  }

  /** Emits every byte whose frame has ended by `now`. */
  poll(now: number) {
    const T = this.bit;
    while (T && this.times.length) {
      const start = this.times[0];
      if (now < start + 9.5 * T) return;
      // Like a hardware UART: the start bit must still be low mid-bit, and the stop bit high.
      if (!this.levelAt(start + 0.5 * T) && this.levelAt(start + 9.5 * T)) {
        let byte = 0;
        for (let i = 0; i < 8; i++) if (this.levelAt(start + (1.5 + i) * T)) byte |= 1 << i;
        this.onByte(byte);
        this.dropUntil(start + 9.5 * T);
      } else this.dropUntil(start);
    }
  }

  /** Drops edges up to time `t`, keeping the list starting at the next falling edge. */
  private dropUntil(t: number) {
    let k = 0;
    while (k < this.times.length && (this.times[k] <= t || this.levels[k])) k++;
    this.times.splice(0, k);
    this.levels.splice(0, k);
  }

  private levelAt(t: number) {
    let high = false; // the list starts at a falling edge
    for (let i = 0; i < this.times.length && this.times[i] <= t; i++) high = this.levels[i];
    return high;
  }
}
