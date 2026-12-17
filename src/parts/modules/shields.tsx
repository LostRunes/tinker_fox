// Arduino shields built from existing models: LCD Keypad shield (HD44780 + A0 button ladder),
// Funduino Joystick shield, Multi-function shield (2 × 74HC595 4-digit display, LEDs, buzzer,
// pot, buttons) and the Adafruit RGB LCD keypad plate (MCP23017 driving an HD44780).
import type { ComponentDef, ElecContext, PartRenderProps } from '../types';
import { PinDevice } from '../../sim/device';
import { Ratiometric } from '../../sim/devices';
import { Diode, Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import type { HD44780 } from '../../sim/hd44780';
import { LcdParallel, LcdScreen, SEG7 } from './displays';
import { MCP23017 } from './io-chips';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const interactive = (running: boolean) => (running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {});
const useView = (id: string) => useViews((s) => s.views.get(id)) as Record<string, any> | undefined;

/** Header pins named after the Arduino pins they plug into, along the bottom edge. */
const headerRow = (ids: string[], y: number, x0 = 10) => ids.map((id, i) => ({ id, x: x0 + i * 10, y, label: id }));

/** A row of push buttons whose pressed one is held in the `button` prop. */
function Buttons({ part, running, setProp, names, x, y, gap = 22 }: PartRenderProps & { names: string[]; x: number; y: number; gap?: number }) {
  const held = part.props.button;
  return (
    <g>
      {names.map((b, i) => (
        <g
          key={b}
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            (e.target as globalThis.Element).setPointerCapture(e.pointerId);
            setProp('button', b);
          }}
          onPointerUp={() => setProp('button', 'none')}
          onPointerCancel={() => setProp('button', 'none')}
        >
          <rect x={x + i * gap} y={y} width={16} height={12} rx={2} fill="#424242" />
          <circle cx={x + 8 + i * gap} cy={y + 6} r={4} fill={held === b ? '#9e9e9e' : '#212121'} />
          <text x={x + 8 + i * gap} y={y + 19} fontSize={3.8} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {b}
          </text>
        </g>
      ))}
    </g>
  );
}

// ── LCD Keypad shield ───────────────────────────────────────────────────────
const KEYPAD_LADDER: Record<string, number> = { RIGHT: 0, UP: 330, DOWN: 950, LEFT: 1950, SELECT: 5250 };
const LCDK_PINS = ['D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'A0', '5V', 'GND'];
export const lcdKeypadShield: ComponentDef = {
  type: 'lcd-keypad-shield',
  name: 'LCD Keypad Shield (16×2 + 5 buttons)',
  category: 'Displays',
  description:
    'DFRobot-style shield: LCD on RS = D8, E = D9, D4–D7 = D4–D7 (LiquidCrystal lcd(8, 9, 4, 5, 6, 7)), backlight on D10. RIGHT/UP/DOWN/LEFT/SELECT share A0 through a resistor ladder (≈ 0 / 145 / 329 / 505 / 741). Wire each pin to the same-named Arduino pin.',
  width: 200,
  height: 130,
  pins: headerRow(LCDK_PINS, 130),
  props: { button: { type: 'select', label: 'Held button', default: 'none', options: ['none', ...Object.keys(KEYPAD_LADDER)].map((b) => option(b, b === 'none' ? 'None' : b)) } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, LCDK_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 2000));
    // A0 ladder: 2 kΩ pull-up; each button grounds it through its share of the chain.
    ctx.add(new Resistor(n['5V'], n.A0, 2000));
    const r = KEYPAD_LADDER[part.props.button];
    if (r !== undefined) ctx.add(new Resistor(n.A0, n.GND, Math.max(0.1, r)));
    const st = ctx.state('lcd', () => ({ lcd: null as HD44780 | null }));
    const dev = new LcdParallel({ RS: n.D8, E: n.D9, D0: n.GND, D1: n.GND, D2: n.GND, D3: n.GND, D4: n.D4, D5: n.D5, D6: n.D6, D7: n.D7 }, n['5V'], n.GND, 16, 2, st.lcd);
    st.lcd = dev.lcd;
    ctx.add(dev);
    // Backlight transistor on D10 (high = on).
    const bl = ctx.internal();
    ctx.add(new Resistor(n.D10, bl, 4700));
    ctx.add(new Diode(bl, n.GND, { vf: 0.65, iRef: 1e-3 }));
    ctx.probe('bl', (v) => (n.D10 < 0 ? 0 : v[n.D10]) - (n.GND < 0 ? 0 : v[n.GND]));
    ctx.view(() => ({ ...dev.snapshot() }));
  },
  Render: (props) => (
    <g>
      <rect x={0} y={0} width={200} height={124} rx={4} fill="#1565c0" />
      <rect x={20} y={8} width={160} height={56} rx={2} fill="#222" />
      <LcdScreen id={props.part.id} x={26} y={14} cols={16} rows={2} backlight={(props.state.bl ?? 5) > 2 ? '#9ccc3c' : '#4d5a2f'} />
      <Buttons {...props} names={['SELECT', 'LEFT', 'UP', 'DOWN', 'RIGHT']} x={40} y={78} />
      {LCDK_PINS.map((p, i) => (
        <path key={p} d={`M${10 + i * 10} 124 V130`} stroke={LEG} strokeWidth={1.4} />
      ))}
    </g>
  ),
};

