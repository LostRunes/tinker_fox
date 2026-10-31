/** Loads an Intel HEX image into `target` (flash bytes). */
export function loadHex(source: string, target: Uint8Array) {
  let base = 0;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(':')) continue;
    const bytes = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
    const [len, hi, lo, type] = bytes;
    const data = bytes.slice(4, 4 + len);
    if (type === 0) target.set(data, base + ((hi << 8) | lo));
    else if (type === 2) base = ((data[0] << 8) | data[1]) << 4;
    else if (type === 4) base = ((data[0] << 8) | data[1]) << 16;
    else if (type === 1) break;
  }
}
