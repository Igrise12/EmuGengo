// The one call the UI makes for a line: tokens + dictionary + form labels + grammar notes.
import type { AnalyzedLine } from '../contracts.ts';
import { lookup, posMatches } from '../dict/dict.ts';
import { formLabel } from './grammar/labels.ts';
import { matchGrammar } from './grammar/match.ts';
import { tokenize } from './tokenize.ts';

/** Parts of speech that get a dictionary lookup; particles, endings and symbols are shown plain. */
const CONTENT = new Set(['名詞', '動詞', '形容詞', '副詞', '連体詞', '接続詞', '感動詞']);

export async function analyze(text: string, names: string[] = []): Promise<AnalyzedLine> {
  const tokens = await tokenize(text, names);
  const analyzed = await Promise.all(
    tokens.map(async (t, i) => {
      const entries = !t.isName && CONTENT.has(t.pos) ? await lookup(t) : [];
      // A best entry of another part of speech is a homograph (a verb read as the noun "ant"):
      // no short meaning beats a wrong one; the word card still lists the entries.
      const gloss = entries[0] && posMatches(entries[0], t) ? entries[0].senses[0]?.gloss[0] : undefined;
      return { ...t, entries, gloss, formLabel: formLabel(tokens, i) };
    }),
  );
  return { tokens: analyzed, grammar: matchGrammar(tokens) };
}
