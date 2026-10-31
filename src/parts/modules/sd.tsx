// microSD card module: SPI SD protocol on top of a FAT16-formatted 64 MB card image.
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice, type SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

// ── FAT16 card image ────────────────────────────────────────────────────────
const TOTAL_SECTORS = 131072; // 64 MB
const PART_START = 63;
const SEC_PER_CLUS = 4;
const RESERVED = 1;
const FAT_SECTORS = 128;
const ROOT_ENTRIES = 512;
const ROOT_SECTORS = (ROOT_ENTRIES * 32) / 512;
const FAT1 = PART_START + RESERVED;
const ROOT = FAT1 + 2 * FAT_SECTORS;
const DATA = ROOT + ROOT_SECTORS;
const clusterSector = (c: number) => DATA + (c - 2) * SEC_PER_CLUS;

/** Sparse block store: unwritten sectors read as zero. */
export class Card {
  readonly blocks = new Map<number, Uint8Array>();
  version = 0;
  read(lba: number) {
    return this.blocks.get(lba) ?? new Uint8Array(512);
  }
  write(lba: number, data: Uint8Array) {
    this.blocks.set(lba, data.slice());
    this.version++;
  }
  private block(lba: number) {
    let b = this.blocks.get(lba);
    if (!b) this.blocks.set(lba, (b = new Uint8Array(512)));
    return b;
  }

  /** Creates an MBR + FAT16 volume with a README.TXT. */
  static formatted() {
    const card = new Card();
    const mbr = card.block(0);
    const pe = 0x1be;
    mbr[pe + 4] = 0x06; // FAT16 (> 32 MB)
    new DataView(mbr.buffer).setUint32(pe + 8, PART_START, true);
    new DataView(mbr.buffer).setUint32(pe + 12, TOTAL_SECTORS - PART_START, true);
    mbr[510] = 0x55;
    mbr[511] = 0xaa;

    const bs = card.block(PART_START);
    const v = new DataView(bs.buffer);
    bs.set([0xeb, 0x3c, 0x90], 0);
    bs.set(new TextEncoder().encode('TINKFOX '), 3);
    v.setUint16(11, 512, true);
    bs[13] = SEC_PER_CLUS;
    v.setUint16(14, RESERVED, true);
    bs[16] = 2;
    v.setUint16(17, ROOT_ENTRIES, true);
    bs[21] = 0xf8;
    v.setUint16(22, FAT_SECTORS, true);
    v.setUint16(24, 63, true);
    v.setUint16(26, 255, true);
    v.setUint32(28, PART_START, true);
    v.setUint32(32, TOTAL_SECTORS - PART_START, true);
    bs[36] = 0x80;
    bs[38] = 0x29;
    v.setUint32(39, 0x7f0c5aa5, true);
    bs.set(new TextEncoder().encode('TINKERFOX  FAT16   '), 43);
    bs[510] = 0x55;
    bs[511] = 0xaa;

    const text = new TextEncoder().encode('Hello from the Tinker Fox SD card!\r\n');
    for (const fat of [FAT1, FAT1 + FAT_SECTORS]) {
      const f = new DataView(card.block(fat).buffer);
      f.setUint16(0, 0xfff8, true);
      f.setUint16(2, 0xffff, true);
      f.setUint16(4, 0xffff, true); // cluster 2: README.TXT (one cluster)
    }
    const root = card.block(ROOT);
    root.set(new TextEncoder().encode('README  TXT'), 0);
    root[11] = 0x20;
    new DataView(root.buffer).setUint16(26, 2, true);
    new DataView(root.buffer).setUint32(28, text.length, true);
    card.block(clusterSector(2)).set(text, 0);
    return card;
  }

