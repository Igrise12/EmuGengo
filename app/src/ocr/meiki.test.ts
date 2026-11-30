import { expect, it } from 'vitest';
import type { Img } from '../capture/png.ts';
import { dedupe, lineBoxes, lineSize, resize, toTensor } from './meiki.ts';

const row = (...reds: number[]) => ({ data: new Uint8ClampedArray(reds.flatMap((r) => [r, 0, 0, 255])), width: reds.length, height: 1 });
const reds = (img: Img) => [...img.data].filter((_, i) => i % 4 === 0);

it('resizes bilinearly with OpenCV pixel-centre sampling', () => {
  expect(reds(resize(row(0, 100), 4, 1))).toEqual([0, 25, 75, 100]);
  expect(reds(resize(row(0, 40, 80, 120), 2, 1))).toEqual([20, 100]);
});

it('lays out CHW in BGR order, 0–1, black padding', () => {
  const t = toTensor({ data: new Uint8ClampedArray([51, 102, 153, 255]), width: 1, height: 1 }, 2, 1);
  expect(t).toEqual(Float32Array.of(0.6, 0, 0.4, 0, 0.2, 0));
});

it('fits a line to height 32, narrowing lines wider than 960', () => {
  expect(lineSize(232, 16)).toEqual([464, 32]);
  expect(lineSize(600, 10)).toEqual([960, 16]);
});

it('drops characters overlapping a better one by more than 30 % and reads left to right', () => {
  const c = (ch: string, x1: number, x2: number, score: number) => ({ ch, x1, x2, score });
  const kept = dedupe([c('右', 9, 20, 0.8), c('左', 0, 10, 0.9), c('重', 2, 12, 0.5)]);
  expect(kept.map((k) => k.ch).join('')).toBe('左右');
});

it('keeps confident boxes, padded, clamped and ordered top to bottom', () => {
  const boxes = Float32Array.of(5.7, 20.2, 50, 30, 0, 0, 10, 10, 1, 1.5, 120, 12);
  expect(lineBoxes(boxes, Float32Array.of(0.9, 0.3, 0.8), 100, 40)).toEqual([
    { x1: 0, y1: 0, x2: 100, y2: 14 },
    { x1: 3, y1: 18, x2: 52, y2: 32 },
  ]);
});
