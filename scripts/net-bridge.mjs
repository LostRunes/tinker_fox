// Network bridge for simulated boards in the browser: browsers can't open raw sockets, so the
// app's network worker talks WebSocket to this bridge, which makes the real TCP/TLS connections.
// Served by the Vite dev server at /__net; the desktop app runs the same protocol in Rust (src-tauri/src/net_bridge.rs).
//
//   /__net/tcp?host=H&port=P&tls=0|1   one outbound connection; text "open" once connected,
//                                      "error:<message>" on failure; binary frames carry data.
//   /__net/listen?port=P               a sketch server: text "url:<address>" once listening,
//                                      then "conn:<id>" for each incoming connection…
//   /__net/accept?id=ID                …which the worker opens to carry that connection's data.
//   /__net/udp?port=P                  a UDP socket ("open" once bound): frames to the bridge are
//                                      [port (2), host length (1), host, payload], from it
//                                      [IPv4 (4), port (2), payload].
import { createHash, randomUUID } from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import tls from 'node:tls';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** Minimal RFC 6455 server side over an upgraded socket. */
function accept(req, socket, onOpen) {
  const key = req.headers['sec-websocket-key'];
  const digest = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${digest}\r\n\r\n`);
  socket.setNoDelay(true);

  const ws = {
    onmessage: () => {},
    onclose: () => {},
    closed: false,
    send(data) {
      if (ws.closed) return;
      const text = typeof data === 'string';
      const payload = text ? Buffer.from(data) : Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength ?? data.length);
      const len = payload.length;
      const head = len < 126 ? Buffer.from([0x80 | (text ? 1 : 2), len]) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
      if (len >= 126) {
        head[0] = 0x80 | (text ? 1 : 2);
        if (len < 65536) {
          head[1] = 126;
          head.writeUInt16BE(len, 2);
        } else {
          head[1] = 127;
          head.writeBigUInt64BE(BigInt(len), 2);
        }
      }
      socket.write(Buffer.concat([head, payload]));
    },
    close() {
      if (ws.closed) return;
      ws.closed = true;
      socket.end(Buffer.from([0x88, 0]));
    },
  };

  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const opcode = buf[0] & 0x0f;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const masked = buf[1] & 0x80;
      const mask = masked ? buf.subarray(off, off + 4) : null;
      if (masked) off += 4;
      if (buf.length < off + len) return;
      const payload = Buffer.from(buf.subarray(off, off + len));
      if (mask) for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      buf = buf.subarray(off + len);
      if (opcode === 8) {
        ws.close();
        return;
      }
      if (opcode === 9) socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload]));
      else if (opcode === 1) ws.onmessage(payload.toString());
      else if (opcode === 2 || opcode === 0) ws.onmessage(new Uint8Array(payload));
    }
  });
  socket.on('close', () => {
    ws.closed = true;
    ws.onclose();
  });
  socket.on('error', () => {});
  onOpen(ws);
}

/** Wires a TCP socket and a WebSocket together. */
function pipe(ws, sock) {
  sock.on('data', (d) => ws.send(d));
  sock.on('close', () => ws.close());
  sock.on('error', (e) => {
    ws.send(`error:${e.message}`);
    ws.close();
  });
  ws.onmessage = (m) => typeof m !== 'string' && sock.write(m);
  ws.onclose = () => sock.destroy();
}

/** Attaches the bridge to an HTTP server (WebSocket upgrades under /__net). */
export function attachNetBridge(httpServer) {
  const pending = new Map();
  httpServer.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://bridge');
    if (!url.pathname.startsWith('/__net/')) return;
    accept(req, socket, (ws) => {
      const q = url.searchParams;
      if (url.pathname === '/__net/tcp') {
        const host = q.get('host');
        const port = Number(q.get('port'));
        const onConnect = () => ws.send('open');
        const sock = q.get('tls') === '1' ? tls.connect({ host, port, servername: host }, onConnect) : net.connect({ host, port }, onConnect);
        pipe(ws, sock);
      } else if (url.pathname === '/__net/listen') {
        const boardPort = Number(q.get('port'));
        const server = net.createServer((sock) => {
          const id = randomUUID();
          pending.set(id, sock);
          sock.pause();
          ws.send(`conn:${id}`);
        });
        const listen = (p) => {
          server.once('error', (e) => (e.code === 'EADDRINUSE' && p ? listen(0) : ws.send(`error:${e.message}`)));
          server.listen(p, '127.0.0.1', () => ws.send(`url:http://127.0.0.1:${server.address().port}/`));
        };
        listen(boardPort < 1024 ? 8000 + boardPort : boardPort);
        ws.onclose = () => server.close();
      } else if (url.pathname === '/__net/udp') {
        let port = Number(q.get('port')) || 0;
        const sock = dgram.createSocket('udp4');
        let bound = false;
        sock.on('listening', () => {
          bound = true;
          ws.send('open');
        });
        sock.on('error', (e) => {
          if (!bound && port) {
            port = 0;
            sock.bind(0);
          } else ws.send(`error:${e.message}`);
        });
        sock.on('message', (msg, from) => ws.send(Buffer.concat([Buffer.from([...from.address.split('.').map(Number), from.port >> 8, from.port & 0xff]), msg])));
        sock.bind(port);
        ws.onmessage = (m) => {
          if (typeof m === 'string' || m.length < 3) return;
          const p = (m[0] << 8) | m[1];
          const host = Buffer.from(m.subarray(3, 3 + m[2])).toString();
          sock.send(m.subarray(3 + m[2]), p, host);
        };
        ws.onclose = () => sock.close();
      } else if (url.pathname === '/__net/accept') {
        const sock = pending.get(q.get('id'));
        pending.delete(q.get('id'));
        if (!sock) return ws.close();
        pipe(ws, sock);
        sock.resume();
      } else ws.close();
    });
  });
}
