import 'fake-indexeddb/auto';
import { State } from 'ts-fsrs';
import { expect, test } from 'vitest';
import type { AnalyzedToken, Card } from '../contracts.ts';
import { defaultSettings } from '../contracts.ts';
import { openDb } from '../store/db.ts';
import { allCards, cardReviewLogs, getCard, putCard, saveSettings } from '../store/stores.ts';
import { addSentence, addWord, applyQuizResults, deleteCard, editCard, findCard, setStatus, setSuspended } from './cards.ts';
import { reviewQueue, queueCounts, sortCards } from './queue.ts';
import { gradeCard, newSrs, previewGrades, undoLastGrade } from './srs.ts';

let n = 0;
const fresh = () => openDb(`cards-${n++}`);
const NOW = new Date(2026, 10, 28, 12).getTime();

const tok = (base: string, reading: string, gloss: string, pos = '名詞'): AnalyzedToken => ({
  surface: base,
  base,
  reading,
  romaji: '',
  pos,
  posDetail: '',
  conjType: '',
  conjForm: '',
  isName: false,
  ruby: [],
  entries: [],
  gloss,
});

test('a word card takes the token fields and cuts the meaning to 200 characters', async () => {
  const db = await fresh();
  const c = await addWord(db, tok('見える', 'みえる', 'x'.repeat(300), '動詞'), 'rom', { text: 'りくが見えた' }, 'learning', NOW);
  expect(c).toMatchObject({ kind: 'word', term: '見える', reading: 'みえる', pos: '動詞', romId: 'rom', status: 'learning' });
  expect(c.meaning).toHaveLength(200);
  expect(c.context).toEqual({ text: 'りくが見えた' });
  expect(c.nextReviewAt).toBe(NOW);
  expect(c.srs.state).toBe(State.New);
});

test('adding an existing term (katakana / width variant) updates the card instead of adding one', async () => {
  const db = await fresh();
  const a = await addWord(db, tok('ポケモン', 'ぽけもん', 'pocket monster'), 'rom1', { text: 'one' }, 'learning', NOW);
  await editCard(db, a.id, { meaning: 'my meaning' }, NOW);
  await deleteCard(db, a.id, NOW);
  const b = await addWord(db, tok(' ぽけもん ', 'ぽけもん', 'other'), 'rom2', { text: 'two' }, 'learning', NOW + 1);
  expect(b.id).toBe(a.id);
  expect(b).toMatchObject({ meaning: 'my meaning', romId: 'rom2', context: { text: 'two' }, deletedAt: undefined });
  expect(await allCards(db)).toHaveLength(1);
  expect((await findCard(db, 'ﾎﾟｹﾓﾝ'))?.id).toBe(a.id);
});

test('a sentence card keeps the line, screenshot and note', async () => {
  const db = await fresh();
  const image = new Blob([new Uint8Array([1])], { type: 'image/png' });
  const c = await addSentence(
    db,
    { id: 'rom/1', romId: 'rom', at: 1, text: '猫だ', frameHash: 'h', image },
    [tok('猫', 'ねこ', 'cat'), { ...tok('だ', 'だ', ''), romaji: 'da' }],
    'it is a cat',
    NOW,
  );
  expect(c).toMatchObject({ kind: 'sentence', term: '猫だ', reading: 'ねこだ', note: 'it is a cat', romId: 'rom' });
  expect(c.context?.image).toBeInstanceOf(Blob);
});

test('status, suspend and delete decide what is in the review queue', async () => {
  const db = await fresh();
  const ids = [];
  for (const w of ['a', 'b', 'c', 'd', 'e']) ids.push((await addWord(db, tok(w, w, w), 'rom', undefined, 'learning', NOW)).id);
  await setStatus(db, ids[1], 'known', NOW);
  await setStatus(db, ids[2], 'ignored', NOW);
  await setSuspended(db, ids[3], true, NOW);
  await deleteCard(db, ids[4], NOW);
  expect((await reviewQueue(db, NOW)).map((c) => c.id)).toEqual([ids[0]]);
  expect((await getCard(db, ids[1]))?.knownAt).toBe(NOW);
  await setStatus(db, ids[1], 'learning', NOW);
  expect((await getCard(db, ids[1]))?.knownAt).toBeUndefined();
  expect(await reviewQueue(db, NOW)).toHaveLength(2);
  // A word marked Known straight from the word card gets a record but no reviews.
  await addWord(db, tok('f', 'f', 'f'), 'rom', undefined, 'known', NOW);
  expect(await reviewQueue(db, NOW)).toHaveLength(2);
});

