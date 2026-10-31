import { memo } from 'react';
import type { ComponentDef, PinDef } from './types';

const ROWS_TOP = ['a', 'b', 'c', 'd', 'e'];
const ROWS_BOTTOM = ['f', 'g', 'h', 'i', 'j'];
const ROW_Y: Record<string, number> = { a: 50, b: 60, c: 70, d: 80, e: 90, f: 120, g: 130, h: 140, i: 150, j: 160 };
const RAILS = [
  { id: 'tp', y: 10, line: 4, label: 'Top + rail', color: '#d33' },
  { id: 'tn', y: 20, line: 26, label: 'Top − rail', color: '#2464d6' },
  { id: 'bp', y: 190, line: 184, label: 'Bottom + rail', color: '#d33' },
  { id: 'bn', y: 200, line: 206, label: 'Bottom − rail', color: '#2464d6' },
];
const HEIGHT = 210;

function makeBreadboard(type: string, name: string, cols: number, railStart: number, railGroups: number): ComponentDef {
  const width = (cols + 1) * 10;
  const pins: PinDef[] = [];
  const internal: string[][] = [];
  const colX = (c: number) => c * 10;

  for (let c = 1; c <= cols; c++) {
    for (const rows of [ROWS_TOP, ROWS_BOTTOM]) {
      const group: string[] = [];
      for (const r of rows) {
        const id = `${c}${r}`;
        pins.push({ id, x: colX(c), y: ROW_Y[r], label: `${r.toUpperCase()}${c}` });
        group.push(id);
      }
      internal.push(group);
    }
  }
  const railCols: number[] = [];
  for (let g = 0; g < railGroups; g++) for (let k = 0; k < 5; k++) railCols.push(railStart + g * 6 + k);
  for (const rail of railGroups ? RAILS : []) {
    const group: string[] = [];
    railCols.forEach((c, i) => {
      const id = `${rail.id}.${i}`;
      pins.push({ id, x: colX(c), y: rail.y, label: rail.label });
      group.push(id);
    });
    internal.push(group);
  }

  const holes = pins.map((p) => `M${p.x - 2} ${p.y - 2}h4v4h-4z`).join('');
  const railLeft = railCols.length ? colX(railCols[0]) - 6 : 0;
  const railRight = railCols.length ? colX(railCols[railCols.length - 1]) + 6 : 0;

  const Render = memo(() => (
    <g>
      <rect x={0} y={0} width={width} height={HEIGHT} rx={6} fill="#f4f1ea" stroke="#d6d0c2" />
      <rect x={4} y={101} width={width - 8} height={8} fill="#e2ddd0" />
      {(railGroups ? RAILS : []).map((r) => (
        <line
          key={r.id}
          x1={railLeft}
          x2={railRight}
          y1={r.line}
          y2={r.line}
          stroke={r.color}
          strokeWidth={1}
        />
      ))}
      <path d={holes} fill="#3a3a3a" />
      <g fontSize={5} fill="#9a9384" fontFamily="sans-serif" textAnchor="middle">
        {Array.from({ length: cols }, (_, i) => i + 1)
          .filter((c) => c === 1 || c % 5 === 0)
          .map((c) => (
            <g key={c}>
              <text x={colX(c)} y={42}>{c}</text>
              <text x={colX(c)} y={174}>{c}</text>
            </g>
          ))}
        {[...ROWS_TOP, ...ROWS_BOTTOM].map((r) => (
          <g key={r}>
            <text x={4} y={ROW_Y[r] + 2}>{r}</text>
            <text x={width - 4} y={ROW_Y[r] + 2}>{r}</text>
          </g>
        ))}
      </g>
    </g>
  ));

  return {
    type,
    name,
    category: 'Breadboards',
    description: `${pins.length}-hole solderless breadboard`,
    width,
    height: HEIGHT,
    pins,
    internal,
    Render,
    layer: 'base',
  };
}

export const breadboardFull = makeBreadboard('breadboard', 'Breadboard (full, 830)', 63, 3, 10);
export const breadboardHalf = makeBreadboard('breadboard-half', 'Breadboard (half, 400)', 30, 2, 5);
export const breadboardMini = makeBreadboard('breadboard-mini', 'Mini breadboard (170)', 17, 0, 0);
