// ENC28J60 Ethernet controller: the MAC/PHY with its 8 KB buffer, driven over SPI by a software TCP/IP stack on
// the Arduino (EtherCard, EthernetENC/UIPEthernet). Behind it sits a virtual router at 192.168.1.1 that answers
// ARP, DHCP, DNS and ping, and terminates TCP connections onto real sockets (outbound, plus an optional port
// forwarded to the board).
import type { ComponentDef } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { Regulator } from '../../sim/devices';
import { NetClient } from '../../sim/hal/net-client';
import { SockState } from '../../sim/hal/net-protocol';
import { FONT, nodesOf } from './sensors';
import { DNS_NAMES, GATEWAY, dnsAddress } from './ethernet';

type N = Record<string, number>;
const BUF = 8192;
const ROUTER_MAC = [0x02, 0x00, 0x00, 0x00, 0x00, 0x01];
const BROADCAST = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
/** The client the router pretends inbound (port-forwarded) connections come from. */
const REMOTE_IP = [192, 168, 1, 50];

// Common registers (any bank) and a few bank addresses.
const EIE = 0x1b;
const EIR = 0x1c;
const ESTAT = 0x1d;
const ECON2 = 0x1e;
const ECON1 = 0x1f;
const B0 = { ERDPT: 0x00, EWRPT: 0x02, ETXST: 0x04, ETXND: 0x06, ERXST: 0x08, ERXND: 0x0a, ERXRDPT: 0x0c, ERXWRPT: 0x0e, EDMAST: 0x10, EDMAND: 0x12, EDMADST: 0x14, EDMACS: 0x16 };
const EPKTCNT = 0x19; // bank 1
const MICMD = 0x12; // bank 2
const MIREGADR = 0x14;
const MIWRL = 0x16;
const MIWRH = 0x17;
const MIRDL = 0x18;
const MISTAT = 0x0a; // bank 3
const EREVID = 0x12; // bank 3

