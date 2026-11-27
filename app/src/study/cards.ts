// Flashcard records (docs/architecture.md §3.7, docs/design.md §2.6–2.7).
import type { AnalyzedToken, Card, CardStatus, Line } from '../contracts.ts';
import { allCards, getCard, putCard } from '../store/stores.ts';
import { newSrs } from './srs.ts';

export const MEANING_MAX = 200;

/** Dedup key: width-folded, katakana → hiragana, trimmed, lower-case. */
export const normalizeTerm = (s: string) =>
  s
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export async function findCard(db: IDBDatabase, term: string): Promise<Card | undefined> {
  const key = normalizeTerm(term);
  // shortcut: scans every card because the `term` index holds the raw term; fine for a few thousand cards.
  return (await allCards(db)).find((c) => normalizeTerm(c.term) === key);
}

type NewCard = Pick<Card, 'kind' | 'term' | 'reading' | 'romaji' | 'meaning' | 'pos' | 'romId' | 'context' | 'note'>;

/** Creates the card, or updates the existing card with the same normalised term (reviving a deleted one). */
async function upsert(db: IDBDatabase, fresh: NewCard, status: CardStatus, now: number): Promise<Card> {
  const old = await findCard(db, fresh.term);
  const card: Card = old
    ? {
        ...old,
        // Keep the user's edits; fill what is empty and take the newest context.
        reading: old.reading || fresh.reading,
        romaji: old.romaji || fresh.romaji,
        meaning: old.meaning || fresh.meaning,
        pos: old.pos || fresh.pos,
        note: old.note || fresh.note,
        romId: fresh.romId,
        context: fresh.context ?? old.context,
        updatedAt: now,
        deletedAt: undefined,
      }
    : {
        ...fresh,
        id: crypto.randomUUID(),
        status,
        srs: newSrs(now),
        nextReviewAt: now,
        timesCorrect: 0,
        timesWrong: 0,
        createdAt: now,
        updatedAt: now,
      };
  const result = withStatus(card, status, now);
  await putCard(db, result);
  return result;
}

/**
 * A card from a word of a line. `status` is what the word card's switch chose (Learning adds it to
 * reviews; Known / Ignored also need a record so the word stays marked).
 */
export function addWord(
  db: IDBDatabase,
  token: AnalyzedToken,
  romId: string,
  context?: { text: string; image?: Blob },
  status: CardStatus = 'learning',
  now = Date.now(),
) {
  const sense = token.entries[0]?.senses[0];
  return upsert(
    db,
    {
      kind: sense?.pos.includes('exp') ? 'expression' : 'word',
      term: token.base || token.surface,
      reading: token.reading,
      romaji: token.romaji,
      meaning: (token.gloss ?? sense?.gloss[0] ?? '').slice(0, MEANING_MAX),
      pos: token.pos,
      romId,
      context,
      note: undefined,
    },
    status,
    now,
  );
}

/** A sentence card: front = the line and screenshot, back = reading + the user's note. */
export function addSentence(db: IDBDatabase, line: Line, tokens: AnalyzedToken[], note?: string, now = Date.now()) {
  return upsert(
    db,
    {
      kind: 'sentence',
      term: line.text,
      reading: tokens.map((t) => t.reading || t.surface).join(''),
      romaji: tokens.map((t) => t.romaji).filter(Boolean).join(' '),
      meaning: '',
      pos: '',
      romId: line.romId,
      context: { text: line.text, image: line.image },
      note,
    },
    'learning',
    now,
  );
}

function withStatus(card: Card, status: CardStatus, now: number): Card {
  return { ...card, status, knownAt: status === 'known' ? (card.knownAt ?? now) : undefined, updatedAt: now };
}

async function update(db: IDBDatabase, id: string, change: (c: Card) => Card) {
  const card = await getCard(db, id);
  if (!card) throw new Error(`No card ${id}`);
  const next = change(card);
  await putCard(db, next);
  return next;
}

export const setStatus = (db: IDBDatabase, id: string, status: CardStatus, now = Date.now()) =>
  update(db, id, (c) => withStatus(c, status, now));

export const editCard = (
  db: IDBDatabase,
  id: string,
  edit: { meaning?: string; note?: string; tags?: string[] },
  now = Date.now(),
) =>
  update(db, id, (c) => ({
    ...c,
    ...edit,
    meaning: (edit.meaning ?? c.meaning).slice(0, MEANING_MAX),
    updatedAt: now,
  }));

export const setSuspended = (db: IDBDatabase, id: string, suspended: boolean, now = Date.now()) =>
  update(db, id, (c) => ({ ...c, suspended, updatedAt: now }));

/** Soft delete. */
export const deleteCard = (db: IDBDatabase, id: string, now = Date.now()) =>
  update(db, id, (c) => ({ ...c, deletedAt: now, updatedAt: now }));

/** Quiz answers change only the counters, never the FSRS state. */
export async function applyQuizResults(db: IDBDatabase, results: { cardId: string; correct: boolean }[]) {
  for (const r of results)
    await update(db, r.cardId, (c) => ({
      ...c,
      timesCorrect: c.timesCorrect + (r.correct ? 1 : 0),
      timesWrong: c.timesWrong + (r.correct ? 0 : 1),
    }));
}
