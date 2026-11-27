// Rule-based quiz generator (docs/architecture.md §3.8). Pure: the caller passes the cards, recent
// activity, dictionary padding and a random source.
import type { Card, QuizDifficulty, QuizDirection, QuizSource, QuizType } from '../contracts.ts';
import { normalizeTerm } from './cards.ts';

/** Options shown per question. The reference's counts are unknown; these are our choice. */
export const OPTION_COUNT: Record<QuizDifficulty, number> = { easy: 3, normal: 4, hard: 5 };
/** A question is refused when fewer usable options (answer + distinct distractors) exist. */
export const MIN_OPTIONS = 4;
/** Share of a Mixed quiz taken from recent activity. */
export const RECENT_SHARE = 0.6;

/** A distractor candidate. Cards fit this shape; dictionary padding is passed in the same form. */
export interface Word {
  term: string;
  reading: string;
  meaning: string;
  pos: string;
}

export interface QuizOption {
  text: string;
  reading?: string;
}

export interface Question {
  cardId: string;
  /** 'meaning': prompt is the word, options are meanings. 'say': prompt is the meaning, options are words. */
  ask: 'meaning' | 'say';
  /** Empty text for listening questions: play `audio` instead. */
  prompt: QuizOption;
  /** Listening only: the text to speak. */
  audio?: string;
  options: QuizOption[];
  answer: number;
  hideReadings: boolean;
}

export interface QuizSettings {
  type: QuizType;
  direction: QuizDirection;
  difficulty: QuizDifficulty;
  source: QuizSource;
  count: number;
}

const KINDS: Record<QuizType, Card['kind'][]> = {
  vocab: ['word'],
  expression: ['expression'],
  listening: ['word', 'expression'],
};

export function buildQuiz(input: {
  cards: Card[];
  /** From recentActivity(): the last ~30 lines' text and the last ~30 reviewed card ids. */
  recent: { lines: string[]; cardIds: string[] };
  padding?: Word[];
  options: QuizSettings;
  random: () => number;
}): { questions: Question[]; problems: string[] } {
  const { cards, recent, padding = [], options: o, random } = input;
  const usable = cards.filter((c) => !c.deletedAt && c.status !== 'ignored' && c.kind !== 'sentence' && c.meaning.trim());
  const targets = shuffle(
    usable.filter((c) => KINDS[o.type].includes(c.kind)),
    random,
  );
  if (usable.length < MIN_OPTIONS || !targets.length) return { questions: [], problems: ['Add a few more words first.'] };

  const isRecent = (c: Card) =>
    recent.cardIds.includes(c.id) || recent.lines.some((l) => l.includes(c.term) || l === c.context?.text);
  const rec = targets.filter(isRecent);
  const rest = targets.filter((c) => !isRecent(c));
  const n = Math.round(o.count * RECENT_SHARE);
  // Preferred picks first, then the leftovers so refused questions can be replaced.
  const order =
    o.source === 'everything'
      ? targets
      : o.source === 'recent'
        ? rec
        : [...rec.slice(0, n), ...rest.slice(0, o.count - n), ...rec.slice(n), ...rest.slice(o.count - n)];
  if (!order.length) return { questions: [], problems: ['Nothing recent yet. Play a bit, or choose Everything.'] };

  const candidates: Word[] = [...usable, ...padding];
  const questions: Question[] = [];
  const problems: string[] = [];
  for (const card of order) {
    if (questions.length >= o.count) break;
    const q = buildQuestion(card, candidates, o, random);
    if (typeof q === 'string') problems.push(q);
    else questions.push(q);
  }
  return { questions: shuffle(questions, random), problems };
}

function buildQuestion(card: Card, candidates: Word[], o: QuizSettings, random: () => number): Question | string {
  const ask = o.direction === 'both' ? (random() < 0.5 ? 'meaning' : 'say') : o.direction;
  const show = (w: Word): QuizOption => (ask === 'meaning' ? { text: w.meaning } : { text: w.term, reading: w.reading });
  const right = show(card);
  const self = normalizeTerm(card.term);
  let picks = distractors(
    card,
    candidates.filter((w) => normalizeTerm(w.term) !== self),
    o.difficulty,
    random,
  ).map(show);
  if (o.difficulty === 'hard' && ask === 'say')
    picks = shuffle([...misspellings(card.term).map((text) => ({ text })), ...picks], random);

  const seen = new Set([normalizeTerm(right.text)]);
  const wrong: QuizOption[] = [];
  for (const p of picks) {
    const k = normalizeTerm(p.text);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    wrong.push(p);
  }
  if (wrong.length + 1 < MIN_OPTIONS)
    return `「${card.term}」: only ${wrong.length + 1} usable options on ${o.difficulty} (needs ${MIN_OPTIONS}).`;

  const options = shuffle([right, ...wrong.slice(0, OPTION_COUNT[o.difficulty] - 1)], random);
  const listening = o.type === 'listening';
  return {
    cardId: card.id,
    ask,
    prompt: listening ? { text: '' } : ask === 'meaning' ? { text: card.term, reading: card.reading } : { text: card.meaning },
    audio: listening ? card.term : undefined,
    options,
    answer: options.indexOf(right),
    // Listening hides readings too: they would give the spoken answer away.
    hideReadings: o.difficulty === 'hard' || listening,
  };
}

