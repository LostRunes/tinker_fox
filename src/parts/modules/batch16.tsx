// Batch 16: breakout boards (Arduino Sensor Shield V5, prototype shield, Raspberry Pi T-Cobbler),
// UART radios (Ebyte E32 / Waveshare SX1262 HAT LoRa, Ai-Thinker RA-08 and Seeed LoRa-E5 LoRaWAN modems,
// Ai-Thinker TB-02 BLE mesh) and programmers / debuggers (ESP-Prog, USBasp, ST-LINK, PICkit 3, ULINK2).
import type { ComponentDef, PinDef } from '../types';
import { Resistor, VoltageSource } from '../../sim/solver';
import { FONT, nodesOf } from './sensors';
import { simpleDef } from './batch9';
import { Terminal, TerminalView, Transcript, UartDevice, sendFromProp } from './uart';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

// ── Arduino Sensor Shield V5 / Mega Sensor Shield V2 ───────────────────────
function sensorShield(mega: boolean): ComponentDef {
  const digital = Array.from({ length: mega ? 54 : 14 }, (_, i) => `D${i}`);
  const analog = Array.from({ length: mega ? 16 : 6 }, (_, i) => `A${i}`);
  const signals = [...digital, ...analog];
  const cols = signals.length;
  const width = Math.max(200, 30 + cols * 9);
  const pins: PinDef[] = [
    ...signals.map((s, i) => ({ id: s, label: s, x: 20 + i * 9, y: 8 })),
    ...signals.flatMap((s, i) => [
      { id: `S.${s}`, label: `${s} S`, x: 20 + i * 9, y: 40 },
      { id: `V.${s}`, label: `${s} V`, x: 20 + i * 9, y: 50 },
      { id: `G.${s}`, label: `${s} G`, x: 20 + i * 9, y: 60 },
    ]),
    { id: '5V', label: '5V', x: 20, y: 80 },
    { id: 'GND', label: 'GND', x: 30, y: 80, ground: true },
    { id: 'EXT+', label: 'Servo power +', x: 50, y: 80 },
    { id: 'EXT-', label: 'Servo power −', x: 60, y: 80, ground: true },
  ];
  return {
    type: mega ? 'mega-sensor-shield' : 'sensor-shield-v5',
    name: mega ? 'Arduino Mega Sensor Shield V2' : 'Arduino Sensor Shield V5',
    category: 'Modules',
    description: `Breakout shield: every ${mega ? 'Mega' : 'Uno'} I/O pin gets a 3-pin G/V/S header, so sensor and servo cables plug straight in. The top row goes to the board (wire it pin-for-pin, as if stacked); each S pin is that signal, every V is 5 V and every G is ground. With the jumper removed, the V row runs from EXT+ instead (a separate servo supply).`,
    width,
    height: 90,
    pins,
    pinLabels: false,
    props: { jumper: { type: 'select', label: 'Servo power jumper', default: 'on', options: [option('on', 'Fitted (V = board 5 V)'), option('off', 'Removed (V = EXT+)')] } },
    internal: [...signals.map((s) => [s, `S.${s}`]), ['GND', 'EXT-', ...signals.map((s) => `G.${s}`)]],
    electrical(ctx, part) {
      const v = ctx.node(part.props.jumper === 'off' ? 'EXT+' : '5V');
      for (const s of signals) ctx.add(new Resistor(ctx.node(`V.${s}`), v, 0.001));
    },
    Render: () => (
      <g>
        <rect x={0} y={0} width={width} height={90} rx={4} fill="#1d5aa8" stroke="#0d2f5c" />
        {signals.map((s, i) => (
          <g key={s}>
            <rect x={16 + i * 9} y={36} width={8} height={28} rx={1} fill="#111" />
            <text x={20 + i * 9} y={26} fontSize={3.2} fill="#fff" textAnchor="middle" fontFamily={FONT}>
              {s}
            </text>
          </g>
        ))}
        <text x={width - 50} y={82} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {mega ? 'Mega Sensor Shield' : 'Sensor Shield V5'}
        </text>
      </g>
    ),
  };
}

