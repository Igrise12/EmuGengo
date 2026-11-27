import { expect, test } from 'vitest';
import type { Card, QuizDifficulty, QuizDirection } from '../contracts.ts';
import { normalizeTerm } from './cards.ts';
import { newSrs } from './srs.ts';
import {
  MIN_OPTIONS,
  OPTION_COUNT,
  type QuizSettings,
  type Word,
  buildQuiz,
  distractors,
  editDistance,
  misspellings,
  posClass,
} from './quiz.ts';

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const card = (term: string, reading: string, meaning: string, pos: string, o: Partial<Card> = {}): Card => ({
  id: term,
  kind: 'word',
  term,
  reading,
  romaji: '',
  meaning,
  pos,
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

const DECK: Card[] = [
  card('食べる', 'たべる', 'to eat', '動詞'),
  card('飲む', 'のむ', 'to drink', '動詞'),
  card('見る', 'みる', 'to see', '動詞'),
  card('見せる', 'みせる', 'to show', '動詞'),
  card('行く', 'いく', 'to go', '動詞'),
  card('来る', 'くる', 'to come', '動詞'),
  card('学校', 'がっこう', 'school', '名詞'),
  card('学生', 'がくせい', 'student', '名詞'),
  card('先生', 'せんせい', 'teacher', '名詞'),
  card('猫', 'ねこ', 'cat', '名詞'),
  card('犬', 'いぬ', 'dog', '名詞'),
  card('かぎ', 'かぎ', 'key', '名詞'),
  card('かき', 'かき', 'persimmon', '名詞'),
  card('かぎり', 'かぎり', 'limit', '名詞'),
  card('かげ', 'かげ', 'shadow', '名詞'),
  card('がき', 'がき', 'brat', '名詞'),
  card('大きい', 'おおきい', 'big', '形容詞'),
  card('小さい', 'ちいさい', 'small', '形容詞'),
  card('とても', 'とても', 'very', '副詞'),
  card('きっと', 'きっと', 'surely', '副詞'),
  card('無視', 'むし', 'ignoring', '名詞', { status: 'ignored' }),
  card('文', 'ぶん', 'sentence card', '', { kind: 'sentence' }),
];
const NO_RECENT = { lines: [], cardIds: [] };
const opts = (o: Partial<QuizSettings>): QuizSettings => ({
  type: 'vocab',
  direction: 'meaning',
  difficulty: 'normal',
  source: 'everything',
  count: 10,
  ...o,
});

test('every question has the right answer once and unique distractors that differ from it', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as QuizDifficulty[])
    for (const direction of ['meaning', 'say', 'both'] as QuizDirection[])
      for (let seed = 1; seed <= 5; seed++) {
        const { questions } = buildQuiz({
          cards: DECK,
          recent: NO_RECENT,
          options: opts({ difficulty, direction }),
          random: seeded(seed),
        });
        expect(questions.length).toBeGreaterThan(0);
        for (const q of questions) {
          const c = DECK.find((d) => d.id === q.cardId)!;
          const right = q.ask === 'meaning' ? c.meaning : c.term;
          const texts = q.options.map((o) => normalizeTerm(o.text));
          expect(q.options[q.answer].text).toBe(right);
          expect(texts.filter((t) => t === normalizeTerm(right))).toHaveLength(1);
          expect(new Set(texts).size).toBe(texts.length);
          expect(q.options.length).toBeLessThanOrEqual(OPTION_COUNT[difficulty]);
          expect(q.options.length).toBeGreaterThanOrEqual(Math.min(MIN_OPTIONS, OPTION_COUNT[difficulty]));
          expect(q.hideReadings).toBe(difficulty === 'hard');
          // Ignored and sentence cards never appear.
          expect(texts).not.toContain('ignoring');
          expect(q.cardId).not.toMatch(/無視|文/);
        }
      }
});

test('easy: different part of speech, unrelated gloss, no shared kanji', () => {
  const eat = DECK[0];
  const got = distractors(eat, DECK.slice(1), 'easy', seeded(1));
  expect(got.length).toBeGreaterThan(0);
  for (const w of got) {
    expect(posClass(w.pos)).not.toBe(posClass(eat.pos));
    expect(w.meaning).not.toMatch(/eat/);
  }
  // 見せる shares a kanji with 見る and is a verb: never an easy distractor for it.
  expect(distractors(DECK[2], DECK, 'easy', seeded(1)).map((w) => w.term)).not.toContain('見せる');
});

test('normal: same part of speech or alike, alike same-pos words first', () => {
  const school = DECK[6];
  const words = DECK.filter((w) => w !== school);
  const got = distractors(school, words, 'normal', seeded(2));
  expect(got[0].term).toBe('学生'); // same pos and shares 学
  for (const w of got) {
    const alike =
      editDistance(school.reading, w.reading) <= 2 || [...'学校'].some((k) => w.term.includes(k));
    expect(posClass(w.pos) === 'n' || alike).toBe(true);
  }
  // A dictionary padding word with a JMdict tag compares with the IPADIC label.
  const pad: Word = { term: '机', reading: 'つくえ', meaning: 'desk', pos: 'n' };
  expect(distractors(school, [pad], 'normal', seeded(1))).toEqual([pad]);
});

