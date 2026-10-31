// Serial (UART) modules: terminal adapter, HC-05 Bluetooth, NEO-6M GPS, SIM800L GSM, DFPlayer Mini.
import type { ComponentDef, ElecContext, PropSpec } from '../types';
import { PinDevice, type UARTTarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const MONO = "'VT323', 'Cascadia Mono', monospace";
const option = (value: string, label = value) => ({ value, label });
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const BAUDS = ['1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200'];
const baudSpec = (def: string): PropSpec => ({ type: 'select', label: 'Baud rate', default: def, options: BAUDS.map((b) => option(b)) });

/**
 * Pin-level UART: decodes bytes arriving on `rx` (start bit → sample mid-bit) and
 * transmits on `tx` with real bit timing — or straight into the MCU's hardware UART
 * when wired to its RX pin.
 */
export class UartDevice extends PinDevice implements UARTTarget {
  private receiving = false;
  private txBusyUntil = 0;
  private hw: ((bytes: number[]) => void) | null = null;
  protected readonly bit: number;

  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly rxPin: string, readonly txPin: string, baud: number, extra: Partial<PinDevice['opts']> = {}) {
    // Extra options first, so the combined pin lists below are not overwritten.
    super(nodes, vcc, gnd, { vmin: 2.7, ...extra, inputs: [rxPin, ...(extra.inputs ?? [])], outputs: [txPin, ...(extra.outputs ?? [])] });
    this.bit = 1 / baud;
    this.uart = this;
    this.bus = { uart: { rx: nodes[rxPin], tx: nodes[txPin] } };
  }

  /** Override to handle incoming bytes. */
  protected onByte(_b: number): void {}

  uartReceive(b: number) {
    if (this.powered) this.onByte(b);
  }
  uartAttach(send: ((bytes: number[]) => void) | null) {
    this.hw = send;
  }

  protected onPower(on: boolean) {
    if (on) this.drive(this.txPin, true);
  }

  protected onEdge(pin: string, level: boolean) {
    if (pin !== this.rxPin || level || this.receiving) return;
    this.receiving = true;
    let value = 0;
    for (let i = 0; i < 8; i++) {
      const bitIndex = i;
      this.after(this.bit * (1.5 + i), () => {
        if (this.level(this.rxPin)) value |= 1 << bitIndex;
      });
    }
    this.after(this.bit * 9.5, () => {
      this.receiving = false;
      this.onByte(value);
    });
  }

  /** Sends bytes after any transmission already in progress. */
  protected send(data: string | number[]) {
    const bytes = typeof data === 'string' ? Array.from(new TextEncoder().encode(data)) : data;
    if (!bytes.length || !this.powered) return;
    if (this.hw) {
      this.hw(bytes);
      return;
    }
    const now = this.host.now();
    let t = Math.max(0, this.txBusyUntil - now);
    for (const b of bytes) {
      const levels = [false, ...Array.from({ length: 8 }, (_, i) => ((b >> i) & 1) === 1), true];
      levels.forEach((lvl, i) => {
        this.after(t + i * this.bit, () => {
          this.drive(this.txPin, lvl);
          this.flush();
        });
      });
      t += 10 * this.bit;
    }
    this.txBusyUntil = now + t;
  }
}

/** Accumulates terminal text for a device's view. */
export class Transcript {
  text = '';
  version = 0;
  add(s: string) {
    this.text = (this.text + s).slice(-4000);
    this.version++;
  }
}

export function TerminalView({ id, x, y, w, h, lines = 6 }: { id: string; x: number; y: number; w: number; h: number; lines?: number }) {
  const view = useViews((s) => s.views.get(id)) as { text: string } | undefined;
  const rows = (view?.text ?? '').replace(/\r/g, '').split('\n').slice(-lines);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={2} fill="#0b1a10" />
      {rows.map((r, i) => (
        <text key={i} x={x + 3} y={y + 8 + i * 7} fontSize={6.5} fill="#8fe3a0" fontFamily={MONO}>
          {r.slice(0, Math.floor(w / 3.2))}
        </text>
      ))}
    </g>
  );
}

