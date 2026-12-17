import { EXAMPLES } from '../examples';
import { openProject, saveProject } from '../lib/files';
import { startSimulation, stopSimulation, useSim } from '../sim/runtime';
import { useStore } from '../store';
import { FoxLogo } from './FoxLogo';
import { useLayout } from './layout';

export async function save(saveAs = false) {
  const { project, fileName } = useStore.getState();
  try {
    const name = await saveProject(project, fileName, saveAs);
    if (name) useStore.setState({ fileName: name });
  } catch (e) {
    alert(`Could not save project: ${e instanceof Error ? e.message : e}`);
  }
}

export async function open() {
  try {
    const { project } = useStore.getState();
    if (project.parts.length && !confirm('Open a project? Unsaved changes to this circuit will be lost.')) return;
    const res = await openProject();
    if (!res) return;
    stopSimulation();
    useStore.getState().setProject(res.project, res.name);
    window.dispatchEvent(new Event('tinkerfox:fit'));
  } catch (e) {
    alert(`Could not open project: ${e instanceof Error ? e.message : e}`);
  }
}

export function loadExample(id: string) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return;
  stopSimulation();
  useStore.getState().setProject(ex.build());
  setTimeout(() => window.dispatchEvent(new Event('tinkerfox:fit')), 0);
}

export function toggleSimulation() {
  if (useSim.getState().running) stopSimulation();
  else void startSimulation();
}

function formatTime(t: number) {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export function Toolbar() {
  const running = useSim((s) => s.running);
  const compiling = useSim((s) => s.compiling);
  const speed = useSim((s) => s.speed);
  const time = useSim((s) => s.time);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const fileName = useStore((s) => s.fileName);
  const theme = useLayout((s) => s.theme);

  return (
    <header className="toolbar">
      <div className="brand">
        <FoxLogo size={30} /> TINKER FOX
      </div>
      <div className="group">
        <button
          onClick={() => {
            if (confirm('Start a new empty project? Unsaved changes will be lost.')) {
              stopSimulation();
              useStore.getState().newProject();
            }
          }}
        >
          New
        </button>
        <button onClick={open} title="Open (Ctrl+O)">Open</button>
        <button onClick={() => save()} title="Save (Ctrl+S)">Save</button>
        <select
          className="examples"
          value=""
          onChange={(e) => {
            if (e.target.value && confirm('Open this example? Unsaved changes will be lost.')) loadExample(e.target.value);
          }}
        >
          <option value="">Examples…</option>
          {EXAMPLES.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>
      </div>
      <div className="group">
        <button disabled={!canUndo} onClick={() => useStore.getState().undo()} title="Undo (Ctrl+Z)">↶</button>
        <button disabled={!canRedo} onClick={() => useStore.getState().redo()} title="Redo (Ctrl+Y)">↷</button>
      </div>
      <button className={`sim-button ${running ? 'stop' : ''}`} onClick={toggleSimulation} disabled={compiling} title="Start/stop (F5)">
        {compiling ? 'Compiling…' : running ? '■ Stop' : '▶ Start simulation'}
      </button>
      {running && (
        <span className="sim-status">
          {formatTime(time)} · <span className={speed < 0.9 ? 'warn' : ''}>{Math.round(speed * 100)}%</span>
        </span>
      )}
      <div className="spacer" />
      {fileName && <span className="muted file-name">{fileName.split(/[\\/]/).pop()}</span>}
      <button
        className="theme-toggle"
        onClick={() => useLayout.getState().set({ theme: theme === 'sticker' ? 'nightlab' : 'sticker' })}
        title="Switch theme"
      >
        {theme === 'sticker' ? '☾ Night lab' : '☀ Sticker'}
      </button>
    </header>
  );
}
