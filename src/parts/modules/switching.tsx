// Switching modules: 30 A and solid-state relays, MOSFET switch boards, PC817 optocoupler
// boards and bidirectional logic-level converters (BSS138, TXS0108E).
import type { ComponentDef, ElecContext } from '../types';
import { PinDevice } from '../../sim/device';
import { Mosfet } from '../../sim/devices';
import { Diode, Resistor, type Stamper } from '../../sim/solver';
import { Opto } from '../ics2';
import { Glow } from '../common';

const FONT = "'Nunito', sans-serif";
const nodesOf = (ctx: ElecContext, ids: string[]) => Object.fromEntries(ids.map((id) => [id, ctx.node(id)]));
const option = (value: string, label = value) => ({ value, label });

// ── Relays: 30 A and solid-state ────────────────────────────────────────────
class Switcher extends PinDevice {
  readonly on: boolean[];
  constructor(
    nodes: Record<string, number>,
    vcc: number,
    gnd: number,
    readonly count: number,
    readonly activeLow: boolean,
    readonly coilOhms: number,
    readonly contactOhms: number,
    readonly hasNC: boolean,
    vmin: number,
  ) {
    super(nodes, vcc, gnd, { inputs: Array.from({ length: count }, (_, i) => `IN${i + 1}`), vmin, thresholds: [1.2, 2.2] });
    this.on = new Array(count).fill(false);
  }
  update(v: Float64Array) {
    let changed = super.update(v);
    for (let i = 0; i < this.count; i++) {
      const pin = `IN${i + 1}`;
      const e = this.powered && this.levels.has(pin) && this.level(pin) !== this.activeLow;
      if (e !== this.on[i]) {
        this.on[i] = e;
        changed = true;
      }
    }
    return changed;
  }
  protected stateKey() {
    return this.on.map((x) => (x ? '1' : '0')).join('');
  }
  stamp(s: Stamper) {
    super.stamp(s);
    const n = this.nodes;
    for (let i = 0; i < this.count; i++) {
      const k = i + 1;
      if (this.on[i]) {
        s.conductance(n.VCC, n.GND, 1 / this.coilOhms);
        s.conductance(n[`COM${k}`], n[`NO${k}`], 1 / this.contactOhms);
      } else if (this.hasNC) s.conductance(n[`COM${k}`], n[`NC${k}`], 1 / this.contactOhms);
    }
  }
}

function switchBoard(o: { type: string; name: string; description: string; count: number; coil: number; nc: boolean; coilOhms: number; contactOhms: number; vmin: number; defTrigger: 'high' | 'low'; color: string; label: string }): ComponentDef {
  const logic = ['VCC', 'GND', ...Array.from({ length: o.count }, (_, i) => `IN${i + 1}`)];
  const contacts = Array.from({ length: o.count }, (_, i) => (o.nc ? [`NO${i + 1}`, `COM${i + 1}`, `NC${i + 1}`] : [`NO${i + 1}`, `COM${i + 1}`])).flat();
  const per = o.nc ? 3 : 2;
  const h = Math.max(logic.length * 10 + 10, contacts.length * 10 + o.count * 10);
  return {
    type: o.type,
    name: o.name,
    category: 'Actuators',
    description: o.description,
    width: 100,
    height: h,
    pins: [...logic.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...contacts.map((id, i) => ({ id, x: 100, y: 10 + i * 10 + Math.floor(i / per) * 10 }))],
    props: { trigger: { type: 'select', label: 'Inputs', default: o.defTrigger, options: [option('high', 'Active high'), option('low', 'Active low')] } },
    electrical(ctx, part) {
      const n = nodesOf(ctx, [...logic, ...contacts]);
      const dev = new Switcher(n, n.VCC, n.GND, o.count, part.props.trigger === 'low', o.coilOhms, o.contactOhms, o.nc, o.vmin);
      ctx.add(dev);
      for (let i = 0; i < o.count; i++) ctx.probe(`on${i + 1}`, () => (dev.on[i] ? 1 : 0));
    },
    Render: ({ state, running }) => (
      <g>
        <rect x={0} y={0} width={100} height={h} rx={3} fill={o.color} />
        {logic.map((p, i) => (
          <text key={p} x={4} y={12 + i * 10} fontSize={4} fill="#fff">
            {p}
          </text>
        ))}
        {Array.from({ length: o.count }, (_, i) => {
          const on = running && (state[`on${i + 1}`] ?? 0) > 0.5;
          const y = 4 + i * (per + 1) * 10;
          return (
            <g key={i}>
              <rect x={32} y={y} width={44} height={per * 10 + 2} rx={2} fill="#00000055" stroke="#0004" />
              <text x={54} y={y + per * 5 + 2} fontSize={4.2} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
                {o.label}
              </text>
              {on && <Glow cx={26} cy={y + 5} r={7} color="#ff3b2f" intensity={1} />}
              <circle cx={26} cy={y + 5} r={2.2} fill={on ? '#ff3b2f' : '#5a1a1a'} />
              {(o.nc ? ['NO', 'COM', 'NC'] : ['NO', 'COM']).map((c, j) => (
                <text key={c} x={95} y={12 + (i * (per + 1) + j) * 10} fontSize={3.6} fill="#fff" textAnchor="end">{`${c}${i + 1}`}</text>
              ))}
            </g>
          );
        })}
      </g>
    ),
  };
}

