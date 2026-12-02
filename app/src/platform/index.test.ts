import { expect, it, vi } from 'vitest';
import { platform } from './index.ts';

it('browser fallback: picked files go to their console, .bin to PS1 and scph*.bin to PS1 BIOS/', async () => {
  const picked = ['a.gba', 'b.NDS', 'ff.cue', 'ff.bin', 'SCPH1001.BIN', 'notes.txt'].map((n) => new File([n], n));
  const input = { files: picked, onchange: () => {}, click: () => input.onchange() };
  vi.stubGlobal('document', { createElement: () => input });
  await platform.openGamesFolder();
  vi.unstubAllGlobals();
  expect(await platform.listRoms()).toEqual([
    { system: 'gba', name: 'a.gba', size: 5 },
    { system: 'nds', name: 'b.NDS', size: 5 },
    { system: 'ps1', name: 'ff.cue', size: 6 },
  ]);
  expect(await platform.romSize('ps1', 'BIOS/SCPH1001.BIN')).toBe(12);
  expect(await platform.romSize('ps1', 'notes.txt')).toBe(-1);
  expect(new TextDecoder().decode(await platform.readRom('ps1', 'ff.bin', 1, 2))).toBe('f.');
});
