import Editor from '@monaco-editor/react';
import './monaco';
import { getDef } from '../parts';
import { useStore } from '../store';
import { useLayout } from './layout';

export function CodeEditor() {
  const project = useStore((s) => s.project);
  const activeBoard = useStore((s) => s.activeBoard);
  const theme = useLayout((s) => s.theme);
  const boards = project.parts.filter((p) => getDef(p.type)?.board);
  const board = boards.find((b) => b.id === activeBoard) ?? boards[0];

  if (!board) {
    return (
      <div className="editor empty">
        <p>Add a microcontroller (e.g. Arduino Uno) to write code.</p>
      </div>
    );
  }
  const def = getDef(board.type)!;
  const python = def.board!.language === 'python';
  /** File extension per language: Python, plain C (SDCC boards) or an Arduino sketch. */
  const ext = (lang: string | undefined) => (lang === 'python' ? 'py' : lang === 'c' ? 'c' : 'ino');
  return (
    <div className="editor">
      <div className="editor-tabs">
        {boards.map((b) => (
          <button key={b.id} className={b.id === board.id ? 'active' : ''} onClick={() => useStore.getState().setActiveBoard(b.id)}>
            {b.id}.{ext(getDef(b.type)!.board!.language)} <span className="muted">{getDef(b.type)!.name}</span>
          </button>
        ))}
      </div>
      <Editor
        path={`${board.id}.${ext(def.board!.language)}`}
        language={python ? 'python' : def.board!.language === 'c' ? 'c' : 'cpp'}
        theme={theme === 'sticker' ? 'tf-sticker' : 'tf-night'}
        value={project.code[board.id] ?? def.board!.defaultCode}
        onChange={(v) => useStore.getState().setCode(board.id, v ?? '')}
        options={{
          fontSize: 13,
          fontFamily: "'Cascadia Code', Consolas, monospace",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 2,
        }}
      />
    </div>
  );
}
