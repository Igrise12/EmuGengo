import { describe, expect, it } from 'vitest';
import { gba } from '../../consoles/gba.ts';
import { nds } from '../../consoles/nds.ts';
import { clampRect, dragRect, fitScale, formatPlayTime, keyLabel, keyMask, mergeRead, nextBoxSet, padMask, placeScreen, saveName, toFrame, withRegions, worthSaving } from './logic.ts';

const G = gba.size;
const gbaKeys = (held: string[], keys = gba.keys) => keyMask(new Set(held), keys, gba.buttons);
const gbaPad = (p: Parameters<typeof padMask>[0]) => padMask(p, gba.pad, gba.buttons);
const A = 1, B = 2, SELECT = 4, START = 8, RIGHT = 16, LEFT = 32, UP = 64, DOWN = 128, R = 256, L = 512;

describe('keyMask', () => {
  it('maps the default keys to KEYINPUT bits', () => {
    expect(gbaKeys(['KeyZ'])).toBe(A);
    expect(gbaKeys(['KeyX', 'Enter', 'Backslash'])).toBe(B | START | SELECT);
    expect(gbaKeys(['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'])).toBe(RIGHT | LEFT | UP | DOWN);
    expect(gbaKeys(['KeyS', 'KeyA'])).toBe(R | L);
  });

  it('ignores keys bound to panel actions and unbound keys', () => {
    expect(gbaKeys(['Space', 'Tab', 'KeyQ'])).toBe(0);
  });

  it('follows a rebinding', () => {
    expect(gbaKeys(['KeyK'], { ...gba.keys, a: 'KeyK' })).toBe(A);
    expect(gbaKeys(['KeyZ'], { ...gba.keys, a: 'KeyK' })).toBe(0);
  });
});

describe('padMask', () => {
  const pad = (pressed: number[], axes = [0, 0]) => ({
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
    axes,
  });

  it('maps standard buttons', () => {
    expect(gbaPad(pad([0]))).toBe(A);
    expect(gbaPad(pad([1, 9, 8]))).toBe(B | START | SELECT);
    expect(gbaPad(pad([4, 5]))).toBe(L | R);
    expect(gbaPad(pad([12, 15]))).toBe(UP | RIGHT);
  });

  it('reads the left stick past half travel', () => {
    expect(gbaPad(pad([], [0.9, -0.8]))).toBe(RIGHT | UP);
    expect(gbaPad(pad([], [-0.4, 0.4]))).toBe(0);
  });

  it('treats an analogue trigger past half as pressed', () => {
    const p = pad([]);
    (p.buttons[0] as { value: number }).value = 0.7;
    expect(gbaPad(p)).toBe(A);
  });
});

it('uses the running console for buttons and screen size', () => {
  const bit = (name: string) => 1 << nds.buttons.findIndex((b) => b.name === name);
  expect(keyMask(new Set(['KeyD', 'KeyC']), nds.keys, nds.buttons)).toBe(bit('x') | bit('y'));
  expect(clampRect({ x: 0, y: 300, w: 400, h: 200 }, nds.size)).toEqual({ x: 0, y: 300, w: 256, h: 84 });
  expect(fitScale(800, 800, 1, nds.size)).toBe(2);
});

describe('placeScreen', () => {
  const stage = { w: 800, h: 600 };
  const shape = { w: 256, h: 192 };

  it('draws the screen at the asked place and size, in its own shape', () => {
    expect(placeScreen({ x: 0.25, y: 0.5, w: 0.5 }, stage, shape)).toEqual({ x: 200, y: 300, w: 400, h: 300 });
  });

  it('keeps the whole screen inside the game area', () => {
    expect(placeScreen({ x: 0.9, y: 0.9, w: 0.5 }, stage, shape)).toEqual({ x: 400, y: 300, w: 400, h: 300 });
    expect(placeScreen({ x: -1, y: -1, w: 0.5 }, stage, shape)).toMatchObject({ x: 0, y: 0 });
  });

  it('shrinks a screen that the area cannot hold, and never goes below the smallest size', () => {
    expect(placeScreen({ x: 0, y: 0, w: 1 }, { w: 800, h: 300 }, shape)).toEqual({ x: 0, y: 0, w: 400, h: 300 }); // a wide, low area
    expect(placeScreen({ x: 0, y: 0, w: 0 }, stage, shape).w).toBe(64);
  });
});

