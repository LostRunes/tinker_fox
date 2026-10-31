// Wiring interactions without a browser: picking pins (a leg in a breadboard hole wins over the hole), what
// moves with a breadboard, how wires follow a move, bend editing, and the store's wire edits with undo/redo.
import { getDef } from '../src/parts';
import { defaultProps } from '../src/parts/types';
import { pinWorld } from '../src/geometry';
import type { PartInstance, Project } from '../src/types';
import { buildPinIndex, insertBend, mountedOn, moveBend, movedBy, orthogonalRoute, pinPosition, planMove } from '../src/ui/wiring';
import { EXAMPLES } from '../src/examples';
import { useStore } from '../src/store';
import { check, finish } from './testkit';

const part = (id: string, type: string, x: number, y: number, rot: 0 | 90 | 180 | 270 = 0): PartInstance => ({
  id,
  type,
  x,
  y,
  rot,
  props: defaultProps(getDef(type)!),
});
const bb = part('bb1', 'breadboard-half', 40, 280);
// An LED and a resistor plugged into the breadboard, as in the starter project.
const project: Project = {
  version: 1,
  parts: [bb, part('uno', 'arduino-uno', 400, 260), part('led1', 'led', 130, 360, 180), part('r1', 'resistor', 100, 340)],
  wires: [
    { id: 'w1', from: { part: 'uno', pin: '13' }, to: { part: 'bb1', pin: '7a' }, points: [[524, 250], [110, 250]], color: '#2e9e44' },
    { id: 'w2', from: { part: 'bb1', pin: '12a' }, to: { part: 'bb1', pin: 'tn.9' }, points: [], color: '#222' },
    { id: 'w3', from: { part: 'bb1', pin: 'tn.24' }, to: { part: 'uno', pin: 'GND.1' }, points: [[340, 240], [514, 240]], color: '#222' },
  ],
  code: {},
};

// Picking: the LED's leg sits in a hole; the pick returns the leg, so a wire attaches to the LED.
{
  const led = project.parts[2];
  const def = getDef('led')!;
  const [x, y] = pinWorld(led, def, def.pins[0]);
  const find = buildPinIndex(project.parts);
  const hit = find(x + 1, y - 1, 6);
  check('Pin pick: a leg in a breadboard hole wins over the hole', hit ? `${hit.ref.part}:${hit.base}` : 'none', 'led1:false');
  check('Pin pick: nothing beyond the radius', find(-500, -500, 6) === null ? 'none' : 'hit', 'none');
}

// Moving a breadboard takes along what is plugged into it and the wires attached to it.
{
  check('Mounted on the breadboard: the LED and the resistor', mountedOn(project, bb).sort().join(','), 'led1,r1');
  const plan = planMove(project, 'bb1');
  check('Move plan: the breadboard and its parts move', [...plan.orig.keys()].sort().join(','), 'bb1,led1,r1');
  const modes = Object.fromEntries(plan.wires.map((w) => [w.id, w.mode]));
  check('Move plan: wire on the board moves whole, wires to the Uno move one end', `${modes.w1},${modes.w2},${modes.w3}`, 'to,all,from');
  const moved = movedBy(plan, 20, 10);
  check('Move: parts shift by the drag', JSON.stringify(moved.parts.get('led1')), JSON.stringify({ x: 150, y: 370 }));
  check('Move: a wire ending on the board drags its last bend', JSON.stringify(moved.wires.get('w1')), JSON.stringify([[524, 250], [130, 260]]));
  check('Move: a wire starting on the board drags its first bend', JSON.stringify(moved.wires.get('w3')), JSON.stringify([[360, 250], [514, 240]]));
  const single = planMove(project, 'r1');
  check('Moving a part on its own leaves the breadboard', [...single.orig.keys()].join(','), 'r1');
}

// Bend editing.
{
  check('Bend drag snaps to the 5-unit grid', JSON.stringify(moveBend([[0, 0], [10, 10]], 1, [12.4, 18.6])), JSON.stringify([[0, 0], [10, 20]]));
  const w1 = project.wires[0];
  const pts = insertBend(w1, [524, 260], [110, 300], [300, 252]);
  check('Double-click inserts a bend into the nearest segment', JSON.stringify(pts), JSON.stringify([[524, 250], [300, 250], [110, 250]]));
}

// Routing the examples: every segment is horizontal or vertical.
{
  let slanted = 0;
  let wires = 0;
  for (const ex of EXAMPLES) {
    const p = ex.build();
    const byId = new Map(p.parts.map((x) => [x.id, x]));
    for (const w of p.wires) {
      const path = [pinPosition(byId, w.from), ...w.points, pinPosition(byId, w.to)];
      if (path.some((q) => !q)) continue;
      wires++;
      for (let i = 0; i < path.length - 1; i++) {
        const [a, b] = [path[i]!, path[i + 1]!];
        if (Math.abs(a[0] - b[0]) > 0.5 && Math.abs(a[1] - b[1]) > 0.5) slanted++;
      }
    }
  }
  check(`Examples: ${wires} wires routed with right angles (slanted segments)`, slanted, 0);
  const route = orthogonalRoute(project.parts, { from: { part: 'uno', pin: '12' }, to: { part: 'r1', pin: '1' } });
  check('Route: a new wire gets right-angled bends', route.length > 0 ? 'bends' : 'straight', 'bends');
}

// The store: add, re-attach and delete a wire, with undo and redo.
{
  const store = useStore.getState();
  store.setProject(structuredClone(project));
  const wires = () => useStore.getState().project.wires;
  store.checkpoint();
  useStore.getState().addWire({ part: 'uno', pin: '12' }, { part: 'bb1', pin: '20a' }, [[500, 230]], '#e53935');
  const added = wires().find((w) => w.from.pin === '12');
  check('Store: addWire adds the wire', added ? `${added.to.part}:${added.to.pin}` : 'none', 'bb1:20a');
  useStore.getState().checkpoint();
  useStore.getState().updateWire(added!.id, { to: { part: 'bb1', pin: '21a' } });
  check('Store: re-attaching an end', wires().find((w) => w.id === added!.id)!.to.pin, '21a');
  useStore.getState().undo();
  check('Store: undo restores the old end', wires().find((w) => w.id === added!.id)!.to.pin, '20a');
  useStore.getState().redo();
  check('Store: redo re-applies it', wires().find((w) => w.id === added!.id)!.to.pin, '21a');
  useStore.getState().select({ kind: 'wire', id: added!.id });
  useStore.getState().deleteSelection();
  check('Store: deleting the selected wire', wires().some((w) => w.id === added!.id) ? 'present' : 'gone', 'gone');
  useStore.getState().undo();
  check('Store: undo brings it back', wires().some((w) => w.id === added!.id) ? 'present' : 'gone', 'present');
}

finish('wiring');
