import { describe, expect, it } from 'vitest';
import { tokenize } from '../tokenize.ts';
import rules from './grammar-rules.json' with { type: 'json' };
import { formLabel } from './labels.ts';
import { matchGrammar } from './match.ts';

const ids = async (s: string) => matchGrammar(await tokenize(s)).map((n) => n.id);

describe('grammar rules', () => {
  it('have unique ids, a level, and text', () => {
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
    for (const r of rules) {
      expect(r.level).toMatch(/^N[1-5]$/);
      expect(r.title && r.note && r.example.includes(' — ')).toBeTruthy();
    }
  });

  // Each example's Japanese half must trigger its own rule, which keeps examples and patterns honest.
  it.each(rules.map((r) => [r.id, r.example.split(' — ')[0]]))('%s matches its example %s', async (id, jp) => {
    expect(await ids(jp)).toContain(id);
  });

  it('finds the patterns in a sentence with spans', async () => {
    const tokens = await tokenize('被告人は証拠を隠していました。');
    const notes = matchGrammar(tokens);
    const byId = Object.fromEntries(notes.map((n) => [n.id, n.span]));
    expect(byId['wa-topic']).toEqual([2, 2]);
    expect(byId['wo-object']).toEqual([4, 4]);
    // いました: the window ends on い (いる's stem).
    expect(tokens.slice(byId['te-iru'][0], byId['te-iru'][1] + 1).map((t) => t.surface).join('')).toBe('隠してい');
    expect(Object.keys(byId)).toEqual(expect.arrayContaining(['masu', 'ta', 'te-form']));
  });

  it('tells particle uses apart', async () => {
    expect(await ids('高いですが、買います')).toContain('ga-but');
    expect(await ids('高いですが、買います')).not.toContain('ga-subject');
    expect(await ids('寒いから帰る')).toContain('kara-because');
    expect(await ids('寒いから帰る')).not.toContain('kara-from');
  });

  it('finds nothing in a line of symbols', async () => {
    expect(await ids('……！？')).toEqual([]);
  });
});

describe('form labels', () => {
  const label = async (s: string, i = 0) => formLabel(await tokenize(s), i);
  it.each([
    ['食べました', 'verb · past, polite'],
    ['食べませんでした', 'verb · negative, past, polite'],
    ['食べたい', 'verb · want to'],
    ['食べられる', 'verb · passive / potential'],
    ['食べて', 'verb · te-form'],
    ['行こう', 'verb · volitional'],
    ['行けば', 'verb · conditional'],
    ['食べる', 'verb · dictionary form'],
    ['起きろ', 'verb · imperative'],
    ['食べるでしょう', 'verb · dictionary form'],
    ['高かった', 'i-adjective · past'],
    ['高くない', 'i-adjective · negative'],
    ['静かでした', 'na-adjective · past, polite'],
    ['証拠', 'noun'],
  ])('%s → %s', async (s, expected) => {
    expect(await label(s)).toBe(expected);
  });

  it('labels particles and listed names', async () => {
    expect(await label('私は', 1)).toBe('particle');
    expect(formLabel(await tokenize('成歩堂です', ['成歩堂']), 0)).toBe('name');
  });
});