  /** Root-directory listing with a short text preview of each file. */
  listing() {
    const files: { name: string; size: number; preview: string }[] = [];
    for (let s = 0; s < ROOT_SECTORS; s++) {
      const sec = this.read(ROOT + s);
      for (let e = 0; e < 16; e++) {
        const ent = sec.subarray(e * 32, e * 32 + 32);
        if (ent[0] === 0) return files;
        if (ent[0] === 0xe5 || ent[11] === 0x0f || ent[11] & 0x08) continue;
        const dec = new TextDecoder();
        const base = dec.decode(ent.subarray(0, 8)).trimEnd();
        const ext = dec.decode(ent.subarray(8, 11)).trimEnd();
        const dv = new DataView(ent.buffer, ent.byteOffset, 32);
        const size = dv.getUint32(28, true);
        const cluster = dv.getUint16(26, true);
        files.push({ name: ext ? `${base}.${ext}` : base, size, preview: this.preview(cluster, size) });
      }
    }
    return files;
  }

  /** Last ~120 characters of a file, following its cluster chain. */
  private preview(cluster: number, size: number) {
    const bytes: number[] = [];
    let c = cluster;
    for (let guard = 0; c >= 2 && c < 0xfff8 && bytes.length < size && guard < 4096; guard++) {
      for (let s = 0; s < SEC_PER_CLUS && bytes.length < size; s++) bytes.push(...this.read(clusterSector(c)));
      const fat = this.read(FAT1 + Math.floor((c * 2) / 512));
      c = new DataView(fat.buffer).getUint16((c * 2) % 512, true);
    }
    return new TextDecoder().decode(new Uint8Array(bytes.slice(0, size))).slice(-120);
  }
}

// ── SD SPI protocol ─────────────────────────────────────────────────────────
type Phase = 'cmd' | 'write-token' | 'write-data';

export class SDCard extends PinDevice implements SPITarget {
  private cmd: number[] = [];
  private out: number[] = [];
  private phase: Phase = 'cmd';
  private writeLba = 0;
  private writeBuf: number[] = [];
  private idle = true;
  private appCmd = false;

  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly card: Card, readonly inserted: boolean) {
    super(nodes, vcc, gnd, { inputs: ['CS'], vmin: 2.7 });
    this.spi = this;
    this.bus = { spi: { mosi: nodes.MOSI, sck: nodes.SCK } };
  }

  spiSelected() {
    return this.powered && this.inserted && !this.level('CS');
  }

  spiTransfer(b: number) {
    const reply = this.out.length ? this.out.shift()! : 0xff;
    if (this.phase === 'write-token') {
      if (b === 0xfe) {
        this.phase = 'write-data';
        this.writeBuf = [];
      }
      return reply;
    }
    if (this.phase === 'write-data') {
      this.writeBuf.push(b);
      if (this.writeBuf.length === 514) {
        this.card.write(this.writeLba, Uint8Array.from(this.writeBuf.slice(0, 512)));
        this.phase = 'cmd';
        this.out.push(0x05, 0x00, 0x00, 0xff);
      }
      return reply;
    }
    if (!this.cmd.length && (b & 0xc0) !== 0x40) return reply;
    this.cmd.push(b);
    if (this.cmd.length === 6) {
      this.execute(this.cmd[0] & 0x3f, ((this.cmd[1] << 24) | (this.cmd[2] << 16) | (this.cmd[3] << 8) | this.cmd[4]) >>> 0);
      this.cmd = [];
    }
    return reply;
  }

  private r1() {
    return this.idle ? 0x01 : 0x00;
  }

  private dataBlock(bytes: Uint8Array | number[]) {
    this.out.push(0xff, 0xfe, ...bytes, 0xff, 0xff);
  }

  private execute(cmd: number, arg: number) {
    const app = this.appCmd;
    this.appCmd = false;
    this.out = [0xff];
    if (app && cmd === 41) {
      this.idle = false;
      this.out.push(0x00);
      return;
    }
    switch (cmd) {
      case 0:
        this.idle = true;
        this.out.push(0x01);
        break;
      case 8:
        this.out.push(0x01, 0x00, 0x00, 0x01, arg & 0xff);
        break;
      case 55:
        this.appCmd = true;
        this.out.push(this.r1());
        break;
      case 58:
        this.out.push(this.r1(), this.idle ? 0x00 : 0xc0, 0xff, 0x80, 0x00); // CCS = 1 (SDHC block addressing)
        break;
      case 9: {
        // CSD v2.0: C_SIZE = 127 → (127 + 1) × 512 KB = 64 MB
        const csd = [0x40, 0x0e, 0x00, 0x32, 0x5b, 0x59, 0x00, 0x00, 0x00, 0x7f, 0x7f, 0x80, 0x0a, 0x40, 0x00, 0x01];
        this.out.push(0x00);
        this.dataBlock(csd);
        break;
      }
      case 10:
        this.out.push(0x00);
        this.dataBlock([0x03, 0x54, 0x46, 0x54, 0x46, 0x4f, 0x58, 0x20, 0x10, 0x12, 0x34, 0x56, 0x78, 0x01, 0x6a, 0x01]);
        break;
      case 13:
        this.out.push(0x00, 0x00);
        break;
      case 17:
        this.out.push(0x00);
        this.dataBlock(this.card.read(arg));
        break;
      case 24:
        this.out.push(0x00);
        this.writeLba = arg;
        this.phase = 'write-token';
        break;
      case 16:
      case 59:
      case 12:
        this.out.push(this.r1());
        break;
      default:
        this.out.push(0x04 | (this.idle ? 1 : 0)); // illegal command
    }
  }
}

