import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { STORES, done, openDb, req } from './db.ts';

test('schema has every store and the vocab indexes', async () => {
  const db = await openDb('test-schema');
  expect([...db.objectStoreNames].sort()).toEqual(Object.values(STORES).sort());
  const tx = db.transaction([STORES.vocab, STORES.settings], 'readwrite');
  expect([...tx.objectStore(STORES.vocab).indexNames].sort()).toEqual(['nextReviewAt', 'romId', 'term']);
  tx.objectStore(STORES.settings).put({ theme: 'dark' }, 'settings');
  await done(tx);
  const got = await req(db.transaction(STORES.settings).objectStore(STORES.settings).get('settings'));
  expect(got).toEqual({ theme: 'dark' });
});
