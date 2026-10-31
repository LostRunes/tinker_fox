// 74xx and CD4000 logic ICs. Pinouts follow the TI/NXP datasheets (pin 1 first).
// Active-low pins carry a "~" prefix.
import type { ComponentDef } from './types';
import { Dip, dipPins, dipSize } from './packages';
import { type Family, LogicChip, type LogicIO, type LogicModel } from '../sim/logic';

type Pins = string[];

interface ChipSpec {
  type: string;
  name: string;
  description: string;
  pins: Pins;
  model: LogicModel;
  /** 74-series parts offer HC/HCT/LS; CD4000 parts are CD only. */
  cmos4000?: boolean;
}

function chip(spec: ChipSpec): ComponentDef {
  const vcc = spec.cmos4000 ? 'VDD' : 'VCC';
  const gnd = spec.cmos4000 ? 'VSS' : 'GND';
  return {
    type: spec.type,
    name: spec.name,
    category: spec.cmos4000 ? 'Logic ICs (CD4000)' : 'Logic ICs (74xx)',
    description: spec.description,
    ...dipSize(spec.pins.length),
    pins: dipPins(spec.pins),
    props: spec.cmos4000
      ? undefined
      : {
          family: {
            type: 'select',
            label: 'Logic family',
            default: 'HC',
            options: [
              { value: 'HC', label: '74HC (CMOS, 2–6 V)' },
              { value: 'HCT', label: '74HCT (CMOS, TTL inputs)' },
              { value: 'LS', label: '74LS (TTL, 5 V)' },
            ],
          },
        },
    electrical(ctx, part) {
      const nodes: Record<string, number> = {};
      for (const p of spec.pins) if (!p.startsWith('NC')) nodes[p] = ctx.node(p);
      const family: Family = spec.cmos4000 ? 'CD' : part.props.family;
      ctx.add(new LogicChip(nodes, nodes[vcc], nodes[gnd], family, spec.model, ctx.state('logic', () => ({}))));
    },
    Render: ({ part }) => (
      <Dip pins={spec.pins.length} label={spec.cmos4000 ? `CD${spec.type.replace(/^cd/, '')}` : spec.type.replace(/^74/, `74${part.props.family}`)} />
    ),
  };
}

// ── Gate helpers ────────────────────────────────────────────────────────────
function gates(groups: { inputs: string[]; output: string }[], fn: (ins: boolean[]) => boolean, schmitt = false): LogicModel {
  const inputs = groups.flatMap((g) => g.inputs);
  return {
    inputs,
    outputs: groups.map((g) => g.output),
    schmitt: schmitt ? inputs : undefined,
    evaluate(io) {
      for (const g of groups) io.out(g.output, fn(g.inputs.map((p) => io.in(p))));
    },
  };
}
const quad = (n = 4, ins = ['A', 'B']) => Array.from({ length: n }, (_, i) => ({ inputs: ins.map((x) => `${i + 1}${x}`), output: `${i + 1}Y` }));

const NAND = (x: boolean[]) => !x.every(Boolean);
const AND = (x: boolean[]) => x.every(Boolean);
const OR = (x: boolean[]) => x.some(Boolean);
const NOR = (x: boolean[]) => !x.some(Boolean);
const XOR = (x: boolean[]) => x.filter(Boolean).length % 2 === 1;
const NOT = (x: boolean[]) => !x[0];

const P7400: Pins = ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'];
const P7402: Pins = ['1Y', '1A', '1B', '2Y', '2A', '2B', 'GND', '3A', '3B', '3Y', '4A', '4B', '4Y', 'VCC'];
const P7404: Pins = ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'];
const P7410: Pins = ['1A', '1B', '2A', '2B', '2C', '2Y', 'GND', '3Y', '3A', '3B', '3C', '1Y', '1C', 'VCC'];
const P7420: Pins = ['1A', '1B', 'NC1', '1C', '1D', '1Y', 'GND', '2Y', '2A', '2B', 'NC2', '2C', '2D', 'VCC'];
const P4001: Pins = ['1A', '1B', '1Y', '2Y', '2A', '2B', 'VSS', '3A', '3B', '3Y', '4Y', '4A', '4B', 'VDD'];
const P4069: Pins = ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'VSS', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VDD'];

const gate = (type: string, name: string, pins: Pins, model: LogicModel, cmos4000 = false) =>
  chip({ type, name, description: `${name}. Power: ${cmos4000 ? 'VDD (14), VSS (7)' : 'VCC (14), GND (7)'}.`, pins, model, cmos4000 });

export const ic7400 = gate('7400', '7400 quad 2-input NAND', P7400, gates(quad(), NAND));
export const ic7402 = gate('7402', '7402 quad 2-input NOR', P7402, gates(quad(), NOR));
export const ic7404 = gate('7404', '7404 hex inverter', P7404, gates(quad(6, ['A']), NOT));
export const ic7408 = gate('7408', '7408 quad 2-input AND', P7400, gates(quad(), AND));
export const ic7410 = gate('7410', '7410 triple 3-input NAND', P7410, gates(quad(3, ['A', 'B', 'C']), NAND));
export const ic7411 = gate('7411', '7411 triple 3-input AND', P7410, gates(quad(3, ['A', 'B', 'C']), AND));
export const ic7414 = gate('7414', '7414 hex Schmitt-trigger inverter', P7404, gates(quad(6, ['A']), NOT, true));
export const ic7420 = gate('7420', '7420 dual 4-input NAND', P7420, gates(quad(2, ['A', 'B', 'C', 'D']), NAND));
export const ic7427 = gate('7427', '7427 triple 3-input NOR', P7410, gates(quad(3, ['A', 'B', 'C']), NOR));
export const ic7432 = gate('7432', '7432 quad 2-input OR', P7400, gates(quad(), OR));
export const ic7486 = gate('7486', '7486 quad 2-input XOR', P7400, gates(quad(), XOR));

