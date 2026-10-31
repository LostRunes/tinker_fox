// Network worker: performs a sketch's TCP/TLS and UDP traffic for real and mirrors socket state and
// received bytes into shared memory (net-protocol.ts). Outbound sockets use ids 0–7 (chosen by the
// sketch); connections accepted by a sketch's server use ids 8–15 (chosen here).
//
// Backends: Node's net/tls modules (tests, and anywhere Node is available), or a WebSocket bridge
// (`bridge` URL) in the app, since browsers can't open raw sockets.
import {
  ACCEPT_SLOTS,
  MAX_LISTENERS,
  MAX_SOCKETS,
  RX_BYTES,
  type NetEvent,
  type NetRequest,
  SockState,
  listenInt,
  rxOffset,
  sockInt,
} from './net-protocol';

interface Start {
  sab: SharedArrayBuffer;
  port: MessagePort;
  /** WebSocket bridge base URL (ws://127.0.0.1:port), or undefined to use Node sockets. */
  bridge?: string;
  /** Called with events for the user (listening URLs, errors). */
  events?: MessagePort;
}

interface Conn {
  send(data: Uint8Array): void;
  close(): void;
}
interface Handlers {
  open(): void;
  data(bytes: Uint8Array): void;
  close(): void;
  error(message: string): void;
}
interface Udp {
  sendTo(host: string, port: number, data: Uint8Array): void;
  close(): void;
}
interface UdpHandlers {
  open(): void;
  datagram(ip: number[], port: number, data: Uint8Array): void;
  error(message: string): void;
}
interface Backend {
  connect(host: string, port: number, tls: boolean, h: Handlers): Conn;
  /** A UDP socket on a local port (0, or one in use, takes any free port). */
  udp(port: number, h: UdpHandlers): Udp;
  /** Listens for a sketch server; calls back with each new connection. Resolves to a URL for the user. */
  listen(boardPort: number, onConn: (attach: (h: Handlers) => Conn) => void): Promise<{ url: string; close(): void }>;
}

declare const process: { getBuiltinModule?: (id: string) => any } | undefined;
const nodeMod = (id: string) => (typeof process !== 'undefined' ? process.getBuiltinModule?.(id) : undefined);

function nodeBackend(): Backend {
  const net = nodeMod('node:net');
  const tls = nodeMod('node:tls');
  const wire = (socket: any, h: Handlers): Conn => {
    socket.on('data', (b: Uint8Array) => h.data(new Uint8Array(b)));
    socket.on('close', () => h.close());
    socket.on('error', (e: Error) => h.error(e.message));
    return { send: (d) => socket.write(d), close: () => socket.end() };
  };
  return {
    connect(host, port, useTls, h) {
      const socket = useTls ? tls.connect({ host, port, servername: host }, () => h.open()) : net.connect({ host, port }, () => h.open());
      return wire(socket, h);
    },
    udp(port, h) {
      const dgram = nodeMod('node:dgram');
      const sock = dgram.createSocket('udp4');
      let open = false;
      sock.on('message', (msg: Uint8Array, from: { address: string; port: number }) => h.datagram(from.address.split('.').map(Number), from.port, new Uint8Array(msg)));
      sock.on('error', (e: Error & { code?: string }) => {
        if (!open && port && (e.code === 'EADDRINUSE' || e.code === 'EACCES')) {
          port = 0;
          sock.bind(0, '0.0.0.0');
        } else h.error(e.message);
      });
      sock.on('listening', () => {
        open = true;
        h.open();
      });
      sock.bind(port, '0.0.0.0');
      return {
        sendTo: (host, p, data) => sock.send(data, p, host, (e: Error | null) => e && h.error(e.message)),
        close: () => sock.close(),
      };
    },
    listen(boardPort, onConn) {
      return new Promise((resolve, reject) => {
        const server = net.createServer((socket: any) => onConn((h) => wire(socket, h)));
        const tryPort = (p: number) => {
          server.once('error', (e: { code?: string }) => (e.code === 'EADDRINUSE' && p ? tryPort(0) : reject(e)));
          server.listen(p, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }));
        };
        // Board port 80 → host 8080 when free, otherwise any free port.
        tryPort(boardPort < 1024 ? 8000 + boardPort : boardPort);
      });
    },
  };
}

