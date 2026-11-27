// Grammar notes from token windows (docs/architecture.md §3.6). Rule text lives in grammar-rules.json.
import type { GrammarNote, Token } from '../../contracts.ts';
import rules from './grammar-rules.json' with { type: 'json' };

/** Rule keys (IPADIC/kuromoji names) → Token fields. Each value is `a|b|c`, matched against the whole field. */
const FIELDS: Record<string, keyof Token> = {
  surface: 'surface',
  basic_form: 'base',
  pos: 'pos',
  pos_detail: 'posDetail',
  form: 'conjForm',
  type: 'conjType',
};

const compiled = rules.map((r) => ({
  ...r,
  match: r.match.map((cond) =>
    Object.entries(cond).map(([k, v]) => {
      if (!FIELDS[k]) throw new Error(`grammar rule ${r.id}: unknown key ${k}`);
      return [FIELDS[k], new RegExp(`^(?:${v})$`)] as const;
    }),
  ),
}));

/** Every rule match in the line, ordered by position. */
export function matchGrammar(tokens: Token[]): GrammarNote[] {
  const notes: GrammarNote[] = [];
  for (const { match, id, level, title, note, example } of compiled)
    for (let i = 0; i + match.length <= tokens.length; i++)
      if (match.every((conds, k) => conds.every(([f, re]) => re.test(String(tokens[i + k][f])))))
        notes.push({ id, level, title, note, example, span: [i, i + match.length - 1] });
  return notes.sort((a, b) => a.span[0] - b.span[0] || a.span[1] - b.span[1]);
}
