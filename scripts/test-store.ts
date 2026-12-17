// Project loading and undo: damaged or old files load safely, and undo/redo never throws away sketch code.
import { normalizeProject, useStore } from '../src/store';

let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) {
    bad++;
    console.log(`FAIL ${what}`);
  }
};

// A file without wires/code, with an unknown part, a part missing props, and a wire to a missing part.
const p = normalizeProject({
  version: 1,
  parts: [
    { id: 'r1', type: 'resistor', x: 10, y: 20, rot: 0, props: {} },
    { id: 'zz', type: 'no-such-part', x: 0, y: 0, rot: 0, props: {} },
    { id: 'l1', type: 'led', x: 0, y: 0, rot: 45 },
  ],
  wires: [{ id: 'w1', from: { part: 'r1', pin: 'a' }, to: { part: 'zz', pin: 'a' }, points: [], color: '#000' }],
});
check(p.parts.length === 2, 'unknown part dropped');
check(p.wires.length === 0, 'wire to dropped part removed');
check(typeof p.code === 'object', 'code filled in');
check(Object.keys(p.parts[0].props).length > 0, 'default props merged');
check(p.parts[1].rot === 0, 'invalid rotation reset');
for (const junk of [null, {}, { version: 2, parts: [] }, { version: 1, parts: 'x' }]) {
  let threw = false;
  try {
    normalizeProject(junk);
  } catch {
    threw = true;
  }
  check(threw, `rejects ${JSON.stringify(junk)}`);
}

// Undo restores the circuit but keeps the code typed since.
const s = useStore.getState();
s.setProject({ version: 1, parts: [], wires: [], code: {} });
const uno = s.addPart('arduino-uno', 0, 0);
s.setCode(uno, 'void setup(){} void loop(){} // typed');
s.addPart('led', 100, 0);
useStore.getState().undo();
const after = useStore.getState().project;
check(after.parts.length === 1, 'undo removed the LED');
check(after.code[uno] === 'void setup(){} void loop(){} // typed', 'undo kept the code');
useStore.getState().redo();
check(useStore.getState().project.code[uno] === 'void setup(){} void loop(){} // typed', 'redo kept the code');

console.log(bad ? `\n${bad} store check(s) failed` : '\nStore checks passed');
process.exit(bad ? 1 : 0);
