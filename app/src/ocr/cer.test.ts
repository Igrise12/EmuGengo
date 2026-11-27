import { expect, it } from 'vitest';
import { cer, editStats } from './cer.ts';

it('counts substitutions, insertions and deletions per reference character', () => {
  expect(cer('実は', '実は')).toBe(0);
  expect(cer('実ほ', '実は')).toBe(0.5);
  expect(cer('実', '実は')).toBe(0.5);
  expect(cer('実はね', '実は')).toBe(0.5);
  expect(cer('', '')).toBe(0);
  expect(cer('あ', '')).toBe(1);
});

it('ignores whitespace and line breaks', () => {
  expect(cer('実 は\n弁護士', '実は弁護士')).toBe(0);
  expect(editStats('実ほ', '実は')).toEqual({ edits: 1, length: 2 });
});

it('treats full- and half-width ASCII forms as equal', () => {
  expect(cer('なんだ!(?)', 'なんだ!(?)')).toBe(0);
});
