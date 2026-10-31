// nRF24L01+ 2.4 GHz transceiver (SPI) with a shared simulated "air".
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

const R = {
  CONFIG: 0x00,
  EN_AA: 0x01,
  EN_RXADDR: 0x02,
  SETUP_AW: 0x03,
  SETUP_RETR: 0x04,
  RF_CH: 0x05,
  RF_SETUP: 0x06,
  STATUS: 0x07,
  OBSERVE_TX: 0x08,
  RPD: 0x09,
  RX_ADDR_P0: 0x0a,
  RX_ADDR_P1: 0x0b,
  TX_ADDR: 0x10,
  RX_PW_P0: 0x11,
  FIFO_STATUS: 0x17,
  DYNPD: 0x1c,
  FEATURE: 0x1d,
};
const RX_DR = 0x40;
const TX_DS = 0x20;
const MAX_RT = 0x10;

interface Packet {
  channel: number;
  address: number[];
  payload: number[];
}

/** Radios currently on the air (one set per simulation worker). */
const air = new Set<NRF24>();

class NRF24 extends PinDevice implements SPITarget {
  private regs = new Uint8Array(0x20);
  private addr: Record<number, number[]> = {};
  private txFifo: number[][] = [];
  private rxFifo: { pipe: number; data: number[] }[] = [];
  private cmd = -1;
  private bytes: number[] = [];
  private readIndex = 0;
  private transmitting = false;

  constructor(nodes: Record<string, number>, vcc: number, gnd: number) {
    super(nodes, vcc, gnd, { inputs: ['CSN', 'CE'], outputs: ['IRQ'], vmin: 1.9 });
    this.spi = this;
    this.bus = { spi: { mosi: nodes.MOSI, sck: nodes.SCK } };
    this.reset();
  }
  private reset() {
    const r = this.regs;
    r.fill(0);
    r[R.CONFIG] = 0x08;
    r[R.EN_AA] = 0x3f;
    r[R.EN_RXADDR] = 0x03;
    r[R.SETUP_AW] = 0x03;
    r[R.SETUP_RETR] = 0x03;
    r[R.RF_CH] = 0x02;
    r[R.RF_SETUP] = 0x0e;
    r[R.STATUS] = 0x0e;
    r[R.FIFO_STATUS] = 0x11;
    this.addr = { [R.RX_ADDR_P0]: [0xe7, 0xe7, 0xe7, 0xe7, 0xe7], [R.RX_ADDR_P1]: [0xc2, 0xc2, 0xc2, 0xc2, 0xc2], [R.TX_ADDR]: [0xe7, 0xe7, 0xe7, 0xe7, 0xe7] };
    for (let p = 2; p <= 5; p++) this.regs[R.RX_ADDR_P0 + p] = 0xc1 + p;
  }
  attach(host: Parameters<PinDevice['attach']>[0]) {
    super.attach(host);
    air.add(this);
  }
  detach() {
    super.detach();
    air.delete(this);
  }

  private get width() {
    return (this.regs[R.SETUP_AW] & 3) + 2;
  }
  private get poweredUp() {
    return (this.regs[R.CONFIG] & 0x02) !== 0;
  }
  private get prx() {
    return (this.regs[R.CONFIG] & 0x01) !== 0;
  }
  private status() {
    let s = this.regs[R.STATUS] & 0x70;
    s |= this.rxFifo.length ? (this.rxFifo[0].pipe << 1) : 0x0e;
    if (this.txFifo.length >= 3) s |= 0x01;
    return s;
  }
  private fifoStatus() {
    let f = 0;
    if (!this.rxFifo.length) f |= 0x01;
    if (this.rxFifo.length >= 3) f |= 0x02;
    if (!this.txFifo.length) f |= 0x10;
    if (this.txFifo.length >= 3) f |= 0x20;
    return f;
  }
  private updateIrq() {
    const pending = this.regs[R.STATUS] & 0x70 & ~this.regs[R.CONFIG] & 0x70;
    this.drive('IRQ', pending ? false : true);
  }

  spiSelected() {
    return this.powered && !this.level('CSN');
  }

  protected onEdge(pin: string, level: boolean) {
    if (pin === 'CSN') {
      if (!level) {
        this.cmd = -1;
        this.bytes = [];
        this.readIndex = 0;
      } else this.finishCommand();
    }
    if (pin === 'CE' && level) this.maybeTransmit();
  }

  spiTransfer(b: number) {
    if (this.cmd < 0) {
      this.cmd = b;
      return this.status();
    }
    this.bytes.push(b);
    return this.readByte();
  }

  /** Byte clocked out for read commands. */
  private readByte() {
    const c = this.cmd;
    const i = this.readIndex++;
    if (c < 0x20) {
      const reg = c & 0x1f;
      if (reg === R.RX_ADDR_P0 || reg === R.RX_ADDR_P1 || reg === R.TX_ADDR) return this.addr[reg]?.[i] ?? 0;
      if (reg === R.FIFO_STATUS) return this.fifoStatus();
      if (reg === R.STATUS) return this.status();
      return this.regs[reg];
    }
    if (c === 0x61) return this.rxFifo[0]?.data[i] ?? 0;
    if (c === 0x60) return this.rxFifo[0]?.data.length ?? 0;
    return 0;
  }