// ── Prototype shield ───────────────────────────────────────────────────────
const UNO_SIGNALS = [...Array.from({ length: 14 }, (_, i) => `D${i}`), ...Array.from({ length: 6 }, (_, i) => `A${i}`)];
const protoShield: ComponentDef = {
  type: 'prototype-shield',
  name: 'Prototype shield (Uno / Mega, with mini breadboard)',
  category: 'Modules',
  description: 'Solder-area shield: each Uno pin (top row, wire it to the board pin-for-pin) is repeated on a pad below it, with 5 V and GND rails of six pads each, two LED / button footprints wired to D13 and D2 ("L" and "KEY", optional), and room for the 170-point mini breadboard (use the mini breadboard part on top).',
  width: 240,
  height: 90,
  pinLabels: false,
  pins: [
    ...UNO_SIGNALS.map((s, i) => ({ id: s, label: s, x: 20 + i * 10, y: 8 })),
    ...UNO_SIGNALS.map((s, i) => ({ id: `P.${s}`, label: `${s} pad`, x: 20 + i * 10, y: 26 })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `5V.${i + 1}`, label: '5V', x: 20 + i * 10, y: 70 })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `GND.${i + 1}`, label: 'GND', x: 100 + i * 10, y: 70, ground: true })),
  ],
  props: {
    led: { type: 'boolean', label: 'LED "L" fitted (D13)', default: true },
    key: { type: 'boolean', label: 'Button "KEY" pressed (D2 to GND)', default: false },
  },
  internal: [...UNO_SIGNALS.map((s) => [s, `P.${s}`]), Array.from({ length: 6 }, (_, i) => `5V.${i + 1}`), Array.from({ length: 6 }, (_, i) => `GND.${i + 1}`)],
  electrical(ctx, part) {
    const gnd = ctx.node('GND.1');
    if (part.props.led) {
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node('D13'), mid, 1000));
      ctx.add(new Resistor(mid, gnd, 600));
    }
    if (part.props.key) ctx.add(new Resistor(ctx.node('D2'), gnd, 50));
  },
  Render: () => (
    <g>
      <rect x={0} y={0} width={240} height={90} rx={4} fill="#2e7d32" stroke="#1b4d1d" />
      {Array.from({ length: 22 }, (_, c) =>
        Array.from({ length: 3 }, (_, r) => <circle key={`${c}-${r}`} cx={20 + c * 10} cy={40 + r * 8} r={1.6} fill="#c9a74a" />),
      )}
      <text x={200} y={82} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        ProtoShield
      </text>
    </g>
  ),
};

