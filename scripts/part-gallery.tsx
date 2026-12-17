// Renders every part onto contact sheets (HTML, 30 parts each, in catalogue order) to review how they look:
// pins are marked with red circles and each part's declared box is dashed blue. index.tsv says which sheet
// holds which part. Screenshot a sheet with
//   node --experimental-websocket scripts/screenshot.mjs file:///<outDir>/sheet-00.html sheet-00.png 1.5 1800 1420
// Usage: npx tsx scripts/part-gallery.tsx <outDir> [running]
import React from 'react';
(globalThis as { React?: unknown }).React = React;
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ALL_PARTS } from '../src/parts';
import { defaultProps } from '../src/parts/types';

const outDir = process.argv[2];
if (!outDir) {
  console.error('usage: npx tsx scripts/part-gallery.tsx <outDir> [running]');
  process.exit(1);
}
const running = process.argv[3] === 'running';
mkdirSync(outDir, { recursive: true });
const PER = 30;
const PAD = 12;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const cells: string[] = [];
const index: string[] = [];
for (const def of ALL_PARTS) {
  const part = { id: 'p1', type: def.type, x: 0, y: 0, rot: 0, props: defaultProps(def) } as never;
  let body: string;
  try {
    body = renderToStaticMarkup(React.createElement(def.Render as never, { part, state: {}, running, setProp: () => {} } as never));
  } catch (e) {
    body = `<text x="4" y="14" fill="red" font-size="10">CRASH ${esc((e as Error).message.slice(0, 40))}</text>`;
  }
  const pins = def.pins.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="1.6" fill="none" stroke="red" stroke-width="0.8"/>`).join('');
  const outside = def.pins.filter((p) => p.x < -PAD || p.y < -PAD || p.x > def.width + PAD || p.y > def.height + PAD).length;
  const svg = `<svg viewBox="${-PAD} ${-PAD} ${def.width + 2 * PAD} ${def.height + 2 * PAD}" style="max-width:100%;max-height:230px"><rect x="0" y="0" width="${def.width}" height="${def.height}" fill="none" stroke="#3af" stroke-dasharray="2 2" stroke-width="0.5"/>${body}${pins}</svg>`;
  cells.push(
    `<div class="c"><div class="s">${svg}</div><div class="l">${def.type}<br><b>${esc(def.category)}</b> &middot; ${esc(def.name)}${outside ? ` <span style="color:red">${outside} pins outside</span>` : ''}</div></div>`,
  );
  index.push(`${Math.floor((cells.length - 1) / PER)}\t${def.type}\t${def.category}\t${def.name}\t${def.width}x${def.height}\t${def.pins.length}`);
}
const style =
  'body{margin:6px;background:#2b2f36;font:10px sans-serif;color:#ddd}.g{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}' +
  '.c{background:#e9edf1;border-radius:4px;padding:4px;color:#222}.s{height:230px;display:flex;align-items:center;justify-content:center}.l{height:28px;overflow:hidden}';
for (let s = 0; s * PER < cells.length; s++) {
  const html = `<!doctype html><meta charset="utf-8"><style>${style}</style><div class="g">${cells.slice(s * PER, s * PER + PER).join('')}</div>`;
  writeFileSync(`${outDir}/sheet-${String(s).padStart(2, '0')}.html`, html);
}
writeFileSync(`${outDir}/index.tsv`, index.join('\n'));
console.log(`${cells.length} parts, ${Math.ceil(cells.length / PER)} sheets in ${outDir}`);
