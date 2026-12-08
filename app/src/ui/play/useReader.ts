// The current game's line history, the shown line, and the reading status.
import { useEffect, useRef, useState } from 'react';
import { regionHash } from '../../capture/preprocess.ts';
import { TextWatcher } from '../../capture/watcher.ts';
import { consoleOf, consoleSettings } from '../../consoles/index.ts';
import { OCR_ENGINES, type EmuCore, type Line, type OcrEngineId, type Regions, type RomMeta } from '../../contracts.ts';
import { getEngine, getFinder } from '../../ocr/engines.ts';
import { isWide, readText, WIDE_CHECK_MS, WIDE_SETTLE_CHECKS, wideKey } from '../../ocr/read.ts';
import { openDb } from '../../store/db.ts';
import { deleteLine, HISTORY_PER_ROM, listLines, putLine } from '../../store/stores.ts';
import { useSettings } from '../shared.tsx';
import { mergeRead } from './logic.ts';

// Engines that have started once; only their first use shows "Loading".
const started = new Set<OcrEngineId>();

export type ReaderStatus = 'watching' | 'off' | 'loading' | 'reading' | 'none' | 'nobox';

/** `onLine` runs after each new line (Play uses it for "pause on read"); `onError` gets a short message when OCR fails. */
export function useReader(rom: RomMeta, emu: EmuCore | null, onLine?: (line: Line) => void, onError?: (msg: string) => void) {
  const { settings } = useSettings();
  const onLineRef = useRef(onLine);
  onLineRef.current = onLine;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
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
  // A ref, so switching engines does not recreate the watcher.
  const engineRef = useRef(settings.ocrEngine);
  engineRef.current = settings.ocrEngine;
  const scaleRef = useRef(1);
  scaleRef.current = consoleSettings(settings, consoleOf(rom).id).ocrScale;
  /** Set while Read text / Test read runs: its regions, and the line it produced. */
  const forced = useRef<{ regions: Regions; line: Line | null; quiet: boolean } | null>(null);
  const watcher = useRef<TextWatcher | null>(null);

  const auto = settings.autoRead && !!rom.regions && !!emu;
  const { size } = consoleOf(rom);
  // A wide box is watched by its text, at a slower pace, so the watcher is made again when the box changes kind.
  const wide = !!rom.regions && isWide(rom.regions.dialogue, size);
  useEffect(() => {
    if (!emu) return;
    const regions = () => forced.current?.regions ?? regionsRef.current!;
    const textKey = wideKey(getFinder);
    const w = new TextWatcher(
      () => emu.frame(),
      (f) => {
        const r = regions();
        return isWide(r.dialogue, size) ? textKey(f, r) : regionHash(f, r);
      },
      async (frame) => {
        const f = forced.current;
        let id = engineRef.current;
        let r: Awaited<ReturnType<typeof readText>>;
        try {
          // The engine may be switched while this read runs: read again, so the line comes from the engine now chosen.
          do {
            id = engineRef.current;
            const first = !started.has(id);
            if (first) setStatus('loading');
            else if (f) setStatus('reading');
            const engine = await getEngine(id);
            started.add(id);
            if (f) setStatus('reading');
            else if (first) setStatus('watching');
            r = await readText(frame, regions(), engine, scaleRef.current, getFinder);
          } while (id !== engineRef.current);
        } catch (err) {
          // Caught here so a failed read never escapes the watcher; the next read asks getEngine again.
          setStatus('watching');
          const name = OCR_ENGINES.find(([e]) => e === id)?.[1] ?? id;
          // tesseract.js rejects with a string, a worker that fails to load with an Event.
          const why = String((err as Error)?.message ?? err).replace(/\.$/, '');
          return void onErrorRef.current?.(`${name} could not read the box: ${why}. If its model files are missing, run npm run setup:ocr.`);
        }
        if (!r.found) return void (f && setStatus(f.quiet ? 'watching' : 'none'));
        setStatus('watching');
        const prev = linesRef.current.at(-1);
        const how = mergeRead(prev, r.text, r.frameHash);
        if (how === 'keep') return void (f && (f.line = prev!));
        const at = Date.now();
        const replace = how === 'replace' && prev;
        const line: Line = {
          id: replace ? prev.id : `${rom.id}/${at}`,
          romId: rom.id,
          at: replace ? prev.at : at,
          speaker: r.speaker,
          text: r.text,
          frameHash: r.frameHash,
          image: r.image,
        };
        if (f) f.line = line;
        const next = [...linesRef.current.slice(0, replace ? -1 : undefined), line].slice(-HISTORY_PER_ROM);
        linesRef.current = next;
        setLines(next);
        setIndex(next.length - 1);
        if (!replace) onLineRef.current?.(line);
        await store(line);
      },
      undefined,
      wide ? WIDE_CHECK_MS : undefined,
      wide ? WIDE_SETTLE_CHECKS : undefined,
    );
    watcher.current = w;
    if (auto) w.start();
    return () => {
      w.dispose();
      watcher.current = null;
    };
  }, [emu, rom.id, auto, wide]);

  /** `quiet`: a read the user did not ask for (after an engine switch) does not report "no text found". */
  async function readNow(regions = rom.regions, quiet = false): Promise<Line | null> {
    if (!watcher.current || !regions || busy.current) return null;
    busy.current = true;
    forced.current = { regions, line: null, quiet };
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