export const cd4001 = gate('cd4001', '4001 quad 2-input NOR', P4001, gates(quad(), NOR), true);
export const cd4011 = gate('cd4011', '4011 quad 2-input NAND', P4001, gates(quad(), NAND), true);
export const cd4069 = gate('cd4069', '4069 hex inverter', P4069, gates(quad(6, ['A']), NOT), true);
export const cd4070 = gate('cd4070', '4070 quad 2-input XOR', P4001, gates(quad(), XOR), true);
export const cd4071 = gate('cd4071', '4071 quad 2-input OR', P4001, gates(quad(), OR), true);
export const cd4081 = gate('cd4081', '4081 quad 2-input AND', P4001, gates(quad(), AND), true);
export const cd4093 = gate('cd4093', '4093 quad 2-input Schmitt NAND', P4001, gates(quad(), NAND, true), true);
export const cd40106 = gate('cd40106', '40106 hex Schmitt-trigger inverter', P4069, gates(quad(6, ['A']), NOT, true), true);

// ── Tri-state buffers ───────────────────────────────────────────────────────
export const ic74125 = chip({
  type: '74125',
  name: '74125 quad tri-state buffer',
  description: 'Each output follows its input while ~OE is low; high impedance otherwise.',
  pins: ['1~OE', '1A', '1Y', '2~OE', '2A', '2Y', 'GND', '3Y', '3A', '3~OE', '4Y', '4A', '4~OE', 'VCC'],
  model: {
    inputs: [1, 2, 3, 4].flatMap((i) => [`${i}~OE`, `${i}A`]),
    outputs: [1, 2, 3, 4].map((i) => `${i}Y`),
    evaluate(io) {
      for (const i of [1, 2, 3, 4]) io.out(`${i}Y`, io.in(`${i}~OE`) ? 'z' : io.in(`${i}A`));
    },
  },
});

const A8 = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'];
const B8 = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8'];
export const ic74245 = chip({
  type: '74245',
  name: '74245 octal bus transceiver',
  description: 'DIR high: A → B; DIR low: B → A. ~OE high isolates both buses.',
  pins: ['DIR', ...A8, 'GND', ...[...B8].reverse(), '~OE', 'VCC'],
  model: {
    inputs: ['DIR', '~OE', ...A8, ...B8],
    outputs: [...A8, ...B8],
    evaluate(io) {
      const off = io.in('~OE');
      const aToB = io.in('DIR');
      for (let i = 0; i < 8; i++) {
        io.out(B8[i], !off && aToB ? io.in(A8[i]) : 'z');
        io.out(A8[i], !off && !aToB ? io.in(B8[i]) : 'z');
      }
    },
  },
});

// ── Flip-flops ──────────────────────────────────────────────────────────────
export const ic7474 = chip({
  type: '7474',
  name: '7474 dual D flip-flop',
  description: 'Rising-edge D flip-flops with active-low preset and clear.',
  pins: ['1~CLR', '1D', '1CLK', '1~PRE', '1Q', '1~Q', 'GND', '2~Q', '2Q', '2~PRE', '2CLK', '2D', '2~CLR', 'VCC'],
  model: {
    inputs: [1, 2].flatMap((i) => [`${i}~CLR`, `${i}D`, `${i}CLK`, `${i}~PRE`]),
    outputs: [1, 2].flatMap((i) => [`${i}Q`, `${i}~Q`]),
    init: () => ({ q: [false, false] }),
    evaluate(io, st) {
      for (const i of [1, 2]) {
        const k = i - 1;
        const clr = !io.in(`${i}~CLR`);
        const pre = !io.in(`${i}~PRE`);
        if (clr || pre) {
          io.out(`${i}Q`, pre);
          io.out(`${i}~Q`, clr);
          st.q[k] = pre && !clr;
          continue;
        }
        if (io.rose(`${i}CLK`)) st.q[k] = io.in(`${i}D`);
        io.out(`${i}Q`, st.q[k]);
        io.out(`${i}~Q`, !st.q[k]);
      }
    },
  },
});

function jk(io: LogicIO, st: { q: boolean[] }, k: number, j: string, kk: string, clocked: boolean) {
  if (!clocked) return;
  const J = io.in(j);
  const K = io.in(kk);
  if (J && K) st.q[k] = !st.q[k];
  else if (J) st.q[k] = true;
  else if (K) st.q[k] = false;
}