/** Sends the inspector's "send" prop once per click. */
export function sendFromProp(dev: { sendText(s: string): void }, prop: { text: string; id: number } | null, st: { lastId: number }, suffix: string) {
  if (prop && prop.id !== st.lastId) {
    st.lastId = prop.id;
    queueMicrotask(() => dev.sendText(prop.text + suffix));
  }
}

// ── USB-TTL adapter (PC terminal) ───────────────────────────────────────────
export class Terminal extends UartDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, baud: number, readonly log: Transcript) {
    super(nodes, vcc, gnd, 'RXD', 'TXD', baud);
  }
  protected onByte(b: number) {
    this.log.add(String.fromCharCode(b));
  }
  sendText(s: string) {
    this.log.add(`> ${s}`);
    this.send(s);
  }
}

const TTL_PINS = ['5V', 'GND', 'TXD', 'RXD', '3V3'];
export const usbTtl: ComponentDef = {
  type: 'usb-ttl',
  name: 'USB-TTL serial adapter (PC terminal)',
  category: 'Communication',
  description: 'CP2102/CH340 adapter acting as a serial terminal on your PC. Wire TXD→board RX and RXD→board TX (or to SoftwareSerial pins). Type in the inspector to send.',
  width: 110,
  height: 70,
  pins: TTL_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 70 })),
  internal: [],
  props: {
    baud: baudSpec('9600'),
    send: { type: 'send', label: 'Send to board', default: null },
    ending: { type: 'select', label: 'Line ending', default: '\n', options: [option('\n', 'Newline'), option('', 'None'), option('\r\n', 'CR+LF')] },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, TTL_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 1e5));
    const st = ctx.state('term', () => ({ log: new Transcript(), lastId: 0 }));
    // The adapter is USB-powered: its 5 V pin is a supply.
    const dev = new Terminal(n, n['5V'], n.GND, parseInt(part.props.baud, 10), st.log);
    ctx.add(dev);
    ctx.add(new (class {
      stamp(s: import('../../sim/solver').Stamper) {
        s.source(n['5V'], n.GND, 5, 0.1);
        s.source(n['3V3'], n.GND, 3.3, 1);
      }
    })());
    sendFromProp(dev, part.props.send, st, part.props.ending);
    ctx.view(() => ({ version: st.log.version, text: st.log.text }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={110} height={62} rx={4} fill="#c62828" />
      <rect x={-12} y={20} width={16} height={22} rx={2} fill="#c9ccd1" stroke="#8a8f96" />
      <TerminalView id={part.id} x={8} y={6} w={96} h={44} />
      {TTL_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 62 V70`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={58} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>{p}</text>
        </g>
      ))}
    </g>
  ),
};

// ── HC-05 Bluetooth ─────────────────────────────────────────────────────────
class HC05 extends UartDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, baud: number, readonly log: Transcript, readonly connected: boolean) {
    super(nodes, vcc, gnd, 'RXD', 'TXD', baud, { outputs: ['STATE'], vmin: 3.4 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.drive('STATE', this.connected);
  }
  protected onByte(b: number) {
    if (this.connected) this.log.add(String.fromCharCode(b));
  }
  sendText(s: string) {
    if (!this.connected) return;
    this.log.add(`> ${s}`);
    this.send(s);
  }
}

const HC05_PINS = ['STATE', 'RXD', 'TXD', 'GND', 'VCC', 'EN'];
export const hc05: ComponentDef = {
  type: 'hc-05',
  name: 'HC-05 Bluetooth module',
  category: 'Communication',
  description: 'Bluetooth serial (SPP). The panel is the paired phone app: it shows what the board sends; type in the inspector to send from the phone. STATE is high while paired.',
  width: 70,
  height: 110,
  pins: HC05_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 110 })),
  props: {
    baud: baudSpec('9600'),
    connected: { type: 'boolean', label: 'Phone paired', default: true },
    send: { type: 'send', label: 'Phone sends', default: null },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, HC05_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 125));
    const st = ctx.state('bt', () => ({ log: new Transcript(), lastId: 0 }));
    const dev = new HC05(n, n.VCC, n.GND, parseInt(part.props.baud, 10), st.log, !!part.props.connected);
    ctx.add(dev);
    sendFromProp(dev, part.props.send, st, '\n');
    ctx.view(() => ({ version: st.log.version, text: st.log.text }));
  },
  Render: ({ part, running }) => (
    <g>
      <rect x={4} y={0} width={62} height={100} rx={3} fill="#1f4fa0" />
      <rect x={10} y={4} width={50} height={36} rx={2} fill="#2b2b2b" />
      <text x={35} y={24} fontSize={5} fill="#ccc" textAnchor="middle">HC-05</text>
      <circle cx={56} cy={46} r={2.5} fill={running && part.props.connected ? '#4aa8ff' : '#183a5e'} />
      <TerminalView id={part.id} x={8} y={50} w={54} h={36} lines={4} />
      {HC05_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 100 V110`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={96} fontSize={3} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  ),
};

// ── NEO-6M GPS ──────────────────────────────────────────────────────────────
const nmeaChecksum = (body: string) => [...body].reduce((a, c) => a ^ c.charCodeAt(0), 0).toString(16).toUpperCase().padStart(2, '0');
const sentence = (body: string) => `$${body}*${nmeaChecksum(body)}\r\n`;
function nmeaCoord(deg: number, lat: boolean) {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const m = (abs - d) * 60;
  const dd = lat ? String(d).padStart(2, '0') : String(d).padStart(3, '0');
  return `${dd}${m.toFixed(4).padStart(7, '0')},${lat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W'}`;
}

export class GPS extends UartDevice {
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly fix: { lat: number; lon: number; alt: number; speed: number; sats: number }, readonly epoch: number) {
    super(nodes, vcc, gnd, 'RX', 'TX', 9600);
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.2, () => this.emit());
  }
  private emit() {
    if (!this.powered) return;
    const d = new Date((this.epoch + this.host.now()) * 1000);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    const date = `${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCFullYear() % 100).padStart(2, '0')}`;
    const f = this.fix;
    const lat = nmeaCoord(f.lat, true);
    const lon = nmeaCoord(f.lon, false);
    const knots = (f.speed / 1.852).toFixed(2);
    this.send(
      sentence(`GPRMC,${hh}${mm}${ss}.00,A,${lat},${lon},${knots},0.00,${date},,,A`) +
        sentence(`GPGGA,${hh}${mm}${ss}.00,${lat},${lon},1,${String(f.sats).padStart(2, '0')},0.9,${f.alt.toFixed(1)},M,0.0,M,,`),
    );
    this.after(1, () => this.emit());
  }
}

