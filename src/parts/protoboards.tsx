// Soldered prototyping boards: stripboard (veroboard) with copper strips along each row and optional
// track cuts, and plain perfboard with one isolated pad per hole.
import { memo } from 'react';
import type { ComponentDef, PinDef } from './types';
import type { PartInstance } from '../types';

const ROWS = 'ABCDEFGHIJKLMNOPQR'.split('');
const COLS = 30;
const PITCH = 10;

const holeId = (r: string, c: number) => `${r}${c}`;
const pins: PinDef[] = ROWS.flatMap((r, ri) => Array.from({ length: COLS }, (_, ci) => ({ id: holeId(r, ci + 1), label: `${r}${ci + 1}`, x: 10 + ci * PITCH, y: 10 + ri * PITCH })));
const width = 20 + (COLS - 1) * PITCH;
const height = 20 + (ROWS.length - 1) * PITCH;

/** Parses "B7 C12, D3" into hole ids (case-insensitive). */
function cuts(part: PartInstance) {
  return new Set(
    String(part.props.cuts ?? '')
      .toUpperCase()
      .split(/[\s,;]+/)
      .filter((h) => /^[A-R]\d{1,2}$/.test(h)),
  );
}

/** Each row is one copper strip; a cut at a hole isolates that hole and splits the strip there. */
function strips(part: PartInstance): string[][] {
  const cut = cuts(part);
  const groups: string[][] = [];
  for (const r of ROWS) {
    let run: string[] = [];
    for (let c = 1; c <= COLS; c++) {
      const id = holeId(r, c);
      if (cut.has(id)) {
        if (run.length > 1) groups.push(run);
        run = [];
        continue;
      }
      run.push(id);
    }
    if (run.length > 1) groups.push(run);
  }
  return groups;
}

const StripboardArt = memo(({ cutList }: { cutList: string }) => {
  const cut = new Set(cutList.toUpperCase().split(/[\s,;]+/));
  return (
    <g>
      <rect x={0} y={0} width={width} height={height} rx={3} fill="#c8a165" stroke="#8d6a36" />
      {ROWS.map((r, ri) => (
        <rect key={r} x={4} y={6 + ri * PITCH} width={width - 8} height={8} fill="#d9894a" opacity={0.85} />
      ))}
      {pins.map((p) => (
        <circle key={p.id} cx={p.x} cy={p.y} r={1.6} fill="#3a2a14" />
      ))}
      {pins
        .filter((p) => cut.has(p.id))
        .map((p) => (
          <rect key={`cut-${p.id}`} x={p.x - 4} y={p.y - 4.5} width={8} height={9} fill="#c8a165" stroke="#5d4122" strokeWidth={0.6} />
        ))}
    </g>
  );
});

export const stripboard: ComponentDef = {
  type: 'stripboard',
  name: 'Stripboard / veroboard (18 strips × 30 holes)',
  category: 'Basic',
  description:
    'Soldered prototyping board with a copper strip along each lettered row: every hole in a row is connected. Type hole ids in "Track cuts" (e.g. "C8 C15") to cut the strip there — that hole is isolated and the strip splits into two. Solder parts by placing their pins on the holes or wiring to them.',
  width,
  height,
  pins,
  pinLabels: false,
  props: { cuts: { type: 'text', label: 'Track cuts (hole ids)', default: '', placeholder: 'e.g. C8 C15' } },
  connections: strips,
  Render: ({ part }) => <StripboardArt cutList={String(part.props.cuts ?? '')} />,
};

const PerfboardArt = memo(() => (
  <g>
    <rect x={0} y={0} width={width} height={height} rx={3} fill="#2e7d32" stroke="#1b4d1d" />
    {pins.map((p) => (
      <g key={p.id}>
        <circle cx={p.x} cy={p.y} r={3.2} fill="#d4af37" />
        <circle cx={p.x} cy={p.y} r={1.3} fill="#1b4d1d" />
      </g>
    ))}
  </g>
));
export const perfboard: ComponentDef = {
  type: 'perfboard',
  name: 'Perfboard (single-sided, 18 × 30 pads)',
  category: 'Basic',
  description: 'Prototyping board with an isolated solder pad on every hole: nothing is connected until you solder it — join pads with wires (solder bridges and point-to-point wiring).',
  width,
  height,
  pins,
  pinLabels: false,
  Render: () => <PerfboardArt />,
};

export const PROTOBOARDS: ComponentDef[] = [stripboard, perfboard];