// ── Raspberry Pi T-Cobbler ─────────────────────────────────────────────────
const PI_HEADER: (number | string)[] = ['3V3', '5V', 2, '5V', 3, 'GND', 4, 14, 'GND', 15, 17, 18, 27, 'GND', 22, 23, '3V3', 24, 10, 'GND', 9, 25, 11, 8, 'GND', 7, 0, 1, 5, 'GND', 6, 12, 13, 'GND', 19, 16, 26, 20, 'GND', 21];
const cobblerPins: PinDef[] = PI_HEADER.flatMap((p, i) => {
  const n = i + 1;
  const name = typeof p === 'number' ? `GPIO${p}` : p;
  return [
    { id: `H${n}`, label: `Pi pin ${n}`, x: 20 + Math.floor(i / 2) * 10, y: n % 2 ? 18 : 8 },
    { id: `B${n}`, label: name, x: 20 + Math.floor(i / 2) * 10, y: n % 2 ? 50 : 60, ground: p === 'GND' || undefined },
  ];
});
const tCobbler: ComponentDef = {
  type: 'pi-t-cobbler',
  name: 'Raspberry Pi GPIO T-Cobbler / expansion board',
  category: 'Modules',
  description: 'Brings the 40-pin header to a breadboard with every pin labelled: the top double row is the ribbon side (wire it to the Pi\'s header pins 1–40), the bottom double row carries the same signals named GPIO2, 3V3, GND… for the breadboard.',
  width: 230,
  height: 70,
  pinLabels: false,
  pins: cobblerPins,
  internal: PI_HEADER.map((_, i) => [`H${i + 1}`, `B${i + 1}`]),
  Render: () => (
    <g>
      <rect x={0} y={0} width={230} height={70} rx={3} fill="#212121" />
      <rect x={14} y={4} width={204} height={18} rx={2} fill="#3a3a3a" />
      {cobblerPins
        .filter((p) => p.id.startsWith('B'))
        .map((p) => (
          <text key={p.id} x={p.x} y={p.y < 55 ? p.y - 5 : p.y + 8} fontSize={2.8} fill="#ffeb3b" textAnchor="middle" fontFamily={FONT}>
            {String(p.label).replace('GPIO', '')}
          </text>
        ))}
      <text x={115} y={36} fontSize={6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
        T-Cobbler
      </text>
    </g>
  ),
};

// ── UART LoRa transceivers (Ebyte E32, Waveshare SX1262 HAT) ───────────────
const LORA_UART = new Set<LoraUart>();
class LoraUart extends UartDevice {
  private cfg: number[] = [];
  private busyUntil = 0;
  constructor(n: N, readonly channel: number, readonly address: number, readonly band: string) {
    super(n, n.VCC, n.GND, 'RXD', 'TXD', 9600, { inputs: ['M0', 'M1'], outputs: ['AUX'], vmin: 2.3, pullUps: { M0: 100_000, M1: 100_000 } });
    LORA_UART.add(this);
  }
  detach() {
    super.detach();
    LORA_UART.delete(this);
  }
  private mode() {
    return (this.level('M1') ? 2 : 0) | (this.level('M0') ? 1 : 0);
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) this.drive('AUX', true);
  }
  protected onByte(b: number) {
    if (this.mode() === 3) {
      // Configuration (sleep) mode: C1 C1 C1 reads the parameters, C3 C3 C3 the version.
      this.cfg.push(b);
      if (this.cfg.length === 3) {
        const [a, c, d] = this.cfg;
        this.cfg = [];
        if (a === 0xc1 && c === 0xc1 && d === 0xc1) this.send([0xc0, this.address >> 8, this.address & 0xff, 0x1a, this.channel, 0x44]);
        else if (a === 0xc3 && c === 0xc3 && d === 0xc3) this.send([0xc3, 0x32, 0x01, 0x0d]);
      }
      return;
    }
    if (this.mode() !== 0 && this.mode() !== 1) return;
    // Busy (AUX low) while the packet is on air: ≈ 2.4 kbps air rate plus a 2 ms preamble.
    const now = this.host.now();
    this.busyUntil = Math.max(this.busyUntil, now) + 8 / 2400;
    this.drive('AUX', false);
    this.flush();
    const until = this.busyUntil;
    this.after(until - now + 0.002, () => {
      if (this.busyUntil === until) {
        this.drive('AUX', true);
        this.flush();
      }
    });
    for (const o of LORA_UART) {
      if (o === this || !o.powered || o.channel !== this.channel || o.band !== this.band) continue;
      if (o.address !== this.address && o.address !== 0xffff && this.address !== 0xffff) continue;
      o.relay(b, until - now + 0.002);
    }
  }
  relay(b: number, delay: number) {
    this.after(delay, () => {
      const m = this.mode();
      if (this.powered && (m === 0 || m === 2)) this.send([b]);
    });
  }
}
function loraUart(o: { type: string; name: string; description: string; band: string; color: string }): ComponentDef {
  return simpleDef({
    type: o.type,
    name: o.name,
    category: 'Communication',
    description: `${o.description} Transparent mode with M0 = M1 = LOW at 9600 baud: bytes on RXD reach every powered module with the same channel and address (or 0xFFFF broadcast) and come out of their TXD; AUX is LOW while sending. M0 = M1 = HIGH is configuration mode (C1 C1 C1 reads the parameters).`,
    pins: ['M0', 'M1', 'RXD', 'TXD', 'AUX', 'VCC', 'GND'],
    color: o.color,
    props: {
      channel: { type: 'range', label: 'Channel', default: 23, min: 0, max: 31, step: 1, unit: '' },
      address: { type: 'range', label: 'Address (65535 = broadcast)', default: 0, min: 0, max: 65535, step: 1, unit: '' },
    },
    summary: (p) => `CH${p.channel} · ${o.band}`,
    build: (ctx, n, p) => {
      ctx.add(new Resistor(n.VCC, n.GND, 300));
      ctx.add(new LoraUart(n, Number(p.channel), Number(p.address), o.band));
    },
  });
}
const e32 = loraUart({ type: 'ebyte-e32-433t30s', name: 'Ebyte E32-433T30S LoRa (UART, 1 W)', description: 'SX1278-based 433 MHz transparent serial module, 5 km class.', band: '433', color: '#1565c0' });
const sx1262Hat = loraUart({ type: 'waveshare-sx1262-hat', name: 'Waveshare SX1262 LoRa HAT (UART, 915 MHz)', description: 'Raspberry Pi HAT with an Ebyte E22 (SX1262) module on the Pi UART (GPIO14/15), M0/M1 jumpers or GPIO22/27.', band: '915', color: '#212121' });

