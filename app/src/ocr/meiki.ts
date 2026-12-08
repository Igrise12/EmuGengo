import { ort } from './ort.ts';
import { crop } from '../capture/preprocess.ts';
import type { Img } from '../capture/png.ts';
import type { OcrEngine } from '../contracts.ts';

// Port of the model author's pipeline (github.com/rtr46/meikiocr, Apache-2.0; weights LGPL-3.0).
const DW = 320, DH = 192; // detector input
const RW = 960, RH = 32; // recogniser input
const DET_MIN = 0.4, REC_MIN = 0.1, OVERLAP = 0.3;
// The detector's boxes hug the glyphs; 2 px more each side cut smoke-frame CER from 3.7 % to 0.9 % (1 px 1.4 %, 4 px 2.3 %).
const LINE_PAD = 2;

/** Bilinear resize to w×h with OpenCV's INTER_LINEAR sampling (pixel centres, no antialiasing), as the models were trained. */
export function resize(img: Img, w: number, h: number): Img {
  const out = new Uint8ClampedArray(w * h * 4);
  const axis = (i: number, scale: number, n: number): [number, number, number] => {
    const f = Math.min(Math.max((i + 0.5) * scale - 0.5, 0), n - 1), i0 = Math.floor(f);
    return [i0, Math.min(i0 + 1, n - 1), f - i0];
  };
  for (let y = 0; y < h; y++) {
    const [y0, y1, dy] = axis(y, img.height / h, img.height);
    for (let x = 0; x < w; x++) {
      const [x0, x1, dx] = axis(x, img.width / w, img.width);
      const p = (yy: number, xx: number, c: number) => img.data[(yy * img.width + xx) * 4 + c];
      for (let c = 0; c < 4; c++)
        out[(y * w + x) * 4 + c] = (p(y0, x0, c) * (1 - dx) + p(y0, x1, c) * dx) * (1 - dy) + (p(y1, x0, c) * (1 - dx) + p(y1, x1, c) * dx) * dy;
    }
  }
  return { data: out, width: w, height: h };
}

/** [1,3,H,W] float32 in 0–1, black-padded right and bottom. BGR channel order: the reference feeds OpenCV images. */
export function toTensor(img: Img, W: number, H: number): Float32Array {
  const t = new Float32Array(3 * W * H);
  for (let y = 0; y < Math.min(img.height, H); y++)
    for (let x = 0; x < Math.min(img.width, W); x++)
      for (let c = 0; c < 3; c++) t[c * W * H + y * W + x] = img.data[(y * img.width + x) * 4 + 2 - c] / 255;
  return t;
}

/** A w×h line inside the recogniser input: height 32 with the aspect kept, narrowed to fit 960 wide. */
export function lineSize(w: number, h: number): [number, number] {
  const nw = Math.round((w * RH) / h);
  return nw > RW ? [RW, Math.round((RH * RW) / nw)] : [nw, RH];
}

export interface Char { ch: string; x1: number; x2: number; score: number }

/** Best-scoring first, drop a character overlapping a kept one by more than 30 % of its own width; left to right. */
export function dedupe(chars: Char[]): Char[] {
  const kept: Char[] = [];
  for (const c of [...chars].sort((a, b) => b.score - a.score))
    if (kept.every((k) => Math.max(0, Math.min(c.x2, k.x2) - Math.max(c.x1, k.x1)) / (c.x2 - c.x1 + 1e-6) <= OVERLAP)) kept.push(c);
  return kept.sort((a, b) => a.x1 - b.x1);
}

export interface Box { x1: number; y1: number; x2: number; y2: number }

