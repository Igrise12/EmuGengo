// Pure helpers for the Home screen (Library.tsx).
import type { RomMeta, SystemId } from '../../contracts.ts';
import { CONSOLES } from '../../consoles/index.ts';

export type Tab = 'all' | SystemId;
export type Entry = { system: SystemId; file: string; rom?: RomMeta; error?: string };

/** The key a game is hidden and selected by: `ps1/Folder/Game.cue`. */
export const entryKey = (e: { system: SystemId; file: string }) => `${e.system}/${e.file}`;

/** The stored record for a file: same console (none stored = GBA) and same file name. */
export const recordFor = (known: RomMeta[], system: SystemId, file: string) =>
  known.find((r) => (r.system ?? 'gba') === system && r.fileName === file);

export const inTab = (entries: Entry[], tab: Tab) => (tab === 'all' ? entries : entries.filter((e) => e.system === tab));

/** Last played first, then by title. */
export const byRecent = (a: Entry, b: Entry) =>
  (b.rom?.lastPlayedAt ?? 0) - (a.rom?.lastPlayedAt ?? 0) || (a.rom?.title || a.file).localeCompare(b.rom?.title || b.file);

/** Index `i` moved by `delta`, kept inside 0…length-1 (no wrapping). */
export const step = (i: number, delta: number, length: number) => Math.max(0, Math.min(length - 1, i + delta));

/** Hidden keys saved before 0.3 are bare GBA file names. */
export const migrateHidden = (keys: string[]) => keys.map((k) => (Object.keys(CONSOLES).some((s) => k.startsWith(`${s}/`)) ? k : `gba/${k}`));
