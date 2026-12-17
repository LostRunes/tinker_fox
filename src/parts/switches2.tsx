// Panel switches and bare relays: toggle (SPDT/DPDT, ON-OFF-ON), rocker, large slide, limit
// switch, emergency stop, panel push buttons, arcade joystick, 1P12T rotary selector, and PCB
// relays whose contacts follow the real coil current (SPDT sugar-cube, DPDT, 30 A power).
import { useRef } from 'react';
import type { ComponentDef, PartRenderProps, PinDef } from './types';
import { Diode, type Element as SimElement, Inductor, Resistor, type Stamper } from '../sim/solver';
import { Glow, LEG } from './common';

const FONT = "'Nunito', sans-serif";
const option = (value: string, label = value) => ({ value, label });
const interactive = (running: boolean) => (running ? { 'data-interactive': true, style: { cursor: 'pointer' } } : {});
const CLOSED = 0.03;

// ── Toggle, rocker and slide switches ───────────────────────────────────────
interface ThrowSpec {
  type: string;
  name: string;
  description: string;
  poles: 1 | 2;
  /** Position labels; each lists, per pole, which throw (1-based) COM joins, or 0 for none. */
  positions: { value: string; label: string; throws: number[] }[];
  throws: number;
  art: 'toggle' | 'rocker' | 'slide';
}

function throwSwitch(o: ThrowSpec): ComponentDef {
  const pins: PinDef[] = [];
  for (let p = 1; p <= o.poles; p++) {
    const y = 10 + (p - 1) * 40;
    pins.push({ id: o.poles > 1 ? `COM${p}` : 'COM', x: 10, y: y + 10, label: `Common${o.poles > 1 ? ` ${p}` : ''}` });
    for (let t = 1; t <= o.throws; t++) pins.push({ id: o.poles > 1 ? `${p}.${t}` : `${t}`, x: 50, y: y + (t - 1) * (o.throws > 1 ? 20 / (o.throws - 1) : 0) + (o.throws === 1 ? 10 : 0) });
  }
  const height = o.poles * 40 + 10;
  return {
    type: o.type,
    name: o.name,
    category: 'Basic',
    description: o.description,
    width: 60,
    height,
    pins: pins.map((p) => ({ ...p, y: Math.round(p.y / 10) * 10 })),
    props: { position: { type: 'select', label: 'Position', default: o.positions[0].value, options: o.positions.map((p) => option(p.value, p.label)) } },
    electrical(ctx, part) {
      const pos = o.positions.find((p) => p.value === part.props.position) ?? o.positions[0];
      for (let p = 1; p <= o.poles; p++) {
        const t = pos.throws[p - 1];
        if (!t) continue;
        const com = o.poles > 1 ? `COM${p}` : 'COM';
        ctx.add(new Resistor(ctx.node(com), ctx.node(o.poles > 1 ? `${p}.${t}` : `${t}`), CLOSED));
      }
    },
    Render: ({ part, running, setProp }) => {
      const idx = Math.max(0, o.positions.findIndex((p) => p.value === part.props.position));
      const frac = o.positions.length > 1 ? idx / (o.positions.length - 1) : 0;
      const next = o.positions[(idx + 1) % o.positions.length].value;
      return (
        <g
          {...interactive(running)}
          onPointerDown={(e) => {
            if (!running) return;
            e.stopPropagation();
            setProp('position', next);
          }}
        >
          {pins.map((p) => (
            <g key={p.id}>
              <rect x={p.x - 5} y={Math.round(p.y / 10) * 10 - 2.5} width={10} height={5} rx={1} fill={LEG} stroke="#7d8389" strokeWidth={0.5} />
              <circle cx={p.x === 10 ? p.x - 2 : p.x + 2} cy={Math.round(p.y / 10) * 10} r={1} fill="#555" />
            </g>
          ))}
          <rect x={12} y={2} width={36} height={height - 4} rx={4} fill={o.art === 'rocker' ? '#212121' : o.art === 'slide' ? '#1d3f75' : '#9e9e9e'} />
          {pins.map((p) => (
            <text key={p.id} x={p.x === 10 ? 14 : 46} y={Math.round(p.y / 10) * 10 + 1.2} fontSize={3.2} fill={o.art === 'toggle' ? '#222' : '#fff'} textAnchor={p.x === 10 ? 'start' : 'end'} fontFamily={FONT} fontWeight={700}>
              {p.id.startsWith('COM') ? 'C' : p.id.slice(-1)}
            </text>
          ))}
          {o.art === 'toggle' && <path d={`M30 ${height / 2} L${22 + 16 * frac} ${height / 2 - 18}`} stroke="#eceff1" strokeWidth={4} strokeLinecap="round" />}
          {o.art === 'toggle' && <circle cx={30} cy={height / 2} r={6} fill="#cfd8dc" stroke="#777" />}
          {o.art === 'rocker' && <rect x={16} y={6 + frac * (height - 30)} width={28} height={18} rx={2} fill={frac > 0 ? '#e53935' : '#424242'} />}
          {o.art === 'slide' && <rect x={18} y={6 + frac * (height - 26)} width={24} height={14} rx={2} fill="#e0e0e0" />}
          <text x={30} y={height - 5} fontSize={4} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {o.positions[idx].label}
          </text>
        </g>
      );
    },
  };
}

