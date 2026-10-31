// ATmega32U4 USB device controller with a built-in host, enough for Arduino's USB CDC `Serial`.
//
// The host resets the bus once the firmware attaches, then configures the device with the
// control requests Arduino's USBCore acts on (descriptors aren't needed): SET_ADDRESS,
// SET_CONFIGURATION, CDC SET_LINE_CODING (115200 8N1) and SET_CONTROL_LINE_STATE (DTR + RTS,
// which makes `while (!Serial)` pass). After that, bulk IN endpoints are drained into the
// Serial Monitor and bulk OUT endpoints are fed from it; interrupt IN endpoints carry HID reports
// (Keyboard / Mouse) to `onReport`. Start-of-frame fires every 1 ms.
//
// Endpoint registers (UEINTX, UEDATX, UEBCLX, UECFGnX, UECONX, UEIENX) are banked by UENUM.
import type { CPU } from 'avr8js';

const R = {
  PLLCSR: 0x49,
  UHWCON: 0xd7,
  USBCON: 0xd8,
  USBSTA: 0xd9,
  USBINT: 0xda,
  UDCON: 0xe0,
  UDINT: 0xe1,
  UDIEN: 0xe2,
  UDADDR: 0xe3,
  UDFNUML: 0xe4,
  UDFNUMH: 0xe5,
  UEINTX: 0xe8,
  UENUM: 0xe9,
  UERST: 0xea,
  UECONX: 0xeb,
  UECFG0X: 0xec,
  UECFG1X: 0xed,
  UESTA0X: 0xee,
  UEIENX: 0xf0,
  UEDATX: 0xf1,
  UEBCLX: 0xf2,
  UEBCHX: 0xf3,
  UEINT: 0xf4,
};

// UEINTX bits
const TXINI = 1 << 0;
const RXOUTI = 1 << 2;
const RXSTPI = 1 << 3;
const RWAL = 1 << 5;
const FIFOCON = 1 << 7;
// UDINT bits
const SOFI = 1 << 2;
const EORSTI = 1 << 3;
// Other control bits
const USBE = 1 << 7;
const FRZCLK = 1 << 5;
const DETACH = 1 << 0;
const PLLE = 1 << 1;
const PLOCK = 1 << 0;
const EPEN = 1 << 0;

/** Word addresses of USB_GEN_vect and USB_COM_vect (vectors 10 and 11). */
const USB_GEN = 20;
const USB_COM = 22;

interface Endpoint {
  fifo: number[];
  intx: number;
  ienx: number;
  conx: number;
  cfg0: number;
  cfg1: number;
  /** Bytes of a control OUT stage waiting to be loaded once the setup packet is consumed. */
  pendingOut?: number[];
}

const newEndpoint = (): Endpoint => ({ fifo: [], intx: 0, ienx: 0, conx: 0, cfg0: 0, cfg1: 0 });

export class AVRUSB {
  private readonly eps: Endpoint[] = Array.from({ length: 7 }, newEndpoint);
  private readonly rx: number[] = [];
  private attached = false;
  private frame = 0;
  private readonly setups: number[][] = [
    [0x00, 0x05, 0x01, 0, 0, 0, 0, 0], // SET_ADDRESS 1
    [0x00, 0x09, 0x01, 0, 0, 0, 0, 0], // SET_CONFIGURATION 1
    [0x21, 0x20, 0, 0, 0, 0, 7, 0], // CDC SET_LINE_CODING (7-byte OUT stage)
    [0x21, 0x22, 0x03, 0, 0, 0, 0, 0], // CDC SET_CONTROL_LINE_STATE: DTR + RTS
  ];
  private readonly gen = { address: USB_GEN, flagRegister: R.UDINT, flagMask: 0, enableRegister: R.UDIEN, enableMask: 0, constant: true };
  private readonly com = { address: USB_COM, flagRegister: R.UEINT, flagMask: 0, enableRegister: R.UEINT, enableMask: 0, constant: true };

  /** Called with each byte the firmware sends over CDC. */
  onByte: ((byte: number) => void) | null = null;
  /** Called with each packet the firmware sends on an interrupt IN endpoint (HID reports). */
  onReport: ((bytes: number[]) => void) | null = null;

