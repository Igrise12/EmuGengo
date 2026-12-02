// Home (design §2.1): the games in the games folder, the selected one's last screen, a shelf to pick from.
import { useEffect, useRef, useState } from 'react';
import type { Line, RomMeta, SystemId } from '../../contracts.ts';
import { CONSOLE_LIST, CONSOLES, consoleOfFile } from '../../consoles/index.ts';
import { platform } from '../../platform/index.ts';
import { openDb } from '../../store/db.ts';
import { allCards, listLines, listRoms, putRom } from '../../store/stores.ts';
import { BlobImg, studyKey, usePad } from '../study/common.tsx';
import { formatPlayTime } from './logic.ts';
import { Modal } from './Modal.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { byRecent, entryKey, inTab, migrateHidden, recordFor, step, type Entry, type Tab } from './shelf.ts';
import './library.css';

// shortcut: hidden games are kept per browser profile, not in the backup; move to RomMeta if that matters.
const HIDDEN = 'play-hidden-roms';
const readHidden = (): string[] => {
  try {
    return migrateHidden(JSON.parse(localStorage.getItem(HIDDEN) ?? '[]'));
  } catch {
    return [];
  }
};
const writeHidden = (keys: string[]) => {
  try {
    localStorage.setItem(HIDDEN, JSON.stringify(keys));
  } catch {}
};

const TABS: Tab[] = ['all', ...CONSOLE_LIST.map((c) => c.id)];
// A PlayStation disc needs the .bin tracks beside its cue sheet, so it is only played from the PS1 folder.
const SINGLE_FILE = CONSOLE_LIST.filter((c) => c.id !== 'ps1').flatMap((c) => c.exts);

/** Stored metadata for a game file, or a new record from the console (reads the file's start once). */
async function metaFor(db: IDBDatabase, known: RomMeta[], system: SystemId, file: string, bytes?: Uint8Array): Promise<RomMeta> {
  // shortcut: matches by file name; a different game saved under the same name keeps the old record until re-added.
  const stored = recordFor(known, system, file);
  if (stored && !bytes) return stored;
  const info = await CONSOLES[system].info(file, bytes);
  const old = known.find((r) => r.id === info.id);
  // The same game under another file name (a copy, a rename): one record, not rewritten on every scan.
  if (old && !bytes) return { ...old, system, fileName: file };
  const rom: RomMeta = old
    ? { ...old, system, fileName: file }
    : { id: info.id, system, fileName: file, title: info.title, addedAt: Date.now(), names: [] };
  await putRom(db, rom);
  return rom;
}

