import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Same fixed port as APP_PORT in src/contracts.ts: IndexedDB and Yomitan data are tied to the origin.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { host: '127.0.0.1', port: 38417, strictPort: true },
  build: { outDir: '../dist', emptyOutDir: true },
});
