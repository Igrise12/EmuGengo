// Review queue, browse list and header counts (docs/architecture.md §3.7, docs/design.md §2.7).
import { State } from 'ts-fsrs';
import type { Card, CardStatus } from '../contracts.ts';
import { allCards, allReviewLogs, getSettings } from '../store/stores.ts';
import { normalizeTerm } from './cards.ts';

export type CardSort = 'due' | 'newest' | 'az' | 'weakest' | 'missed';
export interface CardFilter {
  romId?: string;
  status?: CardStatus;
  tag?: string;
  text?: string;
}

const missed = (c: Card) => c.timesWrong + c.srs.lapses;

const SORTS: Record<CardSort, (a: Card, b: Card) => number> = {
  due: (a, b) => a.nextReviewAt - b.nextReviewAt,
  newest: (a, b) => b.createdAt - a.createdAt,
  az: (a, b) => (a.reading || a.term).localeCompare(b.reading || b.term, 'ja'),
  // Lowest FSRS stability = least likely to be remembered; never-reviewed cards (0) come first.
  weakest: (a, b) => a.srs.stability - b.srs.stability,
  missed: (a, b) => missed(b) - missed(a),
};

export const sortCards = (cards: Card[], sort: CardSort) => [...cards].sort(SORTS[sort]);

export function filterCards(cards: Card[], f: CardFilter) {
  const text = f.text && normalizeTerm(f.text);
  return cards.filter(
    (c) =>
      (!f.romId || c.romId === f.romId) &&
      (!f.status || c.status === f.status) &&
      (!f.tag || c.tags?.includes(f.tag)) &&
      (!text || [c.term, c.reading, c.romaji, c.meaning, c.note ?? ''].some((s) => normalizeTerm(s).includes(text))),
  );
}

const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0);

/** Never-reviewed cards that got their first review today (local day). */
async function newReviewedToday(db: IDBDatabase, now: number) {
  // shortcut: scans the whole review log; add an `at` index to reviewLog if it gets slow.
  const from = startOfDay(now);
  return (await allReviewLogs(db)).filter((l) => l.at >= from && l.before.state === State.New).length;
}

const reviewable = (c: Card, now: number) =>
  c.status === 'learning' && !c.suspended && !c.deletedAt && c.nextReviewAt <= now;

/** Due learning cards; never-reviewed ones are capped by the daily new-card limit (oldest added first). */
export async function reviewQueue(db: IDBDatabase, now = Date.now(), sort: CardSort = 'due', filter: CardFilter = {}) {
  const [cards, settings, newToday] = await Promise.all([allCards(db), getSettings(db), newReviewedToday(db, now)]);
  const due = filterCards(cards, filter).filter((c) => reviewable(c, now));
  const fresh = due
    .filter((c) => c.srs.state === State.New)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, Math.max(0, settings.newCardsPerDay - newToday));
  return sortCards([...due.filter((c) => c.srs.state !== State.New), ...fresh], sort);
}

/** The browse list: every non-deleted card. */
export async function browseCards(db: IDBDatabase, sort: CardSort = 'due', filter: CardFilter = {}) {
  return sortCards(filterCards((await allCards(db)).filter((c) => !c.deletedAt), filter), sort);
}

/** Header: "Due 8 · New 3/10 · Total 54". */
export async function queueCounts(db: IDBDatabase, now = Date.now()) {
  const [queue, cards, settings, newToday] = await Promise.all([
    reviewQueue(db, now),
    allCards(db),
    getSettings(db),
    newReviewedToday(db, now),
  ]);
  return {
    due: queue.length,
    newToday,
    newLimit: settings.newCardsPerDay,
    total: cards.filter((c) => !c.deletedAt).length,
  };
}
