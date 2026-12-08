import { BORDER, crop, preprocess, regionHash } from '../capture/preprocess.ts';
import { encodePng, type Img } from '../capture/png.ts';
import type { OcrEngine, Rect, Regions } from '../contracts.ts';
import { alike } from './cer.ts';

export type ReadResult =
  | { found: true; text: string; speaker?: string; frameHash: string; image: Blob }
  | { found: false; reason: 'no Japanese text found'; frameHash: string };

const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

// Smoke frames: real dialogue read at confidence 66–90, scenery without a text box at 0–43.
const MIN_CONFIDENCE = 50;

/** Finds text lines in a picture: MeikiOCR (ocr/meiki.ts), whichever engine then reads them. */
export type TextFinder = OcrEngine & { detect(img: Img): Promise<{ x1: number; y1: number; x2: number; y2: number }[]> };

/**
 * A dialogue box over half the frame or more (the Whole screen preset, one whole NDS screen) is not one
 * text box: scenery fills it, so one threshold over it loses the text and its mask never holds still.
 * Such a box is searched for text lines instead.
 * shortcut: a fixed share of the frame, a loose box just under half still counts as one text box (a failed
 * read of it is searched too, but it is watched by its mask); make it a per-game switch if that bites.
 */
export const isWide = (r: Rect, frame: { w: number; h: number }) => r.w * r.h * 2 >= frame.w * frame.h;

// On Breath of Fire IV's whole screen the detector's box ended before a line's last character (‥！);
// half a line height more to the right took it in. A whole line height reached the box frame.
const LINE_PAD = 2, LINE_TAIL = 0.5;
// Scenery moving elsewhere shifts the detector's boxes by a pixel, and with them the threshold and the read
// (姉, then 妹): lines grow outwards to this grid, so most such shifts give the same line.
const GRID = 4;

/** The text lines inside the dialogue box, in frame space, top to bottom. Lines centred in the ignore area are left out. */
export async function findLines(frame: Img, regions: Regions, finder: TextFinder): Promise<Rect[]> {
  const d = regions.dialogue, ig = regions.ignore;
  const lo = (v: number) => Math.max(0, Math.floor(v / GRID) * GRID), hi = (v: number, max: number) => Math.min(max, Math.ceil(v / GRID) * GRID);
  const lines: Rect[] = [];
  for (const b of await finder.detect(crop(frame, d))) {
    const x = lo(d.x + b.x1 - LINE_PAD), y = lo(d.y + b.y1 - LINE_PAD);
    const l = { x, y, w: hi(d.x + b.x2 + LINE_PAD + LINE_TAIL * (b.y2 - b.y1), frame.width) - x, h: hi(d.y + b.y2 + LINE_PAD, frame.height) - y };
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
    if (!ig || cx < ig.x || cx >= ig.x + ig.w || cy < ig.y || cy >= ig.y + ig.h) lines.push(l);
  }
  return lines;
}

const around = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};

// A wide box is compared by its text, a detector run per check: fewer, slower checks than a marked box's
// (capture/watcher.ts), about the same wait.
export const WIDE_CHECK_MS = 250;
export const WIDE_SETTLE_CHECKS = 3;
// Once the key has settled, a check whose found lines look as before is a real look only every SLOW-th time.
const SLOW = 4;

/** True when a pixel of `r` (the whole picture when unset) differs between two pictures, or their sizes do. */
function differs(a: Img, b: Img, r: Rect = { x: 0, y: 0, w: a.width, h: a.height }): boolean {
  if (a.width !== b.width || a.height !== b.height) return true;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let i = (y * a.width + r.x) * 4; i < (y * a.width + r.x + r.w) * 4; i++) if (a.data[i] !== b.data[i]) return true;
  return false;
}

/**
 * What the watcher compares on a wide box (isWide): the letters MeikiOCR reads in the lines it finds, '' when
 * there are none. Text holds still while scenery moves, and punctuation is left out so a blinking arrow does too.
 * One per watcher, because it remembers, to run the models as little as it can (docs/architecture.md §3.2 has
 * the measurements): a frame equal to the last one looked at runs nothing; found lines holding the same ink run
 * only the detector; and once the key has settled, the detector runs on every SLOW-th check only, unless the
 * pixels of the found lines changed (the next text in the same place is seen at once, text elsewhere within a second).
 * The key also holds still when the same text is read a little differently.
 */