// ── LoRaWAN AT modems (Ai-Thinker RA-08, Seeed LoRa-E5) ─────────────────────
class LoraWan extends UartDevice {
  private line = '';
  private joined = false;
  constructor(n: N, readonly flavour: 'ra08' | 'e5', readonly log: Transcript, readonly coverage: boolean) {
    super(n, n.VCC, n.GND, 'RX', 'TX', flavour === 'e5' ? 9600 : 9600, { vmin: 2.5 });
  }
  protected onByte(b: number) {
    if (b === 0x0a || b === 0x0d) {
      const cmd = this.line.trim();
      this.line = '';
      if (cmd) this.command(cmd);
    } else this.line += String.fromCharCode(b);
  }
  private reply(lines: string[], delay = 0.02) {
    this.after(delay, () => this.send(lines.map((l) => `${l}\r\n`).join('')));
  }
  private command(cmd: string) {
    const c = cmd.toUpperCase();
    if (this.flavour === 'e5') {
      if (c === 'AT') this.reply(['+AT: OK']);
      else if (c === 'AT+ID') this.reply(['+ID: DevAddr, 26:0B:5E:7A', '+ID: DevEui, 2C:F7:F1:20:32:30:A5:1C', '+ID: AppEui, 80:00:00:00:00:00:00:06']);
      else if (c.startsWith('AT+MODE')) this.reply([`+MODE: ${c.split('=')[1] ?? 'LWOTAA'}`]);
      else if (c.startsWith('AT+DR') || c.startsWith('AT+KEY') || c.startsWith('AT+CH') || c.startsWith('AT+CLASS')) this.reply([`+${c.slice(3).split('=')[0]}: OK`]);
      else if (c === 'AT+JOIN') {
        this.reply(['+JOIN: Start', '+JOIN: NORMAL']);
        this.after(2, () => {
          this.joined = this.coverage;
          this.reply(this.coverage ? ['+JOIN: Network joined', '+JOIN: NetID 000013 DevAddr 26:0B:5E:7A', '+JOIN: Done'] : ['+JOIN: Join failed', '+JOIN: Done']);
        });
      } else if (c.startsWith('AT+MSG') || c.startsWith('AT+CMSG') || c.startsWith('AT+MSGHEX')) {
        const payload = cmd.slice(cmd.indexOf('=') + 1).replace(/^"|"$/g, '');
        if (!this.joined) {
          this.reply([`+${c.split('=')[0].slice(3)}: Please join network first`]);
          return;
        }
        this.log.add(`uplink: ${payload}\n`);
        const tag = c.split('=')[0].slice(3);
        this.reply([`+${tag}: Start`, `+${tag}: TX "${payload}"`]);
        this.after(1.5, () => this.reply([`+${tag}: RXWIN1, RSSI -56, SNR 9.5`, `+${tag}: Done`]));
      } else this.reply(['+AT: ERROR(-1)']);
      return;
    }
    // Ai-Thinker RA-08 / RA-08H (ASR6601) LoRaWAN AT set.
    if (c === 'AT') this.reply(['OK']);
    else if (c.startsWith('AT+CDEVEUI?')) this.reply(['+CDEVEUI:00956906000064A7', 'OK']);
    else if (c.startsWith('AT+CJOINMODE') || c.startsWith('AT+CDEVEUI') || c.startsWith('AT+CAPPEUI') || c.startsWith('AT+CAPPKEY') || c.startsWith('AT+CULDLMODE') || c.startsWith('AT+CWORKMODE') || c.startsWith('AT+CCLASS') || c.startsWith('AT+CFREQBANDMASK')) this.reply(['OK']);
    else if (c.startsWith('AT+CJOIN=')) {
      this.reply(['OK']);
      this.after(2, () => {
        this.joined = this.coverage;
        this.reply([this.coverage ? '+CJOIN:OK' : '+CJOIN:FAIL']);
      });
    } else if (c.startsWith('AT+DTRX=')) {
      const parts = cmd.slice(8).split(',');
      const hex = parts[3] ?? '';
      if (!this.joined) {
        this.reply(['ERROR:-1']);
        return;
      }
      this.log.add(`uplink: ${hex}\n`);
      this.reply(['OK+SEND:' + String((hex.length / 2) | 0).padStart(2, '0')]);
      this.after(1.5, () => this.reply(['OK+SENT:01']));
    } else this.reply(['ERROR:-1']);
  }
}
function loraWan(o: { type: string; name: string; description: string; flavour: 'ra08' | 'e5'; color: string }): ComponentDef {
  const pins = ['VCC', 'GND', 'TX', 'RX'];
  return {
    ...simpleDef({
      type: o.type,
      name: o.name,
      category: 'Communication',
      description: `${o.description} The gateway and network server are simulated: a join succeeds when "In gateway coverage" is on, and uplinks show in the module's log.`,
      pins,
      color: o.color,
      props: { coverage: { type: 'boolean', label: 'In gateway coverage', default: true } },
      summary: () => 'LoRaWAN',
      build: (ctx, n, p) => {
        ctx.add(new Resistor(n.VCC, n.GND, 300));
        const st = ctx.state('log', () => ({ log: new Transcript() }));
        ctx.add(new LoraWan(n, o.flavour, st.log, !!p.coverage));
        ctx.view(() => ({ version: st.log.version, text: st.log.text }));
      },
    }),
  };
}
const ra08 = loraWan({ type: 'ai-thinker-ra08', name: 'Ai-Thinker RA-08 (ASR6601) LoRaWAN module', description: 'LoRaWAN SoC module with an AT interface at 9600 baud: AT+CJOINMODE / AT+CDEVEUI / AT+CAPPKEY, AT+CJOIN=1,0,10,8 (→ +CJOIN:OK), AT+DTRX=1,2,len,hex uplinks (→ OK+SEND / OK+SENT).', flavour: 'ra08', color: '#212121' });
const loraE5 = loraWan({ type: 'seeed-lora-e5', name: 'Seeed LoRa-E5 dev kit (STM32WLE5)', description: 'LoRaWAN module with Seeed\'s AT firmware at 9600 baud: AT+ID, AT+MODE=LWOTAA, AT+JOIN (→ +JOIN: Network joined), AT+MSG="text" / AT+CMSGHEX uplinks.', flavour: 'e5', color: '#2e7d32' });

