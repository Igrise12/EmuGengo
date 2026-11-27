// JMdict / KANJIDIC in IndexedDB (docs/architecture.md §3.5). Data comes from scripts/build-dict.ts.
import type { DictEntry, KanjiInfo, Token } from '../contracts.ts';
import { done, openDb, req, STORES } from '../store/db.ts';

const DATA = '/dict-data/';
/** Key in the `settings` store holding the imported release version. */
const VERSION_KEY = 'dictVersion';
const CHUNK = 2000;

const getJson = async (file: string) => {
  const res = await fetch(DATA + file);
  if (!res.ok) throw new Error(`${DATA}${file}: HTTP ${res.status}`);
  return res.json();
};

/** First-run import of the built files; does nothing when the stored version already matches. */
export async function importDict(onProgress?: (done: number, total: number) => void): Promise<void> {
  const db = await openDb();
  const meta: { version: string } = await getJson('meta.json');
  if ((await req(db.transaction(STORES.settings).objectStore(STORES.settings).get(VERSION_KEY))) === meta.version) return;

  const [words, kanji]: [WordRecord[], KanjiInfo[]] = await Promise.all([getJson('words.json'), getJson('kanji.json')]);
  const total = words.length + kanji.length;
  const clear = db.transaction([STORES.dictWords, STORES.dictKanji], 'readwrite');
  clear.objectStore(STORES.dictWords).clear();
  clear.objectStore(STORES.dictKanji).clear();
  await done(clear);

  // Chunked so the progress bar moves and no single transaction holds everything.
  let n = 0;
  for (const [store, rows] of [[STORES.dictWords, words], [STORES.dictKanji, kanji]] as const) {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      for (const r of rows.slice(i, i + CHUNK)) os.put('kana' in r ? { ...r, forms: [...r.kanji, ...r.kana] } : r);
      await done(tx);
      n += Math.min(CHUNK, rows.length - i);
      onProgress?.(n, total);
    }
  }
  // Stored last so an interrupted import runs again next start.
  const tx = db.transaction(STORES.settings, 'readwrite');
  tx.objectStore(STORES.settings).put(meta.version, VERSION_KEY);
  await done(tx);
}

/** IPADIC part of speech → JMdict tag prefixes (§3.5). */
const POS_TAGS: Record<string, string[]> = {
  名詞: ['n', 'pn', 'suf', 'ctr'], // IPADIC files suffixes and counters (ちゃん, 時半) as nouns
  動詞: ['v'],
  形容詞: ['adj-i'],
  形容動詞: ['adj-na'],
  副詞: ['adv'],
  助詞: ['prt'],
  助動詞: ['aux'],
  接続詞: ['conj'],
  感動詞: ['int'],
  連体詞: ['adj-pn'],
};

/** words.json rows: a DictEntry plus ranking hints written by scripts/build-dict.ts. */
export interface WordRecord extends DictEntry {
  /** Forms JMdict does not mark common (いう in 結う's entry). */
  uncommonForms?: string[];
  /** Some sense is "usually written in kana" (居る, 事). */
  usuallyKana?: boolean;
}

const KANA = /^[\u3040-\u30ff]+$/;

export function posMatches(e: DictEntry, token: Token): boolean {
  const tags = POS_TAGS[token.posDetail === '形容動詞語幹' ? '形容動詞' : token.pos] ?? [];
  return e.senses.some((s) => s.pos.some((p) => tags.some((t) => p.startsWith(t))));
}

async function byForm(form: string): Promise<WordRecord[]> {
  const db = await openDb();
  return req(db.transaction(STORES.dictWords).objectStore(STORES.dictWords).index('forms').getAll(form));
}

/** Entries for a token, best first: part-of-speech match, then common, then entry order (§3.5). */
export async function lookup(token: Token): Promise<WordRecord[]> {
  // kuromoji gives the classical ラ変 form (異議あり → あり); JMdict lists the modern ある.
  let form = token.conjType === 'ラ変' ? token.base.replace(/り$/, 'る') : token.base;
  let entries = await byForm(form);
  if (!entries.length && token.reading) entries = await byForm((form = token.reading));
  // Every entry in the common-only file is common, so homophones written in kana (いる, こと, ほう)
  // tie; the matched form's own commonness, "usually kana", and sense count (a stand-in for
  // frequency) break the tie before entry order.
  const kana = KANA.test(token.surface);
  const key = (e: WordRecord) =>
    [posMatches(e, token), !e.uncommonForms?.includes(form), kana && !!e.usuallyKana, e.common, e.senses.length].map(Number);
  // getAll returns key (id) order, which is JMdict entry order; sort is stable.
  return entries.sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    const i = ka.findIndex((v, j) => v !== kb[j]);
    return i < 0 ? 0 : kb[i] - ka[i];
  });
}

export async function lookupKanji(literal: string): Promise<KanjiInfo | undefined> {
  const db = await openDb();
  return req(db.transaction(STORES.dictKanji).objectStore(STORES.dictKanji).get(literal));
}
