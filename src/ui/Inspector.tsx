import { useEffect, useRef, useState } from 'react';
import { getDef } from '../parts';
import type { PropSpec } from '../parts/types';
import { formatSI, parseSI } from '../lib/units';
import { useStore } from '../store';
import { usePopouts } from './Popouts';
import { WIRE_COLORS } from './wireColors';


function NumberField({ spec, value, onChange }: { spec: Extract<PropSpec, { type: 'number' }>; value: number; onChange(v: number): void }) {
  const [text, setText] = useState(formatSI(value));
  useEffect(() => setText(formatSI(value)), [value]);
  const valid = (v: number) => isFinite(v) && (spec.min === undefined || v >= spec.min) && (spec.max === undefined || v <= spec.max);
  const commit = () => {
    if (text === formatSI(value)) return;
    const v = parseSI(text);
    if (valid(v)) onChange(v);
    else setText(formatSI(value));
  };
  // A value typed but not yet committed (no Enter/blur) is applied when the field goes away, e.g. when the
  // user clicks another part or the canvas; the field is keyed by part, so it always lands on this part.
  const pending = useRef({ text, value, onChange, valid });
  pending.current = { text, value, onChange, valid };
  useEffect(
    () => () => {
      const p = pending.current;
      const v = parseSI(p.text);
      if (p.text !== formatSI(p.value) && p.valid(v) && v !== p.value) p.onChange(v);
    },
    [],
  );
  return (
    <div className="with-unit">
      <input value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      {spec.unit && <span>{spec.unit}</span>}
    </div>
  );
}

function SendField({ placeholder, onSend }: { placeholder?: string; onSend(text: string): void }) {
  const [text, setText] = useState('');
  const send = () => {
    onSend(text);
    setText('');
  };
  return (
    <div className="with-unit">
      <input value={text} placeholder={placeholder ?? 'Type and press Enter'} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
      <button onClick={send}>Send</button>
    </div>
  );
}

export function Inspector() {
  const selection = useStore((s) => s.selection);
  const project = useStore((s) => s.project);
  if (!selection) return null;
  const store = useStore.getState();

  if (selection.kind === 'wire') {
    const wire = project.wires.find((w) => w.id === selection.id);
    if (!wire) return null;
    return (
      <div className="inspector">
        <header>Wire</header>
        <label>Colour</label>
        <div className="swatches">
          {WIRE_COLORS.map(({ name, color }, i) => (
            <button
              key={color}
              className={color === wire.color ? 'active' : ''}
              style={{ background: color }}
              onClick={() => store.setWireColor(wire.id, color)}
              title={`${name} (key ${(i + 1) % 10})`}
            />
          ))}
        </div>
        <p className="muted small">Drag the white handles to re-route; double-click the wire to add a bend.</p>
        <div className="row">
          <button className="danger" onClick={() => store.deleteSelection()}>Delete</button>
        </div>
      </div>
    );
  }

  const part = project.parts.find((p) => p.id === selection.id);
  const def = part && getDef(part.type);
  if (!part || !def) return null;
  return (
    <div className="inspector">
      <header>
        {def.name} <span className="muted">{part.id}</span>
      </header>
      {def.description && <p className="muted small">{def.description}</p>}
      {Object.entries(def.props ?? {}).map(([key, spec]) => (
        <div key={`${part.id}:${key}`} className="field">
          <label>{spec.label}</label>
          {spec.type === 'number' && <NumberField spec={spec} value={part.props[key]} onChange={(v) => useStore.getState().project.parts.some((p) => p.id === part.id) && store.setProp(part.id, key, v)} />}
          {spec.type === 'range' && (
            <div className="with-unit">
              <input
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step ?? 'any'}
                value={part.props[key]}
                onPointerDown={() => store.checkpoint()}
                onChange={(e) => store.setProp(part.id, key, parseFloat(e.target.value), false)}
              />
              <span>{spec.unit ? `${part.props[key]} ${spec.unit}` : `${Math.round(part.props[key] * 100)}%`}</span>
            </div>
          )}
          {spec.type === 'select' && (
            <select value={part.props[key]} onChange={(e) => store.setProp(part.id, key, e.target.value)}>
              {spec.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
          {spec.type === 'send' && <SendField placeholder={spec.placeholder} onSend={(text) => store.setProp(part.id, key, { text, id: Date.now() }, false)} />}
          {spec.type === 'text' && (
            <input type="text" value={part.props[key] ?? ''} placeholder={spec.placeholder} onFocus={() => store.checkpoint()} onChange={(e) => store.setProp(part.id, key, e.target.value, false)} />
          )}
          {spec.type === 'boolean' && (
            <input type="checkbox" checked={!!part.props[key]} onChange={(e) => store.setProp(part.id, key, e.target.checked)} />
          )}
        </div>
      ))}
      <div className="row">
        {def.category === 'Instruments' && (
          <button onClick={() => usePopouts.getState().toggle(part.id)} title="Show a large, movable view">⧉ Pop out</button>
        )}
        <button onClick={() => store.rotatePart(part.id)} title="Rotate (R)">⟳ Rotate</button>
        <button className="danger" onClick={() => store.deleteSelection()} title="Delete (Del)">Delete</button>
      </div>
    </div>
  );
}