/** Candidates that satisfy the difficulty's rules, best first. */
export function distractors(card: Word, words: Word[], difficulty: QuizDifficulty, random: () => number): Word[] {
  const kana = (w: Word) => normalizeTerm(w.reading || w.term);
  const dist = (w: Word) => editDistance(kana(card), kana(w));
  const kanji = card.term.match(/\p{Script=Han}/gu) ?? [];
  const sharesKanji = (w: Word) => kanji.some((k) => w.term.includes(k));
  const gloss = new Set(glossWords(card.meaning));
  const related = (w: Word) => glossWords(w.meaning).some((g) => gloss.has(g));
  const samePos = (w: Word) => posClass(w.pos) === posClass(card.pos);
  const pool = shuffle(words, random);

  if (difficulty === 'easy') return pool.filter((w) => !samePos(w) && !related(w) && !sharesKanji(w));
  if (difficulty === 'normal') {
    const alike = (w: Word) => dist(w) <= 2 || sharesKanji(w) || related(w);
    return [
      ...pool.filter((w) => samePos(w) && alike(w)),
      ...pool.filter((w) => !samePos(w) && alike(w)),
      ...pool.filter((w) => samePos(w) && !alike(w)),
    ];
  }
  // Hard: distance ≤ 1 covers "same reading, different kanji" (distance 0).
  return pool.filter((w) => dist(w) <= 1 || sharesKanji(w)).sort((a, b) => dist(a) - dist(b));
}

// ── Rule-made misspellings (Hard) ──

const SWAPS = new Map<string, string[]>();
for (const group of [
  ...'かが きぎ くぐ けげ こご さざ しじ すず せぜ そぞ ただ ちぢ つづ てで とど'.split(' '),
  ...'はばぱ ひびぴ ふぶぷ へべぺ ほぼぽ'.split(' '),
])
  for (const g of [group, toKatakana(group)]) for (const c of g) SWAPS.set(c, [...g].filter((x) => x !== c));

const O_ROW = 'おこそとのほもよろごぞどぼぽょ';
const E_ROW = 'えけせてねへめれげぜでべぺ';
const NO_SOKUON = /[あいうえおんゃゅょぁぃぅぇぉっアイウエオンャュョァィゥェォッー]/;

/** Voiced/unvoiced swaps, dropped or added small っ, long-vowel mistakes. Never returns `term`. */
export function misspellings(term: string): string[] {
  const ch = [...term];
  const out = new Set<string>();
  const put = (i: number, s: string) => out.add([...ch.slice(0, i), s, ...ch.slice(i + 1)].join(''));
  ch.forEach((c, i) => {
    const kata = /[ァ-ヺ]/.test(c);
    for (const s of SWAPS.get(c) ?? []) put(i, s);
    if (/[っッー]/.test(c)) put(i, '');
    if (i > 0 && (kata || /[ぁ-ゖ]/.test(c)) && !NO_SOKUON.test(c) && /[ぁ-ゖァ-ヺ]/.test(ch[i - 1]) && !/[っッ]/.test(ch[i - 1]))
      put(i, (kata ? 'ッ' : 'っ') + c);
    if (O_ROW.includes(c)) {
      if (ch[i + 1] === 'う') put(i + 1, ''); // こう → こ
      else put(i, c + 'う'); // こ → こう
    }
    if (E_ROW.includes(c) && ch[i + 1] === 'い') put(i + 1, ''); // せい → せ
    if (kata && ch[i + 1] !== 'ー' && !NO_SOKUON.test(c)) put(i, c + 'ー');
  });
  out.delete(term);
  return [...out];
}

// ── helpers ──

function toKatakana(s: string) {
  return s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/** IPADIC labels (cards) and JMdict tags (dictionary padding) mapped to one coarse class. */
const IPADIC: Record<string, string> = {
  名詞: 'n',
  動詞: 'v',
  形容詞: 'adj-i',
  副詞: 'adv',
  助詞: 'prt',
  接続詞: 'conj',
  感動詞: 'int',
  連体詞: 'adj-pn',
  助動詞: 'aux',
};
export function posClass(pos: string) {
  const p = pos.split(/[,\s]/)[0];
  const tag = IPADIC[p] ?? p;
  return tag.startsWith('v') ? 'v' : tag.startsWith('n') ? 'n' : tag.startsWith('adv') ? 'adv' : tag;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'one', 'someone', 'something', 'that', 'this', 'not', 'from', 'etc']);
const glossWords = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w));

export function editDistance(a: string, b: string) {
  const x = [...a];
  const y = [...b];
  let prev = y.map((_, j) => j + 1);
  prev.unshift(0);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[y.length];
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