export const ic74107 = chip({
  type: '74107',
  name: '74107 dual JK flip-flop',
  description: 'Falling-edge JK flip-flops with active-low clear.',
  pins: ['1J', '1~Q', '1Q', '1K', '2Q', '2~Q', 'GND', '2J', '2CLK', '2~CLR', '2K', '1CLK', '1~CLR', 'VCC'],
  model: {
    inputs: [1, 2].flatMap((i) => [`${i}J`, `${i}K`, `${i}CLK`, `${i}~CLR`]),
    outputs: [1, 2].flatMap((i) => [`${i}Q`, `${i}~Q`]),
    init: () => ({ q: [false, false] }),
    evaluate(io, st) {
      for (const i of [1, 2]) {
        const k = i - 1;
        if (!io.in(`${i}~CLR`)) st.q[k] = false;
        else jk(io, st as { q: boolean[] }, k, `${i}J`, `${i}K`, io.fell(`${i}CLK`));
        io.out(`${i}Q`, st.q[k]);
        io.out(`${i}~Q`, !st.q[k]);
      }
    },
  },
});

export const ic74112 = chip({
  type: '74112',
  name: '74112 dual JK flip-flop (preset/clear)',
  description: 'Falling-edge JK flip-flops with active-low preset and clear.',
  pins: ['1CLK', '1K', '1J', '1~PRE', '1Q', '1~Q', '2~Q', 'GND', '2Q', '2~PRE', '2J', '2K', '2CLK', '2~CLR', '1~CLR', 'VCC'],
  model: {
    inputs: [1, 2].flatMap((i) => [`${i}J`, `${i}K`, `${i}CLK`, `${i}~CLR`, `${i}~PRE`]),
    outputs: [1, 2].flatMap((i) => [`${i}Q`, `${i}~Q`]),
    init: () => ({ q: [false, false] }),
    evaluate(io, st) {
      for (const i of [1, 2]) {
        const k = i - 1;
        const clr = !io.in(`${i}~CLR`);
        const pre = !io.in(`${i}~PRE`);
        if (clr || pre) st.q[k] = pre && !clr;
        else jk(io, st as { q: boolean[] }, k, `${i}J`, `${i}K`, io.fell(`${i}CLK`));
        io.out(`${i}Q`, clr && pre ? true : st.q[k]);
        io.out(`${i}~Q`, clr && pre ? true : !st.q[k]);
      }
    },
  },
});

export const cd4013 = chip({
  type: 'cd4013',
  name: '4013 dual D flip-flop',
  description: 'Rising-edge D flip-flops with active-high set and reset.',
  cmos4000: true,
  pins: ['Q1', '~Q1', 'CLK1', 'RESET1', 'D1', 'SET1', 'VSS', 'SET2', 'D2', 'RESET2', 'CLK2', '~Q2', 'Q2', 'VDD'],
  model: {
    inputs: [1, 2].flatMap((i) => [`CLK${i}`, `RESET${i}`, `D${i}`, `SET${i}`]),
    outputs: [1, 2].flatMap((i) => [`Q${i}`, `~Q${i}`]),
    init: () => ({ q: [false, false] }),
    evaluate(io, st) {
      for (const i of [1, 2]) {
        const k = i - 1;
        const set = io.in(`SET${i}`);
        const reset = io.in(`RESET${i}`);
        if (set || reset) {
          io.out(`Q${i}`, set);
          io.out(`~Q${i}`, reset);
          st.q[k] = set && !reset;
          continue;
        }
        if (io.rose(`CLK${i}`)) st.q[k] = io.in(`D${i}`);
        io.out(`Q${i}`, st.q[k]);
        io.out(`~Q${i}`, !st.q[k]);
      }
    },
  },
});

export const cd4027 = chip({
  type: 'cd4027',
  name: '4027 dual JK flip-flop',
  description: 'Rising-edge JK flip-flops with active-high set and reset.',
  cmos4000: true,
  pins: ['Q2', '~Q2', 'CLK2', 'RESET2', 'K2', 'J2', 'SET2', 'VSS', 'SET1', 'J1', 'K1', 'RESET1', 'CLK1', '~Q1', 'Q1', 'VDD'],
  model: {
    inputs: [1, 2].flatMap((i) => [`CLK${i}`, `RESET${i}`, `J${i}`, `K${i}`, `SET${i}`]),
    outputs: [1, 2].flatMap((i) => [`Q${i}`, `~Q${i}`]),
    init: () => ({ q: [false, false] }),
    evaluate(io, st) {
      for (const i of [1, 2]) {
        const k = i - 1;
        const set = io.in(`SET${i}`);
        const reset = io.in(`RESET${i}`);
        if (set || reset) st.q[k] = set && !reset;
        else jk(io, st as { q: boolean[] }, k, `J${i}`, `K${i}`, io.rose(`CLK${i}`));
        io.out(`Q${i}`, set && reset ? true : st.q[k]);
        io.out(`~Q${i}`, set && reset ? true : !st.q[k]);
      }
    },
  },
});

// ── Counters ────────────────────────────────────────────────────────────────
export const ic7490 = chip({
  type: '7490',
  name: '7490 decade counter',
  description: 'Divide-by-2 (CKA→QA) and divide-by-5 (CKB→QB–QD) on falling edges. Link QA to CKB for BCD. R0 both high resets; R9 both high sets 9.',
  pins: ['CKB', 'R0(1)', 'R0(2)', 'NC1', 'VCC', 'R9(1)', 'R9(2)', 'QC', 'QB', 'GND', 'QD', 'QA', 'NC2', 'CKA'],
  model: {
    inputs: ['CKA', 'CKB', 'R0(1)', 'R0(2)', 'R9(1)', 'R9(2)'],
    outputs: ['QA', 'QB', 'QC', 'QD'],
    init: () => ({ a: 0, b: 0 }),
    evaluate(io, st) {
      if (io.in('R9(1)') && io.in('R9(2)')) {
        st.a = 1;
        st.b = 4;
      } else if (io.in('R0(1)') && io.in('R0(2)')) {
        st.a = 0;
        st.b = 0;
      } else {
        if (io.fell('CKA')) st.a ^= 1;
        if (io.fell('CKB')) st.b = (st.b + 1) % 5;
      }
      io.out('QA', st.a === 1);
      io.setBits(['QB', 'QC', 'QD'], st.b);
    },
  },
});

