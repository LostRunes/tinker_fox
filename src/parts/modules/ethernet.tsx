// WIZnet hardwired-TCP/IP Ethernet controllers (W5100, W5500) on SPI, with sockets bridged to the real
// network through the simulator's network worker. A virtual LAN answers DHCP (the board gets
// 192.168.1.177…) and DNS (host names resolve to placeholder addresses that are connected by name).
import type { ComponentDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { NetClient } from '../../sim/hal/net-client';
import { SockState } from '../../sim/hal/net-protocol';
import { FONT, nodesOf } from './sensors';
import { Card, SDCard } from './sd';

type N = Record<string, number>;
const SR = { CLOSED: 0x00, INIT: 0x13, LISTEN: 0x14, SYNSENT: 0x15, ESTABLISHED: 0x17, CLOSE_WAIT: 0x1c, UDP: 0x22 };
const BUF = 2048;
export const GATEWAY = [192, 168, 1, 1];

/** Placeholder addresses handed out by the virtual DNS, by host name. */
export const DNS_NAMES = new Map<string, string>();
export function dnsAddress(host: string) {
  for (const [ip, h] of DNS_NAMES) if (h === host) return ip.split('.').map(Number);
  const n = DNS_NAMES.size + 1;
  const ip = [10, 200, (n >> 8) & 255, n & 255];
  DNS_NAMES.set(ip.join('.'), host);
  return ip;
}

interface Sock {
  regs: Uint8Array;
  tx: Uint8Array;
  rx: Uint8Array;
  /** Network-worker socket currently serving it (−1 none). */
  net: number;
  listening: boolean;
  /** Datagrams waiting for the RX buffer (virtual DHCP / DNS replies). */
  udpIn: number[][];
  /**
   * Sn_TX_WR as last written by the MCU: reads return the value latched at the previous SEND, which
   * the Ethernet library relies on when it adds its own offset to buffer a datagram in pieces.
   */
  txWr: [number, number];
}

/** Register file and socket engine shared by both chips (W5100-style socket register offsets). */
class WizCore {
  readonly common = new Uint8Array(0x40);
  readonly socks: Sock[];
  readonly net = new NetClient();
  private dhcpCount = 0;
  constructor(readonly count: number, readonly chip: 'w5100' | 'w5500', readonly ipBase: number) {
    this.socks = Array.from({ length: count }, () => ({ regs: new Uint8Array(0x30), tx: new Uint8Array(BUF), rx: new Uint8Array(BUF), net: -1, listening: false, udpIn: [], txWr: [0, 0] }));
    this.reset();
  }
  reset() {
    this.common.fill(0);
    if (this.chip === 'w5500') {
      this.common[0x39] = 0x04; // VERSIONR
      this.common[0x2e] = 0xbf; // PHYCFGR: link up, 100 Mbit full duplex
    }
    this.common[0x17] = 0x07;
    this.common[0x18] = 0xd0;
    for (let i = 0; i < this.count; i++) this.closeSock(i);
  }
  private u16(r: Uint8Array, o: number) {
    return (r[o] << 8) | r[o + 1];
  }
  private set16(r: Uint8Array, o: number, v: number) {
    r[o] = (v >> 8) & 0xff;
    r[o + 1] = v & 0xff;
  }
  private closeSock(i: number) {
    const s = this.socks[i];
    if (s.net >= 0) this.net.close(s.net);
    if (s.listening) this.net.unlisten(i % 4);
    s.net = -1;
    s.listening = false;
    s.udpIn = [];
    s.regs[0x03] = SR.CLOSED;
    this.set16(s.regs, 0x20, BUF);
  }
  /** Keeps socket status and the receive buffer in step with the network before a register read. */
  private sync(i: number) {
    const s = this.socks[i];
    const r = s.regs;
    if (r[0x03] === SR.LISTEN) {
      const got = this.net.accept(i % 4);
      if (got >= 0) {
        s.net = got;
        r[0x03] = SR.ESTABLISHED;
        r[0x02] |= 0x01; // CON
      }
    }
    if (r[0x03] === SR.SYNSENT) {
      const st = this.net.state(s.net);
      if (st === SockState.Open) {
        r[0x03] = SR.ESTABLISHED;
        r[0x02] |= 0x01;
      } else if (st === SockState.Failed) {
        this.closeSock(i);
        r[0x02] |= 0x08; // TIMEOUT
      }
    }
    // Move received data into the RX ring.
    const wr = this.u16(r, 0x2a);
    const rd = this.u16(r, 0x28);
    let used = (wr - rd) & 0xffff;
    if (r[0x03] === SR.ESTABLISHED || r[0x03] === SR.CLOSE_WAIT) {
      const data = this.net.read(s.net, BUF - used);
      for (let k = 0; k < data.length; k++) s.rx[(wr + k) & (BUF - 1)] = data[k];
      if (data.length) {
        this.set16(r, 0x2a, (wr + data.length) & 0xffff);
        used += data.length;
        r[0x02] |= 0x04; // RECV
      }
      if (r[0x03] === SR.ESTABLISHED && this.net.state(s.net) === SockState.Closed && !this.net.available(s.net)) r[0x03] = SR.CLOSE_WAIT;
    } else if (r[0x03] === SR.UDP) {
      while (s.udpIn.length && used + s.udpIn[0].length <= BUF) {
        const d = s.udpIn.shift()!;
        const at = this.u16(r, 0x2a);
        for (let k = 0; k < d.length; k++) s.rx[(at + k) & (BUF - 1)] = d[k];
        this.set16(r, 0x2a, (at + d.length) & 0xffff);
        used += d.length;
        r[0x02] |= 0x04;
      }
    }
    this.set16(r, 0x26, used);
    this.set16(r, 0x20, BUF - ((this.u16(r, 0x24) - this.u16(r, 0x22)) & 0xffff));
  }
  readSock(i: number, off: number) {
    if (i >= this.count) return 0;
    if (off >= 0x02 && off <= 0x2b) this.sync(i);
    return this.socks[i].regs[off] ?? 0;
  }
  writeSock(i: number, off: number, v: number) {
    if (i >= this.count) return;
    const s = this.socks[i];
    if (off === 0x02) {
      s.regs[0x02] &= ~v; // interrupt flags clear when written with 1
      return;
    }
    if (off === 0x01) {
      this.command(i, v);
      return;
    }
    if (off === 0x24 || off === 0x25) {
      s.txWr[off - 0x24] = v;
      return;
    }
    s.regs[off] = v;
  }
  private ip(r: Uint8Array, o: number) {
    return `${r[o]}.${r[o + 1]}.${r[o + 2]}.${r[o + 3]}`;
  }
  private command(i: number, cmd: number) {
    const s = this.socks[i];
    const r = s.regs;
    const proto = r[0x00] & 0x0f;
    if (cmd === 0x01) {
      // OPEN
      if (s.net >= 0) this.net.close(s.net);
      s.net = -1;
      r[0x03] = proto === 1 ? SR.INIT : proto === 2 ? SR.UDP : SR.CLOSED;
      for (const o of [0x22, 0x24, 0x28, 0x2a]) this.set16(r, o, 0);
      s.txWr = [0, 0];
    } else if (cmd === 0x02 && r[0x03] === SR.INIT) {
      // LISTEN
      r[0x03] = SR.LISTEN;
      s.listening = true;
      this.net.listen(i % 4, this.u16(r, 0x04));
    } else if (cmd === 0x04 && r[0x03] === SR.INIT) {
      // CONNECT: placeholder addresses from the virtual DNS are connected by name.
      const ip = this.ip(r, 0x0c);
      s.net = i;
      this.net.connect(i, DNS_NAMES.get(ip) ?? ip, this.u16(r, 0x10));
      r[0x03] = SR.SYNSENT;
    } else if (cmd === 0x08 || cmd === 0x10) {
      // DISCON / CLOSE
      this.closeSock(i);
    } else if (cmd === 0x20) {
      // SEND
      const rd = this.u16(r, 0x22);
      const wr = (s.txWr[0] << 8) | s.txWr[1];
      this.set16(r, 0x24, wr);
      const n = (wr - rd) & 0xffff;
      const data = new Uint8Array(n);
      for (let k = 0; k < n; k++) data[k] = s.tx[(rd + k) & (BUF - 1)];
      if (r[0x03] === SR.UDP) this.udpSend(i, data);
      else if (s.net >= 0) this.net.send(s.net, data);
      this.set16(r, 0x22, wr);
      r[0x02] |= 0x10; // SEND_OK
    } else if (cmd === 0x40) {
      // RECV: the MCU has advanced RX_RD.
      r[0x02] &= ~0x04;
    }
    r[0x01] = 0;
  }
  /** Virtual LAN services: DHCP (port 67) and DNS (port 53); other datagrams are dropped. */
  private udpSend(i: number, payload: Uint8Array) {
    const r = this.socks[i].regs;
    const dport = this.u16(r, 0x10);
    const reply = (from: number[], port: number, data: number[]) => this.socks[i].udpIn.push([...from, port >> 8, port & 0xff, data.length >> 8, data.length & 0xff, ...data]);
    if (dport === 67 && payload.length >= 240 && payload[0] === 1) {
      const xid = [...payload.slice(4, 8)];
      const chaddr = [...payload.slice(28, 44)];
      let type = 0;
      for (let o = 240; o < payload.length && payload[o] !== 255; o += payload[o] === 0 ? 1 : payload[o + 1] + 2) if (payload[o] === 53) type = payload[o + 2];
      const ip = [192, 168, 1, this.ipBase + this.dhcpCount];
      if (type === 3) this.dhcpCount++;
      const msg = new Array(240).fill(0);
      msg[0] = 2;
      msg[1] = 1;
      msg[2] = 6;
      xid.forEach((b, k) => (msg[4 + k] = b));
      ip.forEach((b, k) => (msg[16 + k] = b));
      GATEWAY.forEach((b, k) => (msg[20 + k] = b));
      chaddr.forEach((b, k) => (msg[28 + k] = b));
      msg.splice(236, 4, 99, 130, 83, 99);
      const opts = [53, 1, type === 1 ? 2 : 5, 54, 4, ...GATEWAY, 51, 4, 0, 1, 81, 128, 1, 4, 255, 255, 255, 0, 3, 4, ...GATEWAY, 6, 4, ...GATEWAY, 255];
      reply(GATEWAY, 67, [...msg, ...opts]);
    } else if (dport === 53 && payload.length > 12) {
      // One question: answer with a placeholder A record for the name.
      const labels: string[] = [];
      let o = 12;
      while (o < payload.length && payload[o]) {
        labels.push(String.fromCharCode(...payload.slice(o + 1, o + 1 + payload[o])));
        o += payload[o] + 1;
      }
      const qEnd = o + 5;
      const addr = dnsAddress(labels.join('.'));
      const head = [payload[0], payload[1], 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0];
      reply(GATEWAY, 53, [...head, ...payload.slice(12, qEnd), 0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...addr]);
    }
  }
}

// ── SPI front ends ─────────────────────────────────────────────────────────
class Wiz extends PinDevice implements SPITarget {
  readonly core: WizCore;
  private frame: number[] = [];
  private addr = 0;
  private ctrl = 0;
  constructor(n: N, vcc: number, gnd: number, readonly chip: 'w5100' | 'w5500', ipBase: number) {
    super(n, vcc, gnd, { inputs: ['CS', 'RST'], vmin: 2.8, pullUps: { RST: 10_000 } });
    this.core = new WizCore(chip === 'w5500' ? 8 : 4, chip, ipBase);
    this.spi = this;
    this.bus = { spi: { mosi: n.MOSI, sck: n.SCK, miso: n.MISO } };
  }
  detach() {
    super.detach();
    this.core.net.dispose();
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'CS' && high) this.frame = [];
    if (pin === 'RST' && !high) this.core.reset();
  }
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  private readCommon(a: number) {
    return a === 0 ? this.core.common[0] & 0x7f : this.core.common[a] ?? 0;
  }
  private writeCommon(a: number, v: number) {
    if (a === 0 && v & 0x80) {
      this.core.reset();
      return;
    }
    if (a < this.core.common.length) this.core.common[a] = v;
  }
  /** W5100 address space: common 0x0000, sockets 0x0400 + n·0x100, TX 0x4000, RX 0x6000 (2 KB each). */
  private w5100(a: number, write: boolean, v: number) {
    const c = this.core;
    if (a < 0x0400) return write ? (this.writeCommon(a, v), 0) : this.readCommon(a);
    if (a < 0x0800) {
      const n = (a - 0x0400) >> 8;
      return write ? (c.writeSock(n, a & 0xff, v), 0) : c.readSock(n, a & 0xff);
    }
    if (a >= 0x4000 && a < 0x6000) {
      const n = (a - 0x4000) >> 11;
      if (n >= c.count) return 0;
      if (write) c.socks[n].tx[a & (BUF - 1)] = v;
      return c.socks[n].tx[a & (BUF - 1)];
    }
    if (a >= 0x6000 && a < 0x8000) {
      const n = (a - 0x6000) >> 11;
      return n < c.count ? c.socks[n].rx[a & (BUF - 1)] : 0;
    }
    return 0;
  }
  /** W5500: block select — 0 common, 4n+1 socket registers, 4n+2 TX buffer, 4n+3 RX buffer. */
  private w5500(bsb: number, a: number, write: boolean, v: number) {
    const c = this.core;
    if (bsb === 0) return write ? (this.writeCommon(a, v), 0) : this.readCommon(a);
    const n = (bsb - 1) >> 2;
    const kind = (bsb - 1) & 3;
    if (n >= c.count) return 0;
    if (kind === 0) return write ? (c.writeSock(n, a & 0xff, v), 0) : c.readSock(n, a & 0xff);
    if (kind === 1) {
      if (write) c.socks[n].tx[a & (BUF - 1)] = v;
      return c.socks[n].tx[a & (BUF - 1)];
    }
    if (kind === 2) return c.socks[n].rx[a & (BUF - 1)];
    return 0;
  }
  spiTransfer(b: number) {
    this.core.net.pace(this.host.now());
    const f = this.frame;
    if (this.chip === 'w5100') {
      f.push(b);
      if (f.length < 4) return f.length === 1 ? 0x00 : f.length === 2 ? 0x01 : 0x02;
      const [op, ah, al] = f;
      this.frame = [];
      const a = (ah << 8) | al;
      if (op === 0xf0) {
        this.w5100(a, true, b);
        return 0x03;
      }
      return op === 0x0f ? this.w5100(a, false, 0) : 0;
    }
    if (f.length < 3) {
      f.push(b);
      if (f.length === 3) {
        this.addr = (f[0] << 8) | f[1];
        this.ctrl = f[2];
      }
      return 0;
    }
    const bsb = this.ctrl >> 3;
    const write = (this.ctrl & 0x04) !== 0;
    const v = this.w5500(bsb, this.addr, write, b);
    this.addr = (this.addr + 1) & 0xffff;
    return write ? 0 : v;
  }
}

