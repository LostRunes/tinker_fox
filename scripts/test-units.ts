// SI value parsing for the Inspector: every displayed value must parse back to itself, and common typed
// forms must work (a case-insensitive unit strip once turned "1M" into 1 Ω and "1m" into 1).
import { formatSI, parseSI } from '../src/lib/units';

let bad = 0;
const near = (a: number, b: number) => Math.abs(a - b) <= Math.abs(b) * 1e-9;
const cases: [string, number][] = [
  ['220', 220], ['4.7k', 4700], ['4k7', 4700], ['4.7K', 4700], ['1M', 1e6], ['2.2M', 2.2e6], ['1 MΩ', 1e6],
  ['10m', 0.01], ['1mH', 1e-3], ['100uF', 1e-4], ['100µF', 1e-4], ['10nF', 1e-8], ['22pF', 22e-12],
  ['4u7', 4.7e-6], ['1ms', 1e-3], ['5V', 5], ['1kHz', 1000], ['330 ohms', 330], ['10Ω', 10], ['-3.3', -3.3],
];
for (const [text, want] of cases) {
  const got = parseSI(text);
  if (!near(got, want)) {
    bad++;
    console.log(`FAIL parseSI(${JSON.stringify(text)}) = ${got}, want ${want}`);
  }
}
for (const bogus of ['', 'abc', '1x', 'M']) {
  if (!Number.isNaN(parseSI(bogus))) {
    bad++;
    console.log(`FAIL parseSI(${JSON.stringify(bogus)}) should be NaN`);
  }
}
for (const v of [1, 220, 4700, 1e6, 2.2e6, 1e9, 1e-3, 4.7e-6, 1e-9, 22e-12, 0.5]) {
  const back = parseSI(formatSI(v));
  if (!near(back, v)) {
    bad++;
    console.log(`FAIL round trip ${v} → ${formatSI(v)} → ${back}`);
  }
}
console.log(bad ? `\n${bad} unit check(s) failed` : '\nUnit checks passed');
process.exit(bad ? 1 : 0);