export const ic7493 = chip({
  type: '7493',
  name: '7493 4-bit binary counter',
  description: 'Divide-by-2 (CKA→QA) and divide-by-8 (CKB→QB–QD) on falling edges. Link QA to CKB for 0–15.',
  pins: ['CKB', 'R0(1)', 'R0(2)', 'NC1', 'VCC', 'NC2', 'NC3', 'QC', 'QB', 'GND', 'QD', 'QA', 'NC4', 'CKA'],
  model: {
    inputs: ['CKA', 'CKB', 'R0(1)', 'R0(2)'],
    outputs: ['QA', 'QB', 'QC', 'QD'],
    init: () => ({ a: 0, b: 0 }),
    evaluate(io, st) {
      if (io.in('R0(1)') && io.in('R0(2)')) {
        st.a = 0;
        st.b = 0;
      } else {
        if (io.fell('CKA')) st.a ^= 1;
        if (io.fell('CKB')) st.b = (st.b + 1) % 8;
      }
      io.out('QA', st.a === 1);
      io.setBits(['QB', 'QC', 'QD'], st.b);
    },
  },
});

export const ic74161 = chip({
  type: '74161',
  name: '74161 synchronous 4-bit counter',
  description: 'Counts on rising CLK when ENP and ENT are high. ~LOAD loads A–D on the clock; ~CLR clears immediately. RCO marks 15.',
  pins: ['~CLR', 'CLK', 'A', 'B', 'C', 'D', 'ENP', 'GND', '~LOAD', 'ENT', 'QD', 'QC', 'QB', 'QA', 'RCO', 'VCC'],
  model: {
    inputs: ['~CLR', 'CLK', 'A', 'B', 'C', 'D', 'ENP', 'ENT', '~LOAD'],
    outputs: ['QA', 'QB', 'QC', 'QD', 'RCO'],
    init: () => ({ n: 0 }),
    evaluate(io, st) {
      if (!io.in('~CLR')) st.n = 0;
      else if (io.rose('CLK')) {
        if (!io.in('~LOAD')) st.n = io.bits(['A', 'B', 'C', 'D']);
        else if (io.in('ENP') && io.in('ENT')) st.n = (st.n + 1) & 15;
      }
      io.setBits(['QA', 'QB', 'QC', 'QD'], st.n);
      io.out('RCO', io.in('ENT') && st.n === 15);
    },
  },
});

export const ic74193 = chip({
  type: '74193',
  name: '74193 up/down binary counter',
  description: 'Counts up on rising UP (DOWN high) or down on rising DOWN (UP high). CLR high clears; ~LOAD loads A–D. ~CO/~BO carry and borrow.',
  pins: ['B', 'QB', 'QA', 'DOWN', 'UP', 'QC', 'QD', 'GND', 'D', 'C', '~LOAD', '~CO', '~BO', 'CLR', 'A', 'VCC'],
  model: {
    inputs: ['A', 'B', 'C', 'D', 'UP', 'DOWN', 'CLR', '~LOAD'],
    outputs: ['QA', 'QB', 'QC', 'QD', '~CO', '~BO'],
    init: () => ({ n: 0 }),
    evaluate(io, st) {
      if (io.in('CLR')) st.n = 0;
      else if (!io.in('~LOAD')) st.n = io.bits(['A', 'B', 'C', 'D']);
      else if (io.rose('UP') && io.in('DOWN')) st.n = (st.n + 1) & 15;
      else if (io.rose('DOWN') && io.in('UP')) st.n = (st.n + 15) & 15;
      io.setBits(['QA', 'QB', 'QC', 'QD'], st.n);
      io.out('~CO', !(st.n === 15 && !io.in('UP')));
      io.out('~BO', !(st.n === 0 && !io.in('DOWN')));
    },
  },
});

const Q10 = ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9'];
export const cd4017 = chip({
  type: 'cd4017',
  name: '4017 decade counter / divider',
  description: 'One of Q0–Q9 is high; advances on rising CLK while CLK INH is low. RESET high returns to Q0. CO is high for counts 0–4.',
  cmos4000: true,
  pins: ['Q5', 'Q1', 'Q0', 'Q2', 'Q6', 'Q7', 'Q3', 'VSS', 'Q8', 'Q4', 'Q9', 'CO', 'CLK INH', 'CLK', 'RESET', 'VDD'],
  model: {
    inputs: ['CLK', 'CLK INH', 'RESET'],
    outputs: [...Q10, 'CO'],
    schmitt: ['CLK'],
    init: () => ({ n: 0 }),
    evaluate(io, st) {
      if (io.in('RESET')) st.n = 0;
      else if (io.rose('CLK') && !io.in('CLK INH')) st.n = (st.n + 1) % 10;
      Q10.forEach((q, i) => io.out(q, i === st.n));
      io.out('CO', st.n < 5);
    },
  },
});

