
/** Soft radial glow used for lit LEDs. */
export function Glow({ cx, cy, r, color, intensity }: { cx: number; cy: number; r: number; color: string; intensity: number }) {
  const id = `glow-${color.replace('#', '')}`;
  return (
    <>
      <defs>
        <radialGradient id={id}>
          <stop offset="0%" stopColor={color} stopOpacity={0.9} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id})`} opacity={Math.min(1, intensity)} pointerEvents="none" />
    </>
  );
}

/** Small red badge shown when a part is being overdriven. */
export function Warning({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <g pointerEvents="all">
      <title>{text}</title>
      <circle cx={x} cy={y} r={5} fill="#e53935" stroke="#fff" strokeWidth={1} />
      <text x={x} y={y + 2.5} fontSize={7} fill="#fff" textAnchor="middle" fontWeight="bold" fontFamily="sans-serif">
        !
      </text>
    </g>
  );
}

export const LEG = '#a7adb3';
