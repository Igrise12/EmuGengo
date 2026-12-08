// Character error rate of an OCR engine on test/frames/<game>/NN.png + NN.txt + region.json.
// usage: node scripts/ocr-score.ts [game=smoke] [engine=tesseract] [scale=1]
// Runs readText(), the same crop + preprocess + engine path the app uses.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodePng } from '../app/src/capture/png.ts';
import type { OcrEngine, Regions } from '../app/src/contracts.ts';
import { cer, editStats } from '../app/src/ocr/cer.ts';
import { readText, type TextFinder } from '../app/src/ocr/read.ts';
import { MangaOcrEngine } from '../app/src/ocr/manga.ts';
import { MeikiEngine } from '../app/src/ocr/meiki.ts';
import { TesseractEngine } from '../app/src/ocr/tesseract.ts';

const root = join(import.meta.dirname, '..');
const engines: Record<string, () => OcrEngine & { terminate(): Promise<void> }> = {
  // Node reads the language data straight from the npm package.
  tesseract: () => new TesseractEngine({ langPath: join(root, 'node_modules/@tesseract.js-data/jpn/4.0.0_best_int') }),
  // The ONNX engines read their models from the folder scripts/setup-ocr.ts fills.
  'manga-ocr': () => new MangaOcrEngine({ models: join(root, 'app/public/ocr-models') }),
  meiki: () => new MeikiEngine({ models: join(root, 'app/public/ocr-models') }),
};

const [game = 'smoke', name = 'tesseract', scaleArg = '1'] = process.argv.slice(2);
if (!engines[name]) throw new Error(`unknown engine ${name}; known: ${Object.keys(engines).join(', ')}`);
const scale = Number(scaleArg);
if (!Number.isInteger(scale) || scale < 1) throw new Error(`scale must be a whole number from 1, not ${scaleArg}`);
const dir = join(root, 'test/frames', game);
const regions: Regions = JSON.parse(await readFile(join(dir, 'region.json'), 'utf8'));
const frames = (await readdir(dir)).filter((f) => /^\d+\.png$/.test(f)).sort();
if (!frames.length) throw new Error(`no NN.png frames in ${dir}`);

const engine = engines[name]();
// As in the app: MeikiOCR finds the text lines of a wide or unreadable box, whichever engine reads them.
let finder: (TextFinder & { terminate(): Promise<void> }) | undefined;
const getFinder = async () => (finder ??= name === 'meiki' ? (engine as MeikiEngine) : (engines.meiki() as MeikiEngine));
let edits = 0, length = 0, ms = 0;
for (const f of frames) {
  const ref = (await readFile(join(dir, f.replace('.png', '.txt')), 'utf8')).trim();
  const frame = await decodePng(await readFile(join(dir, f)));
  const t = performance.now();
  const r = await readText(frame, regions, engine, scale, getFinder);
  const took = performance.now() - t;
  if (f !== frames[0]) ms += took; // the first read includes loading the model
  const out = r.found ? r.text : '';
  const s = editStats(out, ref);
  edits += s.edits;
  length += s.length;
  console.log(`${f}  CER ${(cer(out, ref) * 100).toFixed(1).padStart(5)}%  ${took.toFixed(0).padStart(5)} ms  ${r.found ? `${r.speaker ? `[${r.speaker}] ` : ''}${out}` : r.reason}`);
  console.log(`${' '.repeat(f.length)}  ref    ${ref.replace(/\s+/g, '')}`);
}
await engine.terminate();
if (finder && finder !== engine) await finder.terminate();
console.log(`\n${game} / ${name} / ${scale}×: overall CER ${((edits / length) * 100).toFixed(1)}% over ${frames.length} frames (${length} chars)` +
  (frames.length > 1 ? `, ${(ms / (frames.length - 1)).toFixed(0)} ms per read after the first` : ''));
