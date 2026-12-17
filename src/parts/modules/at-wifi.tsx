// AT-command Wi-Fi modules (ESP-AT style firmware): the Ai-Thinker Ai-WB2-12F (BL602), an ESP-01 running AT
// firmware, and the Uno / Mega + WiFi R3 combo boards whose DIP switches route a serial port to their ESP8266.
// Sockets are real: AT+CIPSTART opens a TCP (or TLS) connection through the simulator's network bridge.
import type { ComponentDef, ElecContext } from '../types';
import { Resistor } from '../../sim/solver';
import { NetClient } from '../../sim/hal/net-client';
import { SockState } from '../../sim/hal/net-protocol';
import { FONT, nodesOf } from './sensors';
import { UartDevice } from './uart';
import { arduinoMega, arduinoUno } from '../arduino';

type N = Record<string, number>;
const MAX_LINKS = 5;
const option = (value: string, label = value) => ({ value, label });

interface Link {
  sock: number;
  /** CIPSTART waiting for the connection result. */
  starting: boolean;
  server: boolean;
}

/** ESP-AT command set over UART: Wi-Fi join, TCP/SSL client and server sockets, +IPD delivery. */
export class AtWifi extends UartDevice {
  readonly net = new NetClient();
  private line = '';
  private echo = true;
  private multi = false;
  private dinfo = false;
  private joined = '';
  private readonly links = new Map<number, Link>();
  private sending: { link: number; len: number; data: number[] } | null = null;
  private listening = false;
  private polling = false;
  constructor(
    n: N,
    vcc: number,
    gnd: number,
    rx: string,
    tx: string,
    baud: number,
    readonly ip: string,
    readonly firmware: string,
    vmin = 3,
  ) {
    super(n, vcc, gnd, rx, tx, baud, { vmin });
  }
  detach() {
    super.detach();
    this.net.dispose();
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.after(0.05, () => this.send('\r\nready\r\n'));
    else this.reset();
  }
  private reset() {
    for (const l of this.links.values()) this.net.close(l.sock);
    this.links.clear();
    if (this.listening) this.net.unlisten(0);
    this.listening = false;
    this.joined = '';
    this.multi = false;
    this.echo = true;
    this.sending = null;
  }
  protected onByte(b: number) {
    if (this.sending) {
      const s = this.sending;
      s.data.push(b);
      if (s.data.length >= s.len) {
        this.sending = null;
        const link = this.links.get(s.link);
        if (link) this.net.send(link.sock, new Uint8Array(s.data));
        this.send(`\r\nRecv ${s.len} bytes\r\n\r\nSEND OK\r\n`);
      }
      return;
    }
    const c = String.fromCharCode(b);
    if (c === '\n') {
      const cmd = this.line.replace(/\r$/, '').trim();
      this.line = '';
      if (cmd) this.command(cmd);
      return;
    }
    this.line += c;
  }
  private ok(body = '') {
    this.send(`${body ? `${body}\r\n` : ''}\r\nOK\r\n`);
  }
  private error() {
    this.send('\r\nERROR\r\n');
  }
  private freeLink() {
    for (let i = 0; i < MAX_LINKS; i++) if (!this.links.has(i)) return i;
    return -1;
  }
  private args(s: string) {
    return [...s.matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map((m) => (m[1] !== undefined ? m[1] : m[2].trim()));
  }
  private command(cmd: string) {
    if (this.echo) this.send(`${cmd}\r\n`);
    const up = cmd.toUpperCase();
    const eq = cmd.indexOf('=');
    const name = (eq >= 0 ? up.slice(0, eq) : up).replace(/_(CUR|DEF)$/, '');
    const a = eq >= 0 ? this.args(cmd.slice(eq + 1)) : [];
    switch (name) {
      case 'AT':
        return this.ok();
      case 'ATE0':
        this.echo = false;
        return this.ok();
      case 'ATE1':
        this.echo = true;
        return this.ok();
      case 'AT+RST':
        this.ok();
        this.reset();
        this.after(0.3, () => this.send('\r\nready\r\n'));
        return;
      case 'AT+GMR':
        return this.ok(`AT version:${this.firmware}\r\nSDK version:2.2.1(6ab97e9)\r\ncompile time:Jan  1 2026 00:00:00\r\nBin version(Wroom 02):1.7.5`);
      case 'AT+CWLAP':
        return this.ok('+CWLAP:(3,"TinkerFox",-52,"02:00:00:00:00:01",6)\r\n+CWLAP:(4,"Neighbour-5G",-80,"02:00:00:00:00:02",11)');
      case 'AT+CWJAP?':
        return this.joined ? this.ok(`+CWJAP:"${this.joined}","02:00:00:00:00:01",6,-52`) : this.ok('No AP');
      case 'AT+CWJAP':
        if (!a[0]) return this.error();
        this.after(1.2, () => {
          this.joined = a[0];
          this.send('WIFI CONNECTED\r\n');
          this.after(0.3, () => this.send('WIFI GOT IP\r\n\r\nOK\r\n'));
        });
        return;
      case 'AT+CWQAP':
        this.joined = '';
        this.ok();
        return this.send('WIFI DISCONNECT\r\n');
      case 'AT+CIFSR':
        return this.ok(`+CIFSR:STAIP,"${this.joined ? this.ip : '0.0.0.0'}"\r\n+CIFSR:STAMAC,"02:00:00:00:00:a5"`);
      case 'AT+CIPSTA?':
        return this.ok(`+CIPSTA:ip:"${this.joined ? this.ip : '0.0.0.0'}"\r\n+CIPSTA:gateway:"192.168.1.1"\r\n+CIPSTA:netmask:"255.255.255.0"`);
      case 'AT+CIPMUX':
        this.multi = a[0] === '1';
        return this.ok();
      case 'AT+CIPMUX?':
        return this.ok(`+CIPMUX:${this.multi ? 1 : 0}`);
      case 'AT+CIPDINFO':
        this.dinfo = a[0] === '1';
        return this.ok();
      case 'AT+CIPSTATUS': {
        const stat = !this.joined ? 5 : this.links.size ? 3 : 2;
        const rows = [...this.links.entries()].map(([id, l]) => `+CIPSTATUS:${id},"TCP","0.0.0.0",0,0,${l.server ? 1 : 0}`);
        return this.ok([`STATUS:${stat}`, ...rows].join('\r\n'));
      }
      case 'AT+CIPSTART':
        return this.start(a);
      case 'AT+CIPSEND': {
        const id = this.multi ? Number(a[0]) : 0;
        const len = Number(this.multi ? a[1] : a[0]);
        if (!this.links.has(id) || !(len > 0) || len > 2048) return this.error();
        this.sending = { link: id, len, data: [] };
        return this.send('\r\nOK\r\n> ');
      }
      case 'AT+CIPCLOSE': {
        const id = this.multi ? Number(a[0] ?? 0) : 0;
        const l = this.links.get(id);
        if (!l) return this.error();
        this.net.close(l.sock);
        this.links.delete(id);
        this.send(this.multi ? `${id},CLOSED\r\n` : 'CLOSED\r\n');
        return this.ok();
      }
      case 'AT+CIPSERVER': {
        if (a[0] === '1') {
          this.net.listen(0, Number(a[1] ?? 333));
          this.listening = true;
          this.poll();
        } else if (this.listening) {
          this.net.unlisten(0);
          this.listening = false;
        }
        return this.ok();
      }
      case 'AT+PING':
        return this.joined ? this.ok('+12') : this.error();
      default:
        // Configuration commands that need no action here.
        if (/^AT\+(CWMODE|CWAUTOCONN|CWDHCP|CIPSSLSIZE|CIPSTO|CIPRECVMODE|UART|SYSSTORE|SLEEP|CWHOSTNAME|CIPDNS|CWCOUNTRY|SYSLOG|CIPMODE|RFPOWER|CIPSSLCCONF)/.test(name)) return this.ok();
        return this.error();
    }
  }
  private start(a: string[]) {
    const id = this.multi ? Number(a.shift()) : 0;
    const [type, host, port] = [a[0]?.toUpperCase(), a[1], Number(a[2])];
    if (!this.joined || !host || !(port > 0)) return this.error();
    if (type !== 'TCP' && type !== 'SSL') return this.error();
    if (this.links.has(id)) return this.send('ALREADY CONNECTED\r\n\r\nERROR\r\n');
    this.net.connect(id, host, port, type === 'SSL');
    this.links.set(id, { sock: id, starting: true, server: false });
    this.poll();
  }
  /** Follows the sockets: connection results, received data (+IPD) and closes. */
  private poll() {
    if (this.polling) return;
    this.polling = true;
    const tick = () => {
      if (!this.powered || (!this.links.size && !this.listening)) {
        this.polling = false;
        return;
      }
      this.net.pace(this.host.now());
      if (this.listening && this.multi) {
        const sock = this.net.accept(0);
        const id = sock >= 0 ? this.freeLink() : -1;
        if (sock >= 0 && id >= 0) {
          this.links.set(id, { sock, starting: false, server: true });
          this.send(`${id},CONNECT\r\n`);
        } else if (sock >= 0) this.net.close(sock);
      }
      for (const [id, l] of this.links) {
        const st = this.net.state(l.sock);
        const tag = this.multi ? `${id},` : '';
        if (l.starting) {
          if (st === SockState.Open) {
            l.starting = false;
            this.send(`${tag}CONNECT\r\n\r\nOK\r\n`);
          } else if (st === SockState.Failed || st === SockState.Closed) {
            this.links.delete(id);
            this.send('ERROR\r\nCLOSED\r\n');
          }
          continue;
        }
        const n = this.net.available(l.sock);
        if (n > 0) {
          const data = this.net.read(l.sock, Math.min(n, 1460));
          const info = this.dinfo ? ',"93.184.216.34",80' : '';
          this.send([...new TextEncoder().encode(`\r\n+IPD,${tag}${data.length}${info}:`), ...data]);
        } else if (st === SockState.Closed || st === SockState.Failed) {
          this.links.delete(id);
          this.send(`${tag}CLOSED\r\n`);
        }
      }
      this.after(0.005, tick);
    };
    this.after(0.005, tick);
  }
}

const BAUD = { type: 'select' as const, label: 'UART baud rate', default: '115200', options: ['9600', '57600', '115200'].map((b) => option(b)) };
let ipCounter = 0;
const ipFor = (ctx: ElecContext) => ctx.state('ip', () => ({ ip: `192.168.1.${120 + (ipCounter++ % 100)}` })).ip;

// ── Ai-Thinker Ai-WB2-12F (BL602) ──────────────────────────────────────────
const WB2_PINS = ['VCC', 'GND', 'TXD', 'RXD', 'EN'];
const aiWb2: ComponentDef = {
  type: 'ai-wb2-12f',
  name: 'Ai-Thinker Ai-WB2-12F (BL602, AT firmware)',
  category: 'Communication',
  description:
    'RISC-V BL602 Wi-Fi 4 / BLE 5 module in the ESP-12F footprint, here running its AT firmware with the ESP-AT command set: AT+CWJAP joins (any SSID), AT+CIPSTART opens real TCP or SSL connections, AT+CIPSEND sends and received data arrives as +IPD. Works with WiFiEsp or plain AT sketches. TXD → board RX, RXD ← board TX; 3.3 V. BLE is not simulated.',
  width: 70,
  height: 60,
  pins: WB2_PINS.map((id, i) => ({ id, x: 15 + i * 10, y: 60 })),
  props: { baud: BAUD },
  electrical(ctx, part) {
    const n = nodesOf(ctx, WB2_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 200));
    ctx.add(new AtWifi(n, n.VCC, n.GND, 'RXD', 'TXD', Number(part.props.baud), ipFor(ctx), '1.7.5.0(Ai-Thinker BL602)', 2.8));
  },
  Render: () => (
    <g>
      <rect x={5} y={0} width={60} height={52} rx={2} fill="#1e1e1e" />
      <rect x={10} y={5} width={50} height={30} rx={1} fill="#b0b5bb" />
      <text x={35} y={22} fontSize={6} fill="#333" textAnchor="middle" fontFamily={FONT}>
        Ai-WB2-12F
      </text>
      {WB2_PINS.map((id, i) => (
        <text key={id} x={15 + i * 10} y={48} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {id}
        </text>
      ))}
    </g>
  ),
};

