import Tesseract from 'tesseract.js';
import { encodePng } from '../capture/png.ts';
import type { OcrEngine } from '../contracts.ts';

/**
 * Tesseract `jpn` in its own worker (a Web Worker in the renderer, a worker thread in Node). The browser
 * defaults load worker, core and language data from the app's own /tesseract/ (scripts/setup-ocr.ts),
 * never from a CDN.
 */
export class TesseractEngine implements OcrEngine {
  readonly worker: Promise<Tesseract.Worker>;

  constructor(options: Partial<Tesseract.WorkerOptions> = { workerPath: '/tesseract/worker.min.js', corePath: '/tesseract/', langPath: '/tesseract/' }) {
    // cacheMethod 'none': the data is already local; don't copy it into the app origin's IndexedDB.
    this.worker = Tesseract.createWorker('jpn', 1, { workerBlobURL: false, cacheMethod: 'none', ...options }).then(async (w) => {
      // 6: one uniform block of text (the dialogue box).
      await w.setParameters({ tessedit_pageseg_mode: '6' as Tesseract.PSM });
      return w;
    });
  }

  async read(img: ImageData): Promise<{ lines: string[]; confidence?: number }> {
    const w = await this.worker;
    // Uint8Array PNG bytes pass straight through tesseract.js's loadImage in both browser and Node.
    const { data } = await w.recognize((await encodePng(img)) as Buffer);
    // The jpn model puts spaces between characters; Japanese text has none worth keeping.
    return { lines: data.text.split('\n').map((l) => l.replace(/\s+/g, '')).filter(Boolean), confidence: data.confidence };
  }

  async terminate(): Promise<void> {
    await (await this.worker).terminate();
  }
}
