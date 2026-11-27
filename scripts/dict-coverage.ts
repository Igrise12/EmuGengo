// Share of nouns, verbs and adjectives that get a dictionary meaning (docs/architecture.md §6):
// tokenize + lookup through analyze(), so "meaning" is the gloss the panel would show.
// Usage: node scripts/dict-coverage.ts [lines.txt]   (after npm run build:dict; run from the repo root)
// In the text file, `#` lines are skipped and `# names: A, B` sets the names list.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importDict } from '../app/src/dict/dict.ts';
import { analyze } from '../app/src/nlp/analyze.ts';

const root = join(import.meta.dirname, '..');
const file = process.argv[2] ?? join(import.meta.dirname, 'dict-coverage-sample.txt');

// The app fetches /dict-data/…; here those are the built files under app/public.
globalThis.fetch = (async (url: string) => new Response(readFileSync(join(root, 'app/public', url)))) as typeof fetch;
let t0 = performance.now();
await importDict();
console.log(`IndexedDB import (fake-indexeddb in Node): ${Math.round(performance.now() - t0)} ms`);

const counts: Record<string, [hit: number, total: number]> = { 名詞: [0, 0], 動詞: [0, 0], 形容詞: [0, 0] };
const misses: string[] = [];
let names: string[] = [];
let lines = 0;
t0 = performance.now();
for (const line of readFileSync(file, 'utf8').split('\n').map((l) => l.trim())) {
  if (line.startsWith('# names:')) names = line.slice(8).split(/[,、]/).map((s) => s.trim()).filter(Boolean);
  if (!line || line.startsWith('#')) continue;
  lines++;
  for (const t of (await analyze(line, names)).tokens) {
    const c = counts[t.pos];
    if (!c || t.isName) continue;
    c[1]++;
    if (t.gloss) c[0]++;
    else misses.push(`${t.surface} (${t.base}, ${t.pos}/${t.posDetail})`);
  }
}
const hit = Object.values(counts).reduce((s, c) => s + c[0], 0);
const total = Object.values(counts).reduce((s, c) => s + c[1], 0);
const pct = (h: number, n: number) => `${((100 * h) / (n || 1)).toFixed(1)}% (${h}/${n})`;
console.log(`${lines} lines from ${file}, ${Math.round(performance.now() - t0)} ms`);
for (const [pos, [h, n]] of Object.entries(counts)) console.log(`  ${pos}: ${pct(h, n)}`);
console.log(`coverage: ${pct(hit, total)}  (names excluded)`);
if (misses.length) console.log(`no meaning: ${misses.join(', ')}`);
