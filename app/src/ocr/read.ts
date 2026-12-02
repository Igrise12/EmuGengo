import { crop, preprocess, regionHash } from '../capture/preprocess.ts';
import { encodePng, type Img } from '../capture/png.ts';
import type { OcrEngine, Rect, Regions } from '../contracts.ts';

export type ReadResult =
  | { found: true; text: string; speaker?: string; frameHash: string; image: Blob }
  | { found: false; reason: 'no Japanese text found'; frameHash: string };

const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

// Smoke frames: real dialogue read at confidence 66–90, scenery without a text box at 0–43.
const MIN_CONFIDENCE = 50;

async function ocr(frame: Img, r: Rect, ignore: Rect | undefined, engine: OcrEngine, scale: number): Promise<{ text: string; confidence: number }> {
  const img = preprocess(frame, r, ignore, scale);
  if (!img) return { text: '', confidence: 0 };
  const { lines, confidence = 100 } = await engine.read(img as ImageData);
  // Box line breaks are layout, not sentence breaks.
  return { text: lines.join(''), confidence };
}

/** Reads one frame's dialogue (and speaker) text; `scale` enlarges the box before OCR. The caller builds the Line from the result. */
export async function readText(frame: Img, regions: Regions, engine: OcrEngine, scale = 1): Promise<ReadResult> {
  const frameHash = regionHash(frame, regions);
  const { text, confidence } = await ocr(frame, regions.dialogue, regions.ignore, engine, scale);
  if (!JAPANESE.test(text) || confidence < MIN_CONFIDENCE) return { found: false, reason: 'no Japanese text found', frameHash };
  const sp = regions.speaker && (await ocr(frame, regions.speaker, regions.ignore, engine, scale));
  const speaker = sp && sp.confidence >= MIN_CONFIDENCE ? sp.text : '';
  // Crop of dialogue + speaker together, for cards that show the original screen.
  const rs = [regions.dialogue, regions.speaker ?? regions.dialogue];
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  const box = { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
  const image = new Blob([(await encodePng(crop(frame, box))) as Uint8Array<ArrayBuffer>], { type: 'image/png' });
  return { found: true, text, ...(JAPANESE.test(speaker) && { speaker }), frameHash, image };
}