// ── ESP-01 with AT firmware ────────────────────────────────────────────────
const ESP01_PINS = ['GND', 'TX', 'IO2', 'EN', 'IO0', 'RST', 'RX', 'VCC'];
const esp01At: ComponentDef = {
  type: 'esp-01-at',
  name: 'ESP-01 Wi-Fi module (AT firmware)',
  category: 'Communication',
  description:
    'The classic ESP8266 ESP-01 as an Arduino Wi-Fi modem, running Espressif’s AT firmware: AT, AT+CWJAP, AT+CIFSR, AT+CIPMUX, AT+CIPSTART (TCP/SSL), AT+CIPSEND, +IPD, AT+CIPSERVER. Works with WiFiEsp (WiFi.init(&Serial1) or SoftwareSerial at 9600 — set the baud). TX → board RX, RX ← board TX; 3.3 V. To program the ESP8266 itself use the “ESP-01 (ESP8266)” board instead.',
  width: 60,
  height: 60,
  pins: ESP01_PINS.map((id, i) => ({ id, x: 10 + (i % 4) * 12, y: i < 4 ? 50 : 60 })),
  props: { baud: BAUD },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ESP01_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 200));
    ctx.add(new AtWifi(n, n.VCC, n.GND, 'RX', 'TX', Number(part.props.baud), ipFor(ctx), '1.7.5.0(Oct 20 2021 19:14:04)', 2.8));
  },
  Render: () => (
    <g>
      <rect x={2} y={0} width={56} height={44} rx={2} fill="#1a1a1a" />
      <rect x={6} y={4} width={22} height={18} rx={1} fill="#9e9e9e" />
      <text x={17} y={15} fontSize={4} fill="#333" textAnchor="middle" fontFamily={FONT}>
        ESP8266
      </text>
      <path d="M34 6 h18 v4 h-14 v4 h14 v4 h-14 v4 h14" fill="none" stroke="#d4af37" strokeWidth={1.2} />
      <text x={30} y={36} fontSize={4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
        ESP-01 · AT
      </text>
      {/* 2×4 header on the module's edge */}
      <rect x={4} y={44} width={48} height={16} fill="#2b2b2b" stroke="#111" strokeWidth={0.6} />
      {ESP01_PINS.map((id, i) => (
        <rect key={id} x={10 + (i % 4) * 12 - 1.5} y={(i < 4 ? 50 : 60) - 1.5} width={3} height={3} fill="#d4af37" />
      ))}
    </g>
  ),
};

