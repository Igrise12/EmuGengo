// Backup (docs/architecture.md §3.10): every store except the dictionary as one JSON document.
// Dates become {$date: iso} and Blobs {$blob: base64, type} so they survive the round trip.
import { CONSOLES } from '../consoles/index.ts';
import { defaultSettings, OCR_ENGINES, type Size, type SystemId } from '../contracts.ts';
import { STORES, done, req } from './db.ts';

const FORMAT = 'gba-text-reader-backup';
const VERSION = 1;
const DATA = [STORES.roms, STORES.history, STORES.vocab, STORES.reviewLog] as const;

export async function exportBackup(db: IDBDatabase, now = Date.now()): Promise<string> {
  const tx = db.transaction([...DATA, STORES.settings]);
  const [lists, settings] = await Promise.all([
    Promise.all(DATA.map((s) => req(tx.objectStore(s).getAll()))),
    req(tx.objectStore(STORES.settings).get('settings')),
  ]);
  const stores = Object.fromEntries(DATA.map((s, i) => [s, lists[i]]));
  return JSON.stringify(await encode({ format: FORMAT, version: VERSION, exportedAt: now, stores, settings: settings ?? null }));
}

/**
 * Replaces the stored data with the backup. The whole document is checked first and written in one
 * transaction, so a bad file throws and leaves the database as it was.
 */
export async function importBackup(db: IDBDatabase, text: string) {
  let doc: Doc;
  try {
    doc = decode(JSON.parse(text)) as Doc;
  } catch {
    throw new Error('This file is not a readable backup.');
  }
  validate(doc);
  const tx = db.transaction([...DATA, STORES.settings], 'readwrite');
  const finished = done(tx);
  try {
    for (const s of DATA) {
      const store = tx.objectStore(s);
      store.clear();
      for (const r of doc.stores[s]) store.put(r);
    }
    const settings = tx.objectStore(STORES.settings);
    settings.delete('settings'); // not clear(): the store also holds 'dictVersion'
    if (doc.settings) settings.put(doc.settings, 'settings');
  } catch (e) {
    tx.abort();
    await finished.catch(() => {});
    throw e;
  }
  await finished;
  return Object.fromEntries(DATA.map((s) => [s, doc.stores[s].length])) as Record<(typeof DATA)[number], number>;
}

type Rec = Record<string, unknown>;
interface Doc {
  format: string;
  version: number;
  stores: Record<(typeof DATA)[number], Rec[]>;
  settings: Rec | null;
}

const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Blob);
const str = (v: unknown) => typeof v === 'string';
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const opt = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);
const strs = (v: unknown) => Array.isArray(v) && v.every(str);
const all = (r: Rec, keys: string[], ok: (v: unknown) => boolean) => keys.every((k) => ok(r[k]));
const srs = (v: unknown) =>
  isObj(v) &&
  v.due instanceof Date &&
  all(v, ['stability', 'difficulty', 'scheduled_days', 'learning_steps', 'reps', 'lapses'], num) &&
  [0, 1, 2, 3].includes(v.state as number) &&
  opt(v.last_review, (d) => d instanceof Date);

/** Inside the game's console frame. */
const rect = (v: unknown, { w, h }: Size) =>
  isObj(v) && all(v, ['x', 'y', 'w', 'h'], (n) => num(n) && (n as number) >= 0) && (v.x as number) + (v.w as number) <= w && (v.y as number) + (v.h as number) <= h;
const regions = (v: unknown, size: Size) =>
  isObj(v) && rect(v.dialogue, size) && opt(v.speaker, (r) => rect(r, size)) && opt(v.ignore, (r) => rect(r, size));
const sizeOf = (r: Rec) => CONSOLES[(r.system as SystemId | undefined) ?? 'gba'].size;
const known = (id: unknown) => Object.hasOwn(CONSOLES, id as string);
const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const keyMap = (v: unknown) => isObj(v) && Object.values(v).every(str);
const padMap = (v: unknown) => isObj(v) && Object.values(v).every((b) => int(b, -1, 255));
/** Per-console settings: only known consoles, and in each only keys, pad and ocrScale. */
const consoles = (v: unknown) =>
  isObj(v) &&
  Object.entries(v).every(
    ([id, c]) =>
      known(id) &&
      isObj(c) &&
      Object.keys(c).every((k) => ['keys', 'pad', 'ocrScale'].includes(k)) &&
      opt(c.keys, keyMap) &&
      opt(c.pad, padMap) &&
      opt(c.ocrScale, (n) => int(n, 1, 4)),
  );
