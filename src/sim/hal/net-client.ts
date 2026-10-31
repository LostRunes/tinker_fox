// A network client for simulated devices (Ethernet controllers, AT-command Wi-Fi modules): the same
// network worker the API-level boards use, driven from the simulator's side. Like firmware, callers
// poll socket state and received bytes; nothing here blocks.
import { getNetBridge, spawn } from './mcu';
import { ACCEPT_SLOTS, MAX_LISTENERS, MAX_SOCKETS, NET_SAB_BYTES, type NetRequest, RX_BYTES, SockState, listenInt, rxOffset, sockInt } from './net-protocol';

export class NetClient {
  private readonly sab = new SharedArrayBuffer(NET_SAB_BYTES);
  private readonly ints = new Int32Array(this.sab);
  private readonly bytes = new Uint8Array(this.sab);
  private readonly channel = new MessageChannel();
  private readonly events = new MessageChannel();
  private worker: { terminate(): unknown } | null = null;

  private post(req: NetRequest, transfer: Transferable[] = []) {
    if (!this.worker) {
      const { port2 } = this.channel;
      const events = this.events.port1;
      this.worker = spawn('net-worker', { sab: this.sab, port: port2, events, bridge: getNetBridge() }, [port2, events]);
    }
    this.channel.port1.postMessage(req, transfer);
  }
  private epoch: [number, number] | null = null;
  private readonly paceBuf = new Int32Array(new SharedArrayBuffer(4));
  /**
   * Keeps simulated time from running ahead of the real network once it is in use (the simulator runs in
   * a worker, so waiting is allowed): firmware timeouts then match real round trips.
   */
  pace(simNow: number) {
    if (!this.worker) return;
    if (!this.epoch) this.epoch = [simNow, performance.now()];
    const ahead = simNow - this.epoch[0] - (performance.now() - this.epoch[1]) / 1000;
    if (ahead > 0.005) Atomics.wait(this.paceBuf, 0, 0, Math.min(100, ahead * 1000));
  }
  /** Outbound sockets 0–7. */
  connect(sock: number, host: string, port: number, tls = false) {
    if (sock < 0 || sock >= MAX_SOCKETS / 2) return;
    Atomics.store(this.ints, sockInt(sock, 0), SockState.Connecting);
    this.post({ op: 'connect', sock, host, port, tls });
  }
  state(sock: number): SockState {
    return sock >= 0 && sock < MAX_SOCKETS ? (Atomics.load(this.ints, sockInt(sock, 0)) as SockState) : SockState.Failed;
  }
  available(sock: number) {
    if (sock < 0 || sock >= MAX_SOCKETS) return 0;
    return Atomics.load(this.ints, sockInt(sock, 1)) - Atomics.load(this.ints, sockInt(sock, 2));
  }
  read(sock: number, len: number): Uint8Array {
    const n = Math.min(len, this.available(sock));
    const tail = Atomics.load(this.ints, sockInt(sock, 2));
    const base = rxOffset(sock);
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = this.bytes[base + ((tail + i) % RX_BYTES)];
    Atomics.store(this.ints, sockInt(sock, 2), tail + n);
    return out;
  }
  send(sock: number, data: Uint8Array) {
    if (this.state(sock) !== SockState.Open) return 0;
    const copy = data.slice();
    this.post({ op: 'send', sock, data: copy }, [copy.buffer]);
    return data.length;
  }
  close(sock: number) {
    if (sock < 0 || sock >= MAX_SOCKETS) return;
    if (this.worker) this.post({ op: 'close', sock });
    Atomics.store(this.ints, sockInt(sock, 0), SockState.Free);
  }
  listen(listener: number, port: number) {
    if (listener >= 0 && listener < MAX_LISTENERS) this.post({ op: 'listen', listener, port });
  }
  unlisten(listener: number) {
    if (this.worker && listener >= 0 && listener < MAX_LISTENERS) this.post({ op: 'unlisten', listener });
  }
  /** An accepted connection's socket id (8–15), or −1. */
  accept(listener: number): number {
    const head = Atomics.load(this.ints, listenInt(listener, 1));
    const tail = Atomics.load(this.ints, listenInt(listener, 2));
    if (head === tail) return -1;
    const sock = Atomics.load(this.ints, listenInt(listener, 3 + (tail % ACCEPT_SLOTS)));
    Atomics.store(this.ints, listenInt(listener, 2), tail + 1);
    return sock;
  }
  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }
}
