// Sanity checks for every component definition: ids, pins, electrical model, artwork.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ALL_PARTS, CATEGORIES } from '../src/parts';
import { defaultProps, type ElecContext } from '../src/parts/types';

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.log(`FAIL  ${msg}`);
};

const types = new Set<string>();
for (const def of ALL_PARTS) {
  const where = `${def.type} (${def.name})`;
  if (types.has(def.type)) fail(`${where}: duplicate type`);
  types.add(def.type);
  if (!CATEGORIES.includes(def.category)) fail(`${where}: category "${def.category}" not listed in CATEGORIES`);

  const ids = new Set<string>();
  for (const p of def.pins) {
    if (ids.has(p.id)) fail(`${where}: duplicate pin ${p.id}`);
    ids.add(p.id);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) fail(`${where}: pin ${p.id} has no position`);
  }
  for (const group of def.internal ?? []) for (const id of group) if (!ids.has(id)) fail(`${where}: internal link to unknown pin ${id}`);

  const part = { id: 'p', type: def.type, x: 0, y: 0, rot: 0 as const, props: defaultProps(def) };
  let nodes = 0;
  const ctx: ElecContext = {
    node: (pin) => {
      if (!ids.has(pin) && !def.board?.pins[pin]) fail(`${where}: electrical() uses unknown pin ${pin}`);
      return nodes++;
    },
    internal: () => nodes++,
    add: () => {},
    probe: () => {},
    state: (_k, init) => init(),
    scope: () => {},
    view: () => {},
  };
  try {
    def.electrical?.(ctx, part);
  } catch (e) {
    fail(`${where}: electrical() threw ${e}`);
  }
  try {
    renderToString(createElement('svg', null, createElement(def.Render, { part, state: {}, running: false, setProp: () => {} })));
  } catch (e) {
    fail(`${where}: Render threw ${e}`);
  }
}

const counts = new Map<string, number>();
for (const d of ALL_PARTS) counts.set(d.category, (counts.get(d.category) ?? 0) + 1);
console.log(`${ALL_PARTS.length} parts in ${counts.size} categories: ${[...counts].map(([c, n]) => `${c} ${n}`).join(', ')}`);
console.log(failures ? `\n${failures} part check(s) failed` : '\nAll part checks passed');
process.exit(failures ? 1 : 0);
