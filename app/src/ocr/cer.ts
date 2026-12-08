/**
 * Not counted as errors: whitespace (box line breaks, OCR spacing) and full- vs half-width ASCII forms
 * (! and ! read the same).
 */
const chars = (s: string) => [...s.replace(/\s+/g, '').replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))];

/** Character error rate: Levenshtein distance / reference length (1 when the reference is empty and the output is not). */
export function cer(output: string, reference: string): number {
  const a = chars(output), b = chars(reference);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return b.length ? prev[b.length] / b.length : a.length ? 1 : 0;
}

/** Edit distance and reference length, for pooling an overall rate over many frames. */
export function editStats(output: string, reference: string): { edits: number; length: number } {
  const length = chars(reference).length;
  return { edits: Math.round(cer(output, reference) * length), length };
}

/** One text read a little differently (姉 for 妹, a dropped mark): at most a fifth of `old`'s characters differ. */
export const alike = (now: string, old: string) => cer(now, old) <= 0.2;
