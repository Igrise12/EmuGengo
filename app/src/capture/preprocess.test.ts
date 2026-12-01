import { describe, expect, it } from 'vitest';
import { binarize, otsu3, preprocess, regionHash } from './preprocess.ts';

/** RGBA image from rows of grey levels. */
const img = (rows: number[][]) => ({
  width: rows[0].length,
  height: rows.length,
  data: new Uint8ClampedArray(rows.flat().flatMap((v) => [v, v, v, 255])),
});
/** Grey value of the output pixel at (x, y). */
const at = (o: { data: Uint8ClampedArray | Uint8Array; width: number }, x: number, y: number) => o.data[(y * o.width + x) * 4];

describe('otsu3 / binarize', () => {
  it('splits a two-level image between the levels, the minority level as text', () => {
    const g = new Uint8Array([50, 50, 50, 200, 200, 200, 200, 200]);
    const [t1, t2] = otsu3(g);
    expect(t1).toBeGreaterThanOrEqual(50);
    expect(t2).toBeLessThan(200);
    expect([...binarize(g, g.length)!]).toEqual([1, 1, 1, 0, 0, 0, 0, 0]);
  });

  it('takes bright text over two background levels (translucent box)', () => {
    // 20 dark scenery + 20 box tint + 6 white text
    const g = new Uint8Array([...Array(20).fill(10), ...Array(20).fill(70), ...Array(6).fill(255)]);
    expect([...binarize(g, g.length)!].filter(Boolean).length).toBe(6);
    expect(binarize(g, g.length)![45]).toBe(1);
  });

  it('takes the glyph, not its drop shadow, even when the shadow is farther from the box colour', () => {
    // 6×6 box (110) with a light stroke (170) at x=1, y=1..3 and its dark shadow (40) one pixel right and down.
    const g = new Uint8Array(36).fill(110);
    for (const y of [1, 2, 3]) g[y * 6 + 1] = 170;
    for (const y of [2, 3, 4]) g[y * 6 + 2] = 40;
    const ink = binarize(g, 6)!;
    expect([...ink.keys()].filter((i) => ink[i])).toEqual([7, 13, 19]);
  });

  it('returns null for a flat region', () => {
    expect(binarize(new Uint8Array(9).fill(80), 3)).toBeNull();
  });
});

describe('preprocess', () => {
  const rect = { x: 0, y: 0, w: 3, h: 2 };

  it('flips light-on-dark text to dark on white', () => {
    const o = preprocess(img([[0, 255, 0], [0, 0, 0]]), rect, undefined, 1, 0)!;
    expect([at(o, 0, 0), at(o, 1, 0), at(o, 2, 0), at(o, 0, 1)]).toEqual([255, 0, 255, 255]);
  });

  it('keeps dark-on-light text dark', () => {
    const o = preprocess(img([[255, 0, 255], [255, 255, 255]]), rect, undefined, 1, 0)!;
    expect([at(o, 0, 0), at(o, 1, 0)]).toEqual([255, 0]);
  });

  it('upscales nearest-neighbour and adds a white border', () => {
    const o = preprocess(img([[0, 255, 0], [0, 0, 0]]), rect, undefined, 4, 2)!;
    expect([o.width, o.height]).toEqual([3 * 4 + 4, 2 * 4 + 4]);
    expect(at(o, 0, 0)).toBe(255); // border
    expect(at(o, 2 + 4, 2)).toBe(0); // first row of the 4×4 block of the text pixel
    expect(at(o, 2 + 7, 2 + 3)).toBe(0); // last pixel of that block
    expect(at(o, 2 + 8, 2)).toBe(255);
  });

  it('crops the rect and masks the ignore rect to white', () => {
    const f = img([
      [9, 9, 9, 9],
      [9, 0, 255, 0],
      [9, 0, 0, 255],
    ]);
    const o = preprocess(f, { x: 1, y: 1, w: 3, h: 2 }, { x: 3, y: 2, w: 1, h: 1 }, 1, 0)!;
    expect([o.width, o.height]).toEqual([3, 2]);
    expect(at(o, 1, 0)).toBe(0);
    expect(at(o, 2, 1)).toBe(255); // the masked bright pixel
  });

  it('returns null for an empty box', () => {
    expect(preprocess(img([[40, 40, 40], [40, 40, 40]]), rect)).toBeNull();
  });
});

describe('regionHash', () => {
  const regions = { dialogue: { x: 0, y: 0, w: 3, h: 2 }, ignore: { x: 2, y: 1, w: 1, h: 1 } };
  const a = regionHash(img([[255, 0, 0], [0, 0, 0]]), regions);

  it('changes when the text changes, not in the ignore rect', () => {
    expect(regionHash(img([[255, 0, 0], [0, 0, 255]]), regions)).toBe(a);
    expect(regionHash(img([[255, 0, 0], [0, 255, 0]]), regions)).not.toBe(a);
  });

  it('stays the same when only the background behind the text changes', () => {
    expect(regionHash(img([[255, 30, 0], [60, 0, 40]]), regions)).toBe(a);
  });
});