function bridgeBackend(base: string): Backend {
  const open = (url: string, h: Handlers): Conn => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const pending: Uint8Array[] = [];
    ws.onopen = () => {
      for (const d of pending.splice(0)) ws.send(d);
    };
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        // Control messages from the bridge.
        if (e.data === 'open') h.open();
        else if (e.data.startsWith('error:')) h.error(e.data.slice(6));
        return;
      }
      h.data(new Uint8Array(e.data as ArrayBuffer));
    };
    ws.onclose = () => h.close();
    ws.onerror = () => h.error('network bridge unavailable');
    return {
      send: (d) => (ws.readyState === WebSocket.OPEN ? ws.send(d) : pending.push(d.slice())),
      close: () => ws.close(),
    };
  };
  return {
    connect: (host, port, tls, h) => open(`${base}/tcp?host=${encodeURIComponent(host)}&port=${port}&tls=${tls ? 1 : 0}`, h),
    udp(port, h) {
      // Frames to the bridge: [port (2), host length (1), host, payload]; from it: [IPv4 (4), port (2), payload].
      const ws = new WebSocket(`${base}/udp?port=${port}`);
      ws.binaryType = 'arraybuffer';
      const pending: Uint8Array[] = [];
      ws.onopen = () => {
        for (const d of pending.splice(0)) ws.send(d);
      };
      ws.onmessage = (e) => {
        if (typeof e.data === 'string') {
          if (e.data === 'open') h.open();
          else if (e.data.startsWith('error:')) h.error(e.data.slice(6));
          return;
        }
        const b = new Uint8Array(e.data as ArrayBuffer);
        h.datagram([...b.subarray(0, 4)], (b[4] << 8) | b[5], b.subarray(6));
      };
      ws.onerror = () => h.error('network bridge unavailable');
      return {
        sendTo(host, p, data) {
          const name = new TextEncoder().encode(host);
          const frame = new Uint8Array(3 + name.length + data.length);
          frame.set([p >> 8, p & 0xff, name.length]);
          frame.set(name, 3);
          frame.set(data, 3 + name.length);
          if (ws.readyState === WebSocket.OPEN) ws.send(frame);
          else pending.push(frame);
        },
        close: () => ws.close(),
      };
    },
    listen(boardPort, onConn) {
      return new Promise((resolve, reject) => {
        // The bridge keeps one control socket per listener and announces each incoming
        // connection with an id the worker then opens as its own data socket.
        const ctl = new WebSocket(`${base}/listen?port=${boardPort}`);
        let resolved = false;
        ctl.onmessage = (e) => {
          const msg = String(e.data);
          if (msg.startsWith('url:') && !resolved) {
            resolved = true;
            resolve({ url: msg.slice(4), close: () => ctl.close() });
          } else if (msg.startsWith('conn:')) {
            const id = msg.slice(5);
            onConn((h) => {
              const conn = open(`${base}/accept?id=${id}`, h);
              return conn;
            });
          }
        };
        ctl.onerror = () => !resolved && reject(new Error('network bridge unavailable'));
      });
    },
  };
}