// ── Ai-Thinker TB-02 BLE mesh ──────────────────────────────────────────────
const MESH = new Set<MeshNode>();
class MeshNode extends UartDevice {
  constructor(n: N, readonly net: number) {
    super(n, n.VCC, n.GND, 'RX', 'TX', 115_200, { vmin: 1.9 });
    MESH.add(this);
  }
  detach() {
    super.detach();
    MESH.delete(this);
  }
  protected onByte(b: number) {
    for (const o of MESH) if (o !== this && o.net === this.net && o.powered) o.relay(b);
  }
  relay(b: number) {
    this.after(0.005, () => this.send([b]));
  }
}
const tb02 = simpleDef({
  type: 'ai-thinker-tb02',
  name: 'Ai-Thinker TB-02 BLE 5.0 Mesh module',
  category: 'Communication',
  description: 'BLE mesh controller module (TLSR8253) in transparent mode at 115 200 baud: bytes sent to one node are relayed through the mesh to every other powered node of the same network, ≈ 5 ms per hop.',
  pins: ['VCC', 'GND', 'TX', 'RX'],
  color: '#1565c0',
  props: { net: { type: 'range', label: 'Mesh network', default: 1, min: 1, max: 16, step: 1, unit: '' } },
  summary: (p) => `mesh ${p.net}`,
  build: (ctx, n, p) => {
    ctx.add(new Resistor(n.VCC, n.GND, 300));
    ctx.add(new MeshNode(n, Number(p.net)));
  },
});