/** `fresh`: start from power-on instead of the autosave. */
export function Library({ onPlay }: { onPlay(rom: RomMeta, bytes?: Uint8Array, fresh?: boolean): void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [folderError, setFolderError] = useState('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [hidden, setHidden] = useState(readHidden);
  const [tab, setTab] = useState<Tab>('all');
  const [picked, setPicked] = useState('');
  const [lastLine, setLastLine] = useState<Line>();
  const [settings, setSettings] = useState(false);
  const [restart, setRestart] = useState<RomMeta | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const shelf = useRef<HTMLUListElement>(null);

  async function scan() {
    try {
      const db = await openDb();
      const [files, known, cards] = await Promise.all([platform.listRoms(), listRoms(db), allCards(db)]);
      const c: Record<string, number> = {};
      for (const card of cards) if (!card.deletedAt) c[card.romId] = (c[card.romId] ?? 0) + 1;
      setCounts(c);
      const list = await Promise.all(
        files.map(({ system, name }) =>
          metaFor(db, known, system, name).then(
            (rom): Entry => ({ system, file: name, rom }),
            (e: Error): Entry => ({ system, file: name, error: e.message }),
          ),
        ),
      );
      setEntries(list.sort(byRecent));
      setFolderError('');
    } catch (e) {
      setFolderError((e as Error).message);
    }
  }

  // Rescan when the window comes back: games may have been added in the file manager meanwhile.
  useEffect(() => {
    const rescan = () => void scan();
    rescan();
    addEventListener('focus', rescan);
    return () => removeEventListener('focus', rescan);
  }, []);

  const shown = (entries ?? []).filter((e) => !hidden.includes(entryKey(e)));
  const list = inTab(shown, tab);
  const index = Math.max(0, list.findIndex((e) => entryKey(e) === picked));
  const sel = list[index] as Entry | undefined;
  const rom = sel?.rom;
  const selKey = sel ? entryKey(sel) : '';
  const canRestart = !!rom?.lastPlayedAt && CONSOLES[sel!.system].states;

  useEffect(() => {
    setLastLine(undefined);
    if (!rom) return;
    let live = true;
    openDb()
      .then((db) => listLines(db, rom.id))
      .then((lines) => live && setLastLine(lines.at(-1)), () => {});
    return () => {
      live = false;
    };
  }, [rom?.id]);

  useEffect(() => {
    shelf.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selKey, tab]);

  const choose = (i: number) => {
    const e = list[i];
    if (!e) return;
    setPicked(entryKey(e));
    // Arrow keys move the focus along with the selection when it is on the shelf.
    if (shelf.current?.contains(document.activeElement)) shelf.current.querySelectorAll('button')[i]?.focus();
  };
  const moveTab = (d: number) => setTab(TABS[step(TABS.indexOf(tab), d, TABS.length)]);
  const play = () => rom && onPlay(rom);
  const startOver = () => canRestart && setRestart(rom!);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!studyKey(e, null)) return;
      // Enter on a focused control is that control's own click.
      const onControl = !!(e.target as Element).closest?.('button, a, input, select, summary');
      const act = {
        ArrowLeft: () => choose(step(index, -1, list.length)),
        ArrowRight: () => choose(step(index, 1, list.length)),
        KeyA: () => moveTab(-1),
        KeyS: () => moveTab(1),
        KeyZ: play,
        Enter: onControl ? undefined : play,
        Backslash: startOver,
      }[e.code];
      if (!act) return;
      e.preventDefault();
      act();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  usePad((b) => {
    const act: Record<number, () => unknown> = {
      14: () => choose(step(index, -1, list.length)),
      15: () => choose(step(index, 1, list.length)),
      4: () => moveTab(-1),
      5: () => moveTab(1),
      0: play,
      8: startOver,
      9: () => setSettings(true),
    };
    act[b]?.();
  });

  async function openFile(file: File) {
    setError('');
    try {
      const def = consoleOfFile(file.name);
      if (!def || !SINGLE_FILE.some((x) => file.name.toLowerCase().endsWith(x)))
        throw new Error('this file cannot be opened here. A PlayStation game goes in the PS1 folder, with its .cue and .bin files.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const db = await openDb();
      const known = await listRoms(db);
      const { id } = await def.info(file.name, bytes);
      if (known.some((r) => (r.system ?? 'gba') === def.id && r.id !== id && r.fileName.toLowerCase() === file.name.toLowerCase()))
        throw new Error('another game already uses this file name, and their saves would overwrite each other. Rename the file first.');
      const rom = await metaFor(db, known, def.id, file.name, bytes);
      writeHidden(readHidden().filter((k) => k !== entryKey({ system: def.id, file: file.name })));
      onPlay(rom, bytes);
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
    }
  }

  const hide = (key: string) => {
    const next = [...hidden, key];
    setHidden(next);
    writeHidden(next);
  };
  const showAll = () => {
    setHidden([]);
    writeHidden([]);
  };
  const openFolder = () => platform.openGamesFolder().then(scan, (e: Error) => setError(e.message));
  const pickFile = () => fileInput.current?.click();

  const hiddenNote = hidden.length > 0 && (
    <span className="play-dim">
      {hidden.length} hidden.{' '}
      <button className="play-link" onClick={showAll}>
        Show all
      </button>
    </span>
  );
  const folderButtons = (primary: boolean) => (
    <>
      <button className={primary ? 'play-btn play-btn-primary' : 'play-btn'} onClick={openFolder}>
        Open games folder
      </button>
      <button className="play-btn" onClick={pickFile}>
        Open file…
      </button>
    </>
  );
  const title = (e: Entry) => e.rom?.title || e.file;
  const noShot = (e: Entry) => (
    <span className="home-noshot" aria-hidden="true">
      {title(e)}
    </span>
  );

  return (
    <main className="home">
      <header className="home-bar">
        <h1 className="home-brand">EmuGengo</h1>
        {shown.length > 0 && (
          <div className="home-tabs" role="group" aria-label="Console">
            <kbd aria-hidden="true">L</kbd>
            {TABS.map((t) => (
              <button key={t} className="home-tab" aria-pressed={t === tab} onClick={() => setTab(t)}>
                {t === 'all' ? 'All' : CONSOLES[t].name}
              </button>
            ))}
            <kbd aria-hidden="true">R</kbd>
          </div>
        )}
        <div className="play-row home-bar-end">
          {shown.length > 0 && folderButtons(false)}
          <button className="play-btn" onClick={() => setSettings(true)}>
            Settings
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept={SINGLE_FILE.join(',')}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void openFile(f);
          }}
        />
      </header>

      {error && (
        <p className="play-error home-msg" role="alert">
          {error}
        </p>
      )}

      {folderError ? (
        <section className="home-alert" role="alert">
          <h2>Could not read the games folder</h2>
          <p className="play-dim">
            {folderError}. Check that the folder still exists and is not on a disconnected drive, then try again. Your saves are not
            touched.
          </p>
          <div className="play-row">
            <button className="play-btn play-btn-primary" onClick={() => void scan()}>
              Try again
            </button>
            <button className="play-btn" onClick={openFolder}>
              Open games folder
            </button>
          </div>
        </section>
      ) : entries === null ? (
        <section className="home-loading">
          <div className="home-row" aria-hidden="true">
            <div className="home-skel" />
            <div className="home-skel" />
            <div className="home-skel" />
          </div>
          <p className="play-dim">Looking for games in the games folder…</p>
        </section>
      ) : shown.length === 0 ? (
        <section className="home-empty">
          <h2>No games yet</h2>
          <p className="play-dim">
            Put each game in the games folder, inside the folder for its console: <code>GBA/</code>, <code>NDS/</code>,{' '}
            <code>PS1/</code> or <code>PSP/</code>. A PlayStation game is a folder with its <code>.cue</code> and <code>.bin</code>{' '}
            files, and the console's BIOS goes in <code>PS1/BIOS/</code>. Use your own legally dumped games.
          </p>
          <div className="play-row">{folderButtons(true)}</div>
          {hiddenNote}
        </section>
      ) : (
        <>
          {sel ? (
            <section className="home-game" aria-label="Selected game">
              <div className="home-shot">
                {rom?.shot ? <BlobImg blob={rom.shot} alt={`Last screen of ${title(sel)}`} /> : noShot(sel)}
              </div>
              <div className="home-info">
                <p className="home-console">
                  <span className="home-tag">{CONSOLES[sel.system].name}</span> {CONSOLES[sel.system].longName}
                </p>
                <h2 className="home-title">{title(sel)}</h2>
                <p className="home-file play-dim">{sel.file}</p>
                {sel.error && <p className="play-error">Could not read this game: {sel.error}</p>}
                {lastLine && (
                  <div>
                    <p className="home-label">Where you left off</p>
                    <p className="home-line" lang="ja">
                      {lastLine.text}
                    </p>
                  </div>
                )}
                {rom && (
                  <dl className="home-stats">
                    <div>
                      <dt>played</dt>
                      <dd>{rom.playMs ? formatPlayTime(rom.playMs) : '0 min'}</dd>
                    </div>
                    <div>
                      <dt>cards</dt>
                      <dd>{counts[rom.id] ?? 0}</dd>
                    </div>
                    <div>
                      <dt>last played</dt>
                      <dd>{rom.lastPlayedAt ? new Date(rom.lastPlayedAt).toLocaleDateString() : 'never'}</dd>
                    </div>
                  </dl>
                )}
                <div className="play-row home-actions">
                  {rom && (
                    <button className="play-btn play-btn-primary home-continue" onClick={play}>
                      <kbd aria-hidden="true">A</kbd> {rom.lastPlayedAt ? 'Continue' : 'Play'}
                    </button>
                  )}
                  {canRestart && (
                    <button className="play-btn home-over" onClick={startOver}>
                      Start over
                    </button>
                  )}
                  <button className="home-remove" onClick={() => hide(selKey)}>
                    Remove from list
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <p className="home-game play-dim">No {CONSOLES[tab as SystemId].name} games yet.</p>
          )}

          <ul className="home-shelf" ref={shelf} aria-label="Games">
            {list.map((e, i) => {
              const { w, h } = CONSOLES[e.system].size;
              return (
                <li key={entryKey(e)}>
                  <button className="home-thumb" aria-current={i === index} onClick={() => setPicked(entryKey(e))}>
                    <span className="home-pic" style={{ aspectRatio: `${w} / ${h}` }}>
                      {e.rom?.shot ? <BlobImg blob={e.rom.shot} alt="" /> : noShot(e)}
                    </span>
                    <span className="home-thumb-title">{title(e)}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <footer className="home-hints">
            <span>
              <kbd>◀ ▶</kbd> Choose game
            </span>
            <span>
              <kbd>L R</kbd> Console
            </span>
            <span>
              <kbd>A</kbd> Continue
            </span>
            <span>
              <kbd>SELECT</kbd> Start over
            </span>
            <span>
              <kbd>START</kbd> Settings
            </span>
            <span className="home-note">
              {hiddenNote} Put your own legally dumped games in the games folder.
            </span>
          </footer>
        </>
      )}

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
                const r = restart;
                setRestart(null);
                onPlay(r, undefined, true);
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
