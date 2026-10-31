import { useEffect, useRef } from 'react';
import { BottomPanel } from './ui/BottomPanel';
import { Canvas } from './ui/Canvas';
import { CodeEditor } from './ui/CodeEditor';
import { Inspector } from './ui/Inspector';
import { Popouts } from './ui/Popouts';
import { Library } from './ui/Library';
import { Toolbar, open, save, toggleSimulation } from './ui/Toolbar';
import { useStore } from './store';
import { getDef } from './parts';
import { useLayout } from './ui/layout';
import { Splitter } from './ui/Splitter';
import { MinimizedWindow, Window } from './ui/Window';

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && !!e.target.closest('input, textarea, select, .monaco-editor');
      const mod = e.ctrlKey || e.metaKey;
      const store = useStore.getState();
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save(e.shiftKey);
      } else if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void open();
      } else if (mod && ['b', 'j', 'e'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        const layout = useLayout.getState();
        const key = ({ b: 'libraryOpen', j: 'bottomOpen', e: 'editorOpen' } as const)[e.key.toLowerCase() as 'b' | 'j' | 'e'];
        layout.set({ [key]: !layout[key] });
      } else if (e.key === 'F5') {
        e.preventDefault();
        toggleSimulation();
      } else if (typing) {
        return;
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        store.deleteSelection();
      } else if (e.key.toLowerCase() === 'r' && !mod && store.selection?.kind === 'part') {
        store.rotatePart(store.selection.id);
      } else if (e.key === 'Escape') {
        store.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  useShortcuts();
  const hasBoard = useStore((s) => s.project.parts.some((p) => getDef(p.type)?.board));
  const { editorWidth, bottomHeight, libraryOpen, editorOpen, bottomOpen, theme, set } = useLayout();
  const origin = useRef(0);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const columns = [libraryOpen ? '228px' : '40px', 'minmax(0, 1fr)'];
  if (hasBoard) columns.push(editorOpen ? `${editorWidth}px` : '40px');
  return (
    <div className="app">
      <Toolbar />
      <div className="main" style={{ gridTemplateColumns: columns.join(' ') }}>
        {libraryOpen ? (
          <Window title="PARTS.EXE" tone="mint" onMinimize={() => set({ libraryOpen: false })}>
            <Library />
          </Window>
        ) : (
          <MinimizedWindow title="PARTS" tone="mint" vertical onRestore={() => set({ libraryOpen: true })} />
        )}
        <div className="center" style={{ gridTemplateRows: `minmax(0, 1fr) ${bottomOpen ? `${bottomHeight}px` : 'auto'}` }}>
          <Window title="CIRCUIT.SIM" tone="pink" className="canvas-window">
            <div className="canvas-wrap">
              <Canvas />
              <Popouts />
              <Inspector />
            </div>
          </Window>
          <div className="bottom-wrap">
            {bottomOpen ? (
              <>
                <Splitter
                  direction="row"
                  onDrag={(d, phase) => {
                    if (phase === 'start') origin.current = bottomHeight;
                    else set({ bottomHeight: Math.min(window.innerHeight - 200, Math.max(110, origin.current - d)) });
                  }}
                />
                <Window title="SERIAL.LOG" tone="butter" onMinimize={() => set({ bottomOpen: false })}>
                  <BottomPanel />
                </Window>
              </>
            ) : (
              <MinimizedWindow title="SERIAL.LOG" tone="butter" onRestore={() => set({ bottomOpen: true })} />
            )}
          </div>
        </div>
        {hasBoard &&
          (editorOpen ? (
            <div className="editor-wrap">
              <Splitter
                direction="col"
                onDrag={(d, phase) => {
                  if (phase === 'start') origin.current = editorWidth;
                  else set({ editorWidth: Math.min(window.innerWidth - 560, Math.max(280, origin.current - d)) });
                }}
              />
              <Window title="SKETCH.INO" tone="lavender" onMinimize={() => set({ editorOpen: false })}>
                <CodeEditor />
              </Window>
            </div>
          ) : (
            <MinimizedWindow title="CODE" tone="lavender" vertical onRestore={() => set({ editorOpen: true })} />
          ))}
      </div>
    </div>
  );
}
