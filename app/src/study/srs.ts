// FSRS scheduling (docs/architecture.md §3.7). Uses ts-fsrs' legacy `fsrs()` API because its `Card`
// is the shape contracts.ts stores; the v6 `DefaultScheduler` uses a different card shape.
import { createEmptyCard, fsrs } from 'ts-fsrs';
import type { Card, FsrsCard, Grade, ReviewLog } from '../contracts.ts';
import { STORES, done, req } from '../store/db.ts';
import { getSettings } from '../store/stores.ts';

export const newSrs = (now: number): FsrsCard => createEmptyCard(new Date(now));

/** The four outcomes for the grade buttons: due time and interval (ms) of each grade. */
export function previewGrades(srs: FsrsCard, retention: number, now: number) {
  const preview = fsrs({ request_retention: retention }).repeat(srs, new Date(now));
  return ([1, 2, 3, 4] as const).map((grade) => {
    const due = preview[grade].card.due.getTime();
    return { grade, due, intervalMs: due - now };
  });
}

/** Grades a card: writes `srs` and `nextReviewAt` and appends a ReviewLog, in one transaction. */
export async function gradeCard(db: IDBDatabase, cardId: string, grade: Grade, durationMs: number, now = Date.now()) {
  const { targetRetention } = await getSettings(db);
  const tx = db.transaction([STORES.vocab, STORES.reviewLog], 'readwrite');
  const vocab = tx.objectStore(STORES.vocab);
  const card = (await req(vocab.get(cardId))) as Card | undefined;
  if (!card) throw new Error(`No card ${cardId}`);
  const after = fsrs({ request_retention: targetRetention }).next(card.srs, new Date(now), grade).card;
  const updated: Card = { ...card, srs: after, nextReviewAt: after.due.getTime(), updatedAt: now };
  const log: ReviewLog = { id: crypto.randomUUID(), cardId, at: now, grade, durationMs, before: card.srs, after };
  vocab.put(updated);
  tx.objectStore(STORES.reviewLog).put(log);
  await done(tx);
  return updated;
}

/** Undoes the card's most recent grade: restores the FSRS state from before it and drops its log. */
export async function undoLastGrade(db: IDBDatabase, cardId: string) {
  const tx = db.transaction([STORES.vocab, STORES.reviewLog], 'readwrite');
  const logs = tx.objectStore(STORES.reviewLog);
  const vocab = tx.objectStore(STORES.vocab);
  const last = ((await req(logs.index('cardId').getAll(cardId))) as ReviewLog[]).sort((a, b) => b.at - a.at)[0];
  const card = (await req(vocab.get(cardId))) as Card | undefined;
  if (!last || !card) return undefined;
  const restored: Card = { ...card, srs: last.before, nextReviewAt: last.before.due.getTime() };
  vocab.put(restored);
  logs.delete(last.id);
  await done(tx);
  return restored;
}