const RELAYS = [
  ...[1, 2, 4].map((count) =>
    switchBoard({
      type: `relay-30a-${count}ch`,
      name: `30 A relay module (${count}-channel, T90)`,
      description: `${count} heavy-duty T90 relay${count > 1 ? 's' : ''} (30 A contacts) with optocoupled inputs and a 5 V coil supply (~180 mA each). COM–NC when off, COM–NO when on.`,
      count,
      coil: 5,
      nc: true,
      coilOhms: 28,
      contactOhms: 0.003,
      vmin: 3.8,
      defTrigger: 'low',
      color: '#1f4fa0',
      label: 'T90 30A',
    }),
  ),
  ...[1, 2, 4, 8].map((count) =>
    switchBoard({
      type: `ssr-${count}ch`,
      name: `Solid-state relay module (${count}-channel, G3MB-202P)`,
      description: `${count} Omron G3MB-202P SSR${count > 1 ? 's' : ''} for AC loads up to 2 A (zero-cross switching). Silent, no NC contact. Note: a triac SSR cannot switch DC loads off in real life.`,
      count,
      coil: 5,
      nc: false,
      coilOhms: 400,
      contactOhms: 0.5,
      vmin: 3.5,
      defTrigger: 'low',
      color: '#212121',
      label: 'SSR 2A',
    }),
  ),
];

