import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { KanjiInfo, Token } from '../contracts.ts';
import { importDict, lookup, lookupKanji, type WordRecord } from './dict.ts';

const entry = (id: string, kanji: string[], kana: string[], common: boolean, pos: string[], gloss: string, extra = {}): WordRecord => ({
  id,
  kanji,
  kana,
  common,
  senses: [{ pos, gloss: [gloss] }],
  ...extra,
});

const words = [
  entry('1000010', [], ['かける'], false, ['n'], 'noun kakeru'),
  entry('1000020', ['欠ける'], ['かける'], false, ['v1', 'vi'], 'to be chipped'),
  entry('1000030', ['掛ける'], ['かける'], true, ['v1', 'vt'], 'to hang'),
  entry('1000040', ['静か'], ['しずか'], true, ['adj-na'], 'quiet'),
  entry('1000050', ['静か'], ['しずか'], true, ['n'], 'noun shizuka'),
  entry('1000060', ['射る'], ['いる'], true, ['v1'], 'to shoot'),
  entry('1000070', ['居る'], ['いる'], true, ['v1'], 'to be', { usuallyKana: true }),
  entry('1000080', ['結う'], ['ゆう', 'いう'], true, ['v5u'], 'to do up (hair)', { uncommonForms: ['いう'] }),
  entry('1000090', ['言う'], ['いう'], true, ['v5u'], 'to say'),
  entry('1000100', ['有る'], ['ある'], true, ['v5r-i'], 'to be'),
  { ...entry('1000110', ['方'], ['ほう'], true, ['n'], 'direction'), senses: [{ pos: ['n'], gloss: ['direction'] }, { pos: ['n'], gloss: ['side'] }] },
  entry('1000105', ['報'], ['ほう'], true, ['n'], 'information'),
];
const kanji: KanjiInfo[] = [{ literal: '証', meanings: ['evidence'], on: ['ショウ'], kun: ['あかし'], strokes: 12, jlpt: 2 }];

function stubDictFetch(version: string, w: WordRecord[] = words, k: KanjiInfo[] = kanji) {
  const files: Record<string, unknown> = { 'meta.json': { version }, 'words.json': w, 'kanji.json': k };
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(files[url.replace('/dict-data/', '')])));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const token = (base: string, pos: string, reading = '', posDetail = '*'): Token => ({
  surface: base, base, reading, romaji: '', pos, posDetail, conjType: '*', conjForm: '*', isName: false, ruby: [],
});

describe('import', () => {
  it('imports with progress, then skips the same version', async () => {
    const fetch = stubDictFetch('v1');
    const progress: number[][] = [];
    await importDict((n, total) => progress.push([n, total]));
    expect(progress.at(-1)).toEqual([words.length + kanji.length, words.length + kanji.length]);
    expect(fetch).toHaveBeenCalledTimes(3);

    await importDict();
    expect(fetch).toHaveBeenCalledTimes(4); // meta.json only
  });

  it('replaces the data when the version changes', async () => {
    stubDictFetch('v2', [entry('2000000', ['新'], ['しん'], true, ['n'], 'new')], []);
    await importDict();
    expect(await lookup(token('掛ける', '動詞'))).toEqual([]);
    expect((await lookup(token('新', '名詞')))[0].senses[0].gloss).toEqual(['new']);
    stubDictFetch('v3');
    await importDict();
  });
});

describe('lookup', () => {
  beforeAll(async () => {
    stubDictFetch('v4');
    await importDict();
  });

  it('ranks part-of-speech match, then common, then entry order', async () => {
    const ids = (await lookup(token('かける', '動詞'))).map((e) => e.id);
    expect(ids).toEqual(['1000030', '1000020', '1000010']);
    const asNoun = (await lookup(token('かける', '名詞'))).map((e) => e.id);
    expect(asNoun).toEqual(['1000010', '1000030', '1000020']);
  });

  it('treats a 形容動詞語幹 noun as a na-adjective', async () => {
    expect((await lookup(token('静か', '名詞', 'しずか', '形容動詞語幹')))[0].id).toBe('1000040');
    expect((await lookup(token('静か', '名詞', 'しずか', '一般')))[0].id).toBe('1000050');
  });

  it('breaks ties between kana homophones', async () => {
    expect((await lookup(token('いる', '動詞')))[0].id).toBe('1000070'); // usually written in kana
    expect((await lookup(token('射る', '動詞')))[0].id).toBe('1000060');
    expect((await lookup(token('いう', '動詞')))[0].id).toBe('1000090'); // いう is uncommon for 結う
    expect((await lookup(token('ほう', '名詞')))[0].id).toBe('1000110'); // more senses
  });

  it('reads the classical ラ変 あり as ある', async () => {
    expect((await lookup({ ...token('あり', '動詞'), conjType: 'ラ変' }))[0].id).toBe('1000100');
  });

  it('falls back to the reading', async () => {
    expect((await lookup(token('懸ける', '動詞', 'かける')))[0].id).toBe('1000030');
    expect(await lookup(token('無い語', '名詞'))).toEqual([]);
  });

  it('looks up a kanji', async () => {
    expect(await lookupKanji('証')).toEqual(kanji[0]);
    expect(await lookupKanji('无')).toBeUndefined();
  });
});