const Q12 = Array.from({ length: 12 }, (_, i) => `Q${i + 1}`);
export const cd4040 = chip({
  type: 'cd4040',
  name: '4040 12-stage binary counter',
  description: 'Ripple counter advancing on falling CLK; RESET high clears.',
  cmos4000: true,
  pins: ['Q12', 'Q6', 'Q5', 'Q7', 'Q4', 'Q3', 'Q2', 'VSS', 'Q1', 'CLK', 'RESET', 'Q9', 'Q8', 'Q10', 'Q11', 'VDD'],
  model: {
    inputs: ['CLK', 'RESET'],
    outputs: Q12,
    schmitt: ['CLK'],
    init: () => ({ n: 0 }),
    evaluate(io, st) {
      if (io.in('RESET')) st.n = 0;
      else if (io.fell('CLK')) st.n = (st.n + 1) & 0xfff;
      io.setBits(Q12, st.n);
    },
  },
});

export const cd4060 = chip({
  type: 'cd4060',
  name: '4060 14-stage counter + oscillator',
  description: 'Built-in oscillator: RC network on φI (11), φO̅ (10), φO (9). Counts falling edges of φI. RESET high clears.',
  cmos4000: true,
  pins: ['Q12', 'Q13', 'Q14', 'Q6', 'Q5', 'Q7', 'Q4', 'VSS', 'φO', 'φO̅', 'φI', 'RESET', 'Q9', 'Q8', 'Q10', 'VDD'],
  model: {
    inputs: ['φI', 'RESET'],
    outputs: ['φO', 'φO̅', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10', 'Q12', 'Q13', 'Q14'],
    schmitt: ['φI'],
    init: () => ({ n: 0 }),
    evaluate(io, st) {
      const clk = io.in('φI');
      io.out('φO̅', !clk);
      io.out('φO', clk);
      if (io.in('RESET')) st.n = 0;
      else if (io.fell('φI')) st.n = (st.n + 1) & 0x3fff;
      for (const k of [4, 5, 6, 7, 8, 9, 10, 12, 13, 14]) io.out(`Q${k}`, ((st.n >> (k - 1)) & 1) === 1);
    },
  },
});

export const cd4518 = chip({
  type: 'cd4518',
  name: '4518 dual BCD counter',
  description: 'Each counter advances on rising CLK while EN is high (or falling EN while CLK is low). RESET high clears.',
  cmos4000: true,
  pins: ['CLKA', 'ENA', 'Q1A', 'Q2A', 'Q3A', 'Q4A', 'RESETA', 'VSS', 'CLKB', 'ENB', 'Q1B', 'Q2B', 'Q3B', 'Q4B', 'RESETB', 'VDD'],
  model: {
    inputs: ['CLKA', 'ENA', 'RESETA', 'CLKB', 'ENB', 'RESETB'],
    outputs: ['Q1A', 'Q2A', 'Q3A', 'Q4A', 'Q1B', 'Q2B', 'Q3B', 'Q4B'],
    init: () => ({ n: [0, 0] }),
    evaluate(io, st) {
      ['A', 'B'].forEach((c, k) => {
        if (io.in(`RESET${c}`)) st.n[k] = 0;
        else if ((io.rose(`CLK${c}`) && io.in(`EN${c}`)) || (io.fell(`EN${c}`) && !io.in(`CLK${c}`))) st.n[k] = (st.n[k] + 1) % 10;
        io.setBits([1, 2, 3, 4].map((b) => `Q${b}${c}`), st.n[k]);
      });
    },
  },
});

// ── Decoders, encoders, multiplexers ────────────────────────────────────────
/** Segment patterns (bit0 = a … bit6 = g), TTL-style tail-less 6 and 9. */
const SEGMENTS = [63, 6, 91, 79, 102, 109, 124, 7, 127, 103, 88, 76, 98, 105, 120, 0];
const SEG_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const P7447: Pins = ['B', 'C', '~LT', '~BI/~RBO', '~RBI', 'D', 'A', 'GND', 'e', 'd', 'c', 'b', 'a', 'g', 'f', 'VCC'];

function bcd7seg(activeLow: boolean): LogicModel {
  return {
    inputs: ['A', 'B', 'C', 'D', '~LT', '~BI/~RBO', '~RBI'],
    outputs: SEG_PINS,
    openCollector: activeLow,
    evaluate(io) {
      const n = io.bits(['A', 'B', 'C', 'D']);
      let segs = SEGMENTS[n];
      if (!io.in('~LT')) segs = 127;
      else if (!io.in('~BI/~RBO') || (n === 0 && !io.in('~RBI'))) segs = 0;
      io.setBits(SEG_PINS, segs, (on) => (activeLow ? !on : on));
    },
  };
}

export const ic7447 = chip({
  type: '7447',
  name: '7447 BCD to 7-segment (common anode)',
  description: 'Open-collector, active-low segment outputs for common-anode displays (use 220–330 Ω per segment).',
  pins: P7447,
  model: bcd7seg(true),
});
export const ic7448 = chip({
  type: '7448',
  name: '7448 BCD to 7-segment (common cathode)',
  description: 'Active-high segment outputs for common-cathode displays.',
  pins: P7447,
  model: bcd7seg(false),
});

export const cd4511 = chip({
  type: 'cd4511',
  name: '4511 BCD to 7-segment latch/driver',
  description: 'Active-high outputs for common-cathode displays. LE high latches; codes above 9 blank.',
  cmos4000: true,
  pins: ['B', 'C', '~LT', '~BL', 'LE', 'D', 'A', 'VSS', 'e', 'd', 'c', 'b', 'a', 'g', 'f', 'VDD'],
  model: {
    inputs: ['A', 'B', 'C', 'D', '~LT', '~BL', 'LE'],
    outputs: SEG_PINS,
    init: () => ({ n: 0 }),
    evaluate(io, st) {
      if (!io.in('LE')) st.n = io.bits(['A', 'B', 'C', 'D']);
      let segs = st.n <= 9 ? SEGMENTS[st.n] : 0;
      if (!io.in('~LT')) segs = 127;
      else if (!io.in('~BL')) segs = 0;
      io.setBits(SEG_PINS, segs);
    },
  },
});

const Y8 = ['~Y0', '~Y1', '~Y2', '~Y3', '~Y4', '~Y5', '~Y6', '~Y7'];
export const ic74138 = chip({
  type: '74138',
  name: '74138 3-to-8 decoder',
  description: 'Selected output goes low when G1 is high and ~G2A, ~G2B are low.',
  pins: ['A', 'B', 'C', '~G2A', '~G2B', 'G1', '~Y7', 'GND', '~Y6', '~Y5', '~Y4', '~Y3', '~Y2', '~Y1', '~Y0', 'VCC'],
  model: {
    inputs: ['A', 'B', 'C', '~G2A', '~G2B', 'G1'],
    outputs: Y8,
    evaluate(io) {
      const en = io.in('G1') && !io.in('~G2A') && !io.in('~G2B');
      const n = io.bits(['A', 'B', 'C']);
      Y8.forEach((p, i) => io.out(p, !(en && i === n)));
    },
  },
});

export const ic74139 = chip({
  type: '74139',
  name: '74139 dual 2-to-4 decoder',
  description: 'Two independent decoders with active-low enable and outputs.',
  pins: ['1~G', '1A', '1B', '1~Y0', '1~Y1', '1~Y2', '1~Y3', 'GND', '2~Y3', '2~Y2', '2~Y1', '2~Y0', '2B', '2A', '2~G', 'VCC'],
  model: {
    inputs: ['1~G', '1A', '1B', '2~G', '2A', '2B'],
    outputs: [1, 2].flatMap((i) => [0, 1, 2, 3].map((y) => `${i}~Y${y}`)),
    evaluate(io) {
      for (const i of [1, 2]) {
        const en = !io.in(`${i}~G`);
        const n = io.bits([`${i}A`, `${i}B`]);
        for (const y of [0, 1, 2, 3]) io.out(`${i}~Y${y}`, !(en && y === n));
      }
    },
  },
});

export const ic74148 = chip({
  type: '74148',
  name: '74148 8-to-3 priority encoder',
  description: 'Active-low inputs 0–7 and outputs; input 7 has the highest priority.',
  pins: ['~4', '~5', '~6', '~7', '~EI', '~A2', '~A1', 'GND', '~A0', '~0', '~1', '~2', '~3', '~GS', '~EO', 'VCC'],
  model: {
    inputs: ['~EI', '~0', '~1', '~2', '~3', '~4', '~5', '~6', '~7'],
    outputs: ['~A0', '~A1', '~A2', '~GS', '~EO'],
    evaluate(io) {
      if (io.in('~EI')) {
        io.setBits(['~A0', '~A1', '~A2', '~GS', '~EO'], 0b11111);
        return;
      }
      let hit = -1;
      for (let i = 7; i >= 0; i--) if (!io.in(`~${i}`)) {
        hit = i;
        break;
      }
      if (hit < 0) {
        io.setBits(['~A0', '~A1', '~A2'], 7);
        io.out('~GS', true);
        io.out('~EO', false);
      } else {
        io.setBits(['~A0', '~A1', '~A2'], ~hit & 7);
        io.out('~GS', false);
        io.out('~EO', true);
      }
    },
  },
});

export const ic74151 = chip({
  type: '74151',
  name: '74151 8-to-1 multiplexer',
  description: 'Y = selected D input (C,B,A select); W = inverse. ~G high forces Y low.',
  pins: ['D3', 'D2', 'D1', 'D0', 'Y', 'W', '~G', 'GND', 'C', 'B', 'A', 'D7', 'D6', 'D5', 'D4', 'VCC'],
  model: {
    inputs: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'B', 'C', '~G'],
    outputs: ['Y', 'W'],
    evaluate(io) {
      const y = !io.in('~G') && io.in(`D${io.bits(['A', 'B', 'C'])}`);
      io.out('Y', y);
      io.out('W', !y);
    },
  },
});