const SD_PINS = ['GND', 'VCC', 'MISO', 'MOSI', 'SCK', 'CS'];
export const sdModule: ComponentDef = {
  type: 'sd-module',
  name: 'microSD card module',
  category: 'Storage',
  description: 'SPI microSD adapter with a 64 MB FAT16 card (contains README.TXT). Works with the SD library: files you write appear on the module’s panel.',
  width: 110,
  height: 90,
  pins: SD_PINS.map((id, i) => ({ id, x: 0, y: 20 + i * 10 })),
  props: { inserted: { type: 'boolean', label: 'Card inserted', default: true } },
  electrical(ctx, part) {
    const n = nodesOf(ctx, SD_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 250));
    const st = ctx.state('sd', () => ({ card: Card.formatted(), listed: -1, files: [] as ReturnType<Card['listing']> }));
    ctx.add(new SDCard(n, n.VCC, n.GND, st.card, !!part.props.inserted));
    ctx.view(() => {
      if (st.listed !== st.card.version) {
        st.files = st.card.listing();
        st.listed = st.card.version;
      }
      return { version: st.card.version, files: st.files };
    });
  },
  Render: ({ part, running }) => <SDArt id={part.id} running={running} inserted={!!part.props.inserted} />,
};

function SDArt({ id, running, inserted }: { id: string; running: boolean; inserted: boolean }) {
  const view = useViews((s) => s.views.get(id)) as { files: { name: string; size: number; preview: string }[] } | undefined;
  const files = view?.files ?? [];
  const last = files[files.length - 1];
  return (
    <g>
      <rect x={0} y={4} width={110} height={82} rx={4} fill="#1f4fa0" />
      {SD_PINS.map((p, i) => (
        <g key={p}>
          <path d={`M0 ${20 + i * 10} H6`} stroke={LEG} strokeWidth={1.4} />
          <text x={8} y={21.5 + i * 10} fontSize={3.6} fill="#fff">{p}</text>
        </g>
      ))}
      <rect x={30} y={10} width={74} height={70} rx={3} fill="#0b1a10" />
      {inserted && <rect x={84} y={14} width={16} height={22} rx={2} fill="#333" />}
      <g fontFamily="'VT323', monospace" fontSize={5.5} fill="#8fe3a0">
        {(running ? files : [{ name: 'README.TXT', size: 36, preview: '' }]).slice(-6).map((f, i) => (
          <text key={f.name} x={33} y={18 + i * 6}>
            {f.name.padEnd(12)} {f.size}
          </text>
        ))}
        {running && last?.preview && (
          <text x={33} y={60} fontSize={4.5} fill="#cfe9d4">
            {last.preview.replace(/\r?\n/g, ' ⏎ ').slice(-40)}
          </text>
        )}
      </g>
      <text x={67} y={78} fontSize={4} fill="#9fd0ff" textAnchor="middle" fontFamily={FONT}>
        {inserted ? 'microSD 64 MB' : 'no card'}
      </text>
    </g>
  );
}

export const STORAGE_PARTS: ComponentDef[] = [sdModule];
