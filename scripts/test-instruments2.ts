// In-circuit instruments: PZEM-004T on a 230 V resistive load (via the PZEM-004T-v30 library),
// clamp meter RMS, battery capacity tester mAh counting.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';
const nums = (r: Awaited<ReturnType<typeof measure>>) => lastLine(r).split(/\s+/).map(Number);

{
  const build: Build = (add, wire) => {
    add('mega', 'arduino-mega');
    add('ac', 'ac-mains', { mains: '230/50' });
    add('pz', 'pzem-004t');
    add('cm', 'clamp-meter');
    add('load', 'resistor', { resistance: 230 });
    wire('pz:5V', 'mega:5V');
    wire('pz:GND', 'mega:GND.1');
    wire('pz:TX', 'mega:19');
    wire('pz:RX', 'mega:18');
    wire('ac:L', 'pz:L');
    wire('ac:N', 'pz:N');
    wire('ac:L', 'pz:LIN');
    wire('pz:LOUT', 'cm:A');
    wire('cm:B', 'load:1');
    wire('load:2', 'ac:N');
  };
  const r = await measure(
    circuit(build, {
      mega: `#include <PZEM004Tv30.h>
PZEM004Tv30 pzem(Serial1);
void setup(){ Serial.begin(115200); }
void loop(){ float v = pzem.voltage(), i = pzem.current(), p = pzem.power(), f = pzem.frequency(), pf = pzem.pf();
  Serial.print(v, 1); Serial.print(' '); Serial.print(i, 3); Serial.print(' '); Serial.print(p, 1); Serial.print(' '); Serial.print(f, 1); Serial.print(' '); Serial.println(pf, 2); delay(100); }`,
    }),
    1.5,
    0.3,
  );
  const [v, i, p, f, pf] = nums(r);
  check('PZEM-004T voltage (V RMS)', v, 230, 1);
  check('PZEM-004T current (A RMS)', i, 1, 0.01);
  check('PZEM-004T power (W)', p, 230, 2);
  check('PZEM-004T frequency (Hz)', f, 50, 0.6);
  check('PZEM-004T power factor', pf, 1, 0.02);
  check('Clamp meter RMS current (A)', r('cm', 'irms'), 1, 0.01);
}

{
  const r = await measure(
    circuit((add, wire) => {
      add('cell', 'li-ion-cell', { capacity: '2600', charge: 80 });
      add('t', 'capacity-tester', { current: 1.8, cutoff: 3 });
      wire('cell:+', 't:B+');
      wire('cell:-', 't:B-');
    }),
    2,
  );
  check('Capacity tester: mAh after 2 s at 1.8 A', r('t', 'mah'), (1.8 * 2 * 1000) / 3600, 0.05);
  check('Capacity tester still running (above cut-off)', r('t', 'done'), 0);
}

finish('instruments 2');