// ── Joystick shield ─────────────────────────────────────────────────────────
const JOY_BUTTONS: Record<string, string> = { A: 'D2', B: 'D3', C: 'D4', D: 'D5', E: 'D6', F: 'D7', K: 'D8' };
const JOY_PINS = ['A0', 'A1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', '5V', 'GND'];
export const joystickShield: ComponentDef = {
  type: 'joystick-shield',
  name: 'Joystick Shield (Funduino)',
  category: 'Input',
  description: 'XY thumbstick on A0/A1 (mid-scale at rest), buttons A–F on D2–D7 and the stick press (K) on D8. Buttons pull to GND — use INPUT_PULLUP. Wire each pin to the same-named Arduino pin.',
  width: 130,
  height: 110,
  pins: headerRow(JOY_PINS, 110),
  props: {
    x: { type: 'range', label: 'Stick X', default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
    y: { type: 'range', label: 'Stick Y', default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
    button: { type: 'select', label: 'Held button', default: 'none', options: ['none', ...Object.keys(JOY_BUTTONS)].map((b) => option(b, b === 'none' ? 'None' : b)) },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, JOY_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 10_000));
    ctx.add(new Ratiometric(n.A0, n.GND, n['5V'], part.props.x, 2500));
    ctx.add(new Ratiometric(n.A1, n.GND, n['5V'], part.props.y, 2500));
    const pin = JOY_BUTTONS[part.props.button];
    if (pin) ctx.add(new Resistor(n[pin], n.GND, 0.1));
  },
  Render: (props) => (
    <g>
      <rect x={0} y={0} width={130} height={104} rx={4} fill="#c62828" />
      <circle cx={35} cy={40} r={22} fill="#212121" />
      <circle cx={35 + (props.part.props.x - 0.5) * 20} cy={40 - (props.part.props.y - 0.5) * 20} r={12} fill="#424242" />
      <Buttons {...props} names={['A', 'B', 'C', 'D']} x={60} y={20} gap={17} />
      <Buttons {...props} names={['E', 'F', 'K']} x={60} y={56} gap={17} />
      {JOY_PINS.map((p, i) => (
        <path key={p} d={`M${10 + i * 10} 104 V110`} stroke={LEG} strokeWidth={1.4} />
      ))}
    </g>
  ),
};

// ── Multi-function shield ───────────────────────────────────────────────────
/** Two cascaded 74HC595s: the first byte shifted is the segments, the second the digit select. */
class MfsDisplay extends PinDevice {
  private shift = 0;
  readonly digits = [0xff, 0xff, 0xff, 0xff];
  readonly lastSeen = [-1, -1, -1, -1];
  version = 0;
  constructor(n: Record<string, number>, vcc: number, gnd: number) {
    super(n, vcc, gnd, { inputs: ['LATCH', 'CLK', 'DATA'], vmin: 2.5 });
  }
  protected onEdge(pin: string, level: boolean) {
    if (!level) return;
    if (pin === 'CLK') this.shift = ((this.shift << 1) | (this.level('DATA') ? 1 : 0)) & 0xffff;
    else if (pin === 'LATCH') {
      const segs = (this.shift >> 8) & 0xff;
      const select = this.shift & 0xff;
      const now = this.host.now();
      for (let d = 0; d < 4; d++)
        if (select & (1 << d)) {
          this.digits[d] = segs;
          this.lastSeen[d] = now;
        }
      this.version++;
    }
  }
  snapshot() {
    const now = this.host?.now() ?? 0;
    // Multiplexed: a digit counts as lit if it was refreshed in the last 50 ms.
    return { version: this.version, digits: this.digits.map((s, d) => (now - this.lastSeen[d] < 0.05 ? s : 0xff)) };
  }
}

