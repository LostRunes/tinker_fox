// MCU + FPGA boards: fabric logic equations (combinational, registers on the fabric clock) talking to the RP2040,
// ESP32-S3 and EOS S3 sides through the internal links.
import { check, circuit, finish, measure } from './testkit';

const lines = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);

// Shrike-lite default: a 2-bit counter on the 20 Hz fabric clock; bit 1 (5 Hz) reaches GP16. F0 = F1 & F2.
{
  const r = await measure(
    circuit((add, wire) => {
      add('sh', 'vicharak-shrike-lite');
      add('dmm', 'multimeter');
      wire('sh:F1', 'sh:3V3');
      wire('sh:F2', 'sh:3V3.2');
      wire('dmm:V', 'sh:F0');
      wire('dmm:COM', 'sh:GND.1');
    }),
    2.2,
    0.1,
  );
  check('Shrike-lite: RP2040 counts the fabric counter bit (rising edges / s)', lines(r).pop() ?? '', 'fabric ticks per second: 5');
  check('Shrike-lite: fabric AND gate drives F0 high (V)', r('dmm', 'v'), 3.3, 0.2);
}

// ShrikeFi default: GPIO10 → F8, F9 = ~F8 → GPIO11.
{
  const r = await measure(circuit((add) => add('b', 'vicharak-shrikefi')), 0.5);
  check('ShrikeFi: the fabric inverts GPIO10 back to GPIO11', lines(r).slice(0, 2).join(' | '), 'sent 0, fabric says 1 | sent 1, fabric says 0');
}

// EOS S3 default: half adder F9 = F8 ^ F0 with F0 tied high.
{
  const r = await measure(
    circuit((add, wire) => {
      add('b', 'quicklogic-eos-s3');
      wire('b:F0', 'b:3V3');
    }),
    0.5,
  );
  check('EOS S3: eFPGA half adder (sum) with F0 high', lines(r).slice(0, 2).join(' | '), 'sent 0, fabric says 1 | sent 1, fabric says 0');
}

// A broken equation leaves the fabric pins undriven instead of failing the simulation.
{
  const r = await measure(
    circuit((add, wire) => {
      add('b', 'quicklogic-eos-s3', { logic: 'F9 = F8 &' });
      add('rp', 'resistor', { resistance: 10000 });
      wire('rp:1', 'b:F1');
      wire('rp:2', 'b:GND.1');
    }),
    0.3,
  );
  check('EOS S3: bad logic → fabric silent, sketch still runs', /sent 0, fabric says/.test(r.serial()) ? 'runs' : r.serial().slice(0, 80), 'runs');
}

finish('fpga');
