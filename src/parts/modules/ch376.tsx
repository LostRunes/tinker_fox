// CH376S USB host / U-disk file manager: the chip that handles FAT itself, driven by command bytes over a UART
// (0x57 0xAB sync) or SPI (CS + INT). Works with the Ch376msc library. A virtual USB stick holds the files.
import type { ComponentDef } from '../types';
import type { SPITarget } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { FONT, nodesOf } from './sensors';
import { UartDevice } from './uart';

type N = Record<string, number>;
const option = (value: string, label = value) => ({ value, label });

const ST = { SUCCESS: 0x14, CONNECT: 0x15, DISK_READ: 0x1d, DISK_WRITE: 0x1e, RET_SUCCESS: 0x51, OPEN_DIR: 0x41, MISS_FILE: 0x42, FILE_CLOSE: 0xb4, DISCON: 0x82 };
/** Parameter bytes each command takes (−1: a zero-terminated string). */
const PARAMS: Record<number, number> = { 0x02: 2, 0x06: 1, 0x0b: 2, 0x0c: 1, 0x15: 1, 0x2f: -1, 0x36: 1, 0x37: 1, 0x39: 4, 0x3a: 2, 0x3c: 2 };

export interface UsbDrive {
  files: Map<string, Uint8Array>;
  dirs: Set<string>;
}

