// Recomputes the "## Counts" table in docs/COMPONENT_CATALOG.md from its checkboxes.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(import.meta.dirname, '..', 'docs', 'COMPONENT_CATALOG.md');
const text = readFileSync(file, 'utf8');
const [body] = text.split(/\n## Counts\b/);

const rows = [];
let current = null;
for (const line of body.split('\n')) {
  const h = line.match(/^## (.+)/);
  if (h) {
    current = { name: h[1].trim(), total: 0, done: 0 };
    rows.push(current);
    continue;
  }
  if (!current) continue;
  if (/^\s*- \[x\]/i.test(line)) {
    current.total++;
    current.done++;
  } else if (/^\s*- \[ \]/.test(line)) current.total++;
}
const counted = rows.filter((r) => r.total);
const total = counted.reduce((a, r) => ({ total: a.total + r.total, done: a.done + r.done }), { total: 0, done: 0 });
const table = [
  '## Counts',
  '',
  '| Category | Total | Done | Remaining |',
  '|---|---:|---:|---:|',
  ...counted.map((r) => `| ${r.name} | ${r.total} | ${r.done} | ${r.total - r.done} |`),
  `| **Total** | **${total.total}** | **${total.done}** | **${total.total - total.done}** |`,
  '',
  '_Regenerate with `node scripts/catalog-counts.mjs`._',
  '',
].join('\n');
writeFileSync(file, `${body.trimEnd()}\n\n${table}`);
console.log(`${total.done}/${total.total} done`);