/** A library screenshot. The largest frame (PS1, 640×480) is 1.2 MB before compression, and a video frame barely compresses. */
const MAX_SHOT = 2 * 2 ** 20;
/** Numbers a damaged file must not be able to set to something harmful (an autosave every millisecond, say). */
const sane = (s: Rec) => {
  const within = (v: unknown, min: number, max: number) => v === undefined || ((v as number) >= min && (v as number) <= max);
  const quiz = isObj(s.quiz) ? s.quiz : {};
  return (
    (s.ocrEngine === undefined || OCR_ENGINES.some(([id]) => id === s.ocrEngine)) &&
    (s.autosaveSec === undefined || s.autosaveSec === 0 || within(s.autosaveSec, 5, 3600)) &&
    within(s.speed, 0.25, 16) &&
    within(s.targetRetention, 0.5, 0.99) &&
    within(s.newCardsPerDay, 0, 1000) &&
    within(s.hoverDelayMs, 0, 5000) &&
    within(s.panelWidth, 200, 2000) &&
    within(s.textSize, 0.5, 3) &&
    within(quiz.count, 1, 100) &&
    within(quiz.popQuizEvery, 1, 1000) &&
    opt(s.keys, keyMap) &&
    opt(s.pad, padMap) &&
    opt(s.consoles, consoles)
  );
};

const CHECKS: Record<(typeof DATA)[number], (r: Rec) => boolean> = {
  roms: (r) =>
    all(r, ['id', 'fileName', 'title'], str) &&
    opt(r.system, known) &&
    num(r.addedAt) &&
    strs(r.names) &&
    opt(r.lastPlayedAt, num) &&
    opt(r.playMs, num) &&
    opt(r.shot, (b) => b instanceof Blob && b.type === 'image/png' && b.size <= MAX_SHOT) &&
    opt(r.regions, (g) => regions(g, sizeOf(r))) && // after the system check
    opt(r.boxSets, (v) => Array.isArray(v) && v.length > 0 && v.every((b) => isObj(b) && str(b.name) && regions(b.regions, sizeOf(r)))) &&
    opt(r.boxSet, (i) => int(i, 0, (r.boxSets as unknown[] | undefined)?.length ? (r.boxSets as unknown[]).length - 1 : 0)),
  history: (r) =>
    all(r, ['id', 'romId', 'text', 'frameHash'], str) &&
    num(r.at) &&
    opt(r.speaker, str) &&
    opt(r.ocrText, str) &&
    opt(r.image, (b) => b instanceof Blob),
  vocab: (r) =>
    all(r, ['id', 'term', 'reading', 'romaji', 'meaning', 'pos', 'romId'], str) &&
    ['word', 'expression', 'sentence'].includes(r.kind as string) &&
    ['learning', 'known', 'ignored'].includes(r.status as string) &&
    srs(r.srs) &&
    all(r, ['nextReviewAt', 'timesCorrect', 'timesWrong', 'createdAt', 'updatedAt'], num) &&
    opt(r.context, (c) => isObj(c) && str(c.text) && opt(c.image, (b) => b instanceof Blob)) &&
    opt(r.note, str) &&
    opt(r.tags, strs) &&
    opt(r.suspended, (b) => typeof b === 'boolean') &&
    all(r, ['knownAt', 'deletedAt'], (v) => opt(v, num)),
  reviewLog: (r) =>
    all(r, ['id', 'cardId'], str) &&
    all(r, ['at', 'durationMs'], num) &&
    [1, 2, 3, 4].includes(r.grade as number) &&
    srs(r.before) &&
    srs(r.after),
};

/** Known settings keys must have the default's type; nested objects are checked the same way. */
function sameShape(v: unknown, def: unknown): boolean {
  if (!isObj(def)) return typeof v === typeof def;
  return isObj(v) && Object.keys(v).every((k) => !(k in def) || sameShape(v[k], def[k]));
}

function validate(doc: Doc) {
  if (!isObj(doc) || doc.format !== FORMAT || doc.version !== VERSION || !isObj(doc.stores))
    throw new Error('This file is not a backup from this app.');
  for (const s of DATA) {
    const list = doc.stores[s];
    if (!Array.isArray(list)) throw new Error(`Backup is missing "${s}".`);
    const bad = list.findIndex((r) => !isObj(r) || !CHECKS[s](r));
    if (bad >= 0) throw new Error(`Backup record ${bad + 1} in "${s}" is damaged.`);
  }
  if (doc.settings !== null && !(sameShape(doc.settings, defaultSettings) && sane(doc.settings))) throw new Error('Backup settings are damaged.');
}

async function encode(v: unknown): Promise<unknown> {
  if (v instanceof Date) return { $date: v.toISOString() };
  if (v instanceof Blob) return { $blob: toBase64(new Uint8Array(await v.arrayBuffer())), type: v.type };
  if (Array.isArray(v)) return Promise.all(v.map(encode));
  if (isObj(v)) return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await encode(x)])));
  return v;
}

function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (!isObj(v)) return v;
  if (str(v.$date)) {
    const d = new Date(v.$date as string);
    if (Number.isNaN(d.getTime())) throw new Error('bad date');
    return d;
  }
  if (str(v.$blob)) return new Blob([fromBase64(v.$blob as string)], { type: str(v.type) ? (v.type as string) : '' });
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
}

function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