// ── MOSFET switch modules ───────────────────────────────────────────────────
function mosfetModule(type: string, name: string, description: string, vth: number, k: number): ComponentDef {
  return {
    type,
    name,
    category: 'Actuators',
    description,
    width: 90,
    height: 50,
    pins: [
      { id: 'SIG', x: 0, y: 10, label: 'Signal (PWM)' },
      { id: 'VCC', x: 0, y: 20, label: 'VCC (not connected inside)' },
      { id: 'GND', x: 0, y: 30, label: 'Ground' },
      { id: 'VIN', x: 90, y: 10, label: 'Load supply +' },
      { id: 'GND2', x: 90, y: 20, label: 'Load supply −' },
      { id: 'V+', x: 90, y: 30, label: 'Load +' },
      { id: 'V-', x: 90, y: 40, label: 'Load − (switched)' },
    ],
    internal: [
      ['GND', 'GND2'],
      ['VIN', 'V+'],
    ],
    electrical(ctx) {
      const n = nodesOf(ctx, ['SIG', 'GND', 'V-']);
      const gate = ctx.internal();
      ctx.add(new Resistor(n.SIG, gate, 1000));
      ctx.add(new Resistor(gate, n.GND, 10_000));
      const m = new Mosfet(n['V-'], gate, n.GND, false, { vth, k });
      ctx.add(m);
      ctx.add(new Diode(n.GND, n['V-'], { vf: 0.8, iRef: 1 }));
    },
    Render: () => (
      <g>
        <rect x={0} y={2} width={90} height={46} rx={3} fill="#1b1b1b" />
        <rect x={34} y={8} width={22} height={20} fill="#555" />
        <text x={45} y={40} fontSize={5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {name.split(' ')[0]}
        </text>
        {['SIG', 'VCC', 'GND'].map((p, i) => (
          <text key={p} x={4} y={11.5 + i * 10} fontSize={4} fill="#fff">
            {p}
          </text>
        ))}
        {['VIN', 'GND', 'V+', 'V−'].map((p, i) => (
          <text key={p} x={86} y={11.5 + i * 10} fontSize={4} fill="#fff" textAnchor="end">
            {p}
          </text>
        ))}
      </g>
    ),
  };
}

const MOSFET_MODULES = [
  mosfetModule('irf520-module', 'IRF520 MOSFET driver module', 'Low-side switch: SIG drives the gate through 1 kΩ (10 kΩ pull-down). The IRF520 needs ~10 V on the gate for full current — at 5 V it only half-turns on (try IRLZ44N-based boards for 5 V logic).', 3.8, 1.2),
  mosfetModule('irf540-module', 'IRF540 MOSFET switch module', 'Low-side high-current switch (IRF540, 33 A). Like the IRF520 board it is not logic-level: 5 V gate drive limits the current.', 3.5, 3),
];

// ── Optocoupler boards ──────────────────────────────────────────────────────
function optoBoard(count: number): ComponentDef {
  const ins = Array.from({ length: count }, (_, i) => `IN${i + 1}`);
  const outs = Array.from({ length: count }, (_, i) => `OUT${i + 1}`);
  const left = ['G', ...ins];
  const right = ['V2', 'G2', ...outs];
  const h = Math.max(left.length, right.length) * 10 + 10;
  return {
    type: `pc817-${count}ch`,
    name: `PC817 optocoupler module (${count}-channel)`,
    category: 'Actuators',
    description: `${count} isolated channels: driving INn high (3.3–24 V, 1 kΩ on board) to G lights the LED; OUTn is pulled up to V2 by 10 kΩ and pulled low to G2 by the phototransistor (CTR ≈ 100 %). The two sides share no ground.`,
    width: 90,
    height: h,
    pins: [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...right.map((id, i) => ({ id, x: 90, y: 10 + i * 10 }))],
    electrical(ctx) {
      const n = nodesOf(ctx, [...left, ...right]);
      for (let i = 0; i < count; i++) {
        const anode = ctx.internal();
        ctx.add(new Resistor(n[ins[i]], anode, 1000));
        ctx.add(new Opto(anode, n.G, n[outs[i]], n.G2, 1));
        ctx.add(new Resistor(n.V2, n[outs[i]], 10_000));
      }
      ctx.add(new Resistor(n.G2, n.G, 1e9)); // isolation barrier leakage keeps both sides solvable
    },
    Render: () => (
      <g>
        <rect x={0} y={0} width={90} height={h} rx={3} fill="#1f4fa0" />
        {left.map((p, i) => (
          <text key={p} x={4} y={11.5 + i * 10} fontSize={4} fill="#fff">
            {p}
          </text>
        ))}
        {right.map((p, i) => (
          <text key={p} x={86} y={11.5 + i * 10} fontSize={4} fill="#fff" textAnchor="end">
            {p}
          </text>
        ))}
        {Array.from({ length: count }, (_, i) => (
          <rect key={i} x={36} y={8 + i * 10} width={18} height={7} rx={1} fill="#fafafa" />
        ))}
      </g>
    ),
  };
}

// ── Logic-level converters ──────────────────────────────────────────────────
function levelShifter(type: string, name: string, description: string, count: number, pullUp: number, withOE: boolean): ComponentDef {
  const lv = Array.from({ length: count }, (_, i) => `LV${i + 1}`);
  const hv = Array.from({ length: count }, (_, i) => `HV${i + 1}`);
  const left = ['LV', ...(withOE ? ['OE'] : []), 'GND', ...lv];
  const right = ['HV', 'GND2', ...hv];
  const h = Math.max(left.length, right.length) * 10 + 10;
  return {
    type,
    name,
    category: 'Basic',
    description,
    width: 70,
    height: h,
    pins: [...left.map((id, i) => ({ id, x: 0, y: 10 + i * 10 })), ...right.map((id, i) => ({ id, x: 70, y: 10 + i * 10 }))],
    internal: [['GND', 'GND2']],
    electrical(ctx) {
      const n = nodesOf(ctx, [...left, ...right]);
      // An OE pin gates the gates: low isolates the two sides.
      const gate = withOE ? ctx.internal() : n.LV;
      if (withOE) {
        ctx.add(new Resistor(n.OE, gate, 100));
        ctx.add(new Resistor(gate, n.GND, 1e6));
      }
      for (let i = 0; i < count; i++) {
        ctx.add(new Resistor(n.LV, n[lv[i]], pullUp));
        ctx.add(new Resistor(n.HV, n[hv[i]], pullUp));
        // BSS138: gate at LV, source on the low side, drain on the high side, with its body diode.
        ctx.add(new Mosfet(n[hv[i]], gate, n[lv[i]], false, { vth: 1.3, k: 0.3 }));
        ctx.add(new Diode(n[lv[i]], n[hv[i]], { vf: 0.75, iRef: 0.01 }));
      }
    },
    Render: () => (
      <g>
        <rect x={0} y={0} width={70} height={h} rx={3} fill={withOE ? '#1565c0' : '#c62828'} />
        {left.map((p, i) => (
          <text key={p} x={4} y={11.5 + i * 10} fontSize={4} fill="#fff">
            {p}
          </text>
        ))}
        {right.map((p, i) => (
          <text key={p} x={66} y={11.5 + i * 10} fontSize={4} fill="#fff" textAnchor="end">
            {p.replace('GND2', 'GND')}
          </text>
        ))}
      </g>
    ),
  };
}

const SHIFTERS = [
  levelShifter('level-shifter-4ch', 'Logic level converter 4-ch (BSS138)', 'Bidirectional 3.3 V ↔ 5 V for I²C and slow digital signals: LV and HV are the two supplies, each channel has 10 kΩ pull-ups on both sides. Either side pulling low pulls the other low.', 4, 10_000, false),
  levelShifter('level-shifter-8ch', 'Logic level converter 8-ch (BSS138)', 'Eight bidirectional BSS138 channels with 10 kΩ pull-ups; LV ≤ HV.', 8, 10_000, false),
  levelShifter('txs0108e', 'TXS0108E 8-ch level converter', 'Auto-direction 8-bit translator (A side 1.2–3.6 V on LV, B side 1.65–5.5 V on HV). OE high enables. Modelled with pass transistors and weak 4 kΩ pull-ups.', 8, 4000, true),
];

export const SWITCHING: ComponentDef[] = [...RELAYS, ...MOSFET_MODULES, optoBoard(2), optoBoard(4), optoBoard(8), ...SHIFTERS];