test('hard: near sound-alikes and same-kanji look-alikes only, nearest first', () => {
  const key = DECK[11];
  const got = distractors(key, DECK.filter((w) => w !== key), 'hard', seeded(3)).map((w) => w.term);
  expect(new Set(got)).toEqual(new Set(['かき', 'かぎり', 'かげ'])); // がき is distance 2
  const same: Word = { term: '鍵', reading: 'かぎ', meaning: 'lock key', pos: 'n' };
  expect(distractors(key, [DECK[12], same], 'hard', seeded(1))[0]).toBe(same); // same reading, other kanji
  expect(distractors(DECK[2], DECK, 'hard', seeded(1)).map((w) => w.term)).toContain('見せる');
});

test('rule-made misspellings', () => {
  const m = misspellings('がっこう');
  expect(m).toEqual(expect.arrayContaining(['かっこう', 'がこう', 'がっこ']));
  expect(misspellings('かき')).toEqual(expect.arrayContaining(['かぎ', 'がき', 'かっき']));
  expect(misspellings('とても')).toEqual(expect.arrayContaining(['どても', 'とっても', 'とても'.replace('と', 'とう')]));
  expect(misspellings('せんせい')).toEqual(expect.arrayContaining(['せんせ', 'ぜんせい']));
  expect(misspellings('コーヒー')).toEqual(expect.arrayContaining(['コヒー', 'ゴーヒー']));
  for (const t of ['がっこう', 'かき', 'コーヒー']) expect(misspellings(t)).not.toContain(t);
  // Hard "how to say it" questions use them as options.
  const { questions } = buildQuiz({
    cards: DECK,
    recent: NO_RECENT,
    options: opts({ difficulty: 'hard', direction: 'say', count: 20 }),
    random: seeded(4),
  });
  const q = questions.find((x) => x.cardId === 'とても')!;
  expect(q.options.some((o) => misspellings('とても').includes(o.text))).toBe(true);
});

test('refuses a question with fewer than 4 usable options and says why', () => {
  // Four cards, but two share a meaning: asking for the meaning leaves only 3 distinct options.
  const twin = card('きょう', 'きょう', DECK[0].meaning, DECK[0].pos);
  const r = buildQuiz({
    cards: [...DECK.slice(0, 3), twin],
    recent: NO_RECENT,
    options: opts({ difficulty: 'normal', direction: 'meaning' }),
    random: seeded(1),
  });
  expect(r.problems.some((p) => /only 3 usable options.*needs 4/.test(p))).toBe(true);
});

test('refuses to start with fewer than 4 usable words, even with dictionary padding', () => {
  const three = DECK.slice(0, 3);
  const padding: Word[] = [{ term: '書く', reading: 'かく', meaning: 'to write', pos: 'v5k' }];
  for (const cards of [three, []])
    expect(buildQuiz({ cards, recent: NO_RECENT, padding, options: opts({}), random: seeded(1) })).toEqual({
      questions: [],
      problems: ['Add a few more words first.'],
    });
  expect(buildQuiz({ cards: DECK.slice(0, 4), recent: NO_RECENT, options: opts({}), random: seeded(1) }).questions).toHaveLength(4);
});

test('Mixed takes ~60 % from recent activity; Recent only recent', () => {
  const cards = Array.from({ length: 20 }, (_, i) =>
    card(`語${i}`, `ご${i}`, `meaning ${i}`, '名詞', i < 5 ? { context: { text: `line ${i}` } } : {}),
  );
  // Recent = cards 0–4 (their context line was seen) and 5–9 (reviewed).
  const recent = { lines: ['line 0', 'line 1', 'line 2', 'line 3', 'line 4'], cardIds: cards.slice(5, 10).map((c) => c.id) };
  const isRecent = (id: string) => Number(id.slice(1)) < 10;
  for (let seed = 1; seed <= 5; seed++) {
    const mixed = buildQuiz({ cards, recent, options: opts({ source: 'mixed', count: 10 }), random: seeded(seed) });
    expect(mixed.questions).toHaveLength(10);
    expect(mixed.questions.filter((q) => isRecent(q.cardId))).toHaveLength(6);
    const rec = buildQuiz({ cards, recent, options: opts({ source: 'recent', count: 20 }), random: seeded(seed) });
    expect(rec.questions).toHaveLength(10);
    expect(rec.questions.every((q) => isRecent(q.cardId))).toBe(true);
  }
  expect(buildQuiz({ cards, recent: NO_RECENT, options: opts({ source: 'recent' }), random: seeded(1) }).problems[0]).toMatch(
    /Nothing recent/,
  );
});

test('listening marks the audio and hides readings', () => {
  const { questions } = buildQuiz({ cards: DECK, recent: NO_RECENT, options: opts({ type: 'listening' }), random: seeded(1) });
  expect(questions.length).toBeGreaterThan(0);
  for (const q of questions) {
    expect(q.audio).toBe(q.cardId);
    expect(q.prompt.text).toBe('');
    expect(q.hideReadings).toBe(true);
  }
});

test('the same random source gives the same quiz', () => {
  const build = (seed: number) =>
    buildQuiz({ cards: DECK, recent: NO_RECENT, options: opts({ direction: 'both', difficulty: 'hard' }), random: seeded(seed) });
  expect(build(7)).toEqual(build(7));
  expect(build(7)).not.toEqual(build(8));
});