function run({ sab, port, bridge, events }: Start) {
  const ints = new Int32Array(sab);
  const bytes = new Uint8Array(sab);
  const backend = bridge ? bridgeBackend(bridge) : nodeBackend();
  const conns = new Map<number, Conn>();
  const udps = new Map<number, Udp>();
  /** Received bytes not yet copied (the sketch's buffer was full). */
  const pending = new Map<number, Uint8Array[]>();
  const listeners = new Map<number, { close(): void }>();
  const emit = (e: NetEvent) => events?.postMessage(e);

  const setState = (sock: number, state: SockState) => Atomics.store(ints, sockInt(sock, 0), state);

  /** Copies queued bytes into the socket's ring buffer as far as it has room. */
  function deliver(sock: number) {
    const queue = pending.get(sock);
    if (!queue?.length) return;
    const base = rxOffset(sock);
    let head = Atomics.load(ints, sockInt(sock, 1));
    const tail = Atomics.load(ints, sockInt(sock, 2));
    while (queue.length) {
      const chunk = queue[0];
      const room = RX_BYTES - (head - tail);
      const n = Math.min(room, chunk.length);
      for (let i = 0; i < n; i++) bytes[base + ((head + i) % RX_BYTES)] = chunk[i];
      head += n;
      if (n < chunk.length) {
        queue[0] = chunk.subarray(n);
        break;
      }
      queue.shift();
    }
    Atomics.store(ints, sockInt(sock, 1), head);
  }

  /** Each use of a socket number gets a generation; events from an earlier use (a late close or error after
   *  the sketch already reused the number) are ignored. */
  const generation = new Map<number, number>();
  let generations = 0;
  const renew = (sock: number) => generation.set(sock, ++generations);
  const handlers = (sock: number): Handlers => {
    const mine = generation.get(sock);
    const current = () => generation.get(sock) === mine;
    return {
      open: () => current() && setState(sock, SockState.Open),
      data: (b) => {
        if (!current()) return;
        if (!pending.has(sock)) pending.set(sock, []);
        pending.get(sock)!.push(b);
        deliver(sock);
      },
      close: () => {
        if (!current()) return;
        if (Atomics.load(ints, sockInt(sock, 0)) !== SockState.Failed) setState(sock, SockState.Closed);
        conns.delete(sock);
      },
      error: (message) => {
        if (!current()) return;
        setState(sock, SockState.Failed);
        conns.delete(sock);
        emit({ type: 'log', text: `network: ${message}` });
      },
    };
  };

  // The sketch frees buffer space as it reads; keep topping it up.
  setInterval(() => {
    for (const sock of pending.keys()) deliver(sock);
  }, 2);

  port.onmessage = (e: MessageEvent<NetRequest>) => {
    const req = e.data;
    switch (req.op) {
      case 'connect': {
        renew(req.sock);
        conns.get(req.sock)?.close();
        pending.delete(req.sock);
        Atomics.store(ints, sockInt(req.sock, 1), 0);
        Atomics.store(ints, sockInt(req.sock, 2), 0);
        setState(req.sock, SockState.Connecting);
        try {
          conns.set(req.sock, backend.connect(req.host, req.port, req.tls, handlers(req.sock)));
        } catch (err) {
          handlers(req.sock).error(String(err));
        }
        break;
      }
      case 'send':
        conns.get(req.sock)?.send(req.data);
        break;
      case 'udp': {
        renew(req.sock);
        udps.get(req.sock)?.close();
        pending.delete(req.sock);
        Atomics.store(ints, sockInt(req.sock, 1), 0);
        Atomics.store(ints, sockInt(req.sock, 2), 0);
        setState(req.sock, SockState.Connecting);
        const h = handlers(req.sock);
        udps.set(
          req.sock,
          backend.udp(req.port, {
            open: h.open,
            error: h.error,
            datagram(ip, port, data) {
              // Framed for the sketch: length, source address and port, then the payload.
              const frame = new Uint8Array(8 + data.length);
              frame.set([data.length >> 8, data.length & 0xff, ...ip.slice(0, 4), port >> 8, port & 0xff]);
              frame.set(data, 8);
              // A datagram that doesn't fit whole is dropped, as a full socket buffer would.
              const used = Atomics.load(ints, sockInt(req.sock, 1)) - Atomics.load(ints, sockInt(req.sock, 2)) + (pending.get(req.sock)?.reduce((n, c) => n + c.length, 0) ?? 0);
              if (used + frame.length <= RX_BYTES) h.data(frame);
            },
          }),
        );
        break;
      }
      case 'sendto':
        udps.get(req.sock)?.sendTo(req.host, req.port, req.data);
        break;
      case 'close':
        conns.get(req.sock)?.close();
        conns.delete(req.sock);
        udps.get(req.sock)?.close();
        udps.delete(req.sock);
        pending.delete(req.sock);
        // The sketch marked it free already and may have reused the number since; only stop the old events.
        renew(req.sock);
        break;
      case 'listen':
        Atomics.store(ints, listenInt(req.listener, 0), req.port);
        backend
          .listen(req.port, (attach) => {
            // Take a free accepted-socket slot (8–15) and queue it for the sketch.
            let sock = -1;
            for (let s = MAX_SOCKETS / 2; s < MAX_SOCKETS; s++)
              if (Atomics.load(ints, sockInt(s, 0)) === SockState.Free) {
                sock = s;
                break;
              }
            const head = Atomics.load(ints, listenInt(req.listener, 1));
            const tail = Atomics.load(ints, listenInt(req.listener, 2));
            if (sock < 0 || head - tail >= ACCEPT_SLOTS) {
              // No room: refuse the connection.
              const ignore = () => {};
              return attach({ open: ignore, data: ignore, close: ignore, error: ignore }).close();
            }
            Atomics.store(ints, sockInt(sock, 1), 0);
            Atomics.store(ints, sockInt(sock, 2), 0);
            setState(sock, SockState.Open);
            pending.delete(sock);
            renew(sock);
            conns.set(sock, attach(handlers(sock)));
            Atomics.store(ints, listenInt(req.listener, 3 + (head % ACCEPT_SLOTS)), sock);
            Atomics.store(ints, listenInt(req.listener, 1), head + 1);
          })
          .then((l) => {
            listeners.set(req.listener, l);
            emit({ type: 'listening', boardPort: req.port, url: l.url });
          })
          .catch((err) => emit({ type: 'log', text: `network: can't listen on port ${req.port}: ${err?.message ?? err}` }));
        break;
      case 'unlisten':
        listeners.get(req.listener)?.close();
        listeners.delete(req.listener);
        break;
    }
  };
  (port as unknown as { start?: () => void }).start?.();
  void MAX_LISTENERS;
}

const nodeThreads = nodeMod('node:worker_threads');
if (nodeThreads && !nodeThreads.isMainThread) {
  const data = nodeThreads.workerData as Start;
  // Node ports use on('message'); adapt to the onmessage shape used above.
  const port = data.port as unknown as { on(ev: string, fn: (m: unknown) => void): void };
  const adapter = { onmessage: null as ((e: MessageEvent<NetRequest>) => void) | null } as unknown as MessagePort;
  port.on('message', (m) => adapter.onmessage?.({ data: m } as MessageEvent<NetRequest>));
  const events = data.events as unknown as { postMessage(m: unknown): void } | undefined;
  run({ ...data, port: adapter, events: events as MessagePort | undefined });
} else (self as unknown as Worker).onmessage = (e: MessageEvent<Start>) => run(e.data);
