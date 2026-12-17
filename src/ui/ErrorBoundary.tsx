import { Component, type ReactNode } from 'react';
import { clearAutosave, useStore } from '../store';
import { saveProject } from '../lib/files';

/**
 * Catches a crash anywhere in the app so it shows a way out instead of a blank window. Without it, a circuit
 * that can't be drawn would be autosaved and crash the app again at every launch.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Tinker Fox crashed:', error);
  }

  private retry = () => this.setState({ error: null });

  private saveCopy = async () => {
    try {
      await saveProject(useStore.getState().project, null, true);
    } catch (e) {
      alert(`Could not save: ${e instanceof Error ? e.message : e}`);
    }
  };

  private startEmpty = () => {
    if (!confirm('Start a new empty circuit? The current one is discarded (save a copy first if you need it).')) return;
    clearAutosave();
    useStore.getState().newProject();
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div style={{ padding: 32, maxWidth: 640, margin: '40px auto', fontFamily: "'Nunito', sans-serif", lineHeight: 1.5 }}>
        <h2 style={{ marginTop: 0 }}>Something went wrong</h2>
        <p>Tinker Fox hit an error while showing this circuit. Your circuit is still in memory.</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#0001', padding: 12, borderRadius: 6, fontSize: 12 }}>{error.message}</pre>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={this.retry}>Try again</button>
          <button onClick={this.saveCopy}>Save a copy of the circuit…</button>
          <button onClick={this.startEmpty}>Start a new empty circuit</button>
        </div>
      </div>
    );
  }
}