const THROWS: ComponentDef[] = [
  throwSwitch({ type: 'toggle-spdt', name: 'Toggle switch SPDT', description: 'Panel toggle: COM joins 1 or 2. Click to flip while simulating.', poles: 1, throws: 2, art: 'toggle', positions: [{ value: '1', label: 'COM–1', throws: [1] }, { value: '2', label: 'COM–2', throws: [2] }] }),
  throwSwitch({ type: 'toggle-dpdt', name: 'Toggle switch DPDT', description: 'Two ganged SPDT poles (reverse a motor, switch two circuits). Click to flip.', poles: 2, throws: 2, art: 'toggle', positions: [{ value: '1', label: 'COM–1', throws: [1, 1] }, { value: '2', label: 'COM–2', throws: [2, 2] }] }),
  throwSwitch({ type: 'toggle-on-off-on', name: 'Toggle switch ON-OFF-ON (3-position)', description: 'Centre-off SPDT: COM joins 1, nothing, or 2.', poles: 1, throws: 2, art: 'toggle', positions: [{ value: '1', label: 'ON 1', throws: [1] }, { value: 'off', label: 'OFF', throws: [0] }, { value: '2', label: 'ON 2', throws: [2] }] }),
  throwSwitch({ type: 'rocker-spst', name: 'Rocker switch SPST (KCD1)', description: 'Mains-rated on/off rocker: COM joins 1 when on.', poles: 1, throws: 1, art: 'rocker', positions: [{ value: 'off', label: 'OFF', throws: [0] }, { value: 'on', label: 'ON', throws: [1] }] }),
  throwSwitch({ type: 'rocker-dpdt', name: 'Rocker switch DPDT (KCD4)', description: 'Two-pole rocker for switching both supply lines or reversing.', poles: 2, throws: 2, art: 'rocker', positions: [{ value: '1', label: 'I', throws: [1, 1] }, { value: '2', label: 'II', throws: [2, 2] }] }),
  throwSwitch({ type: 'slide-dpdt', name: 'Large slide switch DPDT', description: 'Panel slide switch with two poles.', poles: 2, throws: 2, art: 'slide', positions: [{ value: '1', label: 'COM–1', throws: [1, 1] }, { value: '2', label: 'COM–2', throws: [2, 2] }] }),
];

// ── Momentary and latching buttons ──────────────────────────────────────────
function MomentaryArt({ part, running, setProp, art, latching }: PartRenderProps & { art: 'limit' | 'estop' | 'panel'; latching: boolean }) {
  const pressed = !!part.props.pressed;
  const handlers = latching
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (!running) return;
          e.stopPropagation();
          setProp('pressed', !pressed);
        },
      }
    : {
        onPointerDown: (e: React.PointerEvent) => {
          if (!running) return;
          e.stopPropagation();
          (e.target as Element).setPointerCapture(e.pointerId);
          setProp('pressed', true);
        },
        onPointerUp: () => setProp('pressed', false),
        onPointerCancel: () => setProp('pressed', false),
      };
  return (
    <g {...interactive(running)} {...handlers}>
      {art === 'limit' && (
        <g>
          <rect x={4} y={14} width={42} height={22} rx={2} fill="#212121" />
          <path d={pressed ? 'M8 14 L40 12' : 'M8 14 L40 4'} stroke="#bdbdbd" strokeWidth={2} />
          <circle cx={40} cy={pressed ? 12 : 4} r={3} fill="#eceff1" stroke="#888" />
        </g>
      )}
      {art === 'estop' && (
        <g>
          <rect x={6} y={6} width={38} height={38} rx={3} fill="#fdd835" />
          <circle cx={25} cy={25} r={pressed ? 13 : 15} fill="#d32f2f" stroke="#8e0000" />
          <text x={25} y={27} fontSize={4} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            STOP
          </text>
        </g>
      )}
      {art === 'panel' && (
        <g>
          <circle cx={25} cy={25} r={18} fill="#b0bec5" stroke="#78909c" />
          <circle cx={25} cy={25} r={pressed ? 11 : 12} fill="#eceff1" stroke="#90a4ae" />
        </g>
      )}
    </g>
  );
}

