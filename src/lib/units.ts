const PREFIXES: [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

/** 4700 → "4.7k" */
export function formatSI(value: number, unit = '') {
  if (value === 0 || !isFinite(value)) return `${value}${unit}`;
  const abs = Math.abs(value);
  const [scale, prefix] = PREFIXES.find(([s]) => abs >= s * 0.9999) ?? PREFIXES[PREFIXES.length - 1];
  const n = value / scale;
  return `${parseFloat(n.toPrecision(3))}${prefix}${unit}`;
}

/** "4.7k", "4k7", "1M", "220", "1 MΩ", "100uF", "10mH" → number; NaN if invalid. */
export function parseSI(text: string): number {
  // Strip a unit only as a whole, case-sensitive suffix: a case-insensitive strip would also eat the M (mega)
  // and m (milli) prefixes, turning "1M" (how 1 MΩ is shown) into 1 Ω.
  const t = text
    .trim()
    .replace(/\s*(Ω|[oO]hms?|Hz|F|H|V|A|W|s)$/, '')
    .replace(/u$|u(?=\d)/, 'µ')
    .replace(/μ/, 'µ')
    .replace(/K$|K(?=\d)/, 'k');
  const m = t.match(/^(-?\d*\.?\d+)\s*([GMkmµnp]?)(\d*)$/);
  if (!m) return NaN;
  const scale = PREFIXES.find(([, p]) => p === m[2])![0];
  const num = m[3] ? parseFloat(`${m[1]}.${m[3]}`) : parseFloat(m[1]);
  return num * scale;
}
