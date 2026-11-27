// Downloads one pinned jmdict-simplified release, verifies it, and writes the compact files the app
// imports into IndexedDB (app/public/dict-data/). Also copies kuromoji's dictionary to app/public/dict/.
// Usage: node scripts/build-dict.ts
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KanjiInfo } from '../app/src/contracts.ts';
import type { WordRecord } from '../app/src/dict/dict.ts';

const RELEASE = '3.6.2+20261123231529';
/** Bump when the output shape changes, so the app re-imports. */
const VERSION = `${RELEASE}/2`;
const BASE = `https://github.com/scriptin/jmdict-simplified/releases/download/${encodeURIComponent(RELEASE)}/`;
const SOURCES = {
  words: { file: `jmdict-eng-common-${RELEASE}.json.tgz`, sha256: '6d2fc77c0b586c22b419d3b83fec39d98e69cbe18f1646c2bdc4c93c153605ea' },
  kanji: { file: `kanjidic2-en-${RELEASE}.json.tgz`, sha256: '0d3057a0e6cb80fe7df6b0d239e994cce2ea73cac8466711d9bcb04dac1180c7' },
  // CC BY-SA 4.0 legal code as shipped in the repository at the release tag.
  licence: {
    url: `https://raw.githubusercontent.com/scriptin/jmdict-simplified/${encodeURIComponent(RELEASE)}/LICENSE.txt`,
    file: `LICENSE-${RELEASE}.txt`,
    sha256: '7abe19ec9bb73b36141b999b861d24ad855e808bafe0f81e84cce28556f6c297',
  },
};

const root = join(import.meta.dirname, '..');
const cache = join(root, '.cache');
const out = join(root, 'app/public/dict-data');

/** Cached, hash-checked download. */
async function fetchPinned(file: string, sha256: string, url = BASE + encodeURIComponent(file)): Promise<Buffer> {
  const path = join(cache, file);
  let buf = existsSync(path) ? readFileSync(path) : undefined;
  if (!buf || hash(buf) !== sha256) {
    console.log(`downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    if (hash(buf) !== sha256) throw new Error(`${file}: SHA-256 ${hash(buf)} does not match the pinned ${sha256}`);
    mkdirSync(cache, { recursive: true });
    writeFileSync(path, buf);
  }
  return buf;
}

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Each archive holds one JSON file. */
async function readJson(src: { file: string; sha256: string }) {
  await fetchPinned(src.file, src.sha256);
  return JSON.parse(execFileSync('tar', ['-xzOf', join(cache, src.file)], { maxBuffer: 1 << 30 }).toString('utf8'));
}

interface JWord {
  id: string;
  kanji: { text: string; common: boolean }[];
  kana: { text: string; common: boolean }[];
  sense: { partOfSpeech: string[]; misc: string[]; gloss: { text: string }[] }[];
}

interface JChar {
  literal: string;
  misc: { strokeCounts: number[]; jlptLevel: number | null };
  readingMeaning: { groups: { readings: { type: string; value: string }[]; meanings: { lang: string; value: string }[] }[] } | null;
}

function copyKuromojiDict() {
  const src = join(root, 'node_modules/kuromoji/dict');
  const dst = join(root, 'app/public/dict');
  mkdirSync(dst, { recursive: true });
  for (const f of readdirSync(src)) {
    const to = join(dst, f);
    if (!existsSync(to) || statSync(to).size !== statSync(join(src, f)).size) cpSync(join(src, f), to);
  }
}

async function main() {
  copyKuromojiDict();
  const metaPath = join(out, 'meta.json');
  if (existsSync(metaPath) && JSON.parse(readFileSync(metaPath, 'utf8')).version === VERSION) {
    console.log(`dict-data already at ${VERSION}`);
    return;
  }

  const jm = await readJson(SOURCES.words);
  const kd = await readJson(SOURCES.kanji);
  const licence = await fetchPinned(SOURCES.licence.file, SOURCES.licence.sha256, SOURCES.licence.url);

  const words: WordRecord[] = (jm.words as JWord[]).map((w) => {
    const forms = [...w.kanji, ...w.kana];
    const uncommon = forms.filter((x) => !x.common).map((x) => x.text);
    return {
      id: w.id,
      kanji: w.kanji.map((k) => k.text),
      kana: w.kana.map((k) => k.text),
      common: forms.some((x) => x.common),
      senses: w.sense.map((s) => ({ pos: s.partOfSpeech, gloss: s.gloss.map((g) => g.text) })),
      // Ranking hints (see lookup); left out when empty to keep the file small.
      ...(uncommon.length ? { uncommonForms: uncommon } : {}),
      ...(w.sense.some((s) => s.misc.includes('uk')) ? { usuallyKana: true } : {}),
    };
  });

  const kanji: KanjiInfo[] = (kd.characters as JChar[]).map((c) => {
    const groups = c.readingMeaning?.groups ?? [];
    const readings = (type: string) => groups.flatMap((g) => g.readings.filter((r) => r.type === type).map((r) => r.value));
    return {
      literal: c.literal,
      meanings: groups.flatMap((g) => g.meanings.filter((m) => m.lang === 'en').map((m) => m.value)),
      on: readings('ja_on'),
      kun: readings('ja_kun'),
      strokes: c.misc.strokeCounts[0],
      jlpt: c.misc.jlptLevel ?? undefined,
    };
  });

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'words.json'), JSON.stringify(words));
  writeFileSync(join(out, 'kanji.json'), JSON.stringify(kanji));
  writeFileSync(join(out, 'LICENSE.txt'), licence);
  writeFileSync(
    join(out, 'ATTRIBUTION.txt'),
    `This application uses the JMdict and KANJIDIC2 dictionary files. These files are the property of the
Electronic Dictionary Research and Development Group (EDRDG), and are used in conformance with the
Group's licence: https://www.edrdg.org/edrdg/licence.html

JMdict:    https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project (${jm.dictDate})
KANJIDIC2: https://www.edrdg.org/wiki/index.php/KANJIDIC_Project (${kd.dictDate}, database ${kd.databaseVersion})

The data was taken from the jmdict-simplified release ${RELEASE}
(https://github.com/scriptin/jmdict-simplified, files jmdict-eng-common and kanjidic2-en) and reduced
to the fields this application uses (words.json, kanji.json). These files are distributed under the
Creative Commons Attribution-ShareAlike 4.0 International licence; the full text is in LICENSE.txt
and at https://creativecommons.org/licenses/by-sa/4.0/
`,
  );
  // Written last: its version is what makes a re-run skip the work above.
  writeFileSync(metaPath, JSON.stringify({ version: VERSION, release: RELEASE, dictDate: jm.dictDate, words: words.length, kanji: kanji.length }));
  console.log(`wrote ${words.length} words and ${kanji.length} kanji to ${out}`);
}

await main();
