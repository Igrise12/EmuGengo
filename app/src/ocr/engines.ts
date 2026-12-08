import type { OcrEngine, OcrEngineId } from '../contracts.ts';
import type { TextFinder } from './read.ts';
import { TesseractEngine } from './tesseract.ts';

// The ONNX engines are imported on first use: their runtime is large and most sessions use one engine.
// Each waits for its model to load, so a missing file fails here (and is retried) rather than on every read.
const make: Record<OcrEngineId, () => Promise<OcrEngine>> = {
  tesseract: async () => {
    const e = new TesseractEngine();
    await e.worker;
    return e;
  },
  'manga-ocr': async () => {
    const e = new (await import('./manga.ts')).MangaOcrEngine();
    await e.ready;
    return e;
  },
  meiki: async () => {
    const e = new (await import('./meiki.ts')).MeikiEngine();
    await e.sessions;
    return e;
  },
};

const made = new Map<OcrEngineId, Promise<OcrEngine>>();

/** One engine per id for the app's lifetime, created and loaded on first use. A failed start is retried on the next call. */
export function getEngine(id: OcrEngineId): Promise<OcrEngine> {
  let e = made.get(id);
  if (!e) {
    e = make[id]();
    made.set(id, e);
    e.catch(() => made.delete(id));
  }
  return e;
}

/** MeikiOCR as the text finder (ocr/read.ts), whichever engine reads: the same instance as the engine. */
export const getFinder = () => getEngine('meiki') as Promise<TextFinder>;
