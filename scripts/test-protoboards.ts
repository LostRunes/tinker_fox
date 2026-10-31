// Stripboard strips and track cuts; perfboard pads stay isolated.
import { check, circuit, finish, measure } from './testkit';

for (const [label, type, cuts, want] of [
  ['Stripboard: a strip joins B1 and B5', 'stripboard', '', 0.05],
  ['Stripboard: a cut at B3 breaks the strip', 'stripboard', 'b3', 0],
  ['Stripboard: a cut on another row changes nothing', 'stripboard', 'C3', 0.05],
  ['Perfboard: pads are not connected', 'perfboard', '', 0],
] as const) {
  const r = await measure(
    circuit((add, wire) => {
      add('psu', 'power-supply', { voltage: 5 });
      add('sb', type, type === 'stripboard' ? { cuts } : {});
      add('r', 'resistor', { resistance: 100 });
      wire('psu:+', 'sb:B5');
      wire('sb:B1', 'r:1');
      wire('r:2', 'psu:-');
    }),
    0.01,
  );
  check(label, r('r', 'current'), want, 0.001);
}
finish('protoboards');