// ── Programmers and debug probes ───────────────────────────────────────────
const ESPPROG_PINS = ['TXD', 'RXD', 'GND', '3V3', '5V', 'EN', 'IO0', 'TMS', 'TCK', 'TDI', 'TDO'];
const espProg: ComponentDef = {
  type: 'esp-prog',
  name: 'ESP-Prog (JTAG + UART)',
  category: 'Communication',
  description: 'Espressif\'s debug board: its program UART is a PC serial terminal (TXD → board RX, RXD → board TX, 115 200 baud) and it powers the target with 3.3 V or 5 V. Uploading and JTAG debugging are done by the simulator directly, so EN / IO0 / JTAG pins are not driven.',
  width: 120,
  height: 80,
  pins: ESPPROG_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 80, ground: id === 'GND' || undefined })),
  props: {
    send: { type: 'send', label: 'Send to board', default: null },
    baud: { type: 'select', label: 'Baud rate', default: '115200', options: ['9600', '57600', '115200'].map((b) => option(b)) },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ESPPROG_PINS);
    ctx.add(new VoltageSource(n['5V'], n.GND, 5, 0.2));
    ctx.add(new VoltageSource(n['3V3'], n.GND, 3.3, 0.3));
    const st = ctx.state('term', () => ({ log: new Transcript(), lastId: 0 }));
    const term = new Terminal({ RXD: n.RXD, TXD: n.TXD }, n['5V'], n.GND, parseInt(part.props.baud, 10), st.log);
    ctx.add(term);
    sendFromProp(term, part.props.send, st, '\n');
    ctx.view(() => ({ version: st.log.version, text: st.log.text }));
  },
  Render: ({ part }) => (
    <g>
      <rect x={0} y={0} width={120} height={72} rx={4} fill="#1b1b1f" />
      <TerminalView id={part.id} x={6} y={6} w={108} h={50} />
      {ESPPROG_PINS.map((p, i) => (
        <text key={p} x={10 + i * 10} y={68} fontSize={3.4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {p}
        </text>
      ))}
    </g>
  ),
};

/** A programmer or probe: in the simulator sketches load directly, so it is a target-power source and pin-out reference. */
function programmer(o: { type: string; name: string; description: string; pins: string[]; power: Record<string, number>; color: string; title: string }): ComponentDef {
  return simpleDef({
    type: o.type,
    name: o.name,
    category: 'Communication',
    description: `${o.description} In Tinker Fox the code is loaded into the target directly, so only its target power${Object.keys(o.power).length ? ` (${Object.entries(o.power).map(([p, v]) => `${p} = ${v} V`).join(', ')})` : ' (none — it only senses VREF)'} is simulated; the programming pins are a wiring reference.`,
    pins: o.pins,
    color: o.color,
    summary: () => o.title,
    build: (ctx, n) => {
      for (const [pin, volts] of Object.entries(o.power)) ctx.add(new VoltageSource(n[pin], n.GND, volts, 0.5));
      for (const p of o.pins) if (!(p in o.power) && p !== 'GND') ctx.add(new Resistor(n[p], n.GND, 1e7));
    },
  });
}
const usbasp = programmer({ type: 'usbasp', name: 'USBasp AVR programmer (also AVR USB ISP for AT89S5x)', description: '10-pin ISP programmer for AVRs and AT89S5x 8051s (MOSI, MISO, SCK, RST), supplying 5 V to the target (3.3 V with the jumper moved).', pins: ['MOSI', 'MISO', 'SCK', 'RST', 'VCC', 'GND'], power: { VCC: 5 }, color: '#1565c0', title: 'USBasp' });
const stlink = programmer({ type: 'st-link-v2', name: 'ST-LINK V2 (full & mini)', description: 'SWD / SWIM probe for STM32 and STM8 (SWDIO, SWCLK, RST, SWIM) with 3.3 V and 5 V target supply pins.', pins: ['SWDIO', 'SWCLK', 'RST', 'SWIM', '3V3', '5V', 'GND'], power: { '3V3': 3.3, '5V': 5 }, color: '#9e9e9e', title: 'ST-LINK V2' });
const pickit3 = programmer({ type: 'pickit3', name: 'PICkit 3', description: 'Microchip ICSP programmer for PIC / dsPIC (VPP/MCLR, VDD, GND, PGD, PGC, AUX), able to power small targets at 5 V.', pins: ['VPP', 'VDD', 'GND', 'PGD', 'PGC', 'AUX'], power: { VDD: 5 }, color: '#e53935', title: 'PICkit 3' });
const ulink2 = programmer({ type: 'ulink2', name: 'Keil ULINK2', description: 'JTAG / SWD debug adapter for ARM (TMS/SWDIO, TCK/SWCLK, TDI, TDO/SWO, nRESET, VREF); it senses the target voltage and supplies none.', pins: ['VREF', 'TMS', 'TCK', 'TDI', 'TDO', 'NRST', 'GND'], power: {}, color: '#1565c0', title: 'ULINK2' });

export const BATCH_16: ComponentDef[] = [sensorShield(false), sensorShield(true), protoShield, tCobbler, e32, sx1262Hat, ra08, loraE5, tb02, espProg, usbasp, stlink, pickit3, ulink2];
