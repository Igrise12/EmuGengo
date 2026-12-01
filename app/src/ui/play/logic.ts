// Pure helpers for the Play screen: input masks, scaling, region maths, file names, presets.
import type { Line, Rect, Regions, Settings } from '../../contracts.ts';

export const W = 240;
export const H = 160;

/** GBA KEYINPUT bit order (bit 0 = A). */
export const GBA_BUTTONS = ['a', 'b', 'select', 'start', 'right', 'left', 'up', 'down', 'r', 'l'] as const;

/** Bit mask of the GBA buttons whose bound key code is held. */
export function keyMask(held: ReadonlySet<string>, keys: Record<string, string>): number {
  return GBA_BUTTONS.reduce((m, b, i) => (held.has(keys[b]) ? m | (1 << i) : m), 0);
}

export interface PadState {
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
}

export const padDown = (p: PadState, i: number | undefined) =>
  i !== undefined && !!p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.5);

/** Bit mask from a standard-mapping gamepad: bound buttons plus the left stick as D-pad. */
export function padMask(p: PadState, pad: Record<string, number>): number {
  const [x = 0, y = 0] = p.axes;
  const stick: Record<string, boolean> = { right: x > 0.5, left: x < -0.5, down: y > 0.5, up: y < -0.5 };
  return GBA_BUTTONS.reduce((m, b, i) => (padDown(p, pad[b]) || stick[b] ? m | (1 << i) : m), 0);
}

/** Largest whole number of device pixels per GBA pixel that fits the box (at least 1). */
export function fitScale(boxW: number, boxH: number, dpr: number): number {
  return Math.max(1, Math.floor(Math.min((boxW * dpr) / W, (boxH * dpr) / H)));
}

/** A point in GBA pixel space from a pointer position over the drawn screen. */
export function toGba(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }) {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));
  return { x: clamp(((clientX - box.left) / box.width) * W, W), y: clamp(((clientY - box.top) / box.height) * H, H) };
}

/** The rectangle between two drag points, at least 1×1 and inside the screen. */
export function dragRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  const x = Math.min(a.x, b.x, W - 1);
  const y = Math.min(a.y, b.y, H - 1);
  return { x, y, w: Math.max(1, Math.min(Math.abs(a.x - b.x), W - x)), h: Math.max(1, Math.min(Math.abs(a.y - b.y), H - y)) };
}

/** Clamp a typed-in rectangle to the screen. */
export function clampRect(r: Rect): Rect {
  const x = Math.min(W - 1, Math.max(0, Math.round(r.x) || 0));
  const y = Math.min(H - 1, Math.max(0, Math.round(r.y) || 0));
  return { x, y, w: Math.min(W - x, Math.max(1, Math.round(r.w) || 1)), h: Math.min(H - y, Math.max(1, Math.round(r.h) || 1)) };
}

export const REGION_PRESETS: Record<'bottom' | 'whole', Regions> = {
  // The lower 3/10 of the screen: where most GBA games put their dialogue box.
  // Inset from the screen edge: a box frame inside the region is read as stray characters.
  bottom: { dialogue: { x: 4, y: 114, w: 232, h: 44 } },
  whole: { dialogue: { x: 0, y: 0, w: 240, h: 160 } },
};

/** `Game.gba` → `Game.sav` / `Game.state1`: the name other emulators use for the battery save. */
export const saveName = (romFile: string, ext: string) => `${romFile.replace(/\.gba$/i, '')}.${ext}`;

/** Autosave state lives in slot 0; the menu's slots are 1–3. */
export const AUTOSAVE_SLOT = 0;
export const SLOTS = [1, 2, 3];

/** False for SRAM that must never replace a save on disk: empty, or every byte the same (erased). */
export function worthSaving(b: Uint8Array): boolean {
  return b.length > 0 && b.some((v) => v !== b[0]);
}

/**
 * How a new read joins the history: 'keep' (the last line already says it), 'replace' the last line
 * (keeping its id and time), or 'add' a new one. A line the user fixed is never replaced, and reading
 * its box again does not add the unfixed text after it.
 */
export function mergeRead(prev: Pick<Line, 'text' | 'frameHash' | 'ocrText'> | undefined, text: string, frameHash: string): 'keep' | 'replace' | 'add' {
  if (!prev) return 'add';
  if (prev.text === text) return 'keep';
  // Same box read again (Read text, or another OCR engine): the new read wins, unless the user fixed the line.
  if (prev.frameHash === frameHash) return prev.ocrText ? 'keep' : 'replace';
  if (prev.text.startsWith(text)) return 'keep';
  // The game pauses mid-box at punctuation, so a box is sometimes read twice: first sentence, then the whole text.
  return !prev.ocrText && text.startsWith(prev.text) ? 'replace' : 'add';
}

export type LevelPreset =Exclude<Settings['levelPreset'], 'custom'>;

/** Which aids each preset turns on. "New words" scoping comes from `levelPreset` itself (Text tab). */
export const LEVEL_PRESETS: Record<LevelPreset, { label: string; help: string; furigana: boolean; glossUnderWords: boolean }> = {
  starter: { label: 'All words', help: 'Furigana and meanings on every word', furigana: true, glossUnderWords: true },
  building: { label: 'New words', help: 'Furigana and meanings on words you have not marked Known', furigana: true, glossUnderWords: true },
  reading: { label: 'Furigana only', help: 'Furigana on words you have not marked Known, no meanings', furigana: true, glossUnderWords: false },
  immersion: { label: 'No help', help: 'No furigana, no meanings', furigana: false, glossUnderWords: false },
};

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backslash: '\\', Space: 'Space',
  Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', ShiftLeft: 'Shift', ShiftRight: 'Right Shift',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`',
};

/** Short label for a KeyboardEvent.code: KeyZ → Z, Digit1 → 1, ArrowUp → ↑. */
export const keyLabel = (code: string | undefined) =>
  !code ? '—' : (KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num '));

/** Play time for the library card: "under a minute", "12 min", "3 h 5 min". */
export function formatPlayTime(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'under a minute';
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}