test('a grade moves the due date forward and logs it; undo restores the previous state', async () => {
  const db = await fresh();
  const c = await addWord(db, tok('猫', 'ねこ', 'cat'), 'rom', undefined, 'learning', NOW);
  const preview = previewGrades(c.srs, 0.9, NOW);
  expect(preview.map((p) => p.grade)).toEqual([1, 2, 3, 4]);
  expect(preview.every((p) => p.intervalMs > 0)).toBe(true);
  expect(preview[3].intervalMs).toBeGreaterThan(preview[0].intervalMs);

  const graded = await gradeCard(db, c.id, 3, 1500, NOW);
  expect(graded.nextReviewAt).toBe(preview[2].due);
  expect(graded.nextReviewAt).toBeGreaterThan(NOW);
  const logs = await cardReviewLogs(db, c.id);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ grade: 3, durationMs: 1500, at: NOW });
  expect(logs[0].before.state).toBe(State.New);
  expect(logs[0].after.due).toBeInstanceOf(Date);

  const undone = await undoLastGrade(db, c.id);
  expect(undone?.srs).toEqual(c.srs);
  expect(undone?.nextReviewAt).toBe(c.srs.due.getTime());
  expect(await cardReviewLogs(db, c.id)).toHaveLength(0);
});

test('the daily new-card limit caps never-reviewed cards', async () => {
  const db = await fresh();
  await saveSettings(db, { ...defaultSettings, newCardsPerDay: 2 });
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await addWord(db, tok(`w${i}`, '', ''), 'rom', undefined, 'learning', NOW + i)).id);
  const later = NOW + 10;
  expect((await reviewQueue(db, later)).map((c) => c.id)).toEqual(ids.slice(0, 2));
  await gradeCard(db, ids[0], 3, 0, later);
  // One new card used today: one left, and the graded one is not due yet.
  expect((await reviewQueue(db, later)).map((c) => c.id)).toEqual([ids[1]]);
  expect(await queueCounts(db, later)).toEqual({ due: 1, newToday: 1, newLimit: 2, total: 4 });
});

test('the five sorts', async () => {
  const mk = (id: string, o: Partial<Card>): Card => ({
    id,
    kind: 'word',
    term: id,
    reading: '',
    romaji: '',
    meaning: '',
    pos: '',
    romId: 'rom',
    status: 'learning',
    srs: newSrs(NOW),
    nextReviewAt: NOW,
    timesCorrect: 0,
    timesWrong: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...o,
  });
  const cards = [
    mk('a', { reading: 'う', nextReviewAt: 3, createdAt: 1, srs: { ...newSrs(NOW), stability: 5 }, timesWrong: 1 }),
    mk('b', { reading: 'あ', nextReviewAt: 1, createdAt: 3, srs: { ...newSrs(NOW), stability: 9 }, timesWrong: 4 }),
    mk('c', { reading: 'い', nextReviewAt: 2, createdAt: 2, srs: { ...newSrs(NOW), stability: 1, lapses: 2 } }),
  ];
  const ids = (s: Parameters<typeof sortCards>[1]) => sortCards(cards, s).map((c) => c.id);
  expect(ids('due')).toEqual(['b', 'c', 'a']);
  expect(ids('newest')).toEqual(['b', 'c', 'a']);
  expect(ids('az')).toEqual(['b', 'c', 'a']);
  expect(ids('weakest')).toEqual(['c', 'a', 'b']);
  expect(ids('missed')).toEqual(['b', 'c', 'a']);

  const db = await fresh();
  for (const c of cards) await putCard(db, { ...c, tags: c.id === 'a' ? ['x'] : [] });
  expect((await reviewQueue(db, NOW, 'weakest')).map((c) => c.id)).toEqual(['c', 'a', 'b']);
  expect((await reviewQueue(db, NOW, 'due', { tag: 'x' })).map((c) => c.id)).toEqual(['a']);
  expect((await reviewQueue(db, NOW, 'due', { text: 'イ' })).map((c) => c.id)).toEqual(['c']);
});

test('quiz results change only the counters, never the FSRS state', async () => {
  const db = await fresh();
  const c = await addWord(db, tok('猫', 'ねこ', 'cat'), 'rom', undefined, 'learning', NOW);
  await applyQuizResults(db, [
    { cardId: c.id, correct: true },
    { cardId: c.id, correct: false },
    { cardId: c.id, correct: true },
  ]);
  const after = await getCard(db, c.id);
  expect(after).toMatchObject({ timesCorrect: 2, timesWrong: 1, nextReviewAt: c.nextReviewAt });
  expect(after?.srs).toEqual(c.srs);
  expect(await cardReviewLogs(db, c.id)).toHaveLength(0);
});