const MFS_PINS = ['D3', 'D4', 'D7', 'D8', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3', '5V', 'GND'];
const MFS_BUTTONS: Record<string, string> = { S1: 'A1', S2: 'A2', S3: 'A3' };
export const multiFunctionShield: ComponentDef = {
  type: 'multi-function-shield',
  name: 'Multi-function Shield',
  category: 'Displays',
  description:
    'Learning shield: 4-digit common-anode 7-segment display through two 74HC595s (latch D4, clock D7, data D8; send the segment byte, then the digit select 0xF1/0xF2/0xF4/0xF8, then latch), LEDs D1–D4 on D13–D10 (LOW = on), buzzer on D3 (LOW = beep), pot on A0 and buttons S1–S3 on A1–A3 (pulled up; LOW when pressed).',
  width: 170,
  height: 120,
  pins: headerRow(MFS_PINS, 120),
  props: {
    pot: { type: 'range', label: 'Potentiometer', default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
    button: { type: 'select', label: 'Held button', default: 'none', options: ['none', ...Object.keys(MFS_BUTTONS)].map((b) => option(b, b === 'none' ? 'None' : b)) },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, MFS_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 2000));
    const dev = new MfsDisplay({ LATCH: n.D4, CLK: n.D7, DATA: n.D8 }, n['5V'], n.GND);
    ctx.add(dev);
    for (const [k, pin] of [['led1', 'D13'], ['led2', 'D12'], ['led3', 'D11'], ['led4', 'D10']] as const) {
      const mid = ctx.internal();
      const d = new Diode(n['5V'], mid, { vf: 1.9 });
      ctx.add(d);
      ctx.add(new Resistor(mid, n[pin], 1000));
      ctx.probe(k, (v) => d.current(v));
    }
    // Buzzer: active buzzer from 5 V switched by a PNP on D3 (LOW = on).
    const bz = ctx.internal();
    ctx.add(new Resistor(n['5V'], bz, 1000));
    ctx.add(new Diode(bz, n.D3, { vf: 0.7, iRef: 1e-3 }));
    ctx.probe('buzz', (v) => (n.D3 < 0 ? 0 : v[n.D3]) - (n.GND < 0 ? 0 : v[n.GND]));
    ctx.add(new Ratiometric(n.A0, n.GND, n['5V'], part.props.pot, 2500));
    for (const pin of ['A1', 'A2', 'A3']) ctx.add(new Resistor(n['5V'], n[pin], 10_000));
    const held = MFS_BUTTONS[part.props.button];
    if (held) ctx.add(new Resistor(n[held], n.GND, 0.1));
    ctx.view(() => dev.snapshot());
  },
  Render: (props) => {
    const view = useView(props.part.id);
    const digits: number[] = view?.digits ?? [0xff, 0xff, 0xff, 0xff];
    const { state, running } = props;
    return (
      <g>
        <rect x={0} y={0} width={170} height={114} rx={4} fill="#1b5e20" />
        <rect x={10} y={8} width={96} height={40} rx={2} fill="#141414" />
        {digits.map((seg, d) => (
          <g key={d} transform={`translate(${16 + d * 22} 15) skewX(-6)`}>
            {SEG7.map((path, s) => {
              const lit = !((seg >> s) & 1); // common anode: 0 = lit
              return <path key={s} d={path} fill={lit ? '#ff3020' : '#3a1210'} />;
            })}
          </g>
        ))}
        {['led1', 'led2', 'led3', 'led4'].map((k, i) => (
          <circle key={k} cx={120 + i * 12} cy={16} r={3.5} fill={(state[k] ?? 0) > 5e-4 ? '#ff3b2f' : '#5a1a1a'} />
        ))}
        <circle cx={140} cy={40} r={9} fill="#212121" />
        {running && (state.buzz ?? 5) < 1 && <path d="M152 32 q5 8 0 16" stroke="#fff" fill="none" />}
        <Buttons {...props} names={['S1', 'S2', 'S3']} x={20} y={66} />
        <circle cx={110} cy={74} r={9} fill="#1565c0" />
        {MFS_PINS.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} 114 V120`} stroke={LEG} strokeWidth={1.4} />
        ))}
      </g>
    );
  },
};

// ── Adafruit RGB LCD keypad plate ───────────────────────────────────────────
const PLATE_PINS = ['5V', 'GND', 'SDA', 'SCL'];
const PLATE_BUTTONS: Record<string, string> = { SELECT: 'GPA0', RIGHT: 'GPA1', DOWN: 'GPA2', UP: 'GPA3', LEFT: 'GPA4' };
export const rgbLcdPlate: ComponentDef = {
  type: 'rgb-lcd-plate',
  name: 'RGB-backlight 16×2 LCD + keypad plate (I²C)',
  category: 'Displays',
  description:
    'Adafruit RGB LCD shield/Pi plate: an MCP23017 at 0x20 drives the LCD (RS GPB7, RW GPB6, E GPB5, D4–D7 GPB4–GPB1), the RGB backlight (GPA6, GPA7, GPB0, LOW = on) and reads five buttons on GPA0–GPA4. Works with Adafruit_RGBLCDShield (begin, print, setBacklight, readButtons).',
  width: 200,
  height: 120,
  pins: headerRow(PLATE_PINS, 120, 60),
  props: { button: { type: 'select', label: 'Held button', default: 'none', options: ['none', ...Object.keys(PLATE_BUTTONS)].map((b) => option(b, b === 'none' ? 'None' : b)) } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, PLATE_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 2000));
    const gp = Object.fromEntries([...Array.from({ length: 8 }, (_, i) => `GPA${i}`), ...Array.from({ length: 8 }, (_, i) => `GPB${i}`)].map((p) => [p, ctx.internal()]));
    ctx.add(new MCP23017({ ...gp, VDD: n['5V'], VSS: n.GND, SDA: n.SDA, SCL: n.SCL }, n['5V'], n.GND, 0x20));
    const st = ctx.state('lcd', () => ({ lcd: null as HD44780 | null }));
    const lcd = new LcdParallel({ RS: gp.GPB7, E: gp.GPB5, D0: n.GND, D1: n.GND, D2: n.GND, D3: n.GND, D4: gp.GPB4, D5: gp.GPB3, D6: gp.GPB2, D7: gp.GPB1 }, n['5V'], n.GND, 16, 2, st.lcd);
    st.lcd = lcd.lcd;
    ctx.add(lcd);
    const held = PLATE_BUTTONS[part.props.button];
    if (held) ctx.add(new Resistor(gp[held], n.GND, 0.1));
    // Backlight LEDs from 5 V into the expander pins (LOW = on).
    for (const [k, pin] of [['red', 'GPA6'], ['green', 'GPA7'], ['blue', 'GPB0']] as const) {
      const mid = ctx.internal();
      const d = new Diode(n['5V'], mid, { vf: 2 });
      ctx.add(d);
      ctx.add(new Resistor(mid, gp[pin], 330));
      ctx.probe(k, (v) => d.current(v));
    }
    ctx.view(() => ({ ...lcd.snapshot() }));
  },
  Render: (props) => {
    const s = props.state;
    const ch = (k: string) => ((s[k] ?? 0) > 5e-4 ? 220 : 40);
    const bl = `rgb(${ch('red')},${ch('green')},${ch('blue')})`;
    return (
      <g>
        <rect x={0} y={0} width={200} height={114} rx={4} fill="#212121" />
        <rect x={20} y={8} width={160} height={56} rx={2} fill="#111" />
        <LcdScreen id={props.part.id} x={26} y={14} cols={16} rows={2} backlight={bl} />
        <Buttons {...props} names={['SELECT', 'LEFT', 'UP', 'DOWN', 'RIGHT']} x={40} y={76} />
        {PLATE_PINS.map((p, i) => (
          <path key={p} d={`M${60 + i * 10} 114 V120`} stroke={LEG} strokeWidth={1.4} />
        ))}
      </g>
    );
  },
};

export const SHIELDS: ComponentDef[] = [lcdKeypadShield, joystickShield, multiFunctionShield, rgbLcdPlate];
