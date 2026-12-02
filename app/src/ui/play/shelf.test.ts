import { expect, it } from 'vitest';
import type { RomMeta } from '../../contracts.ts';
import { byRecent, inTab, migrateHidden, recordFor, step, type Entry } from './shelf.ts';

const rom = (p: Partial<RomMeta>): RomMeta => ({ id: 'x', fileName: 'a.gba', title: '', addedAt: 0, names: [], ...p });

it('filters by console tab', () => {
  const list: Entry[] = [
    { system: 'gba', file: 'a.gba' },
    { system: 'psp', file: 'b.iso' },
  ];
  expect(inTab(list, 'all')).toEqual(list);
  expect(inTab(list, 'psp').map((e) => e.file)).toEqual(['b.iso']);
  expect(inTab(list, 'nds')).toEqual([]);
});

it('steps through the shelf without wrapping', () => {
  expect(step(0, -1, 3)).toBe(0);
  expect(step(1, 1, 3)).toBe(2);
  expect(step(2, 1, 3)).toBe(2);
});

it('reads hidden names saved before 0.3 as GBA games', () => {
  expect(migrateHidden(['Mother 3.gba', 'nds/Game.nds', 'ps1/Disc/Game.cue'])).toEqual(['gba/Mother 3.gba', 'nds/Game.nds', 'ps1/Disc/Game.cue']);
});

it('matches a stored record by console and file name; no console stored means GBA', () => {
  const old = rom({ id: 'g', fileName: 'x.gba' });
  const psp = rom({ id: 'p', fileName: 'x.iso', system: 'psp' });
  expect(recordFor([old, psp], 'gba', 'x.gba')).toBe(old);
  expect(recordFor([old, psp], 'nds', 'x.gba')).toBeUndefined();
  expect(recordFor([old, psp], 'psp', 'x.iso')).toBe(psp);
});

it('sorts last played first, then by title', () => {
  const list: Entry[] = [
    { system: 'gba', file: 'b', rom: rom({ title: 'B' }) },
    { system: 'gba', file: 'a', rom: rom({ title: 'A' }) },
    { system: 'nds', file: 'z', rom: rom({ title: 'Z', lastPlayedAt: 5 }) },
  ];
  expect(list.sort(byRecent).map((e) => e.file)).toEqual(['z', 'a', 'b']);
});
