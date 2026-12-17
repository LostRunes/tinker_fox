// Runs the simulator off the UI thread so rendering never slows the simulation.
import type { Project } from '../types';
import type { Firmware } from './mcu-api';
import { Simulator } from './simulator';
import { setNetBridge } from './hal/mcu';

// Simulated Wi-Fi reaches the real network through a WebSocket bridge: the dev server's, or the desktop
// app's own (its URL arrives in a 'bridge' message).
if (/^https?:$/.test(self.location.protocol)) setNetBridge(`${self.location.protocol === 'https:' ? 'wss' : 'ws'}://${self.location.host}/__net`);
import type { Trace } from './traces';

export type ToWorker =
  | { type: 'start'; project: Project; firmware: Record<string, Firmware> }
  | { type: 'stop' }
  | { type: 'project'; project: Project }
  | { type: 'serial'; board: string; text: string }
  | { type: 'bridge'; url: string }
  | { type: 'frame' };

export type FromWorker =
  | FrameMessage
  | { type: 'error'; message: string }
  /** Board workers the page starts and stops for the simulation worker (see hal/mcu.ts spawn). */
  | { type: 'spawn-worker'; id: number; entry: 'worker' | 'py-worker' | 'net-worker'; data: Record<string, unknown> }
  | { type: 'terminate-worker'; id: number };

export interface FrameMessage {
  type: 'frame';
  states: [string, Record<string, number>][];
  traces: [string, Trace][];
  views: [string, Record<string, unknown>][];
  serial: [string, string][];
  speed: number;
  time: number;
  step: number;
}

const pendingSerial = new Map<string, string>();
/** Serial text kept per board between frames (frames pause while the window is hidden). */
const SERIAL_BACKLOG = 256 * 1024;
const sim = new Simulator({
  serial(boardId, byte) {
    let text = (pendingSerial.get(boardId) ?? '') + String.fromCharCode(byte);
    if (text.length > SERIAL_BACKLOG * 2) text = text.slice(-SERIAL_BACKLOG);
    pendingSerial.set(boardId, text);
  },
  error(message) {
    reply({ type: 'error', message });
  },
});

const reply = (msg: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  try {
    handle(e.data);
  } catch (err) {
    reply({ type: 'error', message: err instanceof Error ? `${err.message}
${err.stack}` : String(err) });
  }
};

function handle(msg: ToWorker) {
  switch (msg.type) {
    case 'start':
      pendingSerial.clear();
      sim.start(msg.project, msg.firmware);
      break;
    case 'stop':
      sim.stop();
      break;
    case 'project':
      sim.rebuild(msg.project);
      break;
    case 'serial':
      sim.sendSerial(msg.board, msg.text);
      break;
    case 'bridge':
      setNetBridge(msg.url);
      break;
    case 'frame': {
      // Always answer, so the UI never waits on a frame that will not come.
      const { states, traces, views } = sim.running
        ? sim.frame()
        : { states: new Map(), traces: new Map<string, Trace>(), views: new Map<string, Record<string, unknown>>() };
      const frame: FrameMessage = {
        type: 'frame',
        states: [...states],
        traces: [...traces],
        views: [...views],
        serial: [...pendingSerial],
        speed: sim.speed,
        time: sim.time,
        step: sim.stepSize,
      };
      pendingSerial.clear();
      // Copy trace data: a held trace may be sent more than once, so its buffers can't be transferred.
      frame.traces = frame.traces.map(([id, t]) => [id, { ...t, channels: t.channels.map((c) => c.slice()) }]);
      reply(frame, frame.traces.flatMap(([, t]) => t.channels.map((c) => c.buffer as ArrayBuffer)));
      break;
    }
  }
}