const sum16 = (bytes: number[], init = 0) => {
  let s = init;
  for (let i = 0; i < bytes.length; i += 2) s += (bytes[i] << 8) | (bytes[i + 1] ?? 0);
  while (s >> 16) s = (s & 0xffff) + (s >> 16);
  return s;
};
const checksum = (bytes: number[], init = 0) => ~sum16(bytes, init) & 0xffff;
const u16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
const u32 = (v: number) => [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
const ipStr = (b: number[]) => b.join('.');

interface TcpConn {
  key: string;
  sock: number;
  /** 'out': the board connected out; 'in': a forwarded connection to the board. */
  role: 'out' | 'in';
  state: 'connecting' | 'synack' | 'syn' | 'est' | 'closing' | 'closed';
  boardMac: number[];
  boardIp: number[];
  boardPort: number;
  peerIp: number[];
  peerPort: number;
  /** Next byte expected from the board, and our next sequence number. */
  rcvNxt: number;
  sndNxt: number;
  mss: number;
  window: number;
  unacked: { seq: number; data: number[]; fin: boolean; at: number } | null;
}

class Enc28j60 extends PinDevice implements SPITarget {
  readonly net = new NetClient();
  private readonly banks = Array.from({ length: 4 }, () => new Uint8Array(32));
  private readonly phy = new Uint16Array(32);
  private readonly buf = new Uint8Array(BUF);
  private op = -1;
  private arg = 0;
  private pos = 0;
  /** Frames from the router waiting for room in the receive ring. */
  private rxQueue: number[][] = [];
  private readonly conns = new Map<string, TcpConn>();
  private boardIp: number[] | null = null;
  private boardMac: number[] | null = null;
  private dhcpIp: number[];
  private ipId = 1;
  private ticking = false;
  constructor(
    n: N,
    readonly ipHost: number,
    readonly forwardPort: number,
  ) {
    super(n, n.VCC, n.GND, { inputs: ['CS', 'RESET'], outputs: ['INT'], vmin: 2.7, pullUps: { RESET: 10_000 } });
    this.spi = this;
    this.bus = { spi: { mosi: n.SI, sck: n.SCK, miso: n.SO } };
    this.dhcpIp = [192, 168, 1, ipHost];
    this.reset();
  }
  detach() {
    super.detach();
    this.net.dispose();
  }
  private reset() {
    for (const b of this.banks) b.fill(0);
    this.banks[0][ESTAT] = 0x01; // CLKRDY
    this.banks[0][ECON2] = 0x80; // AUTOINC
    this.set16(0, B0.ERXND, 0x1fff);
    this.set16(0, B0.ETXST, 0x0000);
    this.banks[1][0x18] = 0xa1; // ERXFCON: unicast, CRC, broadcast
    this.banks[3][EREVID] = 0x06;
    this.phy.fill(0);
    this.phy[0x02] = 0x0083; // PHID1
    this.phy[0x03] = 0x1400; // PHID2
    this.phy[0x11] = 0x0400; // PHSTAT2: link up
    this.phy[0x01] = 0x1804; // PHSTAT1: link up
    this.rxQueue = [];
  }
  protected onPower(on: boolean) {
    if (on) {
      this.reset();
      this.drive('INT', true);
      this.flush();
      if (this.forwardPort) this.net.listen(0, this.forwardPort);
      if (!this.ticking) this.tick();
    }
  }
  protected onEdge(pin: string, high: boolean) {
    if (pin === 'RESET' && !high) this.reset();
    if (pin === 'CS') {
      this.op = -1;
      this.pos = 0;
    }
  }
  // ── Registers ──────────────────────────────────────────────────────────
  private bank() {
    return this.banks[0][ECON1] & 0x03;
  }
  private regBank(addr: number) {
    return addr >= 0x1b ? this.banks[0] : this.banks[this.bank()];
  }
  private get16(bank: number, a: number) {
    return this.banks[bank][a] | (this.banks[bank][a + 1] << 8);
  }
  private set16(bank: number, a: number, v: number) {
    this.banks[bank][a] = v & 0xff;
    this.banks[bank][a + 1] = (v >> 8) & 0x1f;
  }
  /** MAC and MII registers answer after a dummy byte. */
  private isMacMii(addr: number) {
    const b = this.bank();
    return addr < 0x1b && (b === 2 || (b === 3 && (addr <= 0x05 || addr === MISTAT)));
  }
  private readReg(addr: number) {
    if (addr === EPKTCNT && this.bank() === 1) return this.banks[1][EPKTCNT];
    return this.regBank(addr)[addr];
  }
  private writeReg(addr: number, v: number) {
    const regs = this.regBank(addr);
    regs[addr] = v;
    const b = this.bank();
    if (addr === ECON1) this.econ1();
    else if (addr === ECON2 && v & 0x40) {
      // PKTDEC
      if (this.banks[1][EPKTCNT] > 0) this.banks[1][EPKTCNT]--;
      this.banks[0][ECON2] &= ~0x40;
      if (!this.banks[1][EPKTCNT]) this.banks[0][EIR] &= ~0x40;
      this.updateInt();
    } else if (addr === EIR || addr === EIE) this.updateInt();
    else if (b === 2 && addr === MICMD && v & 0x01) {
      const val = this.phy[this.banks[2][MIREGADR] & 0x1f];
      this.banks[2][MIRDL] = val & 0xff;
      this.banks[2][MIRDL + 1] = val >> 8;
    } else if (b === 2 && addr === MIWRH) this.phy[this.banks[2][MIREGADR] & 0x1f] = this.banks[2][MIWRL] | (v << 8);
    else if (b === 0 && (addr === B0.ERXRDPT + 1 || addr === B0.ERXRDPT)) this.pumpRx();
  }
  private econ1() {
    const c = this.banks[0][ECON1];
    if (c & 0x80) {
      // TXRST
    }
    if (c & 0x08) this.transmit();
    if (c & 0x20) this.dma();
    if (c & 0x04) this.pumpRx();
  }
  private updateInt() {
    const eie = this.banks[0][EIE];
    const pending = this.banks[0][EIR] & eie & 0x7f;
    this.drive('INT', !(eie & 0x80 && pending));
    this.flush();
  }
  // ── SPI ────────────────────────────────────────────────────────────────
  spiSelected() {
    return this.powered && !this.level('CS');
  }
  spiTransfer(b: number) {
    if (this.op < 0) {
      this.op = b >> 5;
      this.arg = b & 0x1f;
      this.pos = 0;
      if (b === 0xff) this.reset();
      return 0;
    }
    this.pos++;
    const a = this.arg;
    switch (this.op) {
      case 0: // RCR
        if (this.isMacMii(a) && this.pos === 1) return 0;
        return this.readReg(a);
      case 1: {
        // RBM: the read pointer wraps inside the receive buffer.
        if (a !== 0x1a) return 0;
        const p = this.get16(0, B0.ERDPT);
        const v = this.buf[p];
        if (this.banks[0][ECON2] & 0x80) this.set16(0, B0.ERDPT, p === this.get16(0, B0.ERXND) ? this.get16(0, B0.ERXST) : (p + 1) % BUF);
        return v;
      }
      case 2: // WCR
        if (this.pos === 1) this.writeReg(a, b);
        return 0;
      case 3: {
        // WBM
        if (a !== 0x1a) return 0;
        const p = this.get16(0, B0.EWRPT);
        this.buf[p] = b;
        if (this.banks[0][ECON2] & 0x80) this.set16(0, B0.EWRPT, (p + 1) % BUF);
        return 0;
      }
      case 4: // BFS
        if (this.pos === 1 && a >= 0) this.writeReg(a, this.regBank(a)[a] | b);
        return 0;
      case 5: // BFC
        if (this.pos === 1) this.writeReg(a, this.regBank(a)[a] & ~b);
        return 0;
    }
    return 0;
  }
  // ── Transmit / receive ─────────────────────────────────────────────────
  private transmit() {
    const st = this.get16(0, B0.ETXST);
    const nd = this.get16(0, B0.ETXND);
    const frame = Array.from(this.buf.slice(st + 1, nd + 1));
    // Status vector after the frame: byte count, then "done".
    const tsv = [frame.length & 0xff, frame.length >> 8, 0, 0x80, 0, 0, 0];
    tsv.forEach((v, i) => (this.buf[(nd + 1 + i) % BUF] = v));
    this.banks[0][ECON1] &= ~0x08;
    this.banks[0][EIR] |= 0x08; // TXIF
    this.updateInt();
    this.router(frame);
  }
  private dma() {
    const s = this.get16(0, B0.EDMAST);
    const e = this.get16(0, B0.EDMAND);
    const rxs = this.get16(0, B0.ERXST);
    const rxe = this.get16(0, B0.ERXND);
    const bytes: number[] = [];
    for (let p = s; ; p = p === rxe ? rxs : (p + 1) % BUF) {
      bytes.push(this.buf[p]);
      if (p === e || bytes.length > BUF) break;
    }
    if (this.banks[0][ECON1] & 0x10) {
      // CSUMEN: checksum into EDMACS (big-endian on the wire: high byte in EDMACSH).
      const cs = checksum(bytes);
      this.banks[0][B0.EDMACS] = cs & 0xff;
      this.banks[0][B0.EDMACS + 1] = cs >> 8;
    } else {
      const d = this.get16(0, B0.EDMADST);
      bytes.forEach((v, i) => (this.buf[(d + i) % BUF] = v));
    }
    this.banks[0][ECON1] &= ~0x20;
    this.banks[0][EIR] |= 0x20; // DMAIF
    this.updateInt();
  }
  /** Moves queued frames into the receive ring while there is room. */
  private pumpRx() {
    while (this.rxQueue.length && this.banks[0][ECON1] & 0x04) {
      if (!this.store(this.rxQueue[0])) break;
      this.rxQueue.shift();
    }
  }
  private store(frame: number[]): boolean {
    const st = this.get16(0, B0.ERXST);
    const nd = this.get16(0, B0.ERXND);
    const size = nd - st + 1;
    const wr = this.get16(0, B0.ERXWRPT) || st;
    const rd = this.get16(0, B0.ERXRDPT);
    const used = (wr - rd + size) % size;
    const need = 6 + frame.length + 4 + 1;
    if (used + need >= size - 1 || this.banks[1][EPKTCNT] >= 255) return false;
    const wrap = (p: number) => st + ((p - st + size) % size);
    let next = wrap(wr + 6 + frame.length + 4);
    if (next & 1) next = wrap(next + 1);
    const count = frame.length + 4;
    const header = [next & 0xff, next >> 8, count & 0xff, count >> 8, 0x80, frame[0] === 0xff ? 0x02 : 0x00];
    [...header, ...frame, 0, 0, 0, 0].forEach((v, i) => (this.buf[wrap(wr + i)] = v));
    this.set16(0, B0.ERXWRPT, next);
    this.banks[1][EPKTCNT]++;
    this.banks[0][EIR] |= 0x40; // PKTIF
    this.updateInt();
    return true;
  }
  private deliver(frame: number[]) {
    while (frame.length < 60) frame.push(0);
    this.rxQueue.push(frame);
    this.pumpRx();
  }
  // ── The virtual router ─────────────────────────────────────────────────
  private myMac() {
    const b = this.banks[3];
    return [b[0x04], b[0x05], b[0x02], b[0x03], b[0x00], b[0x01]];
  }
  private eth(dst: number[], type: number, payload: number[]) {
    return [...dst, ...ROUTER_MAC, ...u16(type), ...payload];
  }
  private ip(dst: number[], src: number[], proto: number, payload: number[]) {
    const head = [0x45, 0, ...u16(20 + payload.length), ...u16(this.ipId++ & 0xffff), 0x40, 0, 64, proto, 0, 0, ...src, ...dst];
    const cs = checksum(head);
    head[10] = cs >> 8;
    head[11] = cs & 0xff;
    return [...head, ...payload];
  }
  private udp(src: number[], sport: number, dst: number[], dport: number, data: number[]) {
    const seg = [...u16(sport), ...u16(dport), ...u16(8 + data.length), 0, 0, ...data];
    const cs = checksum(seg, sum16([...src, ...dst, 0, 17, ...u16(seg.length)])) || 0xffff;
    seg[6] = cs >> 8;
    seg[7] = cs & 0xff;
    return this.ip(dst, src, 17, seg);
  }
  private router(f: number[]) {
    if (f.length < 14) return;
    const dstMac = f.slice(0, 6);
    const srcMac = f.slice(6, 12);
    const type = (f[12] << 8) | f[13];
    const mine = dstMac.every((b, i) => b === ROUTER_MAC[i]) || dstMac.every((b) => b === 0xff);
    if (!mine) return;
    this.boardMac = srcMac;
    if (type === 0x0806) return this.arp(f.slice(14), srcMac);
    if (type !== 0x0800) return;
    const ip = f.slice(14);
    const ihl = (ip[0] & 0x0f) * 4;
    const proto = ip[9];
    const src = ip.slice(12, 16);
    const dst = ip.slice(16, 20);
    const total = (ip[2] << 8) | ip[3];
    const body = ip.slice(ihl, total);
    if (src.some((b) => b)) this.boardIp = src;
    if (proto === 1 && body[0] === 8) {
      // Ping: echo reply.
      const reply = [0, 0, 0, 0, ...body.slice(4)];
      const cs = checksum(reply);
      reply[2] = cs >> 8;
      reply[3] = cs & 0xff;
      this.deliver(this.eth(srcMac, 0x0800, this.ip(src, dst, 1, reply)));
    } else if (proto === 17) {
      const sport = (body[0] << 8) | body[1];
      const dport = (body[2] << 8) | body[3];
      const data = body.slice(8);
      if (dport === 67) this.dhcp(data, srcMac);
      else if (dport === 53) this.dns(data, src, sport, srcMac);
    } else if (proto === 6) this.tcpIn(body, src, dst, srcMac);
  }
  private arp(a: number[], srcMac: number[]) {
    if (a.length < 28 || ((a[6] << 8) | a[7]) !== 1) return;
    const senderIp = a.slice(14, 18);
    const target = a.slice(24, 28);
    // Proxy ARP: the router answers for every address but the board's own.
    if (ipStr(target) === ipStr(senderIp)) return;
    if (this.boardIp && ipStr(target) === ipStr(this.boardIp)) return;
    const reply = [0, 1, 8, 0, 6, 4, 0, 2, ...ROUTER_MAC, ...target, ...srcMac, ...senderIp];
    this.deliver(this.eth(srcMac, 0x0806, reply));
  }
  private dhcp(p: number[], srcMac: number[]) {
    if (p.length < 240 || p[0] !== 1) return;
    let type = 0;
    for (let o = 240; o < p.length && p[o] !== 255; o += p[o] === 0 ? 1 : p[o + 1] + 2) if (p[o] === 53) type = p[o + 2];
    if (type !== 1 && type !== 3) return;
    const msg = new Array(240).fill(0);
    msg[0] = 2;
    msg[1] = 1;
    msg[2] = 6;
    for (let i = 4; i < 8; i++) msg[i] = p[i];
    msg[10] = p[10];
    this.dhcpIp.forEach((b, i) => (msg[16 + i] = b));
    GATEWAY.forEach((b, i) => (msg[20 + i] = b));
    for (let i = 28; i < 44; i++) msg[i] = p[i];
    msg.splice(236, 4, 99, 130, 83, 99);
    const opts = [53, 1, type === 1 ? 2 : 5, 54, 4, ...GATEWAY, 51, 4, 0, 1, 81, 128, 1, 4, 255, 255, 255, 0, 3, 4, ...GATEWAY, 6, 4, ...GATEWAY, 255];
    if (type === 3) this.boardIp = this.dhcpIp;
    this.deliver(this.eth(BROADCAST, 0x0800, this.udp(GATEWAY, 67, [255, 255, 255, 255], 68, [...msg, ...opts])));
    void srcMac;
  }
  private dns(q: number[], src: number[], sport: number, srcMac: number[]) {
    if (q.length < 12) return;
    const labels: string[] = [];
    let o = 12;
    while (o < q.length && q[o]) {
      labels.push(String.fromCharCode(...q.slice(o + 1, o + 1 + q[o])));
      o += q[o] + 1;
    }
    const qEnd = o + 5;
    const addr = dnsAddress(labels.join('.'));
    const answer = [q[0], q[1], 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0, ...q.slice(12, qEnd), 0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...addr];
    this.deliver(this.eth(srcMac, 0x0800, this.udp(GATEWAY, 53, src, sport, answer)));
  }
  // ── TCP ────────────────────────────────────────────────────────────────
  private segment(c: TcpConn, flags: number, data: number[] = [], seq = c.sndNxt, options: number[] = []) {
    const hlen = 20 + options.length;
    const win = 2048;
    const seg = [...u16(c.peerPort), ...u16(c.boardPort), ...u32(seq >>> 0), ...u32(c.rcvNxt >>> 0), (hlen / 4) << 4, flags, ...u16(win), 0, 0, 0, 0, ...options, ...data];
    const cs = checksum(seg, sum16([...c.peerIp, ...c.boardIp, 0, 6, ...u16(seg.length)]));
    seg[16] = cs >> 8;
    seg[17] = cs & 0xff;
    this.deliver(this.eth(c.boardMac, 0x0800, this.ip(c.boardIp, c.peerIp, 6, seg)));
  }
  private freeSock(base: number) {
    for (let s = base; s < base + 8; s++) if (![...this.conns.values()].some((c) => c.sock === s)) return s;
    return -1;
  }
  private tcpIn(t: number[], src: number[], dst: number[], srcMac: number[]) {
    if (t.length < 20) return;
    const sport = (t[0] << 8) | t[1];
    const dport = (t[2] << 8) | t[3];
    const seq = ((t[4] << 24) | (t[5] << 16) | (t[6] << 8) | t[7]) >>> 0;
    const ack = ((t[8] << 24) | (t[9] << 16) | (t[10] << 8) | t[11]) >>> 0;
    const off = (t[12] >> 4) * 4;
    const flags = t[13];
    const win = (t[14] << 8) | t[15];
    const data = t.slice(off);
    const key = `${sport}|${ipStr(dst)}|${dport}`;
    let c = this.conns.get(key);
    const SYN = 0x02;
    const ACK = 0x10;
    const FIN = 0x01;
    const RST = 0x04;
    if (flags & RST) {
      if (c) {
        this.net.close(c.sock);
        this.conns.delete(key);
      }
      return;
    }
    if (flags & SYN && !(flags & ACK)) {
      // The board opens a connection: dial the real host.
      if (c) return;
      const sock = this.freeSock(0);
      if (sock < 0) return;
      let mss = 536;
      for (let o = 20; o < off; ) {
        if (t[o] === 0) break;
        if (t[o] === 1) {
          o++;
          continue;
        }
        if (t[o] === 2) mss = (t[o + 2] << 8) | t[o + 3];
        o += t[o + 1] || 1;
      }
      c = { key, sock, role: 'out', state: 'connecting', boardMac: srcMac, boardIp: src, boardPort: sport, peerIp: dst, peerPort: dport, rcvNxt: (seq + 1) >>> 0, sndNxt: 0x1000, mss, window: win, unacked: null };
      this.conns.set(key, c);
      this.net.connect(sock, DNS_NAMES.get(ipStr(dst)) ?? ipStr(dst), dport);
      return;
    }
    if (!c) {
      // No such connection: reset it.
      const ghost: TcpConn = { key, sock: -1, role: 'out', state: 'closed', boardMac: srcMac, boardIp: src, boardPort: sport, peerIp: dst, peerPort: dport, rcvNxt: (seq + data.length) >>> 0, sndNxt: ack, mss: 536, window: 0, unacked: null };
      this.segment(ghost, RST | ACK);
      return;
    }
    c.window = win;
    if (c.role === 'in' && c.state === 'syn' && flags & SYN && flags & ACK) {
      // The board accepted a forwarded connection.
      c.rcvNxt = (seq + 1) >>> 0;
      c.sndNxt = ack;
      c.state = 'est';
      this.segment(c, ACK);
      return;
    }
    if (flags & ACK && c.unacked && ((ack - c.unacked.seq) >>> 0) >= c.unacked.data.length + (c.unacked.fin ? 1 : 0)) {
      c.sndNxt = ack;
      c.unacked = null;
    }
    if (c.state === 'synack' && flags & ACK) c.state = 'est';
    if (data.length) {
      if (seq === c.rcvNxt) {
        this.net.send(c.sock, new Uint8Array(data));
        c.rcvNxt = (c.rcvNxt + data.length) >>> 0;
      }
      this.segment(c, ACK);
    }
    if (flags & FIN && ((seq + data.length) >>> 0) === c.rcvNxt) {
      c.rcvNxt = (c.rcvNxt + 1) >>> 0;
      this.net.close(c.sock);
      if (c.state === 'closing') {
        this.segment(c, ACK);
        this.conns.delete(key);
      } else {
        // Acknowledge and close our side too.
        c.state = 'closing';
        c.unacked = { seq: c.sndNxt, data: [], fin: true, at: this.host.now() };
        this.segment(c, FIN | ACK);
      }
    } else if (c.state === 'closing' && !c.unacked) this.conns.delete(key);
  }
  /** Connection progress, server data towards the board, retransmits and forwarded connections. */
  private tcpPoll() {
    const now = this.host.now();
    for (const c of [...this.conns.values()]) {
      const st = this.net.state(c.sock);
      if (c.state === 'connecting') {
        if (st === SockState.Open) {
          c.state = 'synack';
          c.unacked = { seq: c.sndNxt, data: [], fin: false, at: now };
          this.segment(c, 0x12, [], c.sndNxt, [2, 4, ...u16(1460)]);
          c.sndNxt = (c.sndNxt + 1) >>> 0;
          c.unacked = null;
        } else if (st === SockState.Failed) {
          this.segment(c, 0x14);
          this.conns.delete(c.key);
        }
        continue;
      }
      if (c.state !== 'est' && c.state !== 'closing') continue;
      if (c.unacked) {
        if (now - c.unacked.at > 0.3) {
          c.unacked.at = now;
          this.segment(c, c.unacked.fin ? 0x11 : 0x18, c.unacked.data, c.unacked.seq);
        }
        continue;
      }
      if (c.state !== 'est') continue;
      const avail = this.net.available(c.sock);
      if (avail > 0 && c.window > 0) {
        const data = Array.from(this.net.read(c.sock, Math.min(avail, c.mss, c.window, 1024)));
        c.unacked = { seq: c.sndNxt, data, fin: false, at: now };
        this.segment(c, 0x18, data);
      } else if (st === SockState.Closed && !avail) {
        c.state = 'closing';
        c.unacked = { seq: c.sndNxt, data: [], fin: true, at: now };
        this.segment(c, 0x11);
      }
    }
    // Port forwarding: a real client connected to the forwarded port; offer it to the board.
    if (this.forwardPort && this.boardIp && this.boardMac) {
      const sock = this.net.accept(0);
      if (sock >= 0) {
        const peerPort = 40000 + (sock & 0xff);
        const c: TcpConn = { key: `${this.forwardPort}|${ipStr(REMOTE_IP)}|${peerPort}`, sock, role: 'in', state: 'syn', boardMac: this.boardMac, boardIp: this.boardIp, boardPort: this.forwardPort, peerIp: REMOTE_IP, peerPort, rcvNxt: 0, sndNxt: 0x2000, mss: 536, window: 1024, unacked: null };
        this.conns.set(`${this.forwardPort}|${ipStr(REMOTE_IP)}|${peerPort}`, c);
        this.segment(c, 0x02, [], c.sndNxt, [2, 4, ...u16(1460)]);
        c.sndNxt = (c.sndNxt + 1) >>> 0;
      }
    }
  }
  private tick() {
    this.ticking = this.powered;
    if (!this.powered) return;
    if (this.conns.size || this.forwardPort) this.net.pace(this.host.now());
    this.tcpPoll();
    this.pumpRx();
    this.after(0.001, () => this.tick());
  }
  get mac() {
    return this.myMac();
  }
}

const ENC_PINS = ['VCC', 'GND', 'SCK', 'SI', 'SO', 'CS', 'INT', 'RESET'];
const enc28j60: ComponentDef = {
  type: 'enc28j60',
  name: 'ENC28J60 Ethernet module',
  category: 'Communication',
  description:
    '10 Mbit Ethernet MAC + PHY with an 8 KB packet buffer, on SPI (3.3 V; 5 V-tolerant inputs). The TCP/IP stack runs on the Arduino — EtherCard (ether.begin(sizeof Ethernet::buffer, mymac, CS)) or EthernetENC / UIPEthernet with the Ethernet API. The cable leads to a virtual router (192.168.1.1) that hands out an address by DHCP, answers DNS and ping, and connects TCP to real servers; set a port to forward inbound connections (e.g. a web server on the board) from this computer.',
  width: 90,
  height: 60,
  pins: ENC_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 60, ground: id === 'GND' || undefined })),
  props: {
    forward: { type: 'number', label: 'Forward port to the board (0 = off)', default: 0 },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, ENC_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 200));
    const st = ctx.state('ip', () => ({ host: 140 + Math.floor(Math.random() * 50) }));
    ctx.add(new Enc28j60(n, st.host, Number(part.props.forward) || 0));
  },
  Render: () => (
    <g>
      <rect x={4} y={0} width={82} height={52} rx={3} fill="#1b5e20" />
      <rect x={52} y={6} width={30} height={26} rx={1} fill="#9e9e9e" stroke="#616161" />
      <rect x={58} y={12} width={18} height={14} fill="#424242" />
      <rect x={12} y={12} width={26} height={20} fill="#212121" />
      <text x={25} y={25} fontSize={4.4} fill="#ccc" textAnchor="middle" fontFamily={FONT}>
        ENC28J60
      </text>
    </g>
  ),
};