describe('fitScale', () => {
  it('uses whole device pixels', () => {
    expect(fitScale(800, 600, 1, G)).toBe(3);
    expect(fitScale(480, 1000, 1, G)).toBe(2);
    expect(fitScale(800, 600, 2, G)).toBe(6);
    expect(fitScale(800, 600, 1.25, G)).toBe(4); // 1000×750 device px
  });

  it('fills the box for consoles that are not pixel art', () => {
    const ps1 = { w: 640, h: 480 };
    expect(fitScale(500, 800, 1, ps1, false)).toBeCloseTo(0.78125); // smaller than the frame: shrink, do not stick out
    expect(fitScale(1500, 900, 1, ps1, false)).toBe(1.875); // 1× would leave half the space empty
    expect(fitScale(1400, 1000, 1, ps1, false)).toBe(2); // 2.08 fits: the whole number is close enough
  });

  it('never goes below 1', () => {
    expect(fitScale(100, 50, 1, G)).toBe(1);
  });
});

describe('region maths', () => {
  const box = { left: 100, top: 50, width: 480, height: 320 };

  it('maps pointer positions into 240×160 and clamps outside points', () => {
    expect(toFrame(100, 50, box, G)).toEqual({ x: 0, y: 0 });
    expect(toFrame(340, 210, box, G)).toEqual({ x: 120, y: 80 });
    expect(toFrame(2000, -5, box, G)).toEqual({ x: 240, y: 0 });
  });

  it('builds a rectangle from a drag in any direction', () => {
    expect(dragRect({ x: 200, y: 150 }, { x: 10, y: 110 }, G)).toEqual({ x: 10, y: 110, w: 190, h: 40 });
    expect(dragRect({ x: 5, y: 5 }, { x: 5, y: 5 }, G)).toEqual({ x: 5, y: 5, w: 1, h: 1 });
    expect(dragRect({ x: 240, y: 160 }, { x: 240, y: 160 }, G)).toEqual({ x: 239, y: 159, w: 1, h: 1 });
  });

  it('clamps typed numbers to the screen', () => {
    expect(clampRect({ x: -4, y: 150, w: 500, h: 40 }, G)).toEqual({ x: 0, y: 150, w: 240, h: 10 });
    expect(clampRect({ x: NaN, y: 0, w: 0, h: 3.6 }, G)).toEqual({ x: 0, y: 0, w: 1, h: 4 });
  });
});

describe('save files', () => {
  it('builds names next to the ROM name', () => {
    expect(saveName('Gyakuten Saiban (Japan) (Rev 1).gba', 'sav')).toBe('Gyakuten Saiban (Japan) (Rev 1).sav');
    expect(saveName('game.GBA', 'state2')).toBe('game.state2');
    expect(saveName('Sub/Game.cue', 'sav')).toBe('Game.sav');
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
  it('takes a slightly different read of a longer line as the same line', () => {
    const line = { text: '「早く、姉さまを‥‥', frameHash: 'h1' };
    expect(mergeRead(line, '「早く、妹さまを‥‥', 'h2')).toBe('replace');
    expect(mergeRead({ ...line, ocrText: 'x' }, '「早く、妹さまを‥‥', 'h2')).toBe('keep');
    expect(mergeRead({ text: 'はい。', frameHash: 'h1' }, 'はい！', 'h2')).toBe('add'); // short lines must match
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

describe('box sets', () => {
  const a = { dialogue: { x: 0, y: 0, w: 5, h: 5 } }, b = { dialogue: { x: 1, y: 1, w: 5, h: 5 } }, c = { dialogue: { x: 2, y: 2, w: 1, h: 1 } };
  const rom = { id: 'r', fileName: 'g.gba', title: 'G', addedAt: 0, names: [], regions: b, boxSet: 1, boxSets: [{ name: 'Talk', regions: a }, { name: 'Menu', regions: b }] };
  it('cycles to the next set and wraps around', () => {
    expect(nextBoxSet(rom)).toEqual({ boxSet: 0, regions: a });
    expect(nextBoxSet({ ...rom, boxSet: 0, regions: a })).toEqual({ boxSet: 1, regions: b });
    expect(nextBoxSet({ ...rom, boxSets: [rom.boxSets[0]] })).toBeNull();
    expect(nextBoxSet({ ...rom, boxSets: undefined })).toBeNull();
  });
  it('changes the boxes being read in their set too', () => {
    expect(withRegions(rom, c)).toEqual({ regions: c, boxSets: [{ name: 'Talk', regions: a }, { name: 'Menu', regions: c }] });
    expect(withRegions({ ...rom, boxSets: undefined }, c)).toEqual({ regions: c });
  });
});
