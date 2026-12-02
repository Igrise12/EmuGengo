// The console registry: everything that differs between consoles lives in one ConsoleDef per file here.
import type { ConsoleDef, ConsoleSettings, Settings, SystemId } from '../contracts.ts';
import { gba } from './gba.ts';
import { nds } from './nds.ts';
import { ps1 } from './ps1.ts';
import { psp } from './psp.ts';

export const CONSOLES: Record<SystemId, ConsoleDef> = { gba, nds, ps1, psp };
export const CONSOLE_LIST = Object.values(CONSOLES);

export const consoleOf = (rom: { system?: SystemId }) => CONSOLES[rom.system ?? 'gba'];

/** The console that plays a file with this name, by its ending. */
export const consoleOfFile = (name: string) => CONSOLE_LIST.find((c) => c.exts.some((e) => name.toLowerCase().endsWith(e)));

const pick = <T,>(from: Record<string, T>, like: Record<string, unknown>) => Object.fromEntries(Object.entries(from).filter(([k]) => k in like));

/** A console's settings: its defaults, then what the user changed. */
export function consoleSettings(s: Settings, id: SystemId): ConsoleSettings {
  const def = CONSOLES[id];
  const mine = s.consoles[id] ?? {};
  // Settings saved before 0.3 kept the GBA bindings in the global maps: they still count, under newer changes.
  const old = id === 'gba' ? { keys: pick(s.keys, def.keys), pad: pick(s.pad, def.pad) } : { keys: {}, pad: {} };
  const pad = { ...def.pad, ...old.pad, ...mine.pad };
  // Pause is new in 0.3: an old binding on the pad button it defaults to keeps that button.
  if (mine.pad?.pause === undefined && Object.entries(old.pad).some(([a, b]) => a !== 'pause' && b === def.pad.pause)) pad.pause = -1;
  return { keys: { ...def.keys, ...old.keys, ...mine.keys }, pad, ocrScale: mine.ocrScale ?? def.ocrScale };
}

/** The `consoles` value with one console's settings changed, for `update({ consoles })`. */
export const withConsole = (s: Settings, id: SystemId, patch: Partial<ConsoleSettings>): Settings['consoles'] => ({ ...s.consoles, [id]: { ...s.consoles[id], ...patch } });
