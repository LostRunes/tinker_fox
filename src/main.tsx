import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import '@fontsource/pixelify-sans/500.css';
import '@fontsource/pixelify-sans/700.css';
import '@fontsource/vt323/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/800.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Dev aid: open with #autostart to begin simulating immediately (used for headless checks);
// #example=<id> opens a built-in example first; #theme=<name> switches theme.
if (import.meta.env.DEV && /autostart|example=|theme=/.test(location.hash)) {
  const example = location.hash.match(/example=([\w-]+)/)?.[1];
  void Promise.all([import('./sim/runtime'), import('./ui/Toolbar')]).then(([sim, toolbar]) => {
    if (example) toolbar.loadExample(example);
    const theme = location.hash.match(/theme=(\w+)/)?.[1];
    if (theme === 'sticker' || theme === 'nightlab') void import('./ui/layout').then((m) => m.useLayout.getState().set({ theme }));
    const popout = location.hash.match(/popout=([\w-]+)/)?.[1];
    if (popout) void import('./ui/Popouts').then((m) => m.usePopouts.getState().toggle(popout));
    if (location.hash.includes('autostart')) setTimeout(() => sim.startSimulation(), 500);
  });
}

// Automation handle for end-to-end checks of the packaged app (scripts/e2e-desktop.mjs drives it over the
// WebView's DevTools port).
void Promise.all([import('./store'), import('./sim/runtime'), import('./ui/Toolbar')]).then(([store, sim, toolbar]) => {
  (window as unknown as { __tinkerfox: unknown }).__tinkerfox = {
    useStore: store.useStore,
    useSim: sim.useSim,
    start: sim.startSimulation,
    stop: sim.stopSimulation,
    sendSerial: sim.sendSerial,
    loadExample: toolbar.loadExample,
  };
});
