// Every part's Render must work idle and running with default props (catches crashes that
// would break the canvas). tsx compiles JSX in classic mode here, so React goes on globalThis.
import React from 'react';
(globalThis as { React?: unknown }).React = React;
import { renderToString } from 'react-dom/server';
import { ALL_PARTS } from '../src/parts';
import { defaultProps } from '../src/parts/types';
let bad = 0;
for (const def of ALL_PARTS) {
  const part = { id: 'p1', type: def.type, x: 0, y: 0, rot: 0, props: defaultProps(def) } as never;
  for (const running of [false, true]) {
    try {
      renderToString(<svg>{React.createElement(def.Render as never, { part, state: {}, running, setProp: () => {} } as never)}</svg>);
    } catch (e) {
      bad++;
      console.log(`${def.type} (running=${running}): ${(e as Error).message.split('\n')[0]}`);
    }
  }
}
console.log(bad ? `
${bad} render check(s) failed` : `
All ${ALL_PARTS.length} parts render`);
process.exit(bad ? 1 : 0);
