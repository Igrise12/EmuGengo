import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { defaultSettings } from '../contracts.ts';
import { STORES, done, openDb } from './db.ts';
import { HISTORY_PER_ROM, getSettings, listLines, putLine, recentActivity } from './stores.ts';

test('history keeps the newest lines per ROM, oldest first', async () => {
  const db = await openDb('stores-history');
  for (let at = 1; at <= HISTORY_PER_ROM + 5; at++)
    await putLine(db, { id: `rom/${at}`, romId: 'rom', at, text: `line ${at}`, frameHash: 'h' });
  await putLine(db, { id: 'other/1', romId: 'other', at: 1, text: 'x', frameHash: 'h' });
  const lines = await listLines(db, 'rom');
  expect(lines).toHaveLength(HISTORY_PER_ROM);
  expect(lines[0].at).toBe(6);
  expect(lines.at(-1)!.at).toBe(HISTORY_PER_ROM + 5);
  expect(await listLines(db, 'other')).toHaveLength(1);
  expect((await recentActivity(db, 2)).lines).toEqual([`line ${HISTORY_PER_ROM + 5}`, `line ${HISTORY_PER_ROM + 4}`]);
});

test('settings read merges stored values over the defaults', async () => {
  const db = await openDb('stores-settings');
  expect(await getSettings(db)).toEqual(defaultSettings);
  const tx = db.transaction(STORES.settings, 'readwrite');
  tx.objectStore(STORES.settings).put({ theme: 'light', quiz: { count: 5 } }, 'settings');
  await done(tx);
  const s = await getSettings(db);
  expect(s.theme).toBe('light');
  expect(s.quiz).toEqual({ ...defaultSettings.quiz, count: 5 });
  expect(s.keys).toEqual(defaultSettings.keys);
});
