// Pure pixel functions (no canvas): the app and scripts/ocr-score.ts run the same code.
import type { Rect, Regions } from '../contracts.ts';
import type { Img } from './png.ts';

/** RGBA copy of `r` (clamped to the image). */
export function crop(img: Img, r: Rect): Img {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
  const w = Math.max(0, Math.min(img.width, r.x + r.w) - x0), h = Math.max(0, Math.min(img.height, r.y + r.h) - y0);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { data, width: w, height: h };
}

/**
 * Grey level = brightest channel, not luma: coloured text (the first game's green lines) stays as bright as
 * white text against the dark translucent box.
 * shortcut: saturated dark-on-light text (red on white) would vanish; per-game choice if such a game comes.
 */
export function grey(img: Img): Uint8Array {
  const g = new Uint8Array(img.width * img.height);
  for (let i = 0; i < g.length; i++) g[i] = Math.max(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
  return g;
}

/**
 * Three-class Otsu over the pixels where `skip` is unset: thresholds [t1, t2] that split the histogram into
 * dark (<= t1), mid and bright (> t2) with the largest between-class variance. Dark and bright are never
 * empty, so a two-level image gives an empty mid class. Three classes because the game's text box is
 * translucent: dark scenery and the box tint are two background levels under one text colour.
 */
export function otsu3(g: Uint8Array, skip?: Uint8Array | null): [number, number] {
  const n = new Array<number>(257).fill(0), s = new Array<number>(257).fill(0);
  g.forEach((v, i) => {
    if (skip?.[i]) return;
    n[v + 1]++;
    s[v + 1] += v;
  });
  for (let v = 1; v <= 256; v++) [n[v], s[v]] = [n[v] + n[v - 1], s[v] + s[v - 1]];
  // Class over values (a, b]: count n[b+1]-n[a+1]; maximise sum of count·mean².
  const term = (a: number, b: number) => {
    const c = n[b + 1] - n[a + 1];
    return c ? (s[b + 1] - s[a + 1]) ** 2 / c : 0;
  };
  let best = -1, t: [number, number] = [0, 0];
  for (let t1 = 0; t1 < 255; t1++) {
    if (!n[t1 + 1]) continue;
    for (let t2 = t1; t2 < 255; t2++) {
      if (n[256] === n[t2 + 1]) break;
      const v = term(-1, t1) + term(t1, t2) + term(t2, 255);
      if (v > best) [best, t] = [v, [t1, t2]];
    }
  }
  return t;
}

/**
 * 1 where a pixel is text; `w` is the image width. The largest class is the background. When that is the
 * mid class, both extremes may be text and its drop shadow (FF6, SMT2: light glyphs, dark shadow one pixel
 * right and down): the class that sits up-left of the other at least twice as often as the reverse is the
 * glyph. Otherwise (outlined text, scenery) text is the extreme whose mean is farthest from the background.
 * Null when the pixels are one flat level.
 * shortcut: a shadow or highlight up-left of the glyph would pick the wrong class; no such game seen yet.
 */
export function binarize(g: Uint8Array, w: number, skip?: Uint8Array | null): Uint8Array | null {
  const [t1, t2] = otsu3(g, skip);
  const cls = Array.from(g, (v, i) => (skip?.[i] ? -1 : v <= t1 ? 0 : v <= t2 ? 1 : 2));
  const count = [0, 0, 0], sum = [0, 0, 0];
  cls.forEach((k, i) => {
    if (k < 0) return;
    count[k]++;
    sum[k] += g[i];
  });
  if (!count[0] || !count[2]) return null;
  const bg = count.indexOf(Math.max(...count));
  const mean = (k: number) => sum[k] / count[k];
  let text = bg === 0 ? 2 : bg === 2 ? 0 : Math.abs(mean(0) - mean(1)) > Math.abs(mean(2) - mean(1)) ? 0 : 2;
  if (bg === 1) {
    // ul[k]: pixels of extreme k whose right, lower or lower-right neighbour is the other extreme.
    const ul = [0, 0, 0];
    for (let i = 0; i < cls.length - w; i++)
      if ((cls[i] === 0 || cls[i] === 2) && (i + 1) % w) // skip the last column: its right neighbour wraps
        for (const j of [i + 1, i + w, i + w + 1]) if (cls[j] === 2 - cls[i]) ul[cls[i]]++;
    if (ul[0] && ul[0] >= 2 * ul[2]) text = 0;
    else if (ul[2] && ul[2] >= 2 * ul[0]) text = 2;
  }
  return Uint8Array.from(cls, (k) => (k === text ? 1 : 0));
}

/** 1 inside `r` (given relative to `area`), 0 elsewhere; null when there is nothing to mask. */
export function maskOf(area: Rect, r?: Rect): Uint8Array | null {
  if (!r) return null;
  const m = new Uint8Array(area.w * area.h);
  for (let y = Math.max(0, r.y - area.y); y < Math.min(area.h, r.y + r.h - area.y); y++)
    for (let x = Math.max(0, r.x - area.x); x < Math.min(area.w, r.x + r.w - area.x); x++) m[y * area.w + x] = 1;
  return m;
}

// Measured on the smoke frames (scripts/ocr-score.ts): Tesseract's jpn LSTM read the 13 px font far better
// unscaled (CER 8 %) than at 2× (23 %) or 4× (39 %); it rescales lines itself, smoothing the pixel steps.
export const SCALE = 1;
export const BORDER = 10;

/**
 * Text mask (1 = ink) of region `r`, with `ignore` masked out; null when the region has no contrast.
 * With `lines` (frame space, from the text finder) only the pixels inside them count: scenery, portraits and
 * box frames around the text stay out of the threshold and come out blank.
 */
export function inkOf(frame: Img, r: Rect, ignore?: Rect, lines?: Rect[]): { ink: Uint8Array; w: number; h: number } | null {
  const c = crop(frame, r);
  const area = { ...r, w: c.width, h: c.height };
  let skip = maskOf(area, ignore);
  if (lines) {
    const keep = new Uint8Array(c.width * c.height);
    for (const l of lines) maskOf(area, l)!.forEach((v, i) => v && (keep[i] = 1));
    skip = keep.map((k, i) => (k && !skip?.[i] ? 0 : 1));
  }
  const ink = binarize(grey(c), c.width, skip);
  return ink && { ink, w: c.width, h: c.height };
}

/**
 * Region → binary RGBA image for OCR: text black on white (ignore rect white), nearest-neighbour
 * upscale, white border. Null when the region holds no text-like contrast. `lines`: see inkOf.
 */
export function preprocess(frame: Img, r: Rect, ignore?: Rect, scale = SCALE, border = BORDER, lines?: Rect[]): Img | null {
  const m = inkOf(frame, r, ignore, lines);
  if (!m) return null;
  const W = m.w * scale + 2 * border, H = m.h * scale + 2 * border;
  const out = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < m.h * scale; y++)
    for (let x = 0; x < m.w * scale; x++) {
      const p = ((y + border) * W + x + border) * 4;
      if (m.ink[Math.floor(y / scale) * m.w + Math.floor(x / scale)]) out.fill(0, p, p + 3);
    }
  return { data: out, width: W, height: H };
}

/**
 * FNV-1a over the regions' text masks, as 8 hex digits. Hashing the mask rather than the pixels keeps
 * the hash still while scenery moves behind the translucent box, and gives one hash per text.
 * `lines` narrows the dialogue box to the text lines found in it (see inkOf).
 */
export function regionHash(frame: Img, regions: Regions, lines?: Rect[]): string {
  let h = 0x811c9dc5;
  for (const r of [regions.dialogue, regions.speaker]) {
    if (!r) continue;
    const m = inkOf(frame, r, regions.ignore, r === regions.dialogue ? lines : undefined);
    for (const v of m ? m.ink : [2]) h = Math.imul(h ^ v, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
