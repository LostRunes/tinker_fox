// IR receiver (VS1838B / KY-022) and a 21-key NEC remote, linked through a shared "air".
import type { ComponentDef, ElecContext, PartRenderProps } from '../types';
import { PinDevice } from '../../sim/device';
import { Resistor } from '../../sim/solver';
import { LEG } from '../common';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

interface IRFrame {
  address: number;
  command: number;
}

/** Everything that can hear infrared in the simulation (one per worker). */
const air = new Set<(f: IRFrame) => void>();

/** Demodulated receiver output: low while 38 kHz carrier is seen. */
class IRReceiver extends PinDevice {
  private busyUntil = 0;
  private readonly listener = (f: IRFrame) => this.receive(f);
  constructor(nodes: Record<string, number>, vcc: number, gnd: number) {
    super(nodes, vcc, gnd, { outputs: ['OUT'], pullUps: { OUT: 30_000 }, openDrain: ['OUT'], vmin: 2.5 });
  }
  attach(host: Parameters<PinDevice['attach']>[0]) {
    super.attach(host);
    air.add(this.listener);
  }
  detach() {
    super.detach();
    air.delete(this.listener);
  }
  private receive({ address, command }: IRFrame) {
    if (!this.powered) return;
    const data = (address & 0xff) | ((~address & 0xff) << 8) | ((command & 0xff) << 16) | ((~command & 0xff) << 24);
    // NEC: 9 ms burst, 4.5 ms space, 32 bits LSB first (562.5 µs burst + 562.5/1687.5 µs space), stop burst.
    const T = 562.5e-6;
    const seq: [boolean, number][] = [
      [false, 16 * T],
      [true, 8 * T],
    ];
    for (let i = 0; i < 32; i++) seq.push([false, T], [true, (data >>> i) & 1 ? 3 * T : T]);
    seq.push([false, T]);
    let t = Math.max(0, this.busyUntil - this.host.now());
    for (const [level, dur] of seq) {
      const lv = level;
      this.after(t, () => {
        this.drive('OUT', lv ? 'z' : false);
        this.flush();
      });
      t += dur;
    }
    this.after(t, () => {
      this.drive('OUT', 'z');
      this.flush();
    });
    this.busyUntil = this.host.now() + t + 0.04;
  }
}

const IR_PINS = ['OUT', 'GND', 'VCC'];
export const irReceiver: ComponentDef = {
  type: 'ir-receiver',
  name: 'IR receiver (VS1838B / KY-022)',
  category: 'Communication',
  description: '38 kHz infrared receiver: OUT pulses low with the demodulated signal. Pair with the IR remote; works with the IRremote library.',
  width: 40,
  height: 50,
  pins: IR_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 50 })),
  electrical(ctx) {
    const n = nodesOf(ctx, IR_PINS);
    ctx.add(new Resistor(n.VCC, n.GND, 5000));
    ctx.add(new IRReceiver(n, n.VCC, n.GND));
  },
  Render: () => (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 30 V50`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <rect x={4} y={10} width={32} height={22} rx={2} fill="#1a1a1a" />
      <path d="M10 10 Q20 -4 30 10 Z" fill="#2b2b2b" />
      <circle cx={20} cy={9} r={5} fill="#3a3a3a" />
      <text x={20} y={26} fontSize={4} fill="#aaa" textAnchor="middle">1838</text>
    </g>
  ),
};

// ── 21-key "Car MP3" NEC remote (address 0x00) ──────────────────────────────
const KEYS: [string, number][] = [
  ['CH−', 0x45], ['CH', 0x46], ['CH+', 0x47],
  ['⏮', 0x44], ['⏭', 0x40], ['⏯', 0x43],
  ['−', 0x07], ['+', 0x15], ['EQ', 0x09],
  ['0', 0x16], ['100+', 0x19], ['200+', 0x0d],
  ['1', 0x0c], ['2', 0x18], ['3', 0x5e],
  ['4', 0x08], ['5', 0x1c], ['6', 0x5a],
  ['7', 0x42], ['8', 0x52], ['9', 0x4a],
];

class RemoteTransmitter extends PinDevice {
  constructor(readonly pending: IRFrame | null) {
    super({}, -1, -1, { vmin: -1 });
  }
  attach(host: Parameters<PinDevice['attach']>[0]) {
    super.attach(host);
    const frame = this.pending;
    if (frame) this.after(1e-4, () => air.forEach((l) => l(frame)));
  }
}

function RemoteRender({ part, running, setProp }: PartRenderProps) {
  return (
    <g>
      <rect x={0} y={0} width={70} height={150} rx={10} fill="#202124" />
      <circle cx={35} cy={8} r={3} fill="#5a0a0a" />
      {KEYS.map(([label, code], i) => {
        const r = Math.floor(i / 3);
        const c = i % 3;
        const x = 6 + c * 21;
        const y = 16 + r * 19;
        return (
          <g
            key={label}
            {...(running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {})}
            onPointerDown={(e) => {
              if (!running) return;
              e.stopPropagation();
              setProp('press', { code, id: Date.now() });
            }}
          >
            <rect x={x} y={y} width={17} height={15} rx={7} fill={r < 3 ? (c === 2 && r === 0 ? '#e53935' : '#455a64') : '#eceff1'} />
            <text x={x + 8.5} y={y + 10} fontSize={label.length > 2 ? 4.5 : 6} textAnchor="middle" fill={r < 3 ? '#fff' : '#263238'} fontFamily={FONT} fontWeight={800}>
              {label}
            </text>
          </g>
        );
      })}
      {part.props.press && running && <text x={35} y={147} fontSize={4} fill="#888" textAnchor="middle">0x{(part.props.press.code as number).toString(16).padStart(2, '0')}</text>}
    </g>
  );
}

export const irRemote: ComponentDef = {
  type: 'ir-remote',
  name: 'IR remote (21-key, NEC)',
  category: 'Communication',
  description: 'Standard "Car MP3" remote using NEC codes, address 0x00. Click a key while simulating; every IR receiver in the circuit hears it.',
  width: 70,
  height: 150,
  pins: [],
  electrical(ctx, part) {
    const press = part.props.press as { code: number; id: number } | undefined;
    const st = ctx.state('remote', () => ({ lastId: 0 }));
    let frame: IRFrame | null = null;
    if (press && press.id !== st.lastId) {
      st.lastId = press.id;
      frame = { address: 0x00, command: press.code };
    }
    ctx.add(new RemoteTransmitter(frame));
  },
  Render: RemoteRender,
};

export const IR_PARTS: ComponentDef[] = [irReceiver, irRemote];