  private finishCommand() {
    const c = this.cmd;
    const data = this.bytes;
    this.cmd = -1;
    if (c < 0) return;
    if (c >= 0x20 && c < 0x40) {
      const reg = c & 0x1f;
      if (reg === R.RX_ADDR_P0 || reg === R.RX_ADDR_P1 || reg === R.TX_ADDR) this.addr[reg] = data.slice(0, this.width);
      else if (reg === R.STATUS) this.regs[R.STATUS] &= ~(data[0] & 0x70); // write 1 to clear
      else if (data.length) this.regs[reg] = data[0];
      this.updateIrq();
      this.flush();
      if (reg === R.CONFIG) this.maybeTransmit();
    } else if (c === 0x61) {
      if (data.length) this.rxFifo.shift();
    } else if (c === 0xa0 || c === 0xb0) {
      if (this.txFifo.length < 3) this.txFifo.push(data.slice(0, 32));
      this.maybeTransmit();
    } else if (c === 0xe1) this.txFifo = [];
    else if (c === 0xe2) this.rxFifo = [];
  }

  private address(pipe: number): number[] {
    if (pipe === 0) return this.addr[R.RX_ADDR_P0];
    const p1 = this.addr[R.RX_ADDR_P1];
    return pipe === 1 ? p1 : [this.regs[R.RX_ADDR_P0 + pipe], ...p1.slice(1)];
  }

  private listening() {
    return this.powered && this.poweredUp && this.prx && this.level('CE');
  }

  /** Accepts a packet if it is listening on the channel and address; true if delivered. */
  receive(p: Packet): boolean {
    if (!this.listening() || p.channel !== this.regs[R.RF_CH]) return false;
    for (let pipe = 0; pipe < 6; pipe++) {
      if (!(this.regs[R.EN_RXADDR] & (1 << pipe))) continue;
      const a = this.address(pipe);
      if (a.length !== p.address.length || a.some((x, i) => x !== p.address[i])) continue;
      if (this.rxFifo.length >= 3) return false;
      const dynamic = this.regs[R.FEATURE] & 0x04 && this.regs[R.DYNPD] & (1 << pipe);
      const width = dynamic ? p.payload.length : this.regs[R.RX_PW_P0 + pipe];
      const data = Array.from({ length: width }, (_, i) => p.payload[i] ?? 0);
      this.rxFifo.push({ pipe, data });
      this.regs[R.STATUS] |= RX_DR;
      this.updateIrq();
      this.flush();
      return true;
    }
    return false;
  }

  private maybeTransmit() {
    if (this.transmitting || !this.powered || !this.poweredUp || this.prx || !this.level('CE') || !this.txFifo.length) return;
    this.transmitting = true;
    const payload = this.txFifo[0];
    const air_ms = 130e-6 + (payload.length + 9) * 8 * 0.5e-6;
    this.after(air_ms, () => {
      this.transmitting = false;
      const packet: Packet = { channel: this.regs[R.RF_CH], address: this.addr[R.TX_ADDR], payload };
      let delivered = false;
      for (const r of air) if (r !== this && r.receive(packet)) delivered = true;
      const autoAck = (this.regs[R.EN_AA] & 0x01) !== 0;
      this.txFifo.shift();
      if (delivered || !autoAck) this.regs[R.STATUS] |= TX_DS;
      else {
        this.regs[R.STATUS] |= MAX_RT;
        this.regs[R.OBSERVE_TX] = (this.regs[R.OBSERVE_TX] & 0xf0) | (this.regs[R.SETUP_RETR] & 0x0f);
      }
      this.updateIrq();
      this.flush();
      this.maybeTransmit();
    });
  }
}

const NRF_PINS = ['GND', 'VCC', 'CE', 'CSN', 'SCK', 'MOSI', 'MISO', 'IRQ'];
export const nrf24: ComponentDef = {
  type: 'nrf24l01',
  name: 'nRF24L01+ 2.4 GHz transceiver',
  category: 'Communication',
  description: '2.4 GHz radio on SPI (3.3 V). Radios in the same circuit talk over the simulated air by channel and address, with auto-acknowledge. Works with the RF24 library.',
  width: 80,
  height: 50,
  pins: NRF_PINS.map((id, i) => ({ id, x: 0 + (i % 2) * 10, y: 10 + Math.floor(i / 2) * 10 })),
  electrical(ctx) {
    const n = nodesOf(ctx, NRF_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 300));
    ctx.add(new NRF24(n, n.VCC, n.GND));
  },
  Render: () => (
    <g>
      <rect x={-6} y={2} width={86} height={46} rx={3} fill="#1b5e20" />
      <rect x={20} y={14} width={14} height={14} fill="#111" />
      <path d="M44 10 h28 v4 h-24 v4 h24 v4 h-24 v4 h24 v4 h-28" stroke="#d4af37" strokeWidth={1.5} fill="none" />
      <text x={52} y={42} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>nRF24L01+</text>
      {NRF_PINS.map((p, i) => (
        <text key={p} x={(i % 2) * 10 + (i % 2 ? 3 : -3)} y={11.5 + Math.floor(i / 2) * 10} fontSize={2.8} fill="#fff" textAnchor={i % 2 ? 'start' : 'end'}>
          {p}
        </text>
      ))}
      {NRF_PINS.map((_, i) => (
        <circle key={i} cx={(i % 2) * 10} cy={10 + Math.floor(i / 2) * 10} r={2} fill="#d4af37" />
      ))}
      <path d="M0 0" stroke={LEG} />
    </g>
  ),
};

export const RF_PARTS: ComponentDef[] = [nrf24];
