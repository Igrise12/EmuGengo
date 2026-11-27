import { expect, it } from 'vitest';
import { defaultSettings, type AnalyzedToken, type Card, type GrammarNote, type Settings } from '../../contracts.ts';
import { tokenize } from '../../nlp/tokenize.ts';
import { aidsFor, cardIndex, copyText, dictToken, grammarBox, groupWords, pickChips, readingMismatch, statusNote } from './logic.ts';

const CONTENT = ['名詞', '動詞', '形容詞', '副詞', '感動詞'];

/** Real kuromoji tokens; every content word gets a one-sense entry with its base as the kanji form. */
async function line(text: string, names: string[] = []): Promise<AnalyzedToken[]> {
  return (await tokenize(text, names)).map((t) => {
    const hit = !t.isName && CONTENT.includes(t.pos);
    const entries = hit ? [{ id: t.base, kanji: [t.base], kana: [t.reading], common: true, senses: [{ pos: ['n'], gloss: [`gloss ${t.base}`] }] }] : [];
    return { ...t, entries, gloss: hit ? `gloss ${t.base}` : undefined };
  });
}

const card = (term: string, status: Card['status'], reps = 0) => ({ term, status, srs: { reps } }) as Card;
const s = (patch: Partial<Settings> = {}) => ({ ...defaultSettings, ...patch });

it('groups a verb with its endings, stopping after て', async () => {
  expect(groupWords(await line('陸が見えたぞ！')).map((w) => [w.surface, w.content])).toEqual([
    ['陸', true],
    ['が', false],
    ['見えた', true],
    ['ぞ', false],
    ['！', false],
  ]);
  expect(groupWords(await line('証拠を見せました。')).map((w) => w.surface)).toEqual(['証拠', 'を', '見せました', '。']);
  expect(groupWords(await line('待っている')).map((w) => w.surface)).toEqual(['待って', 'いる']);
  const [w] = groupWords(await line('見えた'));
  expect([w.reading, w.romaji, w.ruby]).toEqual(['みえた', 'mieta', [{ text: '見', rt: 'み' }, { text: 'え' }, { text: 'た' }]]);
});

it('shows aids per preset and card status', async () => {
  const [riku, ga] = groupWords(await line('陸が'));
  const all = { furigana: true, romaji: false, gloss: true };
  const none = { furigana: false, romaji: false, gloss: false };
  expect(aidsFor(riku, undefined, s())).toEqual(all); // building, new word
  expect(aidsFor(riku, card('陸', 'learning'), s())).toEqual(all); // building: words being learned keep their aids
  expect(aidsFor(riku, card('陸', 'known'), s())).toEqual(none); // building: known words lose them
  expect(aidsFor(riku, card('陸', 'known'), s({ levelPreset: 'starter' }))).toEqual(all);
  expect(aidsFor(riku, card('陸', 'ignored'), s({ levelPreset: 'starter' }))).toEqual({ ...all, gloss: false });
  expect(aidsFor(riku, undefined, s({ romaji: true, furigana: false, glossUnderWords: false }))).toEqual({ furigana: false, romaji: true, gloss: false });
  expect(aidsFor(ga, undefined, s({ romaji: true }))).toEqual({ furigana: true, romaji: false, gloss: false }); // particle
  const [name] = groupWords(await line('成歩堂', ['成歩堂']));
  expect(aidsFor(name, undefined, s()).gloss).toBe(false);
});

it('picks chips for new dictionary words, once each, at most six', async () => {
  const words = groupWords(await line('成歩堂は陸と海と山と川と空と星と月を見た。陸！', ['成歩堂']));
  const index = cardIndex([card('海', 'learning'), { ...card('山', 'known'), deletedAt: 1 }]);
  expect(pickChips(words, index, new Set()).map((t) => t.base)).toEqual(['陸', '山', '川', '空', '星', '月']);
  expect(pickChips(words, index, new Set(['海'])).map((t) => t.base)).toContain('海'); // just added: "✓ in cards"
});

it('keeps one grammar note per pattern and drops easier levels', () => {
  const note = (id: string, level: string, at: number) => ({ id, level, span: [at, at] }) as GrammarNote;
  const notes = [note('ga', 'N5', 1), note('ga', 'N5', 4), note('ba', 'N4', 2), note('noni', 'N3', 3)];
  expect(grammarBox(notes).map((n) => n.id)).toEqual(['ga', 'ba', 'noni']);
  expect(grammarBox(notes, 'N4').map((n) => n.id)).toEqual(['ba', 'noni']);
  expect(grammarBox(notes, 'N1')).toEqual([]);
});

it('words the status note per state', () => {
  expect(statusNote(undefined)).toBe('No card for this word');
  expect(statusNote(card('a', 'learning'))).toBe('Card added, first review still to come');
  expect(statusNote(card('a', 'learning', 2))).toBe('Being reviewed');
  expect(statusNote(card('a', 'known'))).toBe('You know this word');
  expect(statusNote(card('a', 'ignored'))).toBe('Hidden: no meaning shown, never reviewed');
});

it('copies with and without furigana', async () => {
  const tokens = await line('陸が見えたぞ！');
  expect(copyText(tokens, false)).toBe('陸が見えたぞ！');
  expect(copyText(tokens, true)).toBe('陸(りく)が見(み)えたぞ！');
});

it('flags a dictionary reading that differs and gives cards the dictionary reading', async () => {
  const [riku] = await line('陸');
  expect(readingMismatch(riku)).toBe(false);
  expect(readingMismatch({ ...riku, entries: [{ ...riku.entries[0], kana: ['おか'] }] })).toBe(true);
  const [ari] = await line('あり');
  expect(readingMismatch({ ...ari, entries: [{ ...ari.entries[0], kanji: ['有る'], kana: ['ある'] }] })).toBe(false);
  const [mie] = await line('見えた');
  const fixed = dictToken({ ...mie, entries: [{ ...mie.entries[0], kana: ['みえる'] }] });
  expect([fixed.reading, fixed.romaji]).toEqual(['みえる', 'mieru']);
});
