// IndexedDB schema (docs/architecture.md §3.10). One database at the app's fixed origin.

export const DB_NAME = 'gba-text-reader';
export const DB_VERSION = 1;

/** Store names. `settings` holds the Settings object under "settings" and the imported dictionary version under "dictVersion". */
export const STORES = {
  roms: 'roms', // RomMeta, key id
  history: 'history', // Line, key id (`romId/at`), index romId
  vocab: 'vocab', // Card, key id, indexes nextReviewAt, term, romId
  reviewLog: 'reviewLog', // ReviewLog, key id, index cardId
  settings: 'settings', // out-of-line keys
  dictWords: 'dictWords', // DictEntry + `forms: string[]`, key id, multiEntry index forms
  dictKanji: 'dictKanji', // KanjiInfo, key literal
} as const;

export const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** Resolves when the transaction has committed; rejects on error or abort. */
export const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

const open = new Map<string, Promise<IDBDatabase>>();

/** `name` is only overridden by tests that want a fresh database. */
export function openDb(name = DB_NAME): Promise<IDBDatabase> {
  let p = open.get(name);
  if (!p) {
    const r = indexedDB.open(name, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore(STORES.roms, { keyPath: 'id' });
      db.createObjectStore(STORES.history, { keyPath: 'id' }).createIndex('romId', 'romId');
      const vocab = db.createObjectStore(STORES.vocab, { keyPath: 'id' });
      vocab.createIndex('nextReviewAt', 'nextReviewAt');
      vocab.createIndex('term', 'term');
      vocab.createIndex('romId', 'romId');
      db.createObjectStore(STORES.reviewLog, { keyPath: 'id' }).createIndex('cardId', 'cardId');
      db.createObjectStore(STORES.settings);
      db.createObjectStore(STORES.dictWords, { keyPath: 'id' }).createIndex('forms', 'forms', {
        multiEntry: true,
      });
      db.createObjectStore(STORES.dictKanji, { keyPath: 'literal' });
    };
    p = req(r);
    open.set(name, p);
  }
  return p;
}
