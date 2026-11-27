// kuromoji → Token[] with hiragana readings, romaji and furigana runs (docs/architecture.md §3.4).
import type { IpadicFeatures, Tokenizer } from 'kuromoji';
// kuromoji's own loader (kuromoji.builder) breaks in a Vite page: its browser build needs Node's
// `path`, its gunzip library needs a global `this`, and Vite's dev server sends .gz files with
// Content-Encoding: gzip so they arrive already decoded. We load the dictionary ourselves instead.
// @ts-expect-error kuromoji internals ship without types
import KuromojiTokenizer from 'kuromoji/src/Tokenizer.js';
// @ts-expect-error kuromoji internals ship without types
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
import { toHiragana, toRomaji } from 'wanakana';
import type { RubyRun, Token } from '../contracts.ts';

// Node (tests, scripts) reads the package's files from the repo root; the page fetches the copies
// that scripts/build-dict.ts puts in public/dict/. getBuiltinModule keeps `fs` out of the bundle.
const fs = globalThis.process?.getBuiltinModule?.('fs');
const DIC_PATH = fs ? 'node_modules/kuromoji/dict/' : '/dict/';
const DIC_FILES = ['base', 'check', 'tid', 'tid_pos', 'tid_map', 'cc', 'unk', 'unk_pos', 'unk_map', 'unk_char', 'unk_compat', 'unk_invoke'];

async function loadDicFile(name: string): Promise<ArrayBuffer> {
  const url = `${DIC_PATH}${name}.dat.gz`;
  let bytes: Uint8Array<ArrayBuffer>;
  if (fs) bytes = new Uint8Array(fs.readFileSync(url));
  else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer; // already decoded by the server
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** Same steps as kuromoji's DictionaryLoader.load. */
async function buildTokenizer(): Promise<Tokenizer<IpadicFeatures>> {
  const [base, check, tid, tidPos, tidMap, cc, unk, unkPos, unkMap, unkChar, unkCompat, unkInvoke] = await Promise.all(DIC_FILES.map(loadDicFile));
  const u8 = (b: ArrayBuffer) => new Uint8Array(b);
  const dic = new DynamicDictionaries();
  dic.loadTrie(new Int32Array(base), new Int32Array(check));
  dic.loadTokenInfoDictionaries(u8(tid), u8(tidPos), u8(tidMap));
  dic.loadConnectionCosts(new Int16Array(cc));
  dic.loadUnknownDictionaries(u8(unk), u8(unkPos), u8(unkMap), u8(unkChar), new Uint32Array(unkCompat), u8(unkInvoke));
  return new KuromojiTokenizer(dic);
}

let tokenizer: Promise<Tokenizer<IpadicFeatures>> | undefined;
const getTokenizer = () =>
  (tokenizer ??= buildTokenizer().catch((e) => {
    tokenizer = undefined; // let the next line retry
    throw e;
  }));

const KANJI = /[々〆ヶ㐀-䶿一-鿿豈-﫿]/; // incl. 々 〆 ヶ
const KANA_ONLY = /^[ぁ-ゟ゠-ヿ]+$/;
// Keep ー as written (コーヒー → こーひー, not こうひい).
const hira = (s: string) => toHiragana(s, { convertLongVowelMark: false });
const PARTICLE_ROMAJI: Record<string, string> = { は: 'wa', へ: 'e', を: 'o' };

/** Ruby only over kanji runs; kana runs are matched against the reading to find each kanji run's share. */
export function rubyRuns(surface: string, reading: string): RubyRun[] {
  const runs = surface.match(new RegExp(`${KANJI.source}+|(?:(?!${KANJI.source}).)+`, 'gu')) ?? [];
  if (!reading || !runs.some((r) => KANJI.test(r))) return [{ text: surface }];
  const esc = (s: string) => hira(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`^${runs.map((r) => (KANJI.test(r) ? '(.+?)' : esc(r))).join('')}$`, 'u').exec(reading);
  if (!m) return [{ text: surface, rt: reading }];
  let g = 1;
  return runs.map((r) => (KANJI.test(r) ? { text: r, rt: m[g++] } : { text: r }));
}

function toToken(t: IpadicFeatures): Token {
  // kuromoji gives symbols themselves (！) or '*' as the reading; keep only real kana.
  const kata = KANA_ONLY.test(t.reading ?? '') ? t.reading! : KANA_ONLY.test(t.surface_form) ? t.surface_form : '';
  const reading = hira(kata);
  return {
    surface: t.surface_form,
    base: t.basic_form && t.basic_form !== '*' ? t.basic_form : t.surface_form,
    reading,
    // Romaji from katakana so ー becomes a long vowel (コーヒー → koohii).
    romaji: (t.pos === '助詞' && PARTICLE_ROMAJI[t.surface_form]) || toRomaji(kata),
    pos: t.pos,
    posDetail: t.pos_detail_1,
    conjType: t.conjugated_type,
    conjForm: t.conjugated_form,
    isName: t.pos_detail_1 === '固有名詞',
    ruby: rubyRuns(t.surface_form, reading),
  };
}

const cache = new Map<string, Token[]>();

/** Tokens for one line. Listed names become single name tokens even when kuromoji would split them. */
export async function tokenize(text: string, names: string[] = []): Promise<Token[]> {
  const key = `${names.join('\u0000')}\u0001${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t = await getTokenizer();
  const list = names.filter(Boolean).sort((a, b) => b.length - a.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = list.length ? text.split(new RegExp(`(${list.map(esc).join('|')})`)) : [text];
  const tokens = parts.flatMap((p, i): Token[] => {
    if (i % 2 === 0) return p ? t.tokenize(p).map(toToken) : [];
    // A listed name keeps a reading only when kuromoji knows it whole (or it is kana): readings
    // pieced together from a split are usually wrong (成歩堂 → なるふどう).
    const pieces = t.tokenize(p);
    const one = toToken(pieces.length === 1 ? pieces[0] : ({ surface_form: p, reading: '*' } as IpadicFeatures));
    return [{ ...one, base: p, pos: '名詞', posDetail: '固有名詞', conjType: '*', conjForm: '*', isName: true }];
  });
  if (cache.size > 2000) cache.clear(); // shortcut: crude bound; a session rarely reads this many lines
  cache.set(key, tokens);
  return tokens;
}
