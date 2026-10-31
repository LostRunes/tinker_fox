// Reusable package artwork and pinouts (all pins on the 0.1" grid).
import type { PinDef } from './types';
import { LEG } from './common';

const FONT = 'ui-monospace, Consolas, monospace';

/** DIP pinout: pin 1 bottom-left, counter-clockwise; rows 0.3" apart to straddle the breadboard gap. */
export function dipPins(names: string[], labels: string[] = names): PinDef[] {
  const half = names.length / 2;
  return names.map((id, k) => ({
    id,
    x: k < half ? 10 + 10 * k : 10 + 10 * (names.length - 1 - k),
    y: k < half ? 40 : 10,
    label: `${k + 1}: ${labels[k]}`,
  }));
}

export const dipSize = (pins: number) => ({ width: 10 * (pins / 2) + 10, height: 50 });

export function Dip({ pins, label }: { pins: number; label: string }) {
  const half = pins / 2;
  const w = 10 * half + 4;
  return (
    <g>
      {Array.from({ length: half }, (_, i) => (
        <g key={i} fill="#b9bec4">
          <rect x={8.5 + 10 * i} y={8} width={3} height={8} />
          <rect x={8.5 + 10 * i} y={34} width={3} height={8} />
        </g>
      ))}
      <rect x={3} y={14} width={w} height={22} rx={1.5} fill="#262626" stroke="#111" />
      <path d="M3 21 A4 4 0 0 1 3 29" fill="#111" />
      <circle cx={9} cy={31} r={1.4} fill="#555" />
      <text x={3 + w / 2} y={27.5} fontSize={6} fill="#ddd" textAnchor="middle" fontFamily={FONT}>
        {label}
      </text>
    </g>
  );
}

/** TO-92 transistor: three pins at x = 10, 20, 30 on the bottom edge (y = 40). */
export function To92({ label, pins }: { label: string; pins: [string, string, string] }) {
  return (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 28 V40`} stroke={LEG} strokeWidth={1.6} />
      ))}
      <path d="M5 29 V14 Q5 3 20 3 Q35 3 35 14 V29 Z" fill="#232323" stroke="#000" />
      <text x={20} y={16} fontSize={5.5} fill="#ddd" textAnchor="middle" fontFamily={FONT}>
        {label}
      </text>
      <text x={20} y={25} fontSize={4.5} fill="#999" textAnchor="middle" fontFamily={FONT}>
        {pins.join(' ')}
      </text>
    </g>
  );
}

export const to92Pins = (ids: [string, string, string], labels: [string, string, string]): PinDef[] =>
  ids.map((id, i) => ({ id, x: 10 + 10 * i, y: 40, label: labels[i] }));

/** TO-220 package: tab on top, pins at x = 10, 20, 30 on the bottom edge (y = 70). */
export function To220({ label, pins }: { label: string; pins: [string, string, string] }) {
  return (
    <g>
      {[10, 20, 30].map((x) => (
        <path key={x} d={`M${x} 46 V70`} stroke={LEG} strokeWidth={2} />
      ))}
      <rect x={2} y={0} width={36} height={22} rx={1} fill="#c4c8cc" stroke="#8a8f96" />
      <circle cx={20} cy={9} r={4} fill="#e4e8ec" stroke="#8a8f96" />
      <rect x={4} y={18} width={32} height={30} rx={1} fill="#232323" />
      <text x={20} y={32} fontSize={5.5} fill="#ddd" textAnchor="middle" fontFamily={FONT}>
        {label}
      </text>
      <text x={20} y={43} fontSize={4.5} fill="#999" textAnchor="middle" fontFamily={FONT}>
        {pins.join(' ')}
      </text>
    </g>
  );
}

export const to220Pins = (ids: [string, string, string], labels: [string, string, string]): PinDef[] =>
  ids.map((id, i) => ({ id, x: 10 + 10 * i, y: 70, label: labels[i] }));

/** Axial two-lead body between pins at (10,10) and (50,10). */
export function Axial({ fill, children }: { fill: string; children?: React.ReactNode }) {
  return (
    <g>
      <path d="M10 10 H50" stroke={LEG} strokeWidth={1.6} />
      <rect x={17} y={5} width={26} height={10} rx={3} fill={fill} stroke="#0004" strokeWidth={0.6} />
      {children}
    </g>
  );
}