  constructor(
    private readonly cpu: CPU,
    private readonly clockHz: number,
  ) {
    const { data, readHooks, writeHooks } = cpu;
    const ep = () => this.eps[data[R.UENUM] & 7];

    writeHooks[R.PLLCSR] = (v) => {
      data[R.PLLCSR] = v & PLLE ? v | PLOCK : v & ~PLOCK; // the PLL locks at once
      return true;
    };
    const control = (addr: number) => (v: number) => {
      data[addr] = v;
      this.checkAttach();
      return true;
    };
    writeHooks[R.USBCON] = control(R.USBCON);
    writeHooks[R.UDCON] = control(R.UDCON);
    writeHooks[R.UDINT] = (v) => {
      data[R.UDINT] = v;
      this.updateInterrupts();
      return true;
    };
    writeHooks[R.UDIEN] = (v) => {
      data[R.UDIEN] = v;
      this.updateInterrupts();
      return true;
    };
    readHooks[R.UDFNUML] = () => this.frame & 0xff;
    readHooks[R.UDFNUMH] = () => (this.frame >> 8) & 7;

    readHooks[R.UEINTX] = () => {
      const e = ep();
      return this.withRwal(e);
    };
    writeHooks[R.UEINTX] = (v) => {
      // Flags clear by writing 0; writing 1 leaves them alone. RWAL is read-only.
      const e = ep();
      const before = e.intx;
      e.intx &= v | RWAL;
      this.endpointWritten(data[R.UENUM] & 7, before);
      return true;
    };
    readHooks[R.UEDATX] = () => ep().fifo.shift() ?? 0;
    writeHooks[R.UEDATX] = (v) => {
      const e = ep();
      if (e.fifo.length < this.size(e)) e.fifo.push(v);
      return true;
    };
    readHooks[R.UEBCLX] = () => ep().fifo.length & 0xff;
    readHooks[R.UEBCHX] = () => ep().fifo.length >> 8;
    readHooks[R.UECONX] = () => ep().conx;
    writeHooks[R.UECONX] = (v) => {
      ep().conx = v;
      return true;
    };
    readHooks[R.UECFG0X] = () => ep().cfg0;
    writeHooks[R.UECFG0X] = (v) => {
      ep().cfg0 = v;
      return true;
    };
    readHooks[R.UECFG1X] = () => ep().cfg1;
    writeHooks[R.UECFG1X] = (v) => {
      const e = ep();
      e.cfg1 = v;
      // A freshly configured IN endpoint has a free bank.
      if (data[R.UENUM] & 7 && e.cfg0 & 1) e.intx |= TXINI | FIFOCON;
      return true;
    };
    readHooks[R.UESTA0X] = () => (ep().cfg1 & 2 ? 0x80 : 0); // CFGOK once memory is allocated
    readHooks[R.UEIENX] = () => ep().ienx;
    writeHooks[R.UEIENX] = (v) => {
      ep().ienx = v;
      this.updateInterrupts();
      return true;
    };
    writeHooks[R.UERST] = (v) => {
      for (let i = 0; i < 7; i++)
        if (v & (1 << i)) {
          const e = this.eps[i];
          e.fifo.length = 0;
          if (e.cfg0 & 1) e.intx = TXINI | FIFOCON;
          else e.intx = 0;
        }
      data[R.UERST] = v;
      return true;
    };
    readHooks[R.UEINT] = () => this.eps.reduce((m, e, i) => (e.intx & e.ienx ? m | (1 << i) : m), 0);
  }

  /** Queues bytes for the firmware to read from Serial. */
  send(bytes: Iterable<number>) {
    for (const b of bytes) this.rx.push(b);
    this.feedOut();
  }

  private size(e: Endpoint) {
    return 8 << ((e.cfg1 >> 4) & 7);
  }

  private withRwal(e: Endpoint) {
    const isIn = (e.cfg0 & 1) === 1;
    const rwal = e.intx & FIFOCON && (isIn ? e.fifo.length < this.size(e) : e.fifo.length > 0);
    return rwal ? e.intx | RWAL : e.intx & ~RWAL;
  }

