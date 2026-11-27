// Pure rules behind the Text tab (docs/design.md §2.4–2.6, §4). No DOM, so Vitest covers them.
import { toHiragana, toRomaji } from 'wanakana';
import type { AnalyzedToken, Card, GrammarNote, RubyRun, Settings } from '../../contracts.ts';
import { normalizeTerm } from '../../study/cards.ts';

/** Same set analyze() looks up, plus names: these words are interactive. */
const CONTENT = new Set(['名詞', '動詞', '形容詞', '副詞', '連体詞', '接続詞', '感動詞']);

/** A word as shown: a head token plus the endings that belong to it (見え + た → 見えた). */
export interface Word {
  start: number;
  end: number;
  head: AnalyzedToken;
  surface: string;
  reading: string;
  romaji: string;
  ruby: RubyRun[];
  /** Content word or name: dotted underline, tip, card. */
  content: boolean;
}

// Same endings formLabel() reads, so the label on the head describes the whole word.
const isEnding = (t: AnalyzedToken, prev: AnalyzedToken, head: AnalyzedToken) =>
  (t.pos === '助動詞' &&
    // だ/です after a verb starts a new idea (食べるでしょう), except in 〜ませんでした.
    !(head.pos === '動詞' && /^特殊・(ダ|デス)$/.test(t.conjType) && prev.base !== 'ん')) ||
  (t.pos === '動詞' && t.posDetail === '接尾') ||
  (t.pos === '助詞' && t.posDetail === '接続助詞' && /^(て|で|ば)$/.test(t.surface));

export function groupWords(tokens: AnalyzedToken[]): Word[] {
  const words: Word[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const head = tokens[i];
    let end = i;
    if (head.pos === '動詞' || head.pos === '形容詞')
      // Stop after て: what follows (いる, しまう…) is its own word.
      while (end + 1 < tokens.length && !/^(て|で)$/.test(tokens[end].surface) && isEnding(tokens[end + 1], tokens[end], head)) end++;
    const part = tokens.slice(i, end + 1);
    words.push({
      start: i,
      end,
      head,
      surface: part.map((t) => t.surface).join(''),
      reading: part.every((t) => t.reading) ? part.map((t) => t.reading).join('') : '',
      romaji: part.map((t) => t.romaji).join(''),
      ruby: part.flatMap((t) => t.ruby),
      content: head.isName || CONTENT.has(head.pos),
    });
    i = end;
  }
  return words;
}

export const termOf = (t: AnalyzedToken) => t.base || t.surface;

/** Live cards by normalised term. */
export const cardIndex = (cards: Card[]) =>
  new Map(cards.filter((c) => !c.deletedAt).map((c) => [normalizeTerm(c.term), c]));

export const cardFor = (index: Map<string, Card>, t: AnalyzedToken) => index.get(normalizeTerm(termOf(t)));

export interface Aids {
  furigana: boolean;
  romaji: boolean;
  gloss: boolean;
}

/**
 * Which aids a word gets (§4): All words and Custom help on every word, the other
 * presets only on new words (no card, no status). Ignored words never get a gloss; names and
 * numbers have none.
 */
export function aidsFor(w: Word, card: Card | undefined, s: Settings): Aids {
  const on = !w.content || s.levelPreset === 'starter' || s.levelPreset === 'custom' || !card || card.status === 'learning';
  return {
    furigana: s.furigana && on,
    romaji: s.romaji && on && w.content,
    gloss: s.glossUnderWords && on && w.content && !w.head.isName && w.head.posDetail !== '数' && card?.status !== 'ignored',
  };
}

/** "+ word" chips: new dictionary words of the line, once each; words added here stay as "✓ in cards". */
export function pickChips(words: Word[], index: Map<string, Card>, added: Set<string>, max = 6): AnalyzedToken[] {
  const seen = new Set<string>();
  const out: AnalyzedToken[] = [];
  for (const { head, content } of words) {
    const key = normalizeTerm(termOf(head));
    if (!content || head.isName || !head.entries.length || head.posDetail === '数' || seen.has(key)) continue;
    if (!cardFor(index, head) || added.has(key)) out.push(head);
    seen.add(key);
  }
  return out.slice(0, max);
}

const levelNum = (l: string) => Number(l.slice(1)) || 5;

/** One note per pattern, without those easier than the cutoff (N5 is the easiest). */
export function grammarBox(notes: GrammarNote[], cutoff?: Settings['grammarLevelCutoff']): GrammarNote[] {
  const seen = new Set<string>();
  return notes.filter((n) => !seen.has(n.id) && !!seen.add(n.id) && (!cutoff || levelNum(n.level) <= levelNum(cutoff)));
}

/** Notes whose tokens overlap the word. */
export const notesFor = (notes: GrammarNote[], w: Word) =>
  grammarBox(notes.filter((n) => n.span[0] <= w.end && n.span[1] >= w.start));

export function statusNote(card: Card | undefined): string {
  if (!card) return 'No card for this word';
  if (card.status === 'known') return 'You know this word';
  if (card.status === 'ignored') return 'Hidden: no meaning shown, never reviewed';
  return card.srs.reps > 0 ? 'Being reviewed' : 'Card added, first review still to come';
}

/** Plain line, or with readings after kanji runs: 見(み)えた. */
export const copyText = (tokens: AnalyzedToken[], furigana: boolean) =>
  tokens.map((t) => (furigana ? t.ruby.map((r) => (r.rt ? `${r.text}(${r.rt})` : r.text)).join('') : t.surface)).join('');

/** The entry found for an uninflected word as written lists none of the tokenizer's reading. */
export function readingMismatch(t: AnalyzedToken): boolean {
  const e = t.entries[0];
  // An entry found another way (by reading, or あり → ある) has nothing to compare against.
  if (!e || !t.reading || t.base !== t.surface || !e.kanji.includes(t.base)) return false;
  return !e.kana.some((k) => toHiragana(k, { convertLongVowelMark: false }) === t.reading);
}

/** The head token with its dictionary-form reading, so a card for 見えた reads みえる, not みえ. */
export function dictToken(t: AnalyzedToken): AnalyzedToken {
  const kana = t.base === t.surface ? t.reading : (t.entries[0]?.kana[0] ?? '');
  return kana === t.reading ? t : { ...t, reading: toHiragana(kana), romaji: toRomaji(kana) };
}

/** KeyboardEvent.code → what the key cap says. */
export const keyLabel = (code = '') => code.replace(/^(Key|Digit)/, '');

/** Underline colour group for a word. */
export function posClass(t: AnalyzedToken): string {
  if (t.isName || t.pos === '名詞') return t.posDetail === '形容動詞語幹' ? 'adj' : 'noun';
  return ({ 動詞: 'verb', 形容詞: 'adj', 副詞: 'adv' } as Record<string, string>)[t.pos] ?? 'other';
}