/** Command interpreter shared by both transports. */
class Ch376 extends UartDevice implements SPITarget {
  private sync = 0;
  private cmd = -1;
  private params: number[] = [];
  /** Bytes the next reads return (SPI) — over UART they are sent at once. */
  private out: number[] = [];
  private status = 0;
  private name = '';
  private open: string | null = null;
  private cursor = 0;
  private readLeft = 0;
  private chunk: number[] = [];
  private writeLeft = 0;
  private enumList: string[] = [];
  private mode = 0;
  /** Data bytes still to come after WR_REQ_DATA / WR_OFS_DATA. */
  private dataLeft = 0;
  /** SPI: the command in this CS window has run; further bytes are dummy reads. */
  private done = false;
  private skip = 0;
  constructor(
    n: N,
    readonly serialMode: boolean,
    readonly disk: UsbDrive | null,
  ) {
    super(n, n.VCC, n.GND, 'RXD', 'TXD', 9600, { vmin: 3, inputs: serialMode ? [] : ['CS'], outputs: serialMode ? [] : ['INT'] });
    if (!serialMode) {
      this.spi = this;
      this.bus = { spi: { mosi: n.MOSI, sck: n.SCK, miso: n.MISO } };
    }
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on && !this.serialMode) {
      this.drive('INT', true);
      this.flush();
    }
  }
  // ── Transports ─────────────────────────────────────────────────────────
  protected onByte(b: number) {
    if (!this.serialMode) return;
    if (this.cmd < 0 && this.dataLeft === 0) {
      // Every command starts with 0x57 0xAB.
      if (this.sync === 0) {
        if (b === 0x57) this.sync = 1;
        return;
      }
      if (this.sync === 1) {
        this.sync = b === 0xab ? 2 : b === 0x57 ? 1 : 0;
        return;
      }
      this.sync = 0;
    }
    this.byte(b);
  }
  spiSelected() {
    return this.powered && !this.serialMode && !this.level('CS');
  }
  spiTransfer(b: number) {
    const reply = this.out.length ? this.out.shift()! : 0;
    this.byte(b);
    return reply;
  }
  protected onEdge(pin: string, high: boolean) {
    super.onEdge(pin, high);
    if (pin !== 'CS' || this.serialMode) return;
    if (!high) {
      this.cmd = -1;
      this.params = [];
      this.out = [];
      this.dataLeft = 0;
      this.done = false;
    } else if (this.cmd === 0x2f) this.execute();
  }
  private reply(bytes: number[]) {
    if (this.serialMode) this.after(0.0005, () => this.send(bytes));
    else this.out.push(...bytes);
  }
  /** Operation result: a byte over UART, or INT low until GET_STATUS over SPI. */
  private interrupt(code: number, delay = 0.002) {
    this.after(delay, () => {
      if (this.serialMode) this.send([code]);
      else {
        this.status = code;
        this.drive('INT', false);
        this.flush();
      }
    });
  }
  // ── Command bytes ──────────────────────────────────────────────────────
  private byte(b: number) {
    if (this.dataLeft > 0) {
      this.data(b);
      return;
    }
    if (this.done) return;
    if (this.cmd < 0) {
      this.cmd = b;
      this.params = [];
      const want = PARAMS[b] ?? 0;
      if (b === 0x2e) this.dataLeft = -2;
      else if (want === 0) this.execute();
      return;
    }
    this.params.push(b);
    const want = PARAMS[this.cmd] ?? 0;
    if (want === -1) {
      if (b === 0) this.execute();
    } else if (this.params.length >= want) this.execute();
  }
  /** Raw data after WR_REQ_DATA (file bytes) or WR_OFS_DATA (offset, length, bytes). */
  private data(b: number) {
    if (this.skip) {
      this.skip--;
      return;
    }
    if (this.dataLeft === -2) {
      this.dataLeft = -1;
      return;
    }
    if (this.dataLeft === -1) {
      this.dataLeft = b;
      if (!b) this.cmd = -1;
      return;
    }
    if (this.cmd === 0x2d && this.open && this.disk) {
      const f = this.disk.files.get(this.open) ?? new Uint8Array(0);
      const grown = new Uint8Array(Math.max(f.length, this.cursor + 1));
      grown.set(f);
      grown[this.cursor++] = b;
      this.disk.files.set(this.open, grown);
      this.writeLeft--;
    }
    if (--this.dataLeft === 0) this.cmd = -1;
  }
  private path(name: string) {
    const n = name.toUpperCase().replace(/^\/+/, '');
    return n;
  }
  private dirEntry(name: string) {
    const size = this.disk?.files.get(name)?.length ?? 0;
    const base = name.split('/').pop()!;
    const [stem, ext = ''] = base.split('.');
    const e = new Array(32).fill(0);
    `${stem.padEnd(8).slice(0, 8)}${ext.padEnd(3).slice(0, 3)}`.split('').forEach((c, i) => (e[i] = c.charCodeAt(0)));
    e[11] = this.disk?.dirs.has(name) ? 0x10 : 0x20;
    // Date 2026-01-01, time 12:00.
    e[22] = 0x00;
    e[23] = 0x60;
    e[24] = 0x21;
    e[25] = 0x5c;
    for (let i = 0; i < 4; i++) e[28 + i] = (size >> (8 * i)) & 0xff;
    return e;
  }
  private execute() {
    const c = this.cmd;
    const p = this.params;
    this.cmd = -1;
    if (!this.serialMode) this.done = true;
    const d = this.disk;
    const present = !!d && this.mode >= 5;
    switch (c) {
      case 0x01: // GET_IC_VER
        return this.reply([0x43]);
      case 0x05: // RESET_ALL
        this.open = null;
        this.mode = 0;
        return;
      case 0x06: // CHECK_EXIST
        return this.reply([~p[0] & 0xff]);
      case 0x02: // SET_BAUDRATE: 0x03,0xCC = 115200, 0x03,0x98 = 57600, 0x02,0xD9 = 19200
        this.after(0.001, () => {
          const baud = p[0] === 3 ? (p[1] === 0xcc ? 115200 : 57600) : p[0] === 2 ? 19200 : 9600;
          (this as unknown as { bit: number }).bit = 1 / baud;
        });
        return;
      case 0x0b: // SET_SD0_INT
        return;
      case 0x15: {
        // SET_USB_MODE: switching to host mode 2 (SOF on) announces a plugged-in stick.
        this.mode = p[0];
        this.reply([ST.RET_SUCCESS]);
        if (d && p[0] === 0x06) this.interrupt(ST.CONNECT, 0.002);
        return;
      }
      case 0x22: // GET_STATUS (SPI)
        this.out.push(this.status);
        this.drive('INT', true);
        this.flush();
        return;
      case 0x27: {
        // RD_USB_DATA0: length then the buffer.
        const buf = this.chunk;
        this.chunk = [];
        return this.reply([buf.length, ...buf]);
      }
      case 0x2d: {
        // WR_REQ_DATA: how many bytes the chip takes now, then they follow.
        const n = Math.min(this.writeLeft, 255);
        this.reply([n]);
        if (n) {
          this.cmd = 0x2d;
          this.dataLeft = n;
          // Over SPI the host clocks the count out with one dummy byte before the data.
          this.skip = this.serialMode ? 0 : 1;
        }
        return;
      }
      case 0x2f: // SET_FILE_NAME
        this.name = String.fromCharCode(...p.filter((b) => b !== 0));
        return;
      case 0x0c: {
        // GET_FILE_SIZE
        const size = this.open ? (d?.files.get(this.open)?.length ?? 0) : 0;
        return this.reply([size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, size >>> 24]);
      }
    }
    if (!present) return this.interrupt(ST.DISCON);
    switch (c) {
      case 0x30: // DISK_CONNECT
      case 0x31: // DISK_MOUNT
        return this.interrupt(ST.SUCCESS);
      case 0x3f: {
        // DISK_QUERY: total and free sectors (512 B), FAT32.
        const total = 0x003c0000;
        const used = [...d!.files.values()].reduce((a, f) => a + Math.ceil(f.length / 512), 0);
        const free = total - used - 1000;
        this.chunk = [...[total, free].flatMap((v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24]), 0x0c];
        return this.interrupt(ST.SUCCESS);
      }
      case 0x3e: // DISK_CAPACITY
        this.chunk = [0x00, 0x00, 0x3c, 0x00];
        return this.interrupt(ST.SUCCESS);
      case 0x32: {
        // FILE_OPEN: a file, a directory, a wildcard listing or nothing.
        const n = this.path(this.name);
        if (n === '' || d!.dirs.has(n)) return this.interrupt(ST.OPEN_DIR);
        if (n.includes('*')) {
          const prefix = n.replace(/\*.*$/, '');
          this.enumList = [...d!.files.keys(), ...d!.dirs].filter((f) => !f.includes('/') && f.startsWith(prefix)).sort();
          return this.enumNext();
        }
        if (!d!.files.has(n)) {
          this.open = n;
          return this.interrupt(ST.MISS_FILE);
        }
        this.open = n;
        this.cursor = 0;
        return this.interrupt(ST.SUCCESS);
      }
      case 0x33: // FILE_ENUM_GO
        return this.enumNext();
      case 0x34: // FILE_CREATE
        this.open = this.path(this.name);
        d!.files.set(this.open, new Uint8Array(0));
        this.cursor = 0;
        return this.interrupt(ST.SUCCESS);
      case 0x35: // FILE_ERASE
        d!.files.delete(this.path(this.name));
        this.open = null;
        return this.interrupt(ST.SUCCESS);
      case 0x36: // FILE_CLOSE
        this.open = null;
        return this.interrupt(ST.SUCCESS);
      case 0x37: // DIR_INFO_READ (current file)
        this.chunk = this.open ? this.dirEntry(this.open) : [];
        return this.interrupt(ST.SUCCESS);
      case 0x38: // DIR_INFO_SAVE
      case 0x40: // DIR_CREATE
        if (c === 0x40) d!.dirs.add(this.path(this.name));
        return this.interrupt(ST.SUCCESS);
      case 0x39: {
        // BYTE_LOCATE: absolute offset (0xFFFFFFFF = end).
        const off = (p[0] | (p[1] << 8) | (p[2] << 16) | (p[3] << 24)) >>> 0;
        const size = this.open ? (d!.files.get(this.open)?.length ?? 0) : 0;
        this.cursor = off === 0xffffffff ? size : Math.min(off, size);
        this.chunk = [this.cursor & 0xff, (this.cursor >> 8) & 0xff, (this.cursor >> 16) & 0xff, this.cursor >>> 24];
        return this.interrupt(ST.SUCCESS);
      }
      case 0x3a: {
        // BYTE_READ: queue the next bytes, or report the end of the file.
        if (!this.open) return this.interrupt(ST.FILE_CLOSE);
        const f = d!.files.get(this.open) ?? new Uint8Array(0);
        this.readLeft = p[0] | (p[1] << 8);
        return this.readChunk(f);
      }
      case 0x3b: {
        // BYTE_RD_GO
        const f = this.open ? (d!.files.get(this.open) ?? new Uint8Array(0)) : new Uint8Array(0);
        return this.readChunk(f);
      }
      case 0x3c: // BYTE_WRITE
        if (!this.open) return this.interrupt(ST.FILE_CLOSE);
        this.writeLeft = p[0] | (p[1] << 8);
        return this.interrupt(this.writeLeft ? ST.DISK_WRITE : ST.SUCCESS);
      case 0x3d: // BYTE_WR_GO
        return this.interrupt(this.writeLeft > 0 ? ST.DISK_WRITE : ST.SUCCESS);
    }
  }
  private readChunk(f: Uint8Array) {
    const n = Math.min(this.readLeft, f.length - this.cursor, 255);
    if (n <= 0) {
      this.readLeft = 0;
      return this.interrupt(ST.SUCCESS);
    }
    this.chunk = [...f.slice(this.cursor, this.cursor + n)];
    this.cursor += n;
    this.readLeft -= n;
    return this.interrupt(ST.DISK_READ);
  }
  private enumNext() {
    const next = this.enumList.shift();
    if (!next) return this.interrupt(ST.MISS_FILE);
    this.chunk = this.dirEntry(next);
    return this.interrupt(ST.DISK_READ);
  }
}