  private checkAttach() {
    const { data } = this.cpu;
    const on = !!(data[R.USBCON] & USBE) && !(data[R.USBCON] & FRZCLK) && !(data[R.UDCON] & DETACH);
    if (on === this.attached) return;
    this.attached = on;
    if (!on) return;
    // Bus reset shortly after attach, then frames every millisecond.
    this.cpu.addClockEvent(() => {
      data[R.UDINT] |= EORSTI;
      this.updateInterrupts();
      this.cpu.addClockEvent(this.sof, Math.round(this.clockHz / 1000));
    }, Math.round(this.clockHz / 1000));
  }

  private readonly sof = () => {
    if (!this.attached) return;
    this.frame = (this.frame + 1) & 0x7ff;
    this.cpu.data[R.UDINT] |= SOFI;
    this.nextSetup();
    this.feedOut();
    this.updateInterrupts();
    this.cpu.addClockEvent(this.sof, Math.round(this.clockHz / 1000));
  };

  /** Starts the next enumeration request once endpoint 0 is idle. */
  private nextSetup() {
    const ep0 = this.eps[0];
    // Requests go out two frames apart, giving the firmware time to finish each one.
    if (this.frame & 1) return;
    if (!this.setups.length || !(ep0.conx & EPEN) || ep0.intx & (RXSTPI | RXOUTI) || ep0.pendingOut) return;
    const setup = this.setups.shift()!;
    ep0.fifo = setup.slice();
    ep0.intx |= RXSTPI | TXINI;
    if (setup[1] === 0x20) ep0.pendingOut = [0x00, 0xc2, 0x01, 0x00, 0, 0, 8]; // 115200 baud, 1 stop, no parity, 8 bits
  }

  private endpointWritten(index: number, before: number) {
    const e = this.eps[index];
    if (index === 0) {
      // A control endpoint's IN bank is free whenever the host isn't holding it: clearing TXINI
      // with data in it sends a packet, which the host takes at once.
      if (!(e.intx & TXINI)) {
        if (before & TXINI) e.fifo.length = 0;
        e.intx |= TXINI;
      }
      if (before & RXOUTI && !(e.intx & RXOUTI)) e.fifo.length = 0;
      // The setup packet was consumed: load a control OUT stage, if any.
      if (before & RXSTPI && !(e.intx & RXSTPI)) {
        e.fifo.length = 0;
        if (e.pendingOut) {
          e.fifo = e.pendingOut;
          e.pendingOut = undefined;
          e.intx |= RXOUTI;
        }
      }
    } else if (before & FIFOCON && !(e.intx & FIFOCON)) {
      if (e.cfg0 & 1) {
        // IN bank released: the host reads it (bulk: CDC Serial; interrupt: a HID report).
        if (e.cfg0 >> 6 === 3) this.onReport?.(e.fifo.slice());
        else for (const b of e.fifo) this.onByte?.(b);
        e.fifo.length = 0;
        e.intx |= TXINI | FIFOCON;
      } else {
        // OUT bank consumed.
        e.fifo.length = 0;
        e.intx &= ~RXOUTI;
        this.feedOut();
      }
    }
    this.updateInterrupts();
  }

  /** Moves pending Serial Monitor bytes into the first bulk OUT endpoint with a free bank. */
  private feedOut() {
    if (!this.rx.length) return;
    const e = this.eps.find((x, i) => i > 0 && x.conx & EPEN && (x.cfg0 & 0xc1) === 0x80);
    if (!e || e.intx & RXOUTI) return;
    e.fifo = this.rx.splice(0, this.size(e));
    e.intx |= RXOUTI | FIFOCON;
    this.updateInterrupts();
  }

  private updateInterrupts() {
    const { cpu } = this;
    if (cpu.data[R.UDINT] & cpu.data[R.UDIEN] & 0x7f) cpu.queueInterrupt(this.gen);
    else cpu.clearInterrupt(this.gen, false);
    if (this.eps.some((e) => e.intx & e.ienx)) cpu.queueInterrupt(this.com);
    else cpu.clearInterrupt(this.com, false);
  }
}