/** Detector boxes above the threshold, LINE_PAD wider, clamped to the w×h image, whole pixels, top to bottom. */
export function lineBoxes(boxes: Float32Array, scores: Float32Array, w: number, h: number): Box[] {
  const out: Box[] = [];
  const cl = (v: number, max: number) => Math.trunc(Math.min(Math.max(v, 0), max));
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] <= DET_MIN) continue;
    const [x1, y1, x2, y2] = boxes.subarray(i * 4, i * 4 + 4);
    const b = { x1: cl(x1 - LINE_PAD, w), y1: cl(y1 - LINE_PAD, h), x2: cl(x2 + LINE_PAD, w), y2: cl(y2 + LINE_PAD, h) };
    if (b.x2 > b.x1 && b.y2 > b.y1) out.push(b);
  }
  return out.sort((a, b) => a.y1 - b.y1);
}

const sizes = (w: number, h: number) => new ort.Tensor('int64', BigInt64Array.of(BigInt(Math.round(w)), BigInt(Math.round(h))), [1, 2]);

/**
 * MeikiOCR: a text-line detector and a character recogniser trained on Japanese game screens, run with
 * ONNX Runtime's WASM backend. In the renderer ORT's proxy worker runs the models off the main thread
 * (the emulator lives there); the models come from the app's own /ocr-models/ (scripts/setup-ocr.ts).
 */
export class MeikiEngine implements OcrEngine {
  // Gets the binary text mask: it read the smoke frames at 0.9 % CER, the raw colour box at 3.3 %.
  readonly sessions: Promise<ort.InferenceSession[]>;

  constructor({ models = '/ocr-models' }: { models?: string } = {}) {
    this.sessions = Promise.all(
      ['meiki.text.detect.v0.1.320x192.onnx', 'meiki.text.rec.v0.960x32.onnx'].map((f) => ort.InferenceSession.create(`${models}/meiki/${f}`)),
    );
  }

  /** The text lines in `img`, top to bottom. Works on the game's own colours and on a whole screen (ocr/read.ts findLines). */
  async detect(img: Img): Promise<Box[]> {
    const [det] = await this.sessions;
    // Letterboxed (as meikiocr does), not stretched to 320×192 as in the model card: a dialogue box is about 5:1.
    const s = Math.min(DW / img.width, DH / img.height);
    const fitted = resize(img, Math.trunc(img.width * s), Math.trunc(img.height * s));
    // Boxes come back scaled by orig_target_sizes, so this size gives image pixels.
    const d = await det.run({ images: new ort.Tensor('float32', toTensor(fitted, DW, DH), [1, 3, DH, DW]), orig_target_sizes: sizes(DW / s, DH / s) });
    return lineBoxes(d.boxes.data as Float32Array, d.scores.data as Float32Array, img.width, img.height);
  }

  async read(img: ImageData): Promise<{ lines: string[]; confidence?: number }> {
    const [, rec] = await this.sessions;
    const lines: string[] = [], scores: number[] = [];
    for (const b of await this.detect(img)) {
      const [w, h] = lineSize(b.x2 - b.x1, b.y2 - b.y1);
      const line = resize(crop(img, { x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 }), w, h);
      const r = await rec.run({ images: new ort.Tensor('float32', toTensor(line, RW, RH), [1, 3, RH, RW]), orig_target_sizes: sizes(RW, RH) });
      const codes = r.char_codes.data as Int32Array, bx = r.boxes.data as Float32Array, sc = r.scores.data as Float32Array;
      const chars: Char[] = [];
      // Boxes are in the 960×32 input; ones starting in the padding are noise.
      for (let i = 0; i < sc.length; i++)
        if (sc[i] >= REC_MIN && bx[i * 4] < w) chars.push({ ch: String.fromCodePoint(codes[i]), x1: bx[i * 4], x2: Math.min(bx[i * 4 + 2], w), score: sc[i] });
      const kept = dedupe(chars);
      if (kept.length) lines.push(kept.map((c) => c.ch).join(''));
      scores.push(...kept.map((c) => c.score));
    }
    return { lines, confidence: scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length) * 100 : 0 };
  }

  async terminate(): Promise<void> {
    await Promise.all((await this.sessions).map((s) => s.release()));
  }
}
