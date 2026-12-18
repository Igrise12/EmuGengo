// Pure helpers for the Play screen: input masks, scaling, region maths, file names, presets.
import { alike } from '../../ocr/cer.ts';
import type { ConsoleDef, Line, Rect, Regions, RomMeta, ScreenPos, Settings, Size } from '../../contracts.ts';

/** Bit mask of the console's buttons whose bound key code is held (bit i = buttons[i]). */
export function keyMask(held: ReadonlySet<string>, keys: Record<string, string>, buttons: readonly { name: string }[]): number {
  return buttons.reduce((m, b, i) => (held.has(keys[b.name]) ? m | (1 << i) : m), 0);
}

export interface PadState {
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
}

export const padDown = (p: PadState, i: number | undefined) =>
  i !== undefined && !!p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.5);

/** Bit mask from a standard-mapping gamepad: bound buttons plus the left stick as D-pad. */
export function padMask(p: PadState, pad: Record<string, number>, buttons: readonly { name: string }[]): number {
  const [x = 0, y = 0] = p.axes;
  const stick: Record<string, boolean> = { right: x > 0.5, left: x < -0.5, down: y > 0.5, up: y < -0.5 };
  return buttons.reduce((m, b, i) => (padDown(p, pad[b.name]) || stick[b.name] ? m | (1 << i) : m), 0);
}

/**
 * Device pixels per console pixel that fit the box. `whole` (pixel art): a whole number, at least 1.
 * Otherwise a whole number when that gives up less than a fifth of the size, else the exact fit,
 * so a 640×480 picture neither stays small in a large window nor sticks out of a small one.
 */
export function fitScale(boxW: number, boxH: number, dpr: number, size: Size, whole = true): number {
  const fit = Math.min((boxW * dpr) / size.w, (boxH * dpr) / size.h);
  const n = Math.max(1, Math.floor(fit));
  return whole || (fit >= 1 && n >= fit * 0.8) ? n : fit;
}

/** Smallest width of an arranged screen in CSS pixels, so its resize handle stays in reach. */
export const SCREEN_MIN = 64;

/**
 * Where an arranged screen (RomMeta.screens) is drawn in the game area, in CSS pixels: the asked size, but
 * never larger than the area, and moved so that all of it is inside. `shape`: the screen's own size.
 */
export function placeScreen(pos: ScreenPos, stage: Size, shape: Size): Rect {
  const w = Math.min(Math.max(pos.w * stage.w, SCREEN_MIN), stage.w, (stage.h * shape.w) / shape.h);
  const h = (w * shape.h) / shape.w;
  const inside = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return { x: inside(pos.x * stage.w, stage.w - w), y: inside(pos.y * stage.h, stage.h - h), w, h };
}

/** A point in the console's frame space from a pointer position over the drawn screen. */
export function toFrame(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }, size: Size) {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));
  return { x: clamp(((clientX - box.left) / box.width) * size.w, size.w), y: clamp(((clientY - box.top) / box.height) * size.h, size.h) };
}

/** The rectangle between two drag points, at least 1×1 and inside the screen. */
export function dragRect(a: { x: number; y: number }, b: { x: number; y: number }, { w: W, h: H }: Size): Rect {
  const x = Math.min(a.x, b.x, W - 1);
  const y = Math.min(a.y, b.y, H - 1);
  return { x, y, w: Math.max(1, Math.min(Math.abs(a.x - b.x), W - x)), h: Math.max(1, Math.min(Math.abs(a.y - b.y), H - y)) };
}

/** Clamp a typed-in rectangle to the screen. */
export function clampRect(r: Rect, { w: W, h: H }: Size): Rect {
  const x = Math.min(W - 1, Math.max(0, Math.round(r.x) || 0));
  const y = Math.min(H - 1, Math.max(0, Math.round(r.y) || 0));
  return { x, y, w: Math.min(W - x, Math.max(1, Math.round(r.w) || 1)), h: Math.min(H - y, Math.max(1, Math.round(r.h) || 1)) };
}

/** The two presets of Mark the text boxes for one console. */
export const regionPresets = (def: Pick<ConsoleDef, 'size' | 'bottomBox'>): Record<'bottom' | 'whole', Regions> => ({
  // Inset from the screen edge: a box frame inside the region is read as stray characters.
  bottom: { dialogue: def.bottomBox },
  whole: { dialogue: { x: 0, y: 0, w: def.size.w, h: def.size.h } },
});

/** A rom patch that changes the boxes being read, in its box set too. */
export const withRegions = (rom: RomMeta, regions: Regions): Partial<RomMeta> => ({
  regions,
  ...(rom.boxSets && { boxSets: rom.boxSets.map((b, i) => (i === (rom.boxSet ?? 0) ? { ...b, regions } : b)) }),
});

/** A rom patch that reads the next box set (Next region), or null when the game has fewer than two. */
export function nextBoxSet(rom: RomMeta): { boxSet: number; regions: Regions } | null {
  const sets = rom.boxSets ?? [];
  if (sets.length < 2) return null;
  const i = ((rom.boxSet ?? 0) + 1) % sets.length;
  return { boxSet: i, regions: sets[i].regions };
}

/** Shown where the boxes are set when the dialogue box is one the reader searches for text lines (ocr/read.ts isWide). */
export const WIDE_NOTE = 'A box this large is searched: the reader finds the text lines anywhere inside it. A box drawn closely around the text reads faster and more exactly.';

/** `Game.gba` → `Game.sav` / `Game.state1`, `Disc/Game.cue` → `Game.sav`: saves sit flat in the console's saves/ folder. */
export const saveName = (romFile: string, ext: string) => `${romFile.split('/').pop()!.replace(/\.[^.]+$/, '')}.${ext}`;

/** Autosave state lives in slot 0; the menu's slots are 1–3. */
export const AUTOSAVE_SLOT = 0;
export const SLOTS = [1, 2, 3];

/** Shown in place of save slots and quick save for a console without save states (ConsoleDef.states). */
export const noStatesNote = (def: Pick<ConsoleDef, 'name'>) => `Save states are not available for ${def.name} yet. Save inside the game.`;

/** False for SRAM that must never replace a save on disk: empty, or every byte the same (erased). */
export function worthSaving(b: Uint8Array): boolean {
  return b.length > 0 && b.some((v) => v !== b[0]);
}

/**
 * How a new read joins the history: 'keep' (the last line already says it), 'replace' the last line
 * (keeping its id and time), or 'add' a new one. A line the user fixed is never replaced, and reading
 * its box again does not add the unfixed text after it. A read within a fifth of the last line's characters
 * (ocr/cer.ts alike) is that line read again.
 */
export function mergeRead(prev: Pick<Line, 'text' | 'frameHash' | 'ocrText'> | undefined, text: string, frameHash: string): 'keep' | 'replace' | 'add' {
  if (!prev) return 'add';
  if (prev.text === text) return 'keep';
  // Same box read again (Read text, or another OCR engine): the new read wins, unless the user fixed the line.
  if (prev.frameHash === frameHash) return prev.ocrText ? 'keep' : 'replace';
  if (prev.text.startsWith(text)) return 'keep';
  // The game pauses mid-box at punctuation, so a box is sometimes read twice: first sentence, then the whole text.
  if (!prev.ocrText && text.startsWith(prev.text)) return 'replace';
  // The same text read a little differently (a searched box is found anew on every read, so its hash differs).
  return alike(text, prev.text) ? (prev.ocrText ? 'keep' : 'replace') : 'add';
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