// ── Nano Ethernet shield (ENC28J60 on a Nano carrier) ──────────────────────
const NANO_PINS = ['D10', 'D11', 'D12', 'D13', 'D2', '5V', 'GND'];
const nanoShield: ComponentDef = {
  type: 'nano-ethernet-shield',
  name: 'Nano Ethernet shield (ENC28J60)',
  category: 'Communication',
  description:
    'Ethernet board a Nano plugs into: the ENC28J60 on SPI with CS on D10 (SI D11, SO D12, SCK D13, INT D2) and its own 3.3 V regulator from 5 V. Use EtherCard (ether.begin(sizeof Ethernet::buffer, mymac, 10)) or EthernetENC; the cable leads to the same virtual router as the ENC28J60 module (DHCP, DNS, real TCP).',
  width: 80,
  height: 60,
  pins: NANO_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 60, ground: id === 'GND' || undefined })),
  props: { forward: { type: 'number', label: 'Forward port to the board (0 = off)', default: 0 } },
  electrical(ctx, part) {
    const p = nodesOf(ctx, NANO_PINS);
    const v33 = ctx.internal();
    ctx.add(new Resistor(p['5V'], p.GND, 300));
    ctx.add(new Regulator(p['5V'], p.GND, v33, 3.3, 0.3, 0.005));
    const n = { VCC: v33, GND: p.GND, SCK: p.D13, SI: p.D11, SO: p.D12, CS: p.D10, INT: p.D2, RESET: ctx.internal() };
    ctx.add(new Resistor(n.RESET, v33, 10_000));
    const st = ctx.state('ip', () => ({ host: 140 + Math.floor(Math.random() * 50) }));
    ctx.add(new Enc28j60(n, st.host, Number(part.props.forward) || 0));
  },
  Render: () => (
    <g>
      <rect x={4} y={0} width={72} height={52} rx={3} fill="#0d47a1" />
      <rect x={44} y={6} width={28} height={24} rx={1} fill="#9e9e9e" stroke="#616161" />
      <rect x={10} y={12} width={24} height={18} fill="#212121" />
      <text x={22} y={23} fontSize={4} fill="#ccc" textAnchor="middle" fontFamily={FONT}>
        ENC28J60
      </text>
    </g>
  ),
};

export const ENC28J60_PARTS: ComponentDef[] = [enc28j60, nanoShield];
