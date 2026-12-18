// Typed access to the IndexedDB stores (docs/architecture.md §3.10). Every function takes the
// database from openDb() so tests can use a fresh one.
import type { Card, Line, ReviewLog, RomMeta, Settings } from '../contracts.ts';
import { defaultSettings } from '../contracts.ts';
import { STORES, done, req } from './db.ts';

type Store = (typeof STORES)[keyof typeof STORES];

export const HISTORY_PER_ROM = 500;

const read = (db: IDBDatabase, store: Store) => db.transaction(store).objectStore(store);

async function put(db: IDBDatabase, store: Store, value: unknown, key?: string) {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  await done(tx);
}

async function remove(db: IDBDatabase, store: Store, key: string) {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await done(tx);
}

// ── roms ──
export const getRom = (db: IDBDatabase, id: string) =>
  req(read(db, STORES.roms).get(id)) as Promise<RomMeta | undefined>;
export const listRoms = (db: IDBDatabase) => req(read(db, STORES.roms).getAll()) as Promise<RomMeta[]>;
export const putRom = (db: IDBDatabase, rom: RomMeta) => put(db, STORES.roms, rom);
export const deleteRom = (db: IDBDatabase, id: string) => remove(db, STORES.roms, id);

// ── history ──
/** Oldest first. */
export async function listLines(db: IDBDatabase, romId: string): Promise<Line[]> {
  const lines = (await req(read(db, STORES.history).index('romId').getAll(romId))) as Line[];
  return lines.sort((a, b) => a.at - b.at);
}

/** Adds or replaces a line (also used for text fixes) and drops the oldest beyond HISTORY_PER_ROM. */
export async function putLine(db: IDBDatabase, line: Line) {
  const tx = db.transaction(STORES.history, 'readwrite');
  const store = tx.objectStore(STORES.history);
  store.put(line);
  const r = store.index('romId').getAllKeys(line.romId);
  r.onsuccess = () => {
    // Keys are `romId/at`, so ordering by the number after the slash is oldest first.
    const keys = (r.result as string[]).sort((a, b) => Number(a.split('/').pop()) - Number(b.split('/').pop()));
    for (const k of keys.slice(0, Math.max(0, keys.length - HISTORY_PER_ROM))) store.delete(k);
  };
  await done(tx);
}

export const deleteLine = (db: IDBDatabase, id: string) => remove(db, STORES.history, id);

export async function clearHistory(db: IDBDatabase) {
  const tx = db.transaction(STORES.history, 'readwrite');
  tx.objectStore(STORES.history).clear();
  await done(tx);
}

// ── settings ──
export async function getSettings(db: IDBDatabase): Promise<Settings> {
  const s = ((await req(read(db, STORES.settings).get('settings'))) ?? {}) as Partial<Settings>;
  const d = defaultSettings;
  const keys = { ...d.keys, ...s.keys };
  // Pause is new in 0.3: a key the user already gave to something else keeps its job, and Pause starts without one.
  if (!s.keys?.pause && Object.values(s.keys ?? {}).includes(d.keys.pause)) keys.pause = '';
  // Next region is new in 0.4 and takes Tab, the old Fast-forward default: Fast-forward moves to its new key
  // unless that key is taken; Tab kept for something else leaves Next region without one.
  if (!s.keys?.nextBox) {
    const taken = Object.values(s.keys ?? {});
    if (s.keys?.fastForward === 'Tab' && !taken.includes(d.keys.fastForward)) keys.fastForward = d.keys.fastForward;
    if (Object.entries(keys).some(([a, c]) => a !== 'nextBox' && c === d.keys.nextBox)) keys.nextBox = '';
  }
  return {
    ...d,
    ...s,
    quiz: { ...d.quiz, ...s.quiz },
    keys,
    pad: { ...d.pad, ...s.pad },
  };
}

export const saveSettings = (db: IDBDatabase, s: Settings) => put(db, STORES.settings, s, 'settings');

// ── vocab ──
export const getCard = (db: IDBDatabase, id: string) =>
  req(read(db, STORES.vocab).get(id)) as Promise<Card | undefined>;
/** Every card, soft-deleted ones included. */
export const allCards = (db: IDBDatabase) => req(read(db, STORES.vocab).getAll()) as Promise<Card[]>;
export const putCard = (db: IDBDatabase, card: Card) => put(db, STORES.vocab, card);

// ── reviewLog ──
export const allReviewLogs = (db: IDBDatabase) =>
  req(read(db, STORES.reviewLog).getAll()) as Promise<ReviewLog[]>;
export const cardReviewLogs = (db: IDBDatabase, cardId: string) =>
  req(read(db, STORES.reviewLog).index('cardId').getAll(cardId)) as Promise<ReviewLog[]>;

/** What the quiz's Mixed / Recent sources need: the last `n` lines (all games) and reviewed card ids. */
export async function recentActivity(db: IDBDatabase, n = 30) {
  // shortcut: reads whole stores (≤ 500 lines per game, every review log); add an `at` index if it gets slow.
  const lines = ((await req(read(db, STORES.history).getAll())) as Line[]).sort((a, b) => b.at - a.at);
  const logs = (await allReviewLogs(db)).sort((a, b) => b.at - a.at);
  return { lines: lines.slice(0, n).map((l) => l.text), cardIds: logs.slice(0, n).map((l) => l.cardId) };
}