const LIMIT_PINS = ['COM', 'NO', 'NC'];
export const limitSwitch: ComponentDef = {
  type: 'limit-switch',
  name: 'Limit / micro switch (endstop)',
  category: 'Basic',
  description: 'SPDT microswitch (with or without roller lever, 3D-printer endstop): COM–NC at rest, COM–NO while pressed. Hold it with the mouse while simulating.',
  width: 50,
  height: 50,
  pins: LIMIT_PINS.map((id, i) => ({ id, x: 10 + i * 15, y: 50 })).map((p) => ({ ...p, x: Math.round(p.x / 10) * 10 })),
  electrical(ctx, part) {
    ctx.add(new Resistor(ctx.node('COM'), ctx.node(part.props.pressed ? 'NO' : 'NC'), CLOSED));
  },
  Render: (props) => (
    <g>
      {[10, 30, 40].map((x) => (
        <path key={x} d={`M${x} 36 V50`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <MomentaryArt {...props} art="limit" latching={false} />
    </g>
  ),
};

export const eStop: ComponentDef = {
  type: 'estop',
  name: 'Emergency-stop button (LAY37)',
  category: 'Basic',
  description: 'Latching mushroom button: NC contact opens and NO closes when pushed; click again to twist-release.',
  width: 50,
  height: 60,
  pins: [
    { id: 'NC1', x: 10, y: 60, label: 'NC' },
    { id: 'NC2', x: 20, y: 60, label: 'NC' },
    { id: 'NO1', x: 30, y: 60, label: 'NO' },
    { id: 'NO2', x: 40, y: 60, label: 'NO' },
  ],
  electrical(ctx, part) {
    if (part.props.pressed) ctx.add(new Resistor(ctx.node('NO1'), ctx.node('NO2'), CLOSED));
    else ctx.add(new Resistor(ctx.node('NC1'), ctx.node('NC2'), CLOSED));
  },
  Render: (props) => (
    <g>
      {[10, 20, 30, 40].map((x) => (
        <path key={x} d={`M${x} 44 V60`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <MomentaryArt {...props} art="estop" latching />
    </g>
  ),
};

export const panelButton: ComponentDef = {
  type: 'panel-button',
  name: 'Panel push button (metal, with LED)',
  category: 'Basic',
  description: '12–19 mm metal push button (PB-305/PBS-110 class): contacts 1–2 close while pressed (or toggle, for self-locking types). The ring LED has its own + / − pins (add a resistor unless it is a 12 V version).',
  width: 50,
  height: 60,
  pins: [
    { id: '1', x: 10, y: 60 },
    { id: '2', x: 20, y: 60 },
    { id: 'LED+', x: 30, y: 60, label: 'LED +' },
    { id: 'LED-', x: 40, y: 60, label: 'LED −' },
  ],
  props: { latching: { type: 'boolean', label: 'Self-locking', default: false } },
  electrical(ctx, part) {
    if (part.props.pressed) ctx.add(new Resistor(ctx.node('1'), ctx.node('2'), CLOSED));
    const d = new Diode(ctx.node('LED+'), ctx.node('LED-'), { vf: 2.9 });
    ctx.add(d);
    ctx.probe('led', (v) => d.current(v));
  },
  Render: (props) => (
    <g>
      {[10, 20, 30, 40].map((x) => (
        <path key={x} d={`M${x} 44 V60`} stroke={LEG} strokeWidth={1.4} />
      ))}
      {(props.state.led ?? 0) > 0.001 && <Glow cx={25} cy={25} r={24} color="#4aa8ff" intensity={Math.min(1, (props.state.led ?? 0) / 0.01)} />}
      <MomentaryArt {...props} art="panel" latching={!!props.part.props.latching} />
    </g>
  ),
};

// ── Arcade joystick and rotary selector ─────────────────────────────────────
const DIRS = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
function ArcadeArt({ part, running, setProp }: PartRenderProps) {
  const dir: string = part.props.direction ?? 'none';
  const start = useRef<{ x: number; y: number } | null>(null);
  const off = { UP: [0, -8], DOWN: [0, 8], LEFT: [-8, 0], RIGHT: [8, 0] }[dir] ?? [0, 0];
  return (
    <g
      {...interactive(running)}
      onPointerDown={(e) => {
        if (!running) return;
        e.stopPropagation();
        (e.target as Element).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        const d = Math.hypot(dx, dy) < 8 ? 'none' : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'RIGHT' : 'LEFT') : dy > 0 ? 'DOWN' : 'UP';
        if (d !== dir) setProp('direction', d);
      }}
      onPointerUp={() => {
        start.current = null;
        setProp('direction', 'none');
      }}
    >
      <rect x={6} y={2} width={58} height={56} rx={4} fill="#212121" />
      <path d={`M35 30 L${35 + off[0]} ${30 + off[1] - 14}`} stroke="#9e9e9e" strokeWidth={4} />
      <circle cx={35 + off[0]} cy={16 + off[1]} r={10} fill="#d32f2f" stroke="#8e0000" />
    </g>
  );
}

export const arcadeStick: ComponentDef = {
  type: 'arcade-joystick',
  name: 'Arcade joystick (4-way microswitch)',
  category: 'Input',
  description: 'Four microswitches: the pushed direction connects its pin to COM (use INPUT_PULLUP and wire COM to GND). Drag the ball while simulating.',
  width: 70,
  height: 70,
  pins: [...DIRS, 'COM'].map((id, i) => ({ id, x: 10 + i * 10, y: 70 })),
  props: { direction: { type: 'select', label: 'Direction', default: 'none', options: ['none', ...DIRS].map((d) => option(d, d === 'none' ? 'Centre' : d[0] + d.slice(1).toLowerCase())) } },
  electrical(ctx, part) {
    const d = part.props.direction;
    if (DIRS.includes(d)) ctx.add(new Resistor(ctx.node(d), ctx.node('COM'), CLOSED));
  },
  Render: (props) => (
    <g>
      {[10, 20, 30, 40, 50].map((x) => (
        <path key={x} d={`M${x} 58 V70`} stroke={LEG} strokeWidth={1.4} />
      ))}
      <ArcadeArt {...props} />
    </g>
  ),
};

const ROTARY_PINS = ['COM', ...Array.from({ length: 12 }, (_, i) => `${i + 1}`)];
export const rotarySelector: ComponentDef = {
  type: 'rotary-1p12t',
  name: 'Rotary selector switch (1P12T)',
  category: 'Input',
  description: 'Single-pole, 12-position rotary switch: COM connects to the selected position. Click to step; wire positions to a resistor ladder to read it on one analog pin.',
  width: 140,
  height: 60,
  pins: ROTARY_PINS.map((id, i) => ({ id, x: 10 + i * 10, y: 60 })),
  props: { position: { type: 'range', label: 'Position', default: 1, min: 1, max: 12, step: 1, unit: '' } },
  electrical(ctx, part) {
    ctx.add(new Resistor(ctx.node('COM'), ctx.node(String(Math.round(part.props.position))), CLOSED));
  },
  Render: ({ part, running, setProp }) => {
    const pos = Math.round(part.props.position);
    return (
      <g
        {...interactive(running)}
        onPointerDown={(e) => {
          if (!running) return;
          e.stopPropagation();
          setProp('position', (pos % 12) + 1);
        }}
      >
        {ROTARY_PINS.map((p, i) => (
          <path key={p} d={`M${10 + i * 10} 48 V60`} stroke={LEG} strokeWidth={1.2} />
        ))}
        <rect x={4} y={38} width={132} height={12} rx={2} fill="#8d6e63" stroke="#5d4037" strokeWidth={0.6} />
        {ROTARY_PINS.map((p, i) => (
          <text key={p} x={10 + i * 10} y={46.2} fontSize={p === 'COM' ? 3 : 3.6} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={700}>
            {p}
          </text>
        ))}
        <circle cx={70} cy={19} r={17} fill="#37474f" />
        <g transform={`rotate(${(pos - 1) * 30 - 165} 70 19)`}>
          <rect x={67.5} y={4} width={5} height={16} rx={2} fill="#eceff1" />
        </g>
        <text x={100} y={22} fontSize={6} fill="#333" fontFamily={FONT} fontWeight={800}>
          POS {pos}
        </text>
      </g>
    );
  },
};

// ── Bare relays (contacts follow the coil current) ──────────────────────────
/** Relay contacts: switch over when the coil current passes pull-in, back below drop-out. */
class Contacts implements SimElement {
  dynamic = true;
  maxDt = 0.002;
  constructor(
    readonly coil: { i: number },
    readonly pullIn: number,
    readonly st: { on: boolean },
    readonly pairsOn: [number, number][],
    readonly pairsOff: [number, number][],
  ) {}
  stamp(s: Stamper) {
    const on = Math.abs(this.coil.i) > (this.st.on ? this.pullIn * 0.4 : this.pullIn);
    this.st.on = on;
    for (const [a, b] of on ? this.pairsOn : this.pairsOff) s.conductance(a, b, 1 / CLOSED);
  }
}

interface RelaySpec {
  type: string;
  name: string;
  description: string;
  poles: 1 | 2;
  coils: number[];
  coilWatts: number;
  color: string;
}

function bareRelay(o: RelaySpec): ComponentDef {
  const contacts = o.poles === 2 ? ['COM1', 'NO1', 'NC1', 'COM2', 'NO2', 'NC2'] : ['COM', 'NO', 'NC'];
  const pins = ['COIL1', 'COIL2', ...contacts];
  return {
    type: o.type,
    name: o.name,
    category: 'Actuators',
    description: `${o.description} Coil ≈ ${o.coilWatts * 1000} mW: drive it with a transistor and a flyback diode — never straight from a GPIO pin.`,
    width: pins.length * 10 + 10,
    height: 50,
    pins: pins.map((id, i) => ({ id, x: 10 + i * 10, y: 50, label: id.startsWith('COIL') ? 'Coil' : id })),
    props: { coil: { type: 'select', label: 'Coil voltage', default: String(o.coils.includes(5) ? 5 : o.coils[0]), options: o.coils.map((v) => option(String(v), `${v} V`)) } },
    electrical(ctx, part) {
      const v = Number(part.props.coil);
      const ohms = (v * v) / o.coilWatts;
      const coil = ctx.state('coil', () => ({ i: 0 }));
      const st = ctx.state('contacts', () => ({ on: false }));
      const mid = ctx.internal();
      ctx.add(new Resistor(ctx.node('COIL1'), mid, ohms));
      ctx.add(new Inductor(mid, ctx.node('COIL2'), ohms * 0.004, coil));
      const n = (id: string) => ctx.node(id);
      const sets = o.poles === 2 ? ['1', '2'] : [''];
      ctx.add(
        new Contacts(
          coil,
          (0.7 * v) / ohms,
          st,
          sets.map((k) => [n(`COM${k}`), n(`NO${k}`)] as [number, number]),
          sets.map((k) => [n(`COM${k}`), n(`NC${k}`)] as [number, number]),
        ),
      );
      ctx.probe('on', () => (st.on ? 1 : 0));
    },
    Render: ({ part, state, running }) => {
      const w = pins.length * 10 + 10;
      const on = running && !!state.on;
      return (
        <g>
          {pins.map((p, i) => (
            <path key={p} d={`M${10 + i * 10} 40 V50`} stroke={LEG} strokeWidth={1.4} />
          ))}
          <rect x={4} y={4} width={w - 8} height={36} rx={2} fill={o.color} stroke="#0004" />
          <text x={w / 2} y={15} fontSize={Math.min(5, (w - 12) / (o.name.split(' (')[0].length * 0.62))} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
            {o.name.split(' (')[0]}
          </text>
          <text x={w / 2} y={25} fontSize={4.5} fill="#fff" textAnchor="middle" fontFamily={FONT}>
            {part.props.coil} V · {on ? 'ON' : 'off'}
          </text>
          {pins.map((p, i) => (
            <text key={p} x={10 + i * 10} y={37} fontSize={p.length > 3 ? 2.8 : 3.2} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={700}>
              {p.startsWith('COIL') ? 'Coil' : p}
            </text>
          ))}
        </g>
      );
    },
  };
}

const RELAYS = [
  bareRelay({ type: 'relay-spdt', name: 'SPDT sugar-cube relay (JQC-3FC / SRD)', description: 'Bare PCB relay, 10 A contacts: COM–NC at rest, COM–NO while the coil is energised.', poles: 1, coils: [5, 6, 9, 12, 24], coilWatts: 0.36, color: '#1565c0' }),
  bareRelay({ type: 'relay-dpdt', name: 'DPDT relay (OEN 58 / HL-TL2)', description: 'Two-pole signal relay: both COMs switch together.', poles: 2, coils: [5, 6, 12, 24], coilWatts: 0.4, color: '#263238' }),
  bareRelay({ type: 'relay-30a', name: '30 A power relay (T90 / JQX-15F)', description: 'High-current SPDT relay for motors and heaters.', poles: 1, coils: [5, 12, 24], coilWatts: 0.9, color: '#1f4fa0' }),
];

export const SWITCHES_2: ComponentDef[] = [...THROWS, limitSwitch, eStop, panelButton, arcadeStick, rotarySelector, ...RELAYS];
