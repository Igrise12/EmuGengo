import { describe, expect, it } from 'vitest';
import type { Img } from '../capture/png.ts';
import type { OcrEngine } from '../contracts.ts';
import { findLines, isWide, readText, wideKey, type TextFinder } from './read.ts';

// 40×24 frame: noisy "scenery" everywhere, and one flat grey box at (4, 4) 32×16 holding a black line of "text".
function frame(): Img {
  const data = new Uint8ClampedArray(40 * 24 * 4);
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 40; x++) {
      const box = x >= 4 && x < 36 && y >= 4 && y < 20, text = box && y === 13 && x >= 12 && x < 24;
      const v = text ? 0 : box ? 128 : (x * 37 + y * 91) % 256;
      data.set([v, v, v, 255], (y * 40 + x) * 4);
    }
  return { data, width: 40, height: 24 };
}
const whole = { dialogue: { x: 0, y: 0, w: 40, h: 24 } };
/** Counts the black pixels it is given; "finds" the line at (12, 12)–(24, 15). */
function fake(boxes = [{ x1: 12, y1: 12, x2: 24, y2: 15 }]) {
  const seen: Img[] = [];
  const engine: TextFinder = {
    detect: async () => boxes,
    read: async (img) => {
      seen.push(img);
      let ink = 0;
      for (let i = 0; i < img.data.length; i += 4) if (!img.data[i]) ink++;
      return { lines: ['あ'.repeat(ink)] };
    },
  };
  return { engine, seen };
}

describe('isWide', () => {
  it('is half the frame or more', () => {
    expect(isWide({ x: 0, y: 0, w: 640, h: 480 }, { w: 640, h: 480 })).toBe(true);
    expect(isWide({ x: 0, y: 0, w: 256, h: 192 }, { w: 256, h: 384 })).toBe(true); // one NDS screen
    expect(isWide({ x: 32, y: 336, w: 576, h: 112 }, { w: 640, h: 480 })).toBe(false); // the PS1 bottom box
  });
});

describe('findLines', () => {
  it('gives padded lines in frame space, clamped to the frame, without those in the ignore area', async () => {
    const f = frame();
    const { engine } = fake([{ x1: 2, y1: 2, x2: 14, y2: 6 }, { x1: 20, y1: 0, x2: 30, y2: 9 }]);
    const regions = { dialogue: { x: 10, y: 10, w: 30, h: 10 }, ignore: { x: 12, y: 12, w: 14, h: 4 } };
    // The first line's centre is inside the ignore area; the second is padded by 2, and by half its height to the right.
    expect(await findLines(f, regions, engine)).toEqual([{ x: 28, y: 8, w: 12, h: 16 }]);
    // Grown outwards to the 4 px grid, so a detector box one pixel off gives the same line.
    const one = async (x1: number) => (await findLines(f, { dialogue: regions.dialogue }, fake([{ x1, y1: 3, x2: 13, y2: 6 }]).engine))[0];
    expect(await one(4)).toEqual(await one(5));
  });
});

describe('readText', () => {
  it('reads only the found lines of a wide box', async () => {
    const { engine, seen } = fake();
    const r = await readText(frame(), whole, engine, 1, async () => engine);
    // The 12 text pixels and nothing of the scenery.
    expect(r.found && r.text).toBe('あ'.repeat(12));
    expect(seen).toHaveLength(1);
    // Line 20×12 (12×3 padded, on the 4 px grid), plus the 10 px border.
    expect([seen[0].width, seen[0].height]).toEqual([40, 32]);
  });

  it('finds nothing in a wide box without text lines, and never reads the whole box', async () => {
    const { engine, seen } = fake([]);
    expect((await readText(frame(), whole, engine, 1, async () => engine)).found).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it('reads a marked box as it is, and looks for lines only when that finds no text', async () => {
    const { engine, seen } = fake();
    const marked = { dialogue: { x: 6, y: 8, w: 28, h: 10 } };
    let asked = 0;
    const finder = async () => (asked++, engine);
    expect((await readText(frame(), marked, engine, 1, finder)).found).toBe(true);
    expect([asked, seen.length]).toEqual([0, 1]);
    const blind: OcrEngine = { read: async () => ({ lines: [] }) };
    const r = await readText(frame(), marked, blind, 1, finder);
    expect([asked, r.found]).toEqual([1, false]);
  });
});

describe('wideKey', () => {
  it('is the letters read in the found lines, and empty without lines', async () => {
    const a = fake();
    a.engine.read = async () => ({ lines: ['「あ‥、', 'だ！▼'] });
    expect(await wideKey(async () => a.engine)(frame(), whole)).toBe('あだ');
    expect(await wideKey(async () => fake([]).engine)(frame(), whole)).toBe('');
  });

  it('does not look again at an equal frame, nor read again lines with the same ink', async () => {
    const a = fake();
    let found = 0;
    const detect = a.engine.detect;
    a.engine.detect = (img) => (found++, detect(img));
    const key = wideKey(async () => a.engine);
    const f = frame();
    await key(f, whole);
    await key(f, whole);
    expect([found, a.seen.length]).toEqual([1, 1]);
    f.data[0] ^= 255; // scenery moved, the text did not
    await key(f, whole);
    expect([found, a.seen.length]).toEqual([2, 1]);
    for (let x = 14; x < 18; x++) f.data.fill(128, (13 * 40 + x) * 4, (13 * 40 + x) * 4 + 3); // other text
    expect(await key(f, whole)).toBe('あ'.repeat(8));
    expect([found, a.seen.length]).toEqual([3, 2]);
  });

  it('once settled, looks at moving scenery every fourth time, and at changed text at once', async () => {
    const a = fake();
    let found = 0;
    const detect = a.engine.detect;
    a.engine.detect = (img) => (found++, detect(img));
    const key = wideKey(async () => a.engine);
    const f = frame();
    const scenery = () => (f.data[0]++, key(f, whole));
    await key(f, whole);
    await scenery();
    await scenery(); // the same key three times: settled
    expect(found).toBe(3);
    for (let i = 0; i < 4; i++) await scenery();
    expect(found).toBe(4);
    f.data[(13 * 40 + 12) * 4] ^= 1; // inside the found line
    await key(f, whole);
    expect(found).toBe(5);
  });

  it('keeps its key when the same text is read a little differently, not when the text grew', async () => {
    const a = fake();
    let text = '早く姉さまをたすけて';
    a.engine.read = async () => ({ lines: [text] });
    const key = wideKey(async () => a.engine);
    const f = frame();
    const next = (t: string) => ((text = t), (f.data[(13 * 40 + 12) * 4] ^= 1), key(f, whole)); // one text pixel changes: read again
    expect(await key(f, whole)).toBe('早く姉さまをたすけて');
    expect(await next('早く妹さまをたすけて')).toBe('早く姉さまをたすけて');
    expect(await next('早く姉さまをたすけてく')).toBe('早く姉さまをたすけてく');
    expect(await next('ここまで来てあわてる事はない')).toBe('ここまで来てあわてる事はない');
  });
});
