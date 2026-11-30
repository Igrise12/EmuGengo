import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Same fixed port as APP_PORT in src/contracts.ts: IndexedDB and Yomitan data are tied to the origin.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 38417,
    strictPort: true,
    // mGBA's threads need SharedArrayBuffer, so the page must be cross-origin isolated
    // (COEP `credentialless` also works). desktop/serve.ts must send the same pair.
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
  },
  // mgba.js finds mgba.wasm and its own pthread worker script via import.meta.url; pre-bundling would move it.
  optimizeDeps: { exclude: ['@thenick775/mgba-wasm'], include: ['tesseract.js'] },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // ONNX Runtime starts its proxy worker (and that worker's threads) from its own module's URL; in a chunk of
    // its own that module runs no app code, which would touch `document` inside the worker (MeikiOCR).
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'ort', test: /onnxruntime-web[\\/]dist[\\/]ort\.bundle\.min\.mjs/ }] } } },
  },
});