export function wideKey(finder: () => Promise<TextFinder>): (frame: Img, regions: Regions) => Promise<string> {
  let seen: Img | undefined, area: Rect | undefined, ink = '', key = '', steady = 0, skipped = 0;
  return async (frame, regions) => {
    const d = regions.dialogue, now = crop(frame, d);
    if (seen) {
      if (!differs(seen, now)) return key;
      const text = area && { ...area, x: area.x - d.x, y: area.y - d.y };
      if (steady >= WIDE_SETTLE_CHECKS - 1 && ++skipped % SLOW && !(text && differs(seen, now, text))) return key;
    }
    const f = await finder();
    const lines = await findLines(frame, regions, f);
    const at = lines.length ? around(lines) : undefined;
    const h = at ? regionHash(frame, { dialogue: at, ignore: regions.ignore }, lines) : '';
    const was = key;
    if (h !== ink) {
      const k = at ? (await ocr(frame, at, regions.ignore, f, 1, lines)).text.replace(/[^\p{L}\p{N}]/gu, '') : '';
      // The same text read a little differently keeps its key, or every such flicker would be a new screen to read.
      // Text that grew (a typewriter) is new.
      // shortcut: a next line within a fifth of the last one (1個 → 2個) is not read by itself, Read text reads it; compare the ink too if that bites.
      if (!key || k.startsWith(key) || !alike(k, key)) key = k;
    }
    steady = key === was ? steady + 1 : 0;
    [seen, area, ink, skipped] = [now, at, h, 0];
    return key;
  };
}

async function ocr(frame: Img, r: Rect, ignore: Rect | undefined, engine: OcrEngine, scale: number, lines?: Rect[]): Promise<{ text: string; confidence: number }> {
  const img = preprocess(frame, r, ignore, scale, BORDER, lines);
  if (!img) return { text: '', confidence: 0 };
  const { lines: read, confidence = 100 } = await engine.read(img as ImageData);
  // Box line breaks are layout, not sentence breaks.
  return { text: read.join(''), confidence };
}

/**
 * Reads one frame's dialogue (and speaker) text; `scale` enlarges the box before OCR. The caller builds the Line from the result.
 * With `finder`, a wide box (isWide) is searched for text lines and only those are read; a box that reads as
 * no text (a portrait or a frame inside it spoils the threshold) is searched too.
 */
export async function readText(frame: Img, regions: Regions, engine: OcrEngine, scale = 1, finder?: () => Promise<TextFinder>): Promise<ReadResult> {
  const good = (o: { text: string; confidence: number }) => JAPANESE.test(o.text) && o.confidence >= MIN_CONFIDENCE;
  let area = regions.dialogue, lines: Rect[] | undefined;
  let d = finder && isWide(area, { w: frame.width, h: frame.height }) ? null : await ocr(frame, area, regions.ignore, engine, scale);
  if (finder && !(d && good(d))) {
    const found = await findLines(frame, regions, await finder());
    if (found.length) d = await ocr(frame, (area = around(found)), regions.ignore, engine, scale, (lines = found));
  }
  // Of the text lines when they were searched for, so the same text gives the same hash whatever moves around it.
  const frameHash = regionHash(frame, { ...regions, dialogue: area }, lines);
  if (!d || !good(d)) return { found: false, reason: 'no Japanese text found', frameHash };
  const sp = regions.speaker && (await ocr(frame, regions.speaker, regions.ignore, engine, scale));
  const speaker = sp && sp.confidence >= MIN_CONFIDENCE ? sp.text : '';
  // Crop of dialogue + speaker together, for cards that show the original screen.
  const box = around([area, regions.speaker ?? area]);
  const image = new Blob([(await encodePng(crop(frame, box))) as Uint8Array<ArrayBuffer>], { type: 'image/png' });
  return { found: true, text: d.text, ...(JAPANESE.test(speaker) && { speaker }), frameHash, image };
}
