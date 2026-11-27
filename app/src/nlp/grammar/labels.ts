// English part-of-speech and form labels (docs/architecture.md §3.6, docs/design.md §2.5).
import type { Token } from '../../contracts.ts';

const POS: Record<string, string> = {
  名詞: 'noun',
  動詞: 'verb',
  形容詞: 'i-adjective',
  副詞: 'adverb',
  助詞: 'particle',
  助動詞: 'auxiliary',
  接続詞: 'conjunction',
  感動詞: 'interjection',
  連体詞: 'pre-noun adjectival',
  接頭詞: 'prefix',
  記号: 'symbol',
  フィラー: 'filler',
};

/** IPADIC conjugation forms, used when no ending follows the word. */
const FORMS: Record<string, string> = {
  基本形: 'dictionary form',
  連用形: 'stem',
  連用タ接続: 'stem before た',
  連用テ接続: 'adverbial (-ku)',
  連用ゴザイ接続: 'stem before ございます',
  未然形: 'stem before ない',
  未然ウ接続: 'stem before う',
  未然ヌ接続: 'stem before ぬ',
  仮定形: 'stem before ば',
  仮定縮約１: 'conditional, contracted',
  仮定縮約２: 'conditional, contracted',
  体言接続: 'before a noun',
  ガル接続: 'stem before がる',
  命令ｅ: 'imperative',
  命令ｒｏ: 'imperative',
  命令ｙｏ: 'imperative',
  命令ｉ: 'imperative',
  文語基本形: 'classical dictionary form',
};

/** What an ending after a verb or adjective adds; label order is the order labels are shown in. */
const ENDINGS: [label: string, test: (t: Token) => boolean][] = [
  ['causative', (t) => t.pos === '動詞' && t.posDetail === '接尾' && /^(さ)?せる$/.test(t.base)],
  ['passive / potential', (t) => t.pos === '動詞' && t.posDetail === '接尾' && /^(ら)?れる$/.test(t.base)],
  ['want to', (t) => t.base === 'たい'],
  ['negative', (t) => /^(ない|ぬ|ん)$/.test(t.base) && t.pos === '助動詞'],
  ['past', (t) => t.conjType === '特殊・タ' && t.conjForm !== '仮定形'],
  ['conditional', (t) => (t.conjType === '特殊・タ' && t.conjForm === '仮定形') || (t.surface === 'ば' && t.pos === '助詞')],
  ['polite', (t) => t.base === 'ます' || t.base === 'です'],
  ['volitional', (t) => /^(う|よう)$/.test(t.base) && t.pos === '助動詞'],
  ['te-form', (t) => /^(て|で)$/.test(t.surface) && t.posDetail === '接続助詞'],
];

const isEnding = (t: Token) => t.pos === '助動詞' || ENDINGS.some(([, test]) => test(t));

/** e.g. "verb · past, polite" for 食べ in 食べました. */
export function formLabel(tokens: Token[], i: number): string {
  const t = tokens[i];
  if (t.isName) return 'name';
  const naAdj = t.posDetail === '形容動詞語幹';
  const pos = naAdj ? 'na-adjective' : (POS[t.pos] ?? t.pos);
  if (t.pos !== '動詞' && t.pos !== '形容詞' && !naAdj) return pos;
  const forms = new Set<string>();
  // だ/です after a verb starts a new idea (食べるでしょう is "probably eats", not a verb form),
  // except in 〜ませんでした.
  const copula = (j: number) => /^特殊・(ダ|デス)$/.test(tokens[j].conjType) && tokens[j - 1].base !== 'ん';
  for (let j = i + 1; j < tokens.length && isEnding(tokens[j]) && !(t.pos === '動詞' && copula(j)); j++) {
    for (const [label, test] of ENDINGS) if (test(tokens[j])) forms.add(label);
    if (forms.has('te-form')) break; // what follows て (いる, しまう…) is its own word
  }
  const labels = ENDINGS.map(([l]) => l).filter((l) => forms.has(l));
  if (!labels.length && !naAdj && t.conjForm !== '*') labels.push(FORMS[t.conjForm] ?? t.conjForm);
  return labels.length ? `${pos} · ${labels.join(', ')}` : pos;
}