function ethernetModule(o: { type: string; name: string; description: string; chip: 'w5100' | 'w5500'; vcc: string; color: string; title: string }): ComponentDef {
  const pins = [o.vcc, 'GND', 'MOSI', 'MISO', 'SCK', 'CS', 'RST', 'INT'];
  return {
    type: o.type,
    name: o.name,
    category: 'Communication',
    description: `${o.description} Works with the Arduino Ethernet library (Ethernet.begin(mac) gets an address from the virtual DHCP server; EthernetClient / EthernetServer reach the real network, host names resolve through the virtual DNS). UDP to other hosts (NTP…) is not forwarded.`,
    width: 110,
    height: 80,
    pins: pins.map((id, i) => ({ id, x: 10 + i * 12, y: 80, ground: id === 'GND' || undefined })),
    electrical(ctx, part) {
      const n = nodesOf(ctx, pins);
      ctx.add(new Resistor(n[o.vcc], n.GND, 30));
      ctx.add(new Wiz({ ...n, VCC: n[o.vcc] }, n[o.vcc], n.GND, o.chip, 177 + (part.id.length % 20)));
    },
    Render: () => (
      <g>
        <rect x={0} y={0} width={110} height={72} rx={3} fill={o.color} />
        <rect x={60} y={8} width={44} height={40} rx={2} fill="#bdbdbd" stroke="#757575" />
        <rect x={66} y={14} width={32} height={20} fill="#9e9e9e" />
        <rect x={14} y={14} width={28} height={28} fill="#212121" />
        <text x={28} y={30} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily={FONT}>
          {o.title}
        </text>
        {pins.map((p, i) => (
          <text key={p} x={10 + i * 12} y={66} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {p}
          </text>
        ))}
      </g>
    ),
  };
}
const w5100Module = ethernetModule({ type: 'w5100-module', name: 'W5100 Ethernet module', description: 'WIZnet W5100 hardwired TCP/IP (4 sockets, 16 KB buffers) on SPI with an RJ45 jack, 5 V.', chip: 'w5100', vcc: '5V', color: '#1565c0', title: 'W5100' });
const w5500Module = ethernetModule({ type: 'w5500-module', name: 'W5500 Ethernet module', description: 'WIZnet W5500 hardwired TCP/IP (8 sockets, 32 KB buffers) on SPI with an RJ45 jack, 3.3 V (5 V-tolerant I/O).', chip: 'w5500', vcc: '3V3', color: '#1b5e20', title: 'W5500' });

