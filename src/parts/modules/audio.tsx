// DFPlayer Mini MP3 module (UART, 9600 baud).
import type { ComponentDef, ElecContext } from '../types';
import { Resistor } from '../../sim/solver';
import { useViews } from '../../sim/traces';
import { LEG } from '../common';
import { UartDevice } from './uart';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));

function frame(cmd: number, param: number, feedback = 0) {
  const body = [0xff, 0x06, cmd, feedback, (param >> 8) & 0xff, param & 0xff];
  const sum = -body.reduce((a, b) => a + b, 0) & 0xffff;
  return [0x7e, ...body, sum >> 8, sum & 0xff, 0xef];
}

interface PlayerState {
  track: number;
  volume: number;
  eq: number;
  playing: boolean;
  version: number;
}

class DFPlayer extends UartDevice {
  private rx: number[] = [];
  private playToken = 0;
  /** Boot announcements; a reset restarts the boot, so only the latest one is sent. */
  private bootToken = 0;
  constructor(nodes: Record<string, number>, vcc: number, gnd: number, readonly st: PlayerState, readonly files: number, readonly seconds: number) {
    super(nodes, vcc, gnd, 'RX', 'TX', 9600, { outputs: ['BUSY'], vmin: 3.2 });
  }
  protected onPower(on: boolean) {
    super.onPower(on);
    if (on) {
      this.drive('BUSY', !this.st.playing);
      this.boot(1.0);
    }
  }
  protected onByte(b: number) {
    if (!this.rx.length && b !== 0x7e) return;
    this.rx.push(b);
    if (this.rx.length < 10) return;
    const f = this.rx;
    this.rx = [];
    if (f[9] !== 0xef) return;
    this.handle(f[3], (f[5] << 8) | f[6], f[4] === 1);
  }
  private boot(delay: number) {
    const token = ++this.bootToken;
    this.after(delay, () => {
      if (token === this.bootToken) this.send(frame(0x3f, 0x02));
    });
  }
  private set(patch: Partial<PlayerState>) {
    Object.assign(this.st, patch);
    this.st.version++;
  }
  private play(track: number) {
    const t = ((track - 1 + this.files) % this.files) + 1;
    this.set({ track: t, playing: true });
    this.drive('BUSY', false);
    this.flush();
    const token = ++this.playToken;
    this.after(this.seconds, () => {
      if (token !== this.playToken || !this.st.playing) return;
      this.set({ playing: false });
      this.drive('BUSY', true);
      this.flush();
      this.send([...frame(0x3d, t), ...frame(0x3d, t)]);
    });
  }
  private stop() {
    this.playToken++;
    this.set({ playing: false });
    this.drive('BUSY', true);
    this.flush();
  }
  private handle(cmd: number, p: number, ack: boolean) {
    if (ack) this.after(0.01, () => this.send(frame(0x41, 0)));
    const s = this.st;
    switch (cmd) {
      case 0x01: this.play(s.track + 1); break;
      case 0x02: this.play(s.track - 1); break;
      case 0x03: this.play(p); break;
      case 0x04: this.set({ volume: Math.min(30, s.volume + 1) }); break;
      case 0x05: this.set({ volume: Math.max(0, s.volume - 1) }); break;
      case 0x06: this.set({ volume: Math.min(30, p) }); break;
      case 0x07: this.set({ eq: p }); break;
      case 0x0c:
        this.stop();
        this.set({ volume: 30, track: 1 });
        this.boot(0.3);
        break;
      case 0x0d: this.play(s.track); break;
      case 0x0e:
      case 0x16: this.stop(); break;
      case 0x0f: this.play(p & 0xff); break;
      case 0x12: this.play(p); break;
      case 0x42: this.after(0.02, () => this.send(frame(0x42, s.playing ? 0x0201 : 0x0200))); break;
      case 0x43: this.after(0.02, () => this.send(frame(0x43, s.volume))); break;
      case 0x44: this.after(0.02, () => this.send(frame(0x44, s.eq))); break;
      case 0x48: this.after(0.02, () => this.send(frame(0x48, this.files))); break;
      case 0x4c: this.after(0.02, () => this.send(frame(0x4c, s.track))); break;
    }
  }
}