const CH376_PINS = ['VCC', 'GND', 'TXD', 'RXD', 'SCK', 'MOSI', 'MISO', 'CS', 'INT'];
const ch376: ComponentDef = {
  type: 'ch376s',
  name: 'CH376S USB host / U-disk module',
  category: 'Storage',
  description:
    'Reads and writes files on a USB stick (or SD card) by itself — the Arduino just sends commands. UART mode (9600 baud default, TXD/RXD, commands after 0x57 0xAB) or SPI mode (CS, INT) by the module’s jumper. Works with the Ch376msc library: Ch376msc flashDrive(Serial1, 9600) or flashDrive(csPin, intPin). The stick starts with README.TXT (edit its text in the inspector); files written by the sketch stay until the simulation is reset.',
  width: 110,
  height: 60,
  pins: CH376_PINS.map((id, i) => ({ id, x: 10 + i * 11, y: 60, ground: id === 'GND' || undefined })),
  props: {
    interface: { type: 'select', label: 'Interface (jumper)', default: 'uart', options: [option('uart', 'UART'), option('spi', 'SPI')] },
    stick: { type: 'boolean', label: 'USB stick plugged in', default: true },
    readme: { type: 'text', label: 'README.TXT contents', default: 'Hello from the USB stick!' },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, CH376_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 200));
    const st = ctx.state('usb', () => ({ readme: '', drive: { files: new Map<string, Uint8Array>(), dirs: new Set<string>() } as UsbDrive }));
    if (st.readme !== part.props.readme) {
      st.readme = String(part.props.readme);
      st.drive.files.set('README.TXT', new TextEncoder().encode(st.readme));
    }
    ctx.add(new Ch376(n, part.props.interface !== 'spi', part.props.stick ? st.drive : null));
  },
  Render: ({ part }) => (
    <g>
      <rect x={4} y={0} width={102} height={52} rx={3} fill="#1565c0" />
      <rect x={60} y={8} width={40} height={22} rx={1} fill="#9e9e9e" stroke="#555" />
      {part.props.stick && <rect x={68} y={12} width={36} height={14} rx={2} fill="#263238" />}
      <rect x={14} y={10} width={30} height={22} fill="#212121" />
      <text x={29} y={24} fontSize={5} fill="#ccc" textAnchor="middle" fontFamily={FONT}>
        CH376S
      </text>
    </g>
  ),
};

export const CH376_PARTS: ComponentDef[] = [ch376];
