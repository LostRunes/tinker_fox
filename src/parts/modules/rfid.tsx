// MFRC522 13.56 MHz RFID reader (SPI) with a virtual MIFARE Classic 1K card.
import { readerCard } from './rfid-tags';
import type { ComponentDef, ElecContext, PartRenderProps } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

/** ISO/IEC 14443-A CRC (CRC_A), low byte first. */
function crcA(bytes: number[]): [number, number] {
  let crc = 0x6363;
  for (let b of bytes) {
    b = (b ^ (crc & 0xff)) & 0xff;
    b = (b ^ (b << 4)) & 0xff;
    crc = ((crc >> 8) ^ (b << 8) ^ (b << 3) ^ (b >> 4)) & 0xffff;
  }
  return [crc & 0xff, crc >> 8];
}

const REG = {
  Command: 0x01,
  ComIrq: 0x04,
  DivIrq: 0x05,
  Error: 0x06,
  Status2: 0x08,
  FIFOData: 0x09,
  FIFOLevel: 0x0a,
  Control: 0x0c,
  BitFraming: 0x0d,
  Coll: 0x0e,
  CRCResultH: 0x21,
  CRCResultL: 0x22,
  Version: 0x37,
};

type CardState = 'idle' | 'ready' | 'active' | 'halt';

class MFRC522 extends PinDevice implements SPITarget {
  private regs = new Uint8Array(64);
  private fifo: number[] = [];
  private first = true;
  private write = false;
  private reg = 0;

  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly card: { present: boolean; uid: number[]; state: CardState }) {
    super(nodes, vcc, gnd, { inputs: ['SDA'], vmin: 2.5 });
    this.spi = this;
    this.bus = { spi: { mosi: nodes.MOSI, sck: nodes.SCK } };
    this.regs[REG.Version] = 0x92;
  }

  spiSelected() {
    return this.powered && !this.level('SDA');
  }

  protected onEdge(pin: string, level: boolean) {
    if (pin === 'SDA' && !level) this.first = true;
  }

  spiTransfer(b: number) {
    if (this.first) {
      this.first = false;
      this.write = (b & 0x80) === 0;
      this.reg = (b >> 1) & 0x3f;
      return 0;
    }
    if (this.write) {
      this.writeReg(this.reg, b);
      return 0;
    }
    const value = this.readReg(this.reg);
    this.reg = (b >> 1) & 0x3f;
    return value;
  }

  private readReg(r: number) {
    if (r === REG.FIFOData) return this.fifo.shift() ?? 0;
    if (r === REG.FIFOLevel) return this.fifo.length;
    return this.regs[r];
  }

  private writeReg(r: number, v: number) {
    if (r === REG.FIFOData) {
      if (this.fifo.length < 64) this.fifo.push(v);
      return;
    }
    if (r === REG.FIFOLevel) {
      if (v & 0x80) this.fifo = [];
      return;
    }
    if (r === REG.ComIrq || r === REG.DivIrq) {
      // Bit 7 set: set the masked bits; clear: clear them.
      this.regs[r] = v & 0x80 ? this.regs[r] | (v & 0x7f) : this.regs[r] & ~v;
      return;
    }
    this.regs[r] = v;
    if (r === REG.Command) this.command(v & 0x0f);
    if (r === REG.BitFraming && v & 0x80 && (this.regs[REG.Command] & 0x0f) === 0x0c) this.transceive();
  }

  private command(cmd: number) {
    if (cmd === 0x0f) {
      // SoftReset
      this.regs.fill(0);
      this.regs[REG.Version] = 0x92;
      this.fifo = [];
    } else if (cmd === 0x03) {
      // CalcCRC over the FIFO
      const [lo, hi] = crcA(this.fifo);
      this.fifo = [];
      this.regs[REG.CRCResultL] = lo;
      this.regs[REG.CRCResultH] = hi;
      this.regs[REG.DivIrq] |= 0x04;
    }
  }

  /** Sends the FIFO to the card (StartSend) and loads its answer. */
  private transceive() {
    const frame = this.fifo;
    this.fifo = [];
    this.regs[REG.Error] = 0;
    const reply = this.cardReply(frame);
    this.regs[REG.Control] = 0;
    if (reply === null) {
      this.regs[REG.ComIrq] |= 0x01; // timer IRq: no answer
    } else {
      this.fifo = reply;
      this.regs[REG.ComIrq] |= 0x30; // RxIRq | IdleIRq
    }
  }

  private cardReply(frame: number[]): number[] | null {
    const c = this.card;
    if (!c.present || !frame.length) return null;
    const [cmd, nvb] = frame;
    const uid = c.uid;
    const bcc = uid[0] ^ uid[1] ^ uid[2] ^ uid[3];
    if (cmd === 0x26 || cmd === 0x52) {
      // REQA wakes idle cards; WUPA also wakes halted ones.
      if (c.state === 'idle' || (cmd === 0x52 && c.state === 'halt')) {
        c.state = 'ready';
        return [0x04, 0x00];
      }
      return null;
    }
    if (cmd === 0x93 && c.state === 'ready') {
      if (nvb === 0x20) return [...uid, bcc];
      if (nvb === 0x70) {
        c.state = 'active';
        return [0x08, ...crcA([0x08])];
      }
    }
    if (cmd === 0x50) {
      c.state = 'halt';
      return null;
    }
    return null;
  }
}