const DF_LEFT = ['VCC', 'RX', 'TX', 'DAC_R', 'DAC_L', 'SPK_1', 'GND', 'SPK_2'];
const DF_RIGHT = ['BUSY', 'USB-', 'USB+', 'ADKEY2', 'ADKEY1', 'IO2', 'GND2', 'IO1'];

export const dfplayer: ComponentDef = {
  type: 'dfplayer-mini',
  name: 'DFPlayer Mini MP3 player',
  category: 'Audio',
  description: 'Serial MP3 module (9600 baud) with a microSD card of numbered tracks. BUSY is low while playing. Works with DFRobotDFPlayerMini.',
  width: 90,
  height: 90,
  pins: [...DF_LEFT.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...DF_RIGHT.map((id, i) => ({ id, x: 90, y: 10 + i * 10 }))],
  internal: [['GND', 'GND2']],
  props: {
    files: { type: 'number', label: 'Tracks on the SD card', default: 10, min: 1, max: 3000 },
    seconds: { type: 'number', label: 'Track length', default: 5, unit: 's', min: 0.2, max: 600 },
  },
  electrical(ctx, part) {
    const n = nodesOf(ctx, [...DF_LEFT, ...DF_RIGHT]);
    ctx.add(new Resistor(n.VCC, n.GND, 250));
    const st = ctx.state('df', () => ({ track: 1, volume: 30, eq: 0, playing: false, version: 0 }));
    ctx.add(new DFPlayer(n, n.VCC, n.GND, st, Math.max(1, Math.round(part.props.files)), part.props.seconds));
    ctx.view(() => ({ ...st }));
  },
  Render: ({ part, running }) => <DFArt id={part.id} running={running} />,
};

function DFArt({ id, running }: { id: string; running: boolean }) {
  const v = useViews((s) => s.views.get(id)) as unknown as PlayerState | undefined;
  return (
    <g>
      <rect x={4} y={2} width={82} height={86} rx={3} fill="#1f4fa0" />
      <rect x={18} y={10} width={54} height={36} rx={2} fill="#c0c4c8" stroke="#888" />
      <text x={45} y={30} fontSize={5} textAnchor="middle" fill="#455a64" fontFamily={FONT} fontWeight={800}>microSD</text>
      <rect x={14} y={52} width={62} height={30} rx={2} fill="#0b1a10" />
      <text x={45} y={63} fontSize={6} textAnchor="middle" fill="#8fe3a0" fontFamily="'VT323', monospace">
        {running && v ? `${v.playing ? '▶' : '■'} ${String(v.track).padStart(4, '0')}.mp3` : 'DFPlayer'}
      </text>
      <text x={45} y={74} fontSize={5} textAnchor="middle" fill="#8fe3a0" fontFamily="'VT323', monospace">
        {running && v ? `vol ${v.volume}` : ''}
      </text>
      {DF_LEFT.map((p, i) => (
        <g key={p}>
          <path d={`M0 ${10 + i * 10} H6`} stroke={LEG} strokeWidth={1.4} />
          <text x={8} y={11.5 + i * 10} fontSize={3} fill="#fff">{p}</text>
        </g>
      ))}
      {DF_RIGHT.map((p, i) => (
        <g key={p}>
          <path d={`M84 ${10 + i * 10} H90`} stroke={LEG} strokeWidth={1.4} />
          <text x={82} y={11.5 + i * 10} fontSize={3} fill="#fff" textAnchor="end">{p.replace('2', p === 'GND2' ? '' : '2')}</text>
        </g>
      ))}
    </g>
  );
}

export const AUDIO_PARTS: ComponentDef[] = [dfplayer];
