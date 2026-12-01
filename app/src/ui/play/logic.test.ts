import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../contracts.ts';
import { clampRect, dragRect, fitScale, formatPlayTime, keyLabel, keyMask, mergeRead, padMask, saveName, toGba, worthSaving } from './logic.ts';

const A = 1, B = 2, SELECT = 4, START = 8, RIGHT = 16, LEFT = 32, UP = 64, DOWN = 128, R = 256, L = 512;

describe('keyMask', () => {
  it('maps the default keys to KEYINPUT bits', () => {
    const k = defaultSettings.keys;
    expect(keyMask(new Set(['KeyZ']), k)).toBe(A);
    expect(keyMask(new Set(['KeyX', 'Enter', 'Backslash']), k)).toBe(B | START | SELECT);
    expect(keyMask(new Set(['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']), k)).toBe(RIGHT | LEFT | UP | DOWN);
    expect(keyMask(new Set(['KeyS', 'KeyA']), k)).toBe(R | L);
  });

  it('ignores keys bound to panel actions and unbound keys', () => {
    expect(keyMask(new Set(['Space', 'Tab', 'KeyQ']), defaultSettings.keys)).toBe(0);
  });

  it('follows a rebinding', () => {
    expect(keyMask(new Set(['KeyK']), { ...defaultSettings.keys, a: 'KeyK' })).toBe(A);
    expect(keyMask(new Set(['KeyZ']), { ...defaultSettings.keys, a: 'KeyK' })).toBe(0);
  });
});

describe('padMask', () => {
  const pad = (pressed: number[], axes = [0, 0]) => ({
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
    axes,
  });

  it('maps standard buttons', () => {
    const p = defaultSettings.pad;
    expect(padMask(pad([0]), p)).toBe(A);
    expect(padMask(pad([1, 9, 8]), p)).toBe(B | START | SELECT);
    expect(padMask(pad([4, 5]), p)).toBe(L | R);
    expect(padMask(pad([12, 15]), p)).toBe(UP | RIGHT);
  });

  it('reads the left stick past half travel', () => {
    expect(padMask(pad([], [0.9, -0.8]), defaultSettings.pad)).toBe(RIGHT | UP);
    expect(padMask(pad([], [-0.4, 0.4]), defaultSettings.pad)).toBe(0);
  });

  it('treats an analogue trigger past half as pressed', () => {
    const p = pad([]);
    (p.buttons[0] as { value: number }).value = 0.7;
    expect(padMask(p, defaultSettings.pad)).toBe(A);
  });
});

describe('fitScale', () => {
  it('uses whole device pixels', () => {
    expect(fitScale(800, 600, 1)).toBe(3);
    expect(fitScale(480, 1000, 1)).toBe(2);
    expect(fitScale(800, 600, 2)).toBe(6);
    expect(fitScale(800, 600, 1.25)).toBe(4); // 1000×750 device px
  });

  it('never goes below 1', () => {
    expect(fitScale(100, 50, 1)).toBe(1);
  });
});

describe('region maths', () => {
  const box = { left: 100, top: 50, width: 480, height: 320 };

  it('maps pointer positions into 240×160 and clamps outside points', () => {
    expect(toGba(100, 50, box)).toEqual({ x: 0, y: 0 });
    expect(toGba(340, 210, box)).toEqual({ x: 120, y: 80 });
    expect(toGba(2000, -5, box)).toEqual({ x: 240, y: 0 });
  });

  it('builds a rectangle from a drag in any direction', () => {
    expect(dragRect({ x: 200, y: 150 }, { x: 10, y: 110 })).toEqual({ x: 10, y: 110, w: 190, h: 40 });
    expect(dragRect({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual({ x: 5, y: 5, w: 1, h: 1 });
    expect(dragRect({ x: 240, y: 160 }, { x: 240, y: 160 })).toEqual({ x: 239, y: 159, w: 1, h: 1 });
  });

  it('clamps typed numbers to the screen', () => {
    expect(clampRect({ x: -4, y: 150, w: 500, h: 40 })).toEqual({ x: 0, y: 150, w: 240, h: 10 });
    expect(clampRect({ x: NaN, y: 0, w: 0, h: 3.6 })).toEqual({ x: 0, y: 0, w: 1, h: 4 });
  });
});

describe('save files', () => {
  it('builds names next to the ROM name', () => {
    expect(saveName('Gyakuten Saiban (Japan) (Rev 1).gba', 'sav')).toBe('Gyakuten Saiban (Japan) (Rev 1).sav');
    expect(saveName('game.GBA', 'state2')).toBe('game.state2');
  });

  it('never writes empty or erased SRAM', () => {
    expect(worthSaving(new Uint8Array(0))).toBe(false);
    expect(worthSaving(new Uint8Array(32768).fill(0xff))).toBe(false);
    expect(worthSaving(new Uint8Array(32768))).toBe(false);
    expect(worthSaving(Uint8Array.of(0, 1, 0))).toBe(true);
  });
});

it('labels keys', () => {
  expect([keyLabel('KeyZ'), keyLabel('ArrowUp'), keyLabel('Digit1'), keyLabel(undefined)]).toEqual(['Z', '↑', '1', '—']);
});

describe('mergeRead', () => {
  const prev = { text: 'こんにちは。', frameHash: 'h1' };
  it('adds the first line and a different box', () => {
    expect(mergeRead(undefined, 'あ', 'h1')).toBe('add');
    expect(mergeRead(prev, 'さようなら', 'h2')).toBe('add');
  });
  it('keeps a read the last line already has', () => {
    expect(mergeRead(prev, 'こんにちは。', 'h1')).toBe('keep');
    expect(mergeRead(prev, 'こんにちは', 'h2')).toBe('keep');
  });
  it('replaces the last line when the same box is read again', () => {
    expect(mergeRead(prev, 'こんにちわ。', 'h1')).toBe('replace');
    expect(mergeRead(prev, 'こんにち', 'h1')).toBe('replace');
  });
  it('replaces a line that grew', () => {
    expect(mergeRead(prev, 'こんにちは。元気？', 'h2')).toBe('replace');
  });
  it('never replaces a line the user fixed', () => {
    const fixed = { ...prev, ocrText: 'こんにち1は。' };
    expect(mergeRead(fixed, 'こんにちわ。', 'h1')).toBe('keep');
    expect(mergeRead(fixed, 'こんにちは。元気？', 'h2')).toBe('add');
    expect(mergeRead(fixed, 'こんにち', 'h1')).toBe('keep');
  });
});

it('formats play time', () => {
  expect(formatPlayTime(0)).toBe('under a minute');
  expect(formatPlayTime(59_999)).toBe('under a minute');
  expect(formatPlayTime(12 * 60_000 + 30_000)).toBe('12 min');
  expect(formatPlayTime((3 * 60 + 5) * 60_000)).toBe('3 h 5 min');
});
