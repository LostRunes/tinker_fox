import { memo, useMemo, useState } from 'react';
import { ALL_PARTS, CATEGORIES } from '../parts';
import { type ComponentDef, defaultProps } from '../parts/types';
import { snap } from '../geometry';
import { useStore } from '../store';

const noop = () => {};

const Thumb = memo(function Thumb({ def }: { def: ComponentDef }) {
  const part = { id: 'thumb', type: def.type, x: 0, y: 0, rot: 0 as const, props: defaultProps(def) };
  return (
    <svg viewBox={`-14 -6 ${def.width + 28} ${def.height + 12}`} preserveAspectRatio="xMidYMid meet">
      <def.Render part={part} state={{}} running={false} setProp={noop} />
    </svg>
  );
});

export function Library() {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (d: ComponentDef) =>
      !q || d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q) || d.description?.toLowerCase().includes(q);
    return CATEGORIES.map((c) => ({ category: c, parts: ALL_PARTS.filter((d) => d.category === c && match(d)) })).filter(
      (g) => g.parts.length,
    );
  }, [query]);

  const addAtCenter = (def: ComponentDef) => {
    const { view, addPart } = useStore.getState();
    const canvas = document.querySelector('.canvas')!.getBoundingClientRect();
    const wx = (canvas.width / 2 - view.x) / view.zoom;
    const wy = (canvas.height / 2 - view.y) / view.zoom;
    addPart(def.type, snap(wx - def.width / 2), snap(wy - def.height / 2));
  };

  return (
    <aside className="library">
      <input className="search" placeholder="Search components…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="library-scroll">
        {groups.map((g) => (
          <section key={g.category}>
            <h3>{g.category}</h3>
            <div className="part-grid">
              {g.parts.map((def) => (
                <button
                  key={def.type}
                  className="part-card"
                  title={def.description ? `${def.name}\n${def.description}` : def.name}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('application/x-tinkerfox-part', def.type)}
                  onClick={() => addAtCenter(def)}
                >
                  <Thumb def={def} />
                  <span>{def.name}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && <p className="muted">No components match “{query}”.</p>}
      </div>
    </aside>
  );
}
