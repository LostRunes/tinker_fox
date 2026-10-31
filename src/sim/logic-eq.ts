// Logic equations for simulated programmable logic (the FPGA fabric on MCU+FPGA boards). One statement per line:
//   OUT = A & ~B            combinational (operators: ~ ! & | ^ ?: and parentheses; constants 0 and 1)
//   Q <= D @ CLK            register updated on CLK's rising edge (`@ negedge CLK` for falling)
//   Q <= Q ^ 1 @ CLK reset R   …cleared to 0 while R is 1
// Comments start with # or //. Names are pins of the fabric or internal wires.

type Expr = { k: 'id'; n: string } | { k: 'const'; v: boolean } | { k: 'not'; a: Expr } | { k: 'op'; op: '&' | '|' | '^'; a: Expr; b: Expr } | { k: 'mux'; c: Expr; a: Expr; b: Expr };

export interface Equations {
  combos: { out: string; expr: Expr }[];
  regs: { out: string; expr: Expr; clk: string; neg: boolean; reset: string | null }[];
  /** Every name read by an expression or used as a clock/reset. */
  reads: Set<string>;
  /** Every name assigned. */
  writes: Set<string>;
}

export class EquationError extends Error {}

function parseExpr(src: string): Expr {
  const toks = src.match(/[A-Za-z_][A-Za-z0-9_.]*|[01]|[~!&|^()?:]/g) ?? [];
  if (toks.join('') !== src.replace(/\s+/g, '')) throw new EquationError(`can't read "${src}"`);
  let i = 0;
  const peek = () => toks[i];
  const take = (t?: string) => {
    const v = toks[i++];
    if (t !== undefined && v !== t) throw new EquationError(`expected "${t}" in "${src}"`);
    return v;
  };
  const primary = (): Expr => {
    const t = take();
    if (t === undefined) throw new EquationError(`unfinished "${src}"`);
    if (t === '~' || t === '!') return { k: 'not', a: primary() };
    if (t === '(') {
      const e = mux();
      take(')');
      return e;
    }
    if (t === '0' || t === '1') return { k: 'const', v: t === '1' };
    if (/^[A-Za-z_]/.test(t)) return { k: 'id', n: t };
    throw new EquationError(`unexpected "${t}" in "${src}"`);
  };
  const level = (ops: string[], next: () => Expr) => (): Expr => {
    let e = next();
    while (ops.includes(peek())) {
      const op = take() as '&' | '|' | '^';
      e = { k: 'op', op, a: e, b: next() };
    }
    return e;
  };
  const and = level(['&'], primary);
  const xor = level(['^'], and);
  const or = level(['|'], xor);
  const mux = (): Expr => {
    const c = or();
    if (peek() !== '?') return c;
    take('?');
    const a = mux();
    take(':');
    return { k: 'mux', c, a, b: mux() };
  };
  const e = mux();
  if (i !== toks.length) throw new EquationError(`extra "${toks.slice(i).join(' ')}" in "${src}"`);
  return e;
}

function names(e: Expr, out: Set<string>) {
  if (e.k === 'id') out.add(e.n);
  else if (e.k === 'not') names(e.a, out);
  else if (e.k === 'op') {
    names(e.a, out);
    names(e.b, out);
  } else if (e.k === 'mux') {
    names(e.c, out);
    names(e.a, out);
    names(e.b, out);
  }
}

export function parseEquations(text: string): Equations {
  const eq: Equations = { combos: [], regs: [], reads: new Set(), writes: new Set() };
  // Comments run to the end of a line; several statements may share a line, separated by ';'.
  const statements = text.split(/\r?\n/).flatMap((raw, lineNo) => raw.replace(/(#|\/\/).*$/, '').split(';').map((st) => [st.trim(), lineNo] as const));
  statements.forEach(([line, lineNo]) => {
    if (!line) return;
    const reg = /^([A-Za-z_][A-Za-z0-9_.]*)\s*<=\s*(.+?)\s*@\s*(?:(posedge|negedge)\s+)?([A-Za-z_][A-Za-z0-9_.]*)(?:\s+reset\s+([A-Za-z_][A-Za-z0-9_.]*))?$/.exec(line);
    const comb = /^([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.+)$/.exec(line);
    try {
      if (reg) {
        const expr = parseExpr(reg[2]);
        eq.regs.push({ out: reg[1], expr, clk: reg[4], neg: reg[3] === 'negedge', reset: reg[5] ?? null });
        names(expr, eq.reads);
        eq.reads.add(reg[4]);
        if (reg[5]) eq.reads.add(reg[5]);
        eq.writes.add(reg[1]);
      } else if (comb) {
        const expr = parseExpr(comb[2]);
        eq.combos.push({ out: comb[1], expr });
        names(expr, eq.reads);
        eq.writes.add(comb[1]);
      } else throw new EquationError(`can't read "${line}"`);
    } catch (e) {
      throw new EquationError(`line ${lineNo + 1}: ${(e as Error).message}`);
    }
  });
  return eq;
}

export function evaluate(e: Expr, get: (n: string) => boolean): boolean {
  switch (e.k) {
    case 'id':
      return get(e.n);
    case 'const':
      return e.v;
    case 'not':
      return !evaluate(e.a, get);
    case 'op': {
      const a = evaluate(e.a, get);
      const b = evaluate(e.b, get);
      return e.op === '&' ? a && b : e.op === '|' ? a || b : a !== b;
    }
    case 'mux':
      return evaluate(e.c, get) ? evaluate(e.a, get) : evaluate(e.b, get);
  }
}