// ── Uno / Mega + WiFi R3 combo boards ──────────────────────────────────────
/** A board with an on-board ESP8266 (AT firmware) whose DIP switches connect it to one of the MCU's serial ports. */
function wifiCombo(base: ComponentDef, type: string, name: string, port: [string, string], portName: string): ComponentDef {
  return {
    ...base,
    type,
    name,
    description: `${base.description} This combo board adds an ESP8266 running AT firmware: with the DIP switches set to “ATmega ↔ ESP8266” it is wired to ${portName} (pins ${port[0]} TX / ${port[1]} RX of the MCU) at 115200 baud, so WiFiEsp (WiFi.init(&${portName})) or plain AT commands reach the network. “USB ↔ ATmega” disconnects it.`,
    props: {
      ...(base.props ?? {}),
      dip: { type: 'select', label: 'DIP switches', default: 'mcu-esp', options: [option('mcu-esp', 'ATmega ↔ ESP8266'), option('usb-mcu', 'USB ↔ ATmega (ESP off)')] },
    },
    electrical(ctx, part) {
      base.electrical?.(ctx, part);
      if (part.props.dip !== 'mcu-esp') return;
      // The ESP's RX listens to the MCU's TX pin, its TX drives the MCU's RX pin.
      const n = { RX: ctx.node(port[0]), TX: ctx.node(port[1]), VCC: ctx.node('5V'), GND: ctx.node('GND.1') };
      ctx.add(new AtWifi(n, n.VCC, n.GND, 'RX', 'TX', 115200, ipFor(ctx), '1.7.5.0(Oct 20 2021 19:14:04)'));
    },
  };
}
const unoWifi = wifiCombo(arduinoUno, 'uno-wifi-r3-combo', 'Uno + WiFi R3 (ATmega328P + ESP8266)', ['1', '0'], 'Serial');
const megaWifi = wifiCombo(arduinoMega, 'mega-wifi-r3-combo', 'Mega + WiFi R3 (ATmega2560 + ESP8266)', ['14', '15'], 'Serial3');

export const AT_WIFI_PARTS: ComponentDef[] = [aiWb2, esp01At, unoWifi, megaWifi];
