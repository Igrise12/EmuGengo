import { expect, it } from 'vitest';
import { decodePng, encodePng } from './png.ts';

it('round-trips RGBA and grey through PNG', async () => {
  const rgba = { width: 3, height: 2, data: new Uint8ClampedArray([...Array(24).keys()].map((i) => i * 10)) };
  expect(await decodePng(await encodePng(rgba))).toEqual(rgba);
  const g = await decodePng(await encodePng({ width: 2, height: 1, data: new Uint8Array([7, 200]) }));
  expect([...g.data]).toEqual([7, 7, 7, 255, 200, 200, 200, 255]);
});
