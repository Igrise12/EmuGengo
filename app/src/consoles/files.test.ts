import { expect, it } from 'vitest';
import { baseName, cueTracks, folderOf, headId, titleOf } from './files.ts';

it('reads the track files of a cue sheet', () => {
  expect(cueTracks('FILE "Game (Japan).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n')).toEqual(['Game (Japan).bin']);
  const two = 'file "Game (Track 1).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\nfile "Game (Track 2).bin" BINARY\r\n  TRACK 02 AUDIO\r\n';
  expect(cueTracks(two)).toEqual(['Game (Track 1).bin', 'Game (Track 2).bin']);
});

it('makes a title from a file name', () => {
  expect(titleOf('0186 - Gyakuten Saiban - Yomigaeru Gyakuten (J)(Trashman).nds')).toBe('Gyakuten Saiban - Yomigaeru Gyakuten');
  expect(titleOf('Final Fantasy VII/Final Fantasy VII (Japan) (Disc 1).cue')).toBe('Final Fantasy VII');
});

it('gives a stable id ending in the size', async () => {
  const head = new Uint8Array([1, 2, 3]);
  const id = await headId(head, 1234);
  expect(id).toBe(await headId(new Uint8Array([1, 2, 3]), 1234));
  expect(id).toMatch(/^[0-9a-f]{40}-1234$/);
  expect(await headId(new Uint8Array([1, 2, 4]), 1234)).not.toBe(id);
});

it('splits a name into folder and file', () => {
  expect(folderOf('FF7/ff7.cue')).toBe('FF7/');
  expect(folderOf('ff7.cue')).toBe('');
  expect(baseName('FF7/ff7.cue')).toBe('ff7.cue');
  expect(baseName('ff7.cue')).toBe('ff7.cue');
});
