import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import type { Card } from '../../contracts.ts';
import { STORES, done, openDb } from '../../store/db.ts';
import { newSrs } from '../../study/srs.ts';
import type { Question } from '../../study/quiz.ts';
import {
  afterEdit,
  afterGrade,
  afterUndo,
  answer,
  answered,
  flip,
  formatInterval,
  nextQuestion,
  samplePadding,
  startReview,
  startRun,
} from './logic.ts';

test('grade button intervals', () => {
  const MIN = 60_000;
  const DAY = 24 * 60 * MIN;
  expect(formatInterval(20_000)).toBe('<1m');
  expect(formatInterval(MIN)).toBe('1m');
  expect(formatInterval(10 * MIN)).toBe('10m');
  expect(formatInterval(59.7 * MIN)).toBe('1h'); // never "60m"
  expect(formatInterval(5 * 60 * MIN)).toBe('5h');
  expect(formatInterval(3 * DAY)).toBe('3d');
  expect(formatInterval(15 * DAY)).toBe('2w');
  expect(formatInterval(120 * DAY)).toBe('4mo');
  expect(formatInterval(550 * DAY)).toBe('1.5y');
});

const card = (id: string, o: Partial<Card> = {}): Card => ({
  id,
  kind: 'word',
  term: id,
  reading: '',
  romaji: '',
  meaning: id,
  pos: '名詞',
  romId: 'rom',
  status: 'learning',
  srs: newSrs(0),
  nextReviewAt: 0,
  timesCorrect: 0,
  timesWrong: 0,
  createdAt: 0,
  updatedAt: 0,
  ...o,
});
const ids = (cs: Card[]) => cs.map((c) => c.id).join('');

test('review session: flip, grade, Again comes back three cards later, undo', () => {
  let r = startReview(['a', 'b', 'c', 'd', 'e'].map((id) => card(id)));
  expect(r.flipped).toBe(false);
  r = flip(r);
  r = afterGrade(r, card('a', { nextReviewAt: 1 }), 1);
  expect(ids(r.queue)).toBe('bcdae');
  expect(r.flipped).toBe(false);
  expect(r.queue[3].nextReviewAt).toBe(1); // the graded copy
  r = afterGrade(flip(r), card('b'), 3);
  expect(ids(r.queue)).toBe('cdae');
  expect(r.graded).toEqual(['a', 'b']);
  r = afterUndo(r, card('b'));
  expect(ids(r.queue)).toBe('bcdae');
  expect(r.graded).toEqual(['a']);
  // Undoing the Again removes the re-inserted copy.
  r = afterUndo(r, card('a'));
  expect(ids(r.queue)).toBe('abcde');
  // Again near the end of the queue goes last.
  expect(ids(afterGrade(startReview([card('x'), card('y')]), card('x'), 1).queue)).toBe('yx');
});

test('review session: suspended, known or deleted cards leave it, edits stay', () => {
  const r = startReview([card('a'), card('b'), card('c')]);
  expect(ids(afterEdit(r, card('b', { suspended: true })).queue)).toBe('ac');
  expect(ids(afterEdit(r, card('b', { status: 'known' })).queue)).toBe('ac');
  expect(ids(afterEdit(r, card('b', { deletedAt: 1 })).queue)).toBe('ac');
  expect(afterEdit(r, card('b', { meaning: 'new' })).queue[1].meaning).toBe('new');
});

const q = (cardId: string, answerIndex = 0): Question => ({
  cardId,
  ask: 'meaning',
  prompt: { text: cardId },
  options: [{ text: 'x' }, { text: 'y' }, { text: 'z' }],
  answer: answerIndex,
  hideReadings: false,
});

test('quiz run: score, streak and best streak, missed words', () => {
  let r = startRun();
  for (const [id, choice] of [['a', 0], ['b', 0], ['c', 2], ['d', 0]] as const) {
    r = answer(r, q(id), choice);
    r = answer(r, q(id), 1); // a second answer to the same question is ignored
    if (id === 'b') expect(r.streak).toBe(2);
    r = nextQuestion(r);
  }
  expect(r).toMatchObject({ index: 4, score: 3, streak: 1, best: 2, missed: ['c'] });
  expect(nextQuestion(r).index).toBe(4); // cannot skip an unanswered question
  expect(answered(r)).toBe(4);
  expect(answered(answer(r, q('e'), 0))).toBe(5);
});

test('padding samples dictionary entries as plain words', async () => {
  const db = await openDb('padding');
  expect(await samplePadding(db)).toEqual([]);
  const tx = db.transaction(STORES.dictWords, 'readwrite');
  for (let i = 0; i < 50; i++)
    tx.objectStore(STORES.dictWords).put({
      id: String(1000 + i),
      kanji: i % 2 ? [] : [`字${i}`],
      kana: [`かな${i}`],
      common: true,
      senses: [{ pos: ['n'], gloss: [`gloss ${i}`, 'other'] }],
      forms: [],
    });
  await done(tx);
  const words = await samplePadding(db, 10);
  expect(words).toHaveLength(10);
  expect(new Set(words.map((w) => w.term)).size).toBe(10);
  for (const w of words) {
    expect(w.pos).toBe('n');
    expect(w.meaning).toMatch(/^gloss \d+$/);
    expect(w.term === w.reading || w.term.startsWith('字')).toBe(true);
  }
  expect(await samplePadding(db, 500)).toHaveLength(50);
});
