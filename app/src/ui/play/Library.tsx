// Library (design §2.1): every .gba in the GBA/ folder as a card.
import { useEffect, useRef, useState } from 'react';
import type { RomMeta } from '../../contracts.ts';
import { romInfo } from '../../emu/rom.ts';
import { platform } from '../../platform/index.ts';
import { openDb } from '../../store/db.ts';
import { allCards, listRoms, putRom } from '../../store/stores.ts';
import { formatPlayTime } from './logic.ts';
import { Modal } from './Modal.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';

// shortcut: hidden games are kept per browser profile, not in the backup; move to RomMeta if that matters.
const HIDDEN = 'play-hidden-roms';
const readHidden = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN) ?? '[]');
  } catch {
    return [];
  }
};
const writeHidden = (names: string[]) => {
  try {
    localStorage.setItem(HIDDEN, JSON.stringify(names));
  } catch {}
};

type Entry = { file: string; rom?: RomMeta; error?: string };

/** Stored metadata for a file name, or a new record from the ROM header (reads the file once). */
async function metaFor(db: IDBDatabase, known: RomMeta[], file: string, bytes?: Uint8Array): Promise<RomMeta> {
  // shortcut: matches by file name; a different ROM saved under the same name keeps the old record until re-added.
  const byName = known.find((r) => r.fileName === file);
  if (byName && !bytes) return byName;
  const info = await romInfo(bytes ?? (await platform.readRom(file)));
  const old = known.find((r) => r.id === info.id);
  const rom: RomMeta = old ? { ...old, fileName: file } : { id: info.id, fileName: file, title: info.title, addedAt: Date.now(), names: [] };
  await putRom(db, rom);
  return rom;
}

/** `fresh`: start from power-on instead of the autosave. */
export function Library({ onPlay }: { onPlay(rom: RomMeta, bytes?: Uint8Array, fresh?: boolean): void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [hidden, setHidden] = useState(readHidden);
  const [settings, setSettings] = useState(false);
  const [restart, setRestart] = useState<RomMeta | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function scan() {
    const db = await openDb();
    const [files, known, cards] = await Promise.all([platform.listRoms(), listRoms(db), allCards(db)]);
    const c: Record<string, number> = {};
    for (const card of cards) if (!card.deletedAt) c[card.romId] = (c[card.romId] ?? 0) + 1;
    setCounts(c);
    const list = await Promise.all(
      files.map(({ name }) =>
        metaFor(db, known, name).then(
          (rom): Entry => ({ file: name, rom }),
          (e: Error): Entry => ({ file: name, error: e.message }),
        ),
      ),
    );
    list.sort((a, b) => (b.rom?.lastPlayedAt ?? 0) - (a.rom?.lastPlayedAt ?? 0) || a.file.localeCompare(b.file));
    setEntries(list);
  }

  useEffect(() => {
    scan().catch((e: Error) => setError(`Could not read the GBA folder: ${e.message}`));
  }, []);

  async function openFile(file: File) {
    setError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const db = await openDb();
      const known = await listRoms(db);
      const { id } = await romInfo(bytes);
      if (known.some((r) => r.id !== id && r.fileName.toLowerCase() === file.name.toLowerCase()))
        throw new Error('another game already uses this file name, and their saves would overwrite each other. Rename the file first.');
      const rom = await metaFor(db, known, file.name, bytes);
      unhide(file.name);
      onPlay(rom, bytes);
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
    }
  }

  const hide = (file: string) => {
    const next = [...hidden, file];
    setHidden(next);
    writeHidden(next);
  };
  const unhide = (file: string) => writeHidden(readHidden().filter((f) => f !== file));

  const shown = entries?.filter((e) => !hidden.includes(e.file)) ?? [];

  return (
    <main className="play-library">
      <header className="play-library-head">
        <h1>Games</h1>
        <div className="play-row">
          <button className="play-btn" onClick={() => platform.openGbaFolder().then(scan)}>
            Open GBA folder
          </button>
          <button className="play-btn" onClick={() => fileInput.current?.click()}>
            Open file…
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".gba"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void openFile(f);
            }}
          />
          <button className="play-btn" onClick={() => scan()}>
            Refresh
          </button>
          <button className="play-btn" onClick={() => setSettings(true)}>
            Settings
          </button>
        </div>
      </header>

      {error && (
        <p className="play-error" role="alert">
          {error}
        </p>
      )}

      {entries === null ? (
        <p>Looking for games…</p>
      ) : shown.length === 0 ? (
        <p className="play-empty">
          No games yet. Put a <code>.gba</code> file in the GBA folder, then press Refresh.
        </p>
      ) : (
        <ul className="play-cards">
          {shown.map(({ file, rom, error: err }) => (
            <li key={file} className="play-cart">
              <div className="play-cart-label" aria-hidden="true">
                {rom?.title || '?'}
              </div>
              <h2 className="play-cart-title">{rom?.title || file}</h2>
              <p className="play-cart-file">{file}</p>
              {err ? (
                <p className="play-error">{err}</p>
              ) : (
                <p className="play-cart-meta">
                  {rom?.lastPlayedAt ? `Last played ${new Date(rom.lastPlayedAt).toLocaleString()}` : 'Not played yet'}
                  {rom?.playMs ? ` · ${formatPlayTime(rom.playMs)} played` : ''}
                  {' · '}
                  {counts[rom!.id] ?? 0} cards
                </p>
              )}
              <div className="play-row">
                {rom && (
                  <button className="play-btn play-btn-primary" onClick={() => onPlay(rom)}>
                    {rom.lastPlayedAt ? 'Continue' : 'Play'}
                    <span className="play-sr"> {rom.title || file}</span>
                  </button>
                )}
                {rom?.lastPlayedAt && (
                  <button className="play-btn" onClick={() => setRestart(rom)}>
                    Start over<span className="play-sr"> {rom.title || file}</span>
                  </button>
                )}
                <button className="play-btn" onClick={() => hide(file)}>
                  Remove from list<span className="play-sr"> {rom?.title || file}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {hidden.length > 0 && (
        <p className="play-dim">
          {hidden.length} hidden.{' '}
          <button
            className="play-link"
            onClick={() => {
              setHidden([]);
              writeHidden([]);
            }}
          >
            Show all
          </button>
        </p>
      )}
      <p className="play-dim">Put your own legally dumped ROMs in the GBA folder. Saves go to GBA/saves.</p>

      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
      {restart && (
        <Modal title="Start over?" onClose={() => setRestart(null)}>
          <p>
            {restart.title || restart.fileName} starts from power-on, as if you had just switched the console on. The game's own
            save file is kept, so you can still load it from the game's menu.
          </p>
          <p>Where Continue would resume (the autosave) is replaced once you play. Save states in slots 1–3 are kept.</p>
          <div className="play-row">
            <button className="play-btn" onClick={() => setRestart(null)}>
              Cancel
            </button>
            <button
              className="play-btn play-btn-primary"
              onClick={() => {
                const rom = restart;
                setRestart(null);
                onPlay(rom, undefined, true);
              }}
            >
              Start over
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
