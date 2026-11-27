// Pure steps behind the Flashcards and Quiz screens, kept apart so they can be unit-tested.
import type { Card, DictEntry, Grade } from '../../contracts.ts';
import { STORES, req } from '../../store/db.ts';
import type { Question, Word } from '../../study/quiz.ts';

/** Next-interval label on a grade button: <1m, 10m, 5h, 3d, 2w, 4mo, 1.5y. */
export function formatInterval(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d`;
  if (d < 30) return `${Math.round(d / 7)}w`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${Math.round((d / 365) * 10) / 10}y`;
}

// ── Review session ──

export interface Review {
  /** queue[0] is the card on screen. */
  queue: Card[];
  flipped: boolean;
  /** Ids of the cards graded in this session, newest last (for undo). */
  graded: string[];
}

export const startReview = (queue: Card[]): Review => ({ queue, flipped: false, graded: [] });

export const flip = (r: Review): Review => ({ ...r, flipped: true });

/** Again shows the card again three cards later, as the reference does; other grades drop it. */
export function afterGrade(r: Review, updated: Card, grade: Grade): Review {
  const rest = r.queue.slice(1);
  if (grade === 1) rest.splice(Math.min(3, rest.length), 0, updated);
  return { queue: rest, flipped: false, graded: [...r.graded, updated.id] };
}

/** The card whose grade was undone comes back to the front, face down. */
export const afterUndo = (r: Review, restored: Card): Review => ({
  queue: [restored, ...r.queue.filter((c) => c.id !== restored.id)],
  flipped: false,
  graded: r.graded.slice(0, -1),
});

/** After a card tool: the card stays in the session only while it can still be reviewed. */
export function afterEdit(r: Review, card: Card): Review {
  const keep = card.status === 'learning' && !card.suspended && !card.deletedAt;
  return { ...r, queue: r.queue.flatMap((c) => (c.id !== card.id ? [c] : keep ? [card] : [])) };
}

// ── Quiz run ──

export interface Run {
  index: number;
  /** Option chosen for the current question; set once answered. */
  picked?: number;
  score: number;
  streak: number;
  best: number;
  /** Card ids answered wrong. */
  missed: string[];
  /** Left early with Esc. */
  left?: boolean;
}

export const startRun = (): Run => ({ index: 0, score: 0, streak: 0, best: 0, missed: [] });

export function answer(r: Run, q: Question, choice: number): Run {
  if (r.picked !== undefined) return r;
  const ok = choice === q.answer;
  const streak = ok ? r.streak + 1 : 0;
  return {
    ...r,
    picked: choice,
    score: r.score + (ok ? 1 : 0),
    streak,
    best: Math.max(r.best, streak),
    missed: ok ? r.missed : [...r.missed, q.cardId],
  };
}

export const nextQuestion = (r: Run): Run => (r.picked === undefined ? r : { ...r, index: r.index + 1, picked: undefined });

/** Questions answered so far (the current one counts once picked). */
export const answered = (r: Run) => r.index + (r.picked === undefined ? 0 : 1);

// ── Dictionary padding for the quiz ──

/** Random common dictionary entries as distractor candidates for users with few cards. */
export async function samplePadding(db: IDBDatabase, n = 300, random = Math.random): Promise<Word[]> {
  const keys = await req(db.transaction(STORES.dictWords).objectStore(STORES.dictWords).getAllKeys());
  const picks = new Set<IDBValidKey>();
  while (picks.size < Math.min(n, keys.length)) picks.add(keys[Math.floor(random() * keys.length)]);
  const store = db.transaction(STORES.dictWords).objectStore(STORES.dictWords);
  const entries = await Promise.all([...picks].map((k) => req(store.get(k)) as Promise<DictEntry>));
  return entries
    .map((e) => ({
      term: e.kanji[0] ?? e.kana[0] ?? '',
      reading: e.kana[0] ?? '',
      meaning: e.senses[0]?.gloss[0] ?? '',
      pos: e.senses[0]?.pos[0] ?? '',
    }))
    .filter((w) => w.term && w.meaning);
}
