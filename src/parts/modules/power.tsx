import type { ComponentDef } from '../types';
import { DCDC } from '../../sim/devices';
import { at } from '../../sim/solver';

const FONT = "'Nunito', sans-serif";

interface ConverterSpec {
  type: string;
  name: string;
  mode: 'buck' | 'boost' | 'buck-boost';
  range: [number, number];
  def: number;
  vinMin: number;
  amps: number;
  color: string;
  fixed?: boolean;
}

export function converter(spec: ConverterSpec): ComponentDef {
  return {
    type: spec.type,
    name: spec.name,
    category: 'Power',
    description: `${spec.mode === 'buck' ? 'Step-down' : spec.mode === 'boost' ? 'Step-up' : 'Buck-boost'} converter, ${spec.fixed ? `${spec.def} V fixed` : `${spec.range[0]}–${spec.range[1]} V adjustable`}, up to ${spec.amps} A. Input current follows output power / efficiency.`,
    width: 90,
    height: 50,
    pinLabels: false,
    pins: [
      { id: 'IN+', x: 0, y: 10, label: 'Input +' },
      { id: 'IN-', x: 0, y: 40, label: 'Input −', },
      { id: 'OUT+', x: 90, y: 10, label: 'Output +' },
      { id: 'OUT-', x: 90, y: 40, label: 'Output −' },
    ],
    internal: [['IN-', 'OUT-']],
    props: spec.fixed
      ? undefined
      : { vout: { type: 'range', label: 'Output voltage (trimmer)', default: spec.def, min: spec.range[0], max: spec.range[1], step: 0.1, unit: 'V' } },
    electrical(ctx, part) {
      const vin = ctx.node('IN+');
      const gnd = ctx.node('IN-');
      const vout = ctx.node('OUT+');
      const conv = new DCDC(vin, gnd, vout, spec.fixed ? spec.def : part.props.vout, spec.mode, 0.88, spec.vinMin);
      ctx.add(conv);
      ctx.probe('vout', (v) => at(v, vout) - at(v, gnd));
      ctx.probe('vin', (v) => at(v, vin) - at(v, gnd));
    },
    Render: ({ part, state, running }) => (
      <g>
        <rect x={0} y={0} width={90} height={50} rx={3} fill={spec.color} stroke="#0004" />
        {[
          [4, 'IN+'],
          [34, 'IN−'],
        ].map(([y, l]) => (
          <g key={l}>
            <rect x={2} y={+y} width={10} height={12} rx={1} fill="#eee" />
            <text x={14} y={+y + 8} fontSize={4.5} fill="#fff" fontFamily={FONT}>{l}</text>
          </g>
        ))}
        {[
          [4, 'OUT+'],
          [34, 'OUT−'],
        ].map(([y, l]) => (
          <g key={l}>
            <rect x={78} y={+y} width={10} height={12} rx={1} fill="#eee" />
            <text x={76} y={+y + 8} fontSize={4.5} fill="#fff" textAnchor="end" fontFamily={FONT}>{l}</text>
          </g>
        ))}
        <rect x={30} y={14} width={22} height={14} rx={1} fill="#1a1a1a" />
        <circle cx={62} cy={22} r={7} fill="#c9a43a" stroke="#7a6220" />
        {!spec.fixed && <rect x={58} y={16} width={8} height={12} rx={1} fill="#1f4fa0" />}
        <text x={45} y={38} fontSize={5.5} fill="#fff" textAnchor="middle" fontFamily={FONT} fontWeight={800}>
          {running ? `${(state.vout ?? 0).toFixed(2)} V` : spec.name.split(' ')[0]}
        </text>
        <text x={45} y={46} fontSize={4} fill="#ffffffcc" textAnchor="middle" fontFamily={FONT}>
          {spec.fixed ? `${spec.def} V` : `set ${part.props.vout?.toFixed(1)} V`}
        </text>
      </g>
    ),
  };
}

export const POWER_MODULES: ComponentDef[] = [
  converter({ type: 'lm2596', name: 'LM2596 buck converter', mode: 'buck', range: [1.25, 35], def: 5, vinMin: 4.5, amps: 3, color: '#1f4fa0' }),
  converter({ type: 'xl4015', name: 'XL4015 buck converter', mode: 'buck', range: [1.25, 36], def: 12, vinMin: 8, amps: 5, color: '#1f4fa0' }),
  converter({ type: 'mp1584', name: 'MP1584 mini buck converter', mode: 'buck', range: [0.8, 20], def: 3.3, vinMin: 4.5, amps: 3, color: '#2e7d32' }),
  converter({ type: 'usb-buck', name: 'USB buck 6–24 V → 5 V', mode: 'buck', range: [5, 5], def: 5, vinMin: 6, amps: 3, color: '#263238', fixed: true }),
  converter({ type: 'xl6009', name: 'XL6009 boost converter', mode: 'boost', range: [5, 35], def: 12, vinMin: 3, amps: 2, color: '#1565c0' }),
  converter({ type: 'mt3608', name: 'MT3608 boost converter', mode: 'boost', range: [5, 28], def: 9, vinMin: 2, amps: 2, color: '#1565c0' }),
];