export const ic74153 = chip({
  type: '74153',
  name: '74153 dual 4-to-1 multiplexer',
  description: 'Shared select lines A, B; each half has an active-low enable.',
  pins: ['1~G', 'B', '1C3', '1C2', '1C1', '1C0', '1Y', 'GND', '2Y', '2C0', '2C1', '2C2', '2C3', 'A', '2~G', 'VCC'],
  model: {
    inputs: ['A', 'B', '1~G', '2~G', ...[1, 2].flatMap((i) => [0, 1, 2, 3].map((c) => `${i}C${c}`))],
    outputs: ['1Y', '2Y'],
    evaluate(io) {
      const s = io.bits(['A', 'B']);
      for (const i of [1, 2]) io.out(`${i}Y`, !io.in(`${i}~G`) && io.in(`${i}C${s}`));
    },
  },
});

export const ic74157 = chip({
  type: '74157',
  name: '74157 quad 2-to-1 multiplexer',
  description: 'S low selects A inputs, high selects B; ~G high forces outputs low.',
  pins: ['S', '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3B', '3A', '4Y', '4B', '4A', '~G', 'VCC'],
  model: {
    inputs: ['S', '~G', ...[1, 2, 3, 4].flatMap((i) => [`${i}A`, `${i}B`])],
    outputs: [1, 2, 3, 4].map((i) => `${i}Y`),
    evaluate(io) {
      const b = io.in('S');
      for (const i of [1, 2, 3, 4]) io.out(`${i}Y`, !io.in('~G') && io.in(`${i}${b ? 'B' : 'A'}`));
    },
  },
});

