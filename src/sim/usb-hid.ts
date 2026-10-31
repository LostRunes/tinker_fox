// The computer at the other end of a board's USB port, reading HID reports: Arduino's Keyboard (report ID 2:
// modifiers, reserved, six key codes) and Mouse (report ID 1: buttons, x, y, wheel). Keystrokes become text and
// mouse reports a summary, delivered as notices once the input pauses.

const LOWER = 'abcdefghijklmnopqrstuvwxyz1234567890';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()';
// Usages 0x28–0x38: Enter, Esc, Backspace, Tab, Space, then - = [ ] \ (non-US #) ; ' ` , . /
const MORE: Record<number, [string, string]> = {
  0x28: ['\n', '\n'],
  0x29: ['⎋', '⎋'],
  0x2a: ['⌫', '⌫'],
  0x2b: ['\t', '\t'],
  0x2c: [' ', ' '],
  0x2d: ['-', '_'],
  0x2e: ['=', '+'],
  0x2f: ['[', '{'],
  0x30: [']', '}'],
  0x31: ['\\', '|'],
  0x33: [';', ':'],
  0x34: ["'", '"'],
  0x35: ['`', '~'],
  0x36: [',', '<'],
  0x37: ['.', '>'],
  0x38: ['/', '?'],
  0x4f: ['→', '→'],
  0x50: ['←', '←'],
  0x51: ['↓', '↓'],
  0x52: ['↑', '↑'],
};

/** Text for a key usage (shift from either Shift modifier), or null for keys that don't type. */
export function keyText(usage: number, shift: boolean): string | null {
  if (usage >= 0x04 && usage <= 0x27) return (shift ? UPPER : LOWER)[usage - 0x04];
  const m = MORE[usage];
  if (m) return shift ? m[1] : m[0];
  if (usage >= 0x3a && usage <= 0x45) return `<F${usage - 0x39}>`;
  return null;
}

export class HidHost {
  private keys = new Set<number>();
  private typed = '';
  private mouse = { dx: 0, dy: 0, wheel: 0, buttons: 0, clicks: [] as string[] };
  private mouseActive = false;
  private flushAt = -1;

  constructor(
    private readonly notice: (text: string) => void,
    private readonly schedule: (delay: number, fn: () => void) => void,
    private readonly now: () => number,
  ) {}

  report(bytes: number[]) {
    if (bytes[0] === 2 && bytes.length >= 9) this.keyboard(bytes[1], bytes.slice(3, 9));
    else if (bytes[0] === 1 && bytes.length >= 4) this.mouseReport(bytes[1], (bytes[2] << 24) >> 24, (bytes[3] << 24) >> 24, ((bytes[4] ?? 0) << 24) >> 24);
  }

  private keyboard(mod: number, codes: number[]) {
    const down = new Set(codes.filter((c) => c > 3));
    const shift = (mod & 0x22) !== 0;
    for (const c of down) {
      if (this.keys.has(c)) continue;
      const t = keyText(c, shift);
      if (t === null) continue;
      if (mod & 0x11 && t.length === 1) this.typed += `<Ctrl+${t.toUpperCase()}>`;
      else this.typed += t;
    }
    this.keys = down;
    if (this.typed.endsWith('\n')) this.flush();
    else this.later();
  }

  private mouseReport(buttons: number, dx: number, dy: number, wheel: number) {
    const m = this.mouse;
    const pressed = buttons & ~m.buttons;
    ['left', 'right', 'middle'].forEach((name, i) => {
      if (pressed & (1 << i)) m.clicks.push(name);
    });
    m.buttons = buttons;
    m.dx += dx;
    m.dy += dy;
    m.wheel += wheel;
    this.mouseActive = true;
    this.later();
  }

  /** Delivers what was typed or moved once nothing new arrives for 0.3 s. */
  private later() {
    const due = this.now() + 0.3;
    const pending = this.flushAt >= 0;
    this.flushAt = due;
    if (pending) return;
    const check = () => {
      if (this.flushAt < 0) return;
      if (this.now() + 1e-9 >= this.flushAt) this.flush();
      else this.schedule(this.flushAt - this.now(), check);
    };
    this.schedule(0.3, check);
  }

  private flush() {
    this.flushAt = -1;
    if (this.typed) {
      this.notice(`USB keyboard typed: ${this.typed.replace(/\n$/, '⏎').replace(/\n/g, '⏎').replace(/\t/g, '⇥')}`);
      this.typed = '';
    }
    if (this.mouseActive) {
      const m = this.mouse;
      const parts: string[] = [];
      if (m.dx || m.dy) parts.push(`moved ${m.dx >= 0 ? '+' : ''}${m.dx}, ${m.dy >= 0 ? '+' : ''}${m.dy}`);
      if (m.wheel) parts.push(`scrolled ${m.wheel}`);
      for (const c of m.clicks) parts.push(`${c} click`);
      if (parts.length) this.notice(`USB mouse: ${parts.join(', ')}`);
      this.mouse = { dx: 0, dy: 0, wheel: 0, buttons: m.buttons, clicks: [] };
      this.mouseActive = false;
    }
  }
}
