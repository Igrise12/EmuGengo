import { describe, expect, it } from 'vitest';
import { keyChanges } from './index.ts';

describe('keyChanges', () => {
  it('maps KEYINPUT bits to mGBA button names', () => {
    expect(keyChanges(0, 0x3ff).map(([k]) => k)).toEqual([
      'a', 'b', 'select', 'start', 'right', 'left', 'up', 'down', 'r', 'l',
    ]);
  });

  it('presses new buttons, releases dropped ones, leaves held ones alone', () => {
    const A = 1, START = 8, UP = 64;
    expect(keyChanges(A | UP, A | START)).toEqual([
      ['start', true],
      ['up', false],
    ]);
    expect(keyChanges(A, A)).toEqual([]);
  });
});
