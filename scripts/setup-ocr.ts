// Copies Tesseract's worker, WASM cores and jpn data into app/public/tesseract/ so the app never
// fetches them from a CDN (TesseractEngine's browser defaults point here).
import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const nm = join(root, 'node_modules');
const out = join(root, 'app/public/tesseract');
await mkdir(out, { recursive: true });
const files: [string, string][] = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  // LSTM-only cores (OEM 1); the worker picks one by the CPU's WASM SIMD support.
  ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((v): [string, string] => [`tesseract.js-core/tesseract-core-${v}.wasm.js`, `tesseract-core-${v}.wasm.js`]),
  ['@tesseract.js-data/jpn/4.0.0_best_int/jpn.traineddata.gz', 'jpn.traineddata.gz'],
];
for (const [from, to] of files) await copyFile(join(nm, from), join(out, to));
console.log(`copied ${files.length} files to ${out}`);
