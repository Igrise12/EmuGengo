import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../capture/png.ts';
import type { Regions } from '../contracts.ts';
import { confidence, decode, MangaOcrEngine } from './manga.ts';
import { readText } from './read.ts';

const vocab = ['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]', 'あ', '##い', ' ', '.', '…', '・', '。'];

describe('decode', () => {
  it('drops special tokens, ## marks and spaces', () => {
    expect(decode([2, 5, 6, 7, 1, 5, 3, 0], vocab)).toBe('あいあ');
  });
  it('writes a run of dots as ……', () => {
    expect(decode([5, 8, 8, 8, 5, 9, 9, 9, 5, 10, 10, 5, 8, 11], vocab)).toBe('あ……あ……あ……あ.。');
  });
});

describe('confidence', () => {
  it('is the cubed geometric mean of the token probabilities', () => {
    expect(confidence([Math.log(0.9), Math.log(0.9)], true)).toBeCloseTo(72.9);
  });
  it('is 0 for a read that hit the length cap', () => {
    expect(confidence([0, 0], false)).toBe(0);
  });
});

const root = join(import.meta.dirname, '../../..');
const models = join(root, 'app/public/ocr-models');
const frame = async (n: string) => decodePng(await readFile(join(root, 'test/frames/smoke', `${n}.png`)));
const box = (x: number, y: number): Regions => ({ dialogue: { x, y, w: 232, h: 44 } });

// Needs the model files from `npm run setup:ocr`.
describe.skipIf(!existsSync(join(models, 'manga-ocr/vocab.txt')))('MangaOcrEngine', () => {
  it('reads dialogue and finds no text in scenery', { timeout: 120_000 }, async () => {
    const engine = new MangaOcrEngine({ models });
    try {
      const text = await readText(await frame('08'), box(4, 114), engine);
      expect(text.found && text.text).toBe('ある意味、ヤツのおかげ、みたいなところがあるんです。');
      // Scenery where the model invents Japanese: ありがとうございます。, あ、ああ……, and an endless あ、あ、…
      for (const [n, x, y] of [['04', 0, 25], ['03', 0, 25], ['06', 0, 0]] as const) {
        expect((await readText(await frame(n), box(x, y), engine)).found).toBe(false);
      }
    } finally {
      await engine.terminate();
    }
  });
});
