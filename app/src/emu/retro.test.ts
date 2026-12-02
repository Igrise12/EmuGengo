import { expect, it } from 'vitest';
import { packDir, unpackDir } from './retro.ts';

it('packs a save folder into one blob and back', () => {
  const files: [string, Uint8Array][] = [
    ['SAVEDATA/ULJM05855/DATA.BIN', Uint8Array.of(1, 2, 3, 0, 255)],
    ['SYSTEM/empty.ini', new Uint8Array(0)],
    ['日本語.sav', Uint8Array.of(9)],
  ];
  expect(unpackDir(packDir(files))).toEqual(files);
  expect(packDir([]).length).toBe(0);
  expect(unpackDir(new Uint8Array(0))).toEqual([]);
});
