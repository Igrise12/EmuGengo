// The current game's line history, the shown line, and the reading status.
import { useEffect, useRef, useState } from 'react';
import { TextWatcher } from '../../capture/watcher.ts';
import type { EmuCore, Line, Regions, RomMeta } from '../../contracts.ts';
import { readText } from '../../ocr/read.ts';
import { TesseractEngine } from '../../ocr/tesseract.ts';
import { openDb } from '../../store/db.ts';
import { deleteLine, HISTORY_PER_ROM, listLines, putLine } from '../../store/stores.ts';
import { useSettings } from '../shared.tsx';

// One OCR worker for the app's lifetime, started on the first read.
let engine: TesseractEngine | undefined;

export type ReaderStatus = 'watching' | 'off' | 'reading' | 'none' | 'nobox';

/** `onLine` runs after each new line (Play uses it for "pause on read"). */
export function useReader(rom: RomMeta, emu: EmuCore | null, onLine?: (line: Line) => void) {
  const { settings } = useSettings();
  const onLineRef = useRef(onLine);
  onLineRef.current = onLine;
  const [lines, setLines] = useState<Line[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<ReaderStatus>('watching');
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    openDb()
      .then((db) => listLines(db, rom.id))
      .then((l) => {
        if (!live) return;
        setLines(l);
        setIndex(Math.max(0, l.length - 1));
      });
    return () => void (live = false);
  }, [rom.id]);

  const store = (line: Line) => openDb().then((db) => putLine(db, line));

  const linesRef = useRef(lines);
  linesRef.current = lines;
  const regionsRef = useRef(rom.regions);
  regionsRef.current = rom.regions;
  /** Set while Read text / Test read runs: its regions, and the line it produced. */
  const forced = useRef<{ regions: Regions; line: Line | null } | null>(null);
  const watcher = useRef<TextWatcher | null>(null);

  const auto = settings.autoRead && !!rom.regions && !!emu;
  useEffect(() => {
    if (!emu) return;
    const regions = () => forced.current?.regions ?? regionsRef.current!;
    const w = new TextWatcher(
      () => emu.frame(),
      regions,
      async (frame) => {
        const f = forced.current;
        if (f) setStatus('reading');
        const r = await readText(frame, regions(), (engine ??= new TesseractEngine()));
        if (!r.found) return void (f && setStatus('none'));
        setStatus('watching');
        const prev = linesRef.current.at(-1);
        if (prev?.text.startsWith(r.text)) return void (f && (f.line = prev));
        const at = Date.now();
        // The game pauses mid-box at punctuation, so a box is sometimes read twice: first sentence,
        // then the whole text. The second read replaces the first unless the user already fixed it.
        const grows = prev && !prev.ocrText && r.text.startsWith(prev.text);
        const line: Line = {
          id: grows ? prev.id : `${rom.id}/${at}`,
          romId: rom.id,
          at: grows ? prev.at : at,
          speaker: r.speaker,
          text: r.text,
          frameHash: r.frameHash,
          image: r.image,
        };
        if (f) f.line = line;
        const next = [...linesRef.current.slice(0, grows ? -1 : undefined), line].slice(-HISTORY_PER_ROM);
        linesRef.current = next;
        setLines(next);
        setIndex(next.length - 1);
        if (!grows) onLineRef.current?.(line);
        await store(line);
      },
    );
    watcher.current = w;
    if (auto) w.start();
    return () => {
      w.dispose();
      watcher.current = null;
    };
  }, [emu, rom.id, auto]);

  async function readNow(regions = rom.regions): Promise<Line | null> {
    if (!watcher.current || !regions || busy.current) return null;
    busy.current = true;
    forced.current = { regions, line: null };
    try {
      await watcher.current.readNow();
      return forced.current.line;
    } finally {
      forced.current = null;
      busy.current = false;
    }
  }

  return {
    lines,
    index,
    setIndex,
    status: !rom.regions ? 'nobox' : status === 'watching' && !settings.autoRead ? 'off' : status,
    /** Read text (Space) and Test read. `regions` defaults to the game's saved boxes. */
    readNow,
    changeLine(line: Line) {
      setLines((ls) => ls.map((l) => (l.id === line.id ? line : l)));
      void store(line);
    },
    deleteLine(id: string) {
      setLines((ls) => {
        const next = ls.filter((l) => l.id !== id);
        setIndex((i) => Math.min(i, Math.max(0, next.length - 1)));
        return next;
      });
      void openDb().then((db) => deleteLine(db, id));
    },
  };
}

export type Reader = ReturnType<typeof useReader>;