// ── Arithmetic ──────────────────────────────────────────────────────────────
export const ic74283 = chip({
  type: '74283',
  name: '74283 4-bit binary adder',
  description: 'Σ = A + B + C0, carry out C4.',
  pins: ['Σ2', 'B2', 'A2', 'Σ1', 'A1', 'B1', 'C0', 'GND', 'C4', 'Σ4', 'B4', 'A4', 'Σ3', 'A3', 'B3', 'VCC'],
  model: {
    inputs: ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4', 'C0'],
    outputs: ['Σ1', 'Σ2', 'Σ3', 'Σ4', 'C4'],
    evaluate(io) {
      const sum = io.bits(['A1', 'A2', 'A3', 'A4']) + io.bits(['B1', 'B2', 'B3', 'B4']) + (io.in('C0') ? 1 : 0);
      io.setBits(['Σ1', 'Σ2', 'Σ3', 'Σ4', 'C4'], sum);
    },
  },
});

export const ic7485 = chip({
  type: '7485',
  name: '7485 4-bit magnitude comparator',
  description: 'Compares A3–A0 with B3–B0; cascade inputs decide when equal.',
  pins: ['B3', 'A<Bin', 'A=Bin', 'A>Bin', 'A>Bout', 'A=Bout', 'A<Bout', 'GND', 'B0', 'A0', 'B1', 'A1', 'A2', 'B2', 'A3', 'VCC'],
  model: {
    inputs: ['A0', 'A1', 'A2', 'A3', 'B0', 'B1', 'B2', 'B3', 'A<Bin', 'A=Bin', 'A>Bin'],
    outputs: ['A>Bout', 'A=Bout', 'A<Bout'],
    evaluate(io) {
      const a = io.bits(['A0', 'A1', 'A2', 'A3']);
      const b = io.bits(['B0', 'B1', 'B2', 'B3']);
      if (a !== b) {
        io.out('A>Bout', a > b);
        io.out('A<Bout', a < b);
        io.out('A=Bout', false);
      } else if (io.in('A=Bin')) {
        io.out('A>Bout', false);
        io.out('A<Bout', false);
        io.out('A=Bout', true);
      } else {
        io.out('A>Bout', !io.in('A<Bin'));
        io.out('A<Bout', !io.in('A>Bin'));
        io.out('A=Bout', false);
      }
    },
  },
});

// ── Shift registers and latches ─────────────────────────────────────────────
const Q8 = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'];
export const ic74595 = chip({
  type: '74595',
  name: '74595 8-bit shift register (latched)',
  description: 'SER shifts in on rising SRCLK; rising RCLK copies to QA–QH. ~OE high tri-states outputs. QH\' chains to the next chip.',
  pins: ['QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND', "QH'", '~SRCLR', 'SRCLK', 'RCLK', '~OE', 'SER', 'QA', 'VCC'],
  model: {
    inputs: ['SER', 'SRCLK', 'RCLK', '~SRCLR', '~OE'],
    outputs: [...Q8, "QH'"],
    init: () => ({ shift: 0, latch: 0 }),
    evaluate(io, st) {
      if (!io.in('~SRCLR')) st.shift = 0;
      else if (io.rose('SRCLK')) st.shift = ((st.shift << 1) | (io.in('SER') ? 1 : 0)) & 0xff;
      if (io.rose('RCLK')) st.latch = st.shift;
      const off = io.in('~OE');
      io.setBits(Q8, st.latch, (bit) => (off ? 'z' : bit));
      io.out("QH'", ((st.shift >> 7) & 1) === 1);
    },
  },
});

export const ic74164 = chip({
  type: '74164',
  name: '74164 8-bit serial-in parallel-out',
  description: 'Data = A AND B shifts in on rising CLK; ~CLR low clears.',
  pins: ['A', 'B', 'QA', 'QB', 'QC', 'QD', 'GND', 'CLK', '~CLR', 'QE', 'QF', 'QG', 'QH', 'VCC'],
  model: {
    inputs: ['A', 'B', 'CLK', '~CLR'],
    outputs: Q8,
    init: () => ({ shift: 0 }),
    evaluate(io, st) {
      if (!io.in('~CLR')) st.shift = 0;
      else if (io.rose('CLK')) st.shift = ((st.shift << 1) | (io.in('A') && io.in('B') ? 1 : 0)) & 0xff;
      io.setBits(Q8, st.shift);
    },
  },
});

