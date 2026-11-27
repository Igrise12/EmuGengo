import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import type { DictEntry } from '../contracts.ts';
import { importDict } from '../dict/dict.ts';
import { analyze } from './analyze.ts';

const words: DictEntry[] = [
  { id: '1', kanji: ['証拠'], kana: ['しょうこ'], common: true, senses: [{ pos: ['n'], gloss: ['evidence', 'proof'] }] },
  { id: '2', kanji: ['見せる'], kana: ['みせる'], common: true, senses: [{ pos: ['v1', 'vt'], gloss: ['to show'] }] },
  { id: '3', kanji: [], kana: ['は'], common: true, senses: [{ pos: ['prt'], gloss: ['topic marker'] }] },
  { id: '4', kanji: ['蟻'], kana: ['あり'], common: true, senses: [{ pos: ['n'], gloss: ['ant'] }] },
];

it('analyzes a line end to end', async () => {
  const files: Record<string, unknown> = { 'meta.json': { version: 't' }, 'words.json': words, 'kanji.json': [] };
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(files[url.replace('/dict-data/', '')])));
  await importDict();

  const line = await analyze('成歩堂は証拠を見せました。', ['成歩堂']);
  expect(line.tokens.map((t) => [t.surface, t.gloss, t.formLabel])).toEqual([
    ['成歩堂', undefined, 'name'],
    ['は', undefined, 'particle'], // particles are not looked up
    ['証拠', 'evidence', 'noun'],
    ['を', undefined, 'particle'],
    ['見せ', 'to show', 'verb · past, polite'],
    ['まし', undefined, 'auxiliary'],
    ['た', undefined, 'auxiliary'],
    ['。', undefined, 'symbol'],
  ]);
  expect(line.tokens[0]).toMatchObject({ isName: true, entries: [] });
  expect(line.tokens[2].ruby).toEqual([{ text: '証拠', rt: 'しょうこ' }]);
  expect(line.grammar.map((n) => [n.id, n.span])).toEqual([
    ['wa-topic', [1, 1]],
    ['wo-object', [3, 3]],
    ['masu', [5, 5]],
    ['ta', [6, 6]],
  ]);
});

it('shows no short meaning when the best entry is another part of speech', async () => {
  const line = await analyze('異議あり！'); // dictionary imported by the test above
  expect(line.tokens[1]).toMatchObject({ surface: 'あり', gloss: undefined });
  expect(line.tokens[1].entries.map((e) => e.id)).toEqual(['4']);
});
