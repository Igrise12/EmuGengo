import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import type { AnalyzedToken } from '../contracts.ts';
import { defaultSettings } from '../contracts.ts';
import { addWord } from '../study/cards.ts';
import { gradeCard } from '../study/srs.ts';
import { exportBackup, importBackup } from './backup.ts';
import { openDb } from './db.ts';
import { allCards, allReviewLogs, getSettings, listLines, listRoms, putLine, putRom, saveSettings } from './stores.ts';

const NOW = Date.UTC(2026, 10, 28, 12);
const tok = { surface: '猫', base: '猫', reading: 'ねこ', romaji: 'neko', pos: '名詞', posDetail: '', conjType: '', conjForm: '', isName: false, ruby: [], entries: [], gloss: 'cat' } satisfies AnalyzedToken;

async function seeded(name: string) {
  const db = await openDb(name);
  const image = new Blob([new Uint8Array([137, 80, 78, 71, 0, 255])], { type: 'image/png' });
  await putRom(db, { id: 'sha', fileName: 'game.gba', title: 'GAME', addedAt: NOW, names: ['ナギサ'] });
  await putLine(db, { id: 'sha/1', romId: 'sha', at: 1, text: '猫だ', frameHash: 'h', image });
  const card = await addWord(db, tok, 'sha', { text: '猫だ', image }, 'learning', NOW);
  await gradeCard(db, card.id, 3, 900, NOW);
  await saveSettings(db, { ...defaultSettings, theme: 'light', quiz: { ...defaultSettings.quiz, count: 7 } });
  return db;
}

const snapshot = async (db: IDBDatabase) => ({
  roms: await listRoms(db),
  lines: await listLines(db, 'sha'),
  cards: await allCards(db),
  logs: await allReviewLogs(db),
  settings: await getSettings(db),
});

test('export → import round trip keeps images and FSRS dates', async () => {
  const json = await exportBackup(await seeded('backup-src'));
  const db = await openDb('backup-dst');
  await saveSettings(db, defaultSettings);
  const counts = await importBackup(db, json);
  expect(counts).toEqual({ roms: 1, history: 1, vocab: 1, reviewLog: 1 });

  const s = await snapshot(db);
  expect(s.roms[0].names).toEqual(['ナギサ']);
  expect(s.settings.theme).toBe('light');
  expect(s.settings.quiz.count).toBe(7);
  const card = s.cards[0];
  expect(card.srs.due).toBeInstanceOf(Date);
  expect(card.srs.last_review).toEqual(new Date(NOW));
  expect(card.nextReviewAt).toBe(card.srs.due.getTime());
  expect(s.logs[0].before.due).toBeInstanceOf(Date);
  const img = card.context!.image!;
  expect(img.type).toBe('image/png');
  expect([...new Uint8Array(await img.arrayBuffer())]).toEqual([137, 80, 78, 71, 0, 255]);
  expect(s.lines[0].image).toBeInstanceOf(Blob);
  // Same data as the source.
  expect(await snapshot(await openDb('backup-src'))).toEqual(s);
});

test('a malformed backup throws and leaves existing data untouched', async () => {
  const db = await seeded('backup-keep');
  const before = await snapshot(db);
  const good = JSON.parse(await exportBackup(db));

  const damagedCard = structuredClone(good);
  damagedCard.stores.vocab[0].srs.due = { $date: 'not a date' };
  const damagedLog = structuredClone(good);
  damagedLog.stores.reviewLog[0].grade = 9;
  const missingStore = structuredClone(good);
  delete missingStore.stores.history;
  const badSettings = structuredClone(good);
  badSettings.settings.newCardsPerDay = 'lots';
  const badBlob = structuredClone(good);
  badBlob.stores.history[0].image = { $blob: '***', type: 'image/png' };

  const emptyRegions = structuredClone(good);
  emptyRegions.stores.roms[0].regions = {}; // would make every read of that game throw
  const wildAutosave = structuredClone(good);
  wildAutosave.settings.autosaveSec = 0.001;

  for (const text of [
    JSON.stringify(emptyRegions),
    JSON.stringify(wildAutosave),
    'not json',
    '{}',
    JSON.stringify({ ...good, format: 'other' }),
    JSON.stringify(damagedCard),
    JSON.stringify(damagedLog),
    JSON.stringify(missingStore),
    JSON.stringify(badSettings),
    JSON.stringify(badBlob),
  ])
    await expect(importBackup(db, text)).rejects.toThrow();

  expect(await snapshot(db)).toEqual(before);
});