const SHIELD_PINS = ['D10', 'D11', 'D12', 'D13', 'D4', 'D2', '5V', 'GND'];
const ethernetShield: ComponentDef = {
  type: 'w5100-shield',
  name: 'W5100 Ethernet Shield (with microSD)',
  category: 'Communication',
  description: 'The classic Arduino Ethernet Shield: W5100 on SPI with CS on D10, and a microSD slot (64 MB FAT card) with CS on D4 on the same bus (keep the unused one\'s CS HIGH). Wire each pin to the Uno pin of the same name. Works with the Ethernet and SD libraries: DHCP comes from the virtual LAN, TCP reaches the real network.',
  width: 200,
  height: 110,
  pins: SHIELD_PINS.map((id, i) => ({ id, x: 20 + i * 12, y: 110, ground: id === 'GND' || undefined })),
  electrical(ctx, part) {
    const n = nodesOf(ctx, SHIELD_PINS);
    ctx.add(new Resistor(n['5V'], n.GND, 30));
    const bus = { MOSI: n.D11, MISO: n.D12, SCK: n.D13 };
    ctx.add(new Wiz({ ...bus, CS: n.D10, RST: ctx.internal(), VCC: n['5V'], GND: n.GND }, n['5V'], n.GND, 'w5100', 177 + (part.id.length % 20)));
    const st = ctx.state('sd', () => ({ card: Card.formatted() }));
    ctx.add(new SDCard({ ...bus, CS: n.D4, VCC: n['5V'], GND: n.GND }, n['5V'], n.GND, st.card, true));
  },
  Render: () => (
    <g>
      <rect x={0} y={0} width={200} height={102} rx={4} fill="#00878f" />
      <rect x={130} y={10} width={60} height={50} rx={2} fill="#bdbdbd" stroke="#757575" />
      <rect x={30} y={20} width={36} height={36} fill="#212121" />
      <text x={48} y={40} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily={FONT}>
        W5100
      </text>
      <rect x={80} y={70} width={30} height={20} rx={2} fill="#9e9e9e" />
      <text x={95} y={83} fontSize={4} fill="#212121" textAnchor="middle" fontFamily={FONT}>
        microSD
      </text>
      {SHIELD_PINS.map((p, i) => (
        <text key={p} x={20 + i * 12} y={100} fontSize={3.6} fill="#fff" textAnchor="middle" fontFamily={FONT}>
          {p}
        </text>
      ))}
    </g>
  ),
};

export const ETHERNET_PARTS: ComponentDef[] = [w5100Module, w5500Module, ethernetShield];
