import { useRef } from 'react';

/** Drag handle; reports the pointer delta since the drag started. */
export function Splitter({ direction, onDrag }: { direction: 'col' | 'row'; onDrag(delta: number, phase: 'start' | 'move'): void }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className={`splitter ${direction}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = direction === 'col' ? e.clientX : e.clientY;
        onDrag(0, 'start');
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        onDrag((direction === 'col' ? e.clientX : e.clientY) - start.current, 'move');
      }}
      onPointerUp={() => (start.current = null)}
    />
  );
}
