// Shared memory between a sketch worker and its network worker. The sketch never blocks on the
// network: it posts requests (connect, send, listen, close) as messages and reads socket state
// and received bytes from this buffer, waiting with delays like real firmware does.

export const MAX_SOCKETS = 16;
export const RX_BYTES = 16 * 1024;
export const MAX_LISTENERS = 4;
export const ACCEPT_SLOTS = 8;

export const enum SockState {
  Free = 0,
  Connecting = 1,
  Open = 2,
  /** The peer closed; buffered data can still be read. */
  Closed = 3,
  Failed = 4,
}

/** Int32 slots: per socket [state, rxHead (net writes), rxTail (sketch writes)]. */
export const SOCK_INTS = 3;
const SOCK_BASE = 0;
/** Per listener: [port, acceptHead (net writes), acceptTail (sketch writes), ...ACCEPT_SLOTS socket ids]. */
const LISTEN_INTS = 3 + ACCEPT_SLOTS;
const LISTEN_BASE = SOCK_BASE + MAX_SOCKETS * SOCK_INTS;
const CTL_INTS = LISTEN_BASE + MAX_LISTENERS * LISTEN_INTS;
const RX_BASE = Math.ceil((CTL_INTS * 4) / 64) * 64;

export const NET_SAB_BYTES = RX_BASE + MAX_SOCKETS * RX_BYTES;

export const sockInt = (sock: number, field: 0 | 1 | 2) => SOCK_BASE + sock * SOCK_INTS + field;
export const listenInt = (listener: number, field: number) => LISTEN_BASE + listener * LISTEN_INTS + field;
export const rxOffset = (sock: number) => RX_BASE + sock * RX_BYTES;

/** Messages from the sketch worker to the network worker. */
export type NetRequest =
  | { op: 'connect'; sock: number; host: string; port: number; tls: boolean }
  | { op: 'send'; sock: number; data: Uint8Array }
  | { op: 'close'; sock: number }
  | { op: 'listen'; listener: number; port: number }
  /** A UDP socket on a local port (0 = any); received datagrams are framed as in tf_hal.h. */
  | { op: 'udp'; sock: number; port: number }
  | { op: 'sendto'; sock: number; host: string; port: number; data: Uint8Array }
  | { op: 'unlisten'; listener: number };

/** Messages from the network worker to the app (shown to the user). */
export type NetEvent = { type: 'listening'; boardPort: number; url: string } | { type: 'log'; text: string };