export const ic74165 = chip({
  type: '74165',
  name: '74165 8-bit parallel-in serial-out',
  description: 'SH/~LD low loads A–H; then rising CLK (CLK INH low) shifts toward QH, SER entering at A.',
  pins: ['SH/~LD', 'CLK', 'E', 'F', 'G', 'H', '~QH', 'GND', 'QH', 'SER', 'A', 'B', 'C', 'D', 'CLK INH', 'VCC'],
  model: {
    inputs: ['SH/~LD', 'CLK', 'CLK INH', 'SER', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
    outputs: ['QH', '~QH'],
    init: () => ({ reg: 0 }),
    evaluate(io, st) {
      // Bit 0 = stage A … bit 7 = stage H (QH).
      if (!io.in('SH/~LD')) st.reg = io.bits(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
      else if (io.rose('CLK') && !io.in('CLK INH')) st.reg = ((st.reg << 1) | (io.in('SER') ? 1 : 0)) & 0xff;
      const qh = ((st.reg >> 7) & 1) === 1;
      io.out('QH', qh);
      io.out('~QH', !qh);
    },
  },
});

const D8 = ['1D', '2D', '3D', '4D', '5D', '6D', '7D', '8D'];
const Q8n = ['1Q', '2Q', '3Q', '4Q', '5Q', '6Q', '7Q', '8Q'];
const P74374: Pins = ['~OE', '1Q', '1D', '2D', '2Q', '3Q', '3D', '4D', '4Q', 'GND', 'CLK', '5Q', '5D', '6D', '6Q', '7Q', '7D', '8D', '8Q', 'VCC'];
export const ic74373 = chip({
  type: '74373',
  name: '74373 octal transparent latch',
  description: 'Outputs follow D while LE is high and hold when it falls. ~OE high tri-states.',
  pins: P74374.map((p) => (p === 'CLK' ? 'LE' : p)),
  model: {
    inputs: ['~OE', 'LE', ...D8],
    outputs: Q8n,
    init: () => ({ q: 0 }),
    evaluate(io, st) {
      if (io.in('LE')) st.q = io.bits(D8);
      io.setBits(Q8n, st.q, (b) => (io.in('~OE') ? 'z' : b));
    },
  },
});
export const ic74374 = chip({
  type: '74374',
  name: '74374 octal D flip-flop',
  description: 'Stores D on rising CLK. ~OE high tri-states.',
  pins: P74374,
  model: {
    inputs: ['~OE', 'CLK', ...D8],
    outputs: Q8n,
    init: () => ({ q: 0 }),
    evaluate(io, st) {
      if (io.rose('CLK')) st.q = io.bits(D8);
      io.setBits(Q8n, st.q, (b) => (io.in('~OE') ? 'z' : b));
    },
  },
});

// ── Analogue switches ───────────────────────────────────────────────────────
export const cd4066 = chip({
  type: 'cd4066',
  name: '4066 quad bilateral switch',
  description: 'Each switch (≈100 Ω) conducts while its control pin is high. Passes analogue signals both ways.',
  cmos4000: true,
  pins: ['1A', '1B', '2B', '2A', '2C', '3C', 'VSS', '3A', '3B', '4B', '4A', '4C', '1C', 'VDD'],
  model: {
    inputs: ['1C', '2C', '3C', '4C'],
    outputs: [],
    switches: [1, 2, 3, 4].map((i) => [`${i}A`, `${i}B`, `${i}`] as [string, string, string]),
    evaluate(io, _st, sw) {
      for (const i of [1, 2, 3, 4]) sw(`${i}`, io.in(`${i}C`));
    },
  },
});

const X8 = ['X0', 'X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7'];
export const cd4051 = chip({
  type: 'cd4051',
  name: '4051 8-channel analogue multiplexer',
  description: 'Connects X to the channel chosen by C,B,A (≈100 Ω). INH high disconnects all. Same pinout as 74HC4051.',
  cmos4000: true,
  pins: ['X4', 'X6', 'X', 'X7', 'X5', 'INH', 'VEE', 'VSS', 'C', 'B', 'A', 'X3', 'X0', 'X1', 'X2', 'VDD'],
  model: {
    inputs: ['A', 'B', 'C', 'INH'],
    outputs: [],
    switches: X8.map((x) => ['X', x, x] as [string, string, string]),
    evaluate(io, _st, sw) {
      const n = io.bits(['A', 'B', 'C']);
      const off = io.in('INH');
      X8.forEach((x, i) => sw(x, !off && i === n));
    },
  },
});

export const LOGIC_ICS: ComponentDef[] = [
  ic7400, ic7402, ic7404, ic7408, ic7410, ic7411, ic7414, ic7420, ic7427, ic7432, ic7486,
  ic74125, ic74245, ic7474, ic74107, ic74112, ic7490, ic7493, ic74161, ic74193,
  ic7447, ic7448, ic74138, ic74139, ic74148, ic74151, ic74153, ic74157, ic74283, ic7485,
  ic74595, ic74164, ic74165, ic74373, ic74374,
  cd4001, cd4011, cd4069, cd4070, cd4071, cd4081, cd4093, cd40106,
  cd4013, cd4027, cd4017, cd4040, cd4060, cd4518, cd4511, cd4066, cd4051,
];