const RC_PINS = ['SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', '3.3V'];

function RfidRender({ part, running, setProp }: PartRenderProps) {
  const present = !!part.props.present;
  return (
    <g>
      <rect x={0} y={0} width={90} height={110} rx={4} fill="#1f4fa0" />
      <rect x={8} y={8} width={74} height={74} rx={6} fill="none" stroke="#e8c26a" strokeWidth={2} />
      <rect x={14} y={14} width={62} height={62} rx={4} fill="none" stroke="#e8c26a" strokeWidth={1.4} />
      <text x={45} y={90} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>RC522</text>
      <g
        {...(running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {})}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('present', !present);
        }}
      >
        {present ? (
          <>
            <rect x={20} y={22} width={50} height={32} rx={4} fill="#f5f5f5" stroke="#bbb" opacity={0.95} />
            <text x={45} y={41} fontSize={5} textAnchor="middle" fill="#455a64" fontFamily={FONT} fontWeight={800}>CARD</text>
          </>
        ) : (
          // Idle card waits in the top-right corner, inside the board outline.
          <>
            <rect x={50} y={3} width={36} height={23} rx={3} fill="#f5f5f5" stroke="#bbb" opacity={0.9} transform="rotate(8 68 14.5)" />
            <text x={68} y={16} fontSize={4.5} textAnchor="middle" fill="#455a64" fontFamily={FONT} fontWeight={800} transform="rotate(8 68 14.5)">tap card</text>
          </>
        )}
      </g>
      {RC_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M${10 + i * 10} 100 V110`} stroke={LEG} strokeWidth={1.4} />
          <text x={10 + i * 10} y={98} fontSize={3} fill="#fff" textAnchor="middle">{p}</text>
        </g>
      ))}
    </g>
  );
}

export const rc522: ComponentDef = {
  type: 'rc522',
  name: 'RFID reader RC522 + card',
  category: 'Communication',
  description: 'MFRC522 13.56 MHz reader on SPI with a MIFARE Classic 1K card. Click the card to tap it on/off the reader. Works with the MFRC522 library (UID reading).',
  width: 90,
  height: 110,
  pins: RC_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 110 })),
  props: {
    uid: { type: 'select', label: 'Card UID', default: 'DE AD BE EF', options: ['DE AD BE EF', '12 34 56 78', 'A1 B2 C3 D4', '04 7F 2C 91'].map((u) => ({ value: u, label: u })) },
    present: { type: 'boolean', label: 'Card on reader', default: false },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, RC_PINS);
    ctx.add(new Resistor(n['3.3V'], n.GND, 300));
    const uid = (part.props.uid as string).split(' ').map((h) => parseInt(h, 16));
    const st = ctx.state('card', () => ({ present: false, uid, state: 'idle' as CardState }));
    // Re-tapping (or changing the UID) resets the card to idle.
    if (st.present !== !!part.props.present || st.uid.join() !== uid.join()) st.state = 'idle';
    st.present = !!part.props.present;
    st.uid = uid;
    // A MIFARE / NTAG tag part held over this reader takes the place of its own card.
    ctx.add(new MFRC522({ ...n, MOSI: n.MOSI, SCK: n.SCK }, n['3.3V'], n.GND, readerCard(part.id, ['mifare', 'ntag'], st)));
  },
  Render: RfidRender,
};

export const RFID_PARTS: ComponentDef[] = [rc522];
