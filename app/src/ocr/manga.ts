import type { OcrEngine } from '../contracts.ts';
import { ort } from './ort.ts';

const browser = typeof window !== 'undefined';

const SIZE = 224; // preprocessor_config.json
const START = 2, END = 3; // [CLS], [SEP]
// A GBA text box holds well under 100 characters; the cap stops a runaway read early.
const MAX_TOKENS = 100;

/**
 * Vocabulary ids → text: special tokens ([PAD] [UNK] [CLS] [SEP] [MASK]) dropped, `##` word-piece marks and
 * whitespace removed. The model writes an ellipsis as a run of dots of any length; Japanese text writes ……
 */
export function decode(ids: number[], vocab: string[]): string {
  return ids.filter((i) => i > 4).map((i) => vocab[i].replace(/^##/, '')).join('').replace(/\s+/g, '').replace(/[.・…]{2,}/g, '……');
}

/**
 * Cube of the geometric mean of the chosen tokens' probabilities, 0–100, so readText's cut at 50 falls at a
 * mean of 0.79. Smoke frames: dialogue 0.85–0.96; scenery the model invents Japanese for ≤ 0.68.
 * A read that never ends is invented too (repeating あ、あ、… on scenery) and gets 0.
 */
export function confidence(logProbs: number[], ended: boolean): number {
  return ended ? Math.exp((3 * logProbs.reduce((a, b) => a + b, 0)) / logProbs.length) * 100 : 0;
}

/** Luma grey (manga-ocr converts every image to grey), resized bilinearly to 224², scaled to [-1, 1]. */
export function pixels(img: ImageData): Float32Array {
  const { width: w, height: h, data } = img;
  const g = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  const out = new Float32Array(3 * SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / SIZE - 0.5)), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / SIZE - 0.5)), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
      const v = (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
      out[y * SIZE + x] = out[SIZE * SIZE + y * SIZE + x] = out[2 * SIZE * SIZE + y * SIZE + x] = v / 127.5 - 1;
    }
  }
  return out;
}

/**
 * manga-ocr (ViT encoder + character-level BERT decoder) on ONNX Runtime Web, greedy decoding. Models are
 * served at /ocr-models/manga-ocr/ in the app; Node passes the local folder. Nothing is fetched from a network.
 */
export class MangaOcrEngine implements OcrEngine {
  readonly ready: Promise<{ enc: ort.InferenceSession; dec: ort.InferenceSession; vocab: string[] }>;

  constructor({ models = '/ocr-models' }: { models?: string } = {}) {
    const dir = `${models}/manga-ocr`;
    // Node's fetch has no file: URLs; getBuiltinModule keeps node:fs out of the browser bundle.
    const text = async (path: string) => (browser ? (await fetch(path)).text() : process.getBuiltinModule('node:fs').readFileSync(path, 'utf8'));
    this.ready = Promise.all([
      ort.InferenceSession.create(`${dir}/onnx/encoder_model_quantized.onnx`),
      ort.InferenceSession.create(`${dir}/onnx/decoder_model_quantized.onnx`),
      text(`${dir}/vocab.txt`),
    ]).then(([enc, dec, v]) => ({ enc, dec, vocab: v.split('\n') }));
  }

  async read(img: ImageData): Promise<{ lines: string[]; confidence: number }> {
    const { enc, dec, vocab } = await this.ready;
    const { last_hidden_state } = await enc.run({ pixel_values: new ort.Tensor('float32', pixels(img), [1, 3, SIZE, SIZE]) });
    // ORT's proxy worker takes (detaches) input buffers, so every step sends its own copy.
    const hidden = () => new ort.Tensor('float32', (last_hidden_state.data as Float32Array).slice(), last_hidden_state.dims);
    const ids = [START], logProbs: number[] = [];
    let ended = false;
    // No KV cache in this export: each step reruns the 2-layer decoder over the whole prefix, still cheap at this length.
    while (ids.length <= MAX_TOKENS) {
      const { logits } = await dec.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]), encoder_hidden_states: hidden() });
      const n = logits.dims[2];
      const row = (logits.data as Float32Array).subarray((ids.length - 1) * n, ids.length * n);
      let best = 0, sum = 0;
      for (let i = 1; i < row.length; i++) if (row[i] > row[best]) best = i;
      for (const l of row) sum += Math.exp(l - row[best]);
      logProbs.push(-Math.log(sum));
      if ((ended = best === END)) break;
      ids.push(best);
    }
    return { lines: [decode(ids, vocab)], confidence: confidence(logProbs, ended) };
  }

  async terminate(): Promise<void> {
    const { enc, dec } = await this.ready;
    await Promise.all([enc.release(), dec.release()]);
  }
}
