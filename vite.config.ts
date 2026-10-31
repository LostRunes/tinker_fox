import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ESM helper without types
import { compileSketch } from './scripts/compiler.mjs';
// @ts-expect-error plain ESM helper without types
import { attachNetBridge } from './scripts/net-bridge.mjs';

// Serves POST /api/compile during browser development (Tauri uses a Rust command instead).
// (also under `vite preview`, so the production bundle can be checked in a browser).
function compileApi(): Plugin {
  const install = (server: { httpServer: unknown; middlewares: { use: (path: string, fn: (req: AsyncIterable<unknown>, res: { setHeader(k: string, v: string): void; end(s: string): void }) => void) => void } }) => {
    // WebSocket bridge to the real network for simulated Wi-Fi boards.
    if (server.httpServer) attachNetBridge(server.httpServer);
    server.middlewares.use('/api/compile', async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { code, fqbn } = JSON.parse(body);
      const result = await compileSketch(code, fqbn);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(result));
    });
  };
  return {
    name: 'tinkerfox-compile-api',
    configureServer: install,
    configurePreviewServer: install,
  };
}

/** Ships Pyodide's runtime files (Raspberry Pi boards run Python) next to the built app. */
function copyPyodide(): Plugin {
  return {
    name: 'tinkerfox-copy-pyodide',
    apply: 'build',
    writeBundle(options) {
      const out = join(options.dir ?? 'dist', 'pyodide');
      mkdirSync(out, { recursive: true });
      for (const f of ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json', 'pyodide.mjs'])
        copyFileSync(join('node_modules', 'pyodide', f), join(out, f));
    },
  };
}

const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig({
  plugins: [
    // Part definitions also load inside the simulation worker, where React Fast Refresh's
    // window-based preamble doesn't exist, so they are excluded from hot refresh.
    react({ exclude: /[\/]src[\/]parts[\/]/ }),
    compileApi(),
    copyPyodide(),
  ],
  // Pyodide loads its own runtime files; pre-bundling it breaks that.
  optimizeDeps: { exclude: ['pyodide'] },
  clearScreen: false,
  // Cross-origin isolation enables SharedArrayBuffer, which API-level boards (ESP32…) use to
  // run sketches in lockstep with the simulator.
  server: { port: 1420, strictPort: true, headers: ISOLATION, watch: { ignored: ['**/src-tauri/**', '**/tools/**', '**/platform/**'] } },
  preview: { headers: ISOLATION },
  build: { target: 'es2022', chunkSizeWarningLimit: 8000 },
  worker: { format: 'es' },
});