const GPS_PINS = ['VCC', 'RX', 'TX', 'GND'];
export const neo6m: ComponentDef = {
  type: 'neo-6m',
  name: 'GPS module (u-blox NEO-6M)',
  category: 'Communication',
  description: 'Outputs NMEA ($GPRMC, $GPGGA) once per second at 9600 baud with the position set in the inspector. Works with TinyGPSPlus.',
  width: 80,
  height: 80,
  pins: GPS_PINS.map((id, i) => ({ id, x: 20 + i * 10, y: 80 })),
  props: {
    lat: { type: 'number', label: 'Latitude', default: 20.2961, unit: '°', min: -90, max: 90 },
    lon: { type: 'number', label: 'Longitude', default: 85.8245, unit: '°', min: -180, max: 180 },
    alt: { type: 'number', label: 'Altitude', default: 45, unit: 'm', min: -500, max: 20000 },
    speed: { type: 'number', label: 'Speed', default: 0, unit: 'km/h', min: 0, max: 1000 },
    sats: { type: 'number', label: 'Satellites', default: 8, min: 0, max: 24 },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, GPS_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 100));
    const st = ctx.state('gps', () => ({ epoch: Math.floor(Date.now() / 1000) }));
    ctx.add(new GPS(n, n.VCC, n.GND, part.props as never, st.epoch));
  },
  Render: ({ part, running }) => (
    <g>
      <rect x={4} y={4} width={72} height={66} rx={3} fill="#1f4fa0" />
      <rect x={20} y={12} width={40} height={40} rx={2} fill="#c9a43a" stroke="#8a6d1c" />
      <rect x={26} y={18} width={28} height={28} rx={1} fill="#e8d07a" />
      <circle cx={68} cy={12} r={2.5} fill={running ? '#5dff6a' : '#1d4a26'} />
      <text x={40} y={62} fontSize={4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
        {part.props.lat.toFixed(4)}, {part.props.lon.toFixed(4)}
      </text>
      {GPS_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${20 + i * 10} 70 V80`} stroke={LEG} strokeWidth={1.4} />
          <text x={20 + i * 10} y={68} fontSize={3.4} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  ),
};

// ── SIM800L GSM ─────────────────────────────────────────────────────────────
export class SIM800L extends UartDevice {
  private line = '';
  private smsTo: string | null = null;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly log: Transcript, readonly signal: number) {
    super(nodes, vcc, gnd, 'RXD', 'TXD', 9600, { vmin: 3.4 });
  }
  protected onByte(b: number) {
    const c = String.fromCharCode(b);
    if (this.smsTo !== null) {
      if (b === 0x1a) {
        this.log.add(`SMS to ${this.smsTo}: ${this.line}\n`);
        this.smsTo = null;
        this.line = '';
        this.send('\r\n+CMGS: 1\r\n\r\nOK\r\n');
      } else this.line += c;
      return;
    }
    if (c === '\r' || c === '\n') {
      const cmd = this.line.trim();
      this.line = '';
      if (cmd) this.command(cmd);
      return;
    }
    this.line += c;
  }
  private command(cmd: string) {
    const up = cmd.toUpperCase();
    const ok = (body = '') => this.send(`${body ? `\r\n${body}` : ''}\r\nOK\r\n`);
    this.log.add(`${cmd}\n`);
    if (up === 'AT' || up.startsWith('ATE') || up.startsWith('AT+CMGF') || up.startsWith('AT+CNMI') || up.startsWith('AT+CLIP')) ok();
    else if (up === 'AT+CSQ') ok(`+CSQ: ${this.signal},0`);
    else if (up === 'AT+CCID') ok('89910000000000000000');
    else if (up === 'AT+CREG?') ok('+CREG: 0,1');
    else if (up === 'AT+COPS?') ok('+COPS: 0,0,"Tinker Mobile"');
    else if (up === 'AT+CBC') ok('+CBC: 0,85,4050');
    else if (up.startsWith('AT+CMGS=')) {
      this.smsTo = cmd.slice(8).replace(/"/g, '');
      this.send('\r\n> ');
    } else if (up.startsWith('ATD')) {
      this.log.add(`Calling ${cmd.slice(3).replace(';', '')}…\n`);
      ok();
    } else if (up === 'ATH') ok();
    else this.send('\r\nERROR\r\n');
  }
}

const SIM_PINS = ['NET', 'VCC', 'RST', 'RXD', 'TXD', 'GND'];
export const sim800l: ComponentDef = {
  type: 'sim800l',
  name: 'SIM800L GSM/GPRS module',
  category: 'Communication',
  description: 'AT-command GSM modem: AT, AT+CSQ, AT+CREG?, AT+CMGF=1, AT+CMGS (SMS), ATD (call). Sent SMS and calls appear on its panel. Needs 3.4–4.4 V.',
  width: 70,
  height: 80,
  pins: SIM_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 80 })),
  props: { signal: { type: 'range', label: 'Signal quality (CSQ)', default: 20, min: 0, max: 31, step: 1 } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, SIM_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 200));
    const st = ctx.state('gsm', () => ({ log: new Transcript() }));
    ctx.add(new SIM800L(n, n.VCC, n.GND, st.log, part.props.signal));
    ctx.view(() => ({ version: st.log.version, text: st.log.text }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={4} y={0} width={62} height={70} rx={3} fill="#c62828" />
      <rect x={10} y={4} width={34} height={20} rx={1} fill="#9e9e9e" />
      <text x={27} y={16} fontSize={4} fill="#333" textAnchor="middle">SIM800L</text>
      <TerminalView id={part.id} x={8} y={28} w={54} h={34} lines={4} />
      {SIM_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 70 V80`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={68} fontSize={3} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  ),
};

export const UART_MODULES: ComponentDef[] = [usbTtl, hc05, neo6m, sim800l];
