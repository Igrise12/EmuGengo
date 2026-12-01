// Play (design §2.3): game canvas, bottom bar, status chip, and the Text · Flashcards · Quiz panel.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { OCR_ENGINES, type OcrEngineId, type RomMeta } from '../../contracts.ts';
import { createEmu, type Emu } from '../../emu/index.ts';
import { platform } from '../../platform/index.ts';
import { openDb } from '../../store/db.ts';
import { putRom } from '../../store/stores.ts';
import { TextTab } from '../panel/TextTab.tsx';
import { isTyping, useSettings, type PanelTab } from '../shared.tsx';
import { FlashcardsTab } from '../study/FlashcardsTab.tsx';
import { PopQuiz, QuizTab } from '../study/QuizTab.tsx';
import { BoxesDialog } from './BoxesDialog.tsx';
import { GameMenu } from './GameMenu.tsx';
import { AUTOSAVE_SLOT, fitScale, GBA_BUTTONS, keyLabel, keyMask, padDown, padMask, saveName, worthSaving } from './logic.ts';
import { SettingsDialog, type Section } from './SettingsDialog.tsx';
import { useReader } from './useReader.ts';

// One emulator for the app's lifetime: mGBA owns a WebGL context and worker threads on this canvas,
// and loadRom() swaps games in place.
const canvas = Object.assign(document.createElement('canvas'), { className: 'gba play-canvas', width: 240, height: 160 });
canvas.setAttribute('role', 'img');
canvas.setAttribute('aria-label', 'Game screen');
let emuPromise: Promise<Emu> | null = null;
const getEmu = () => (emuPromise ??= createEmu(canvas));

/** Speed while fast-forward is held. */
const FAST = 4;

const HINTS = 'play-hints';
const readHints = () => {
  try {
    return localStorage.getItem(HINTS) !== 'off';
  } catch {
    return true;
  }
};

export type Dialog = { kind: 'menu' } | { kind: 'boxes' } | { kind: 'settings'; section?: Section } | { kind: 'popquiz' } | null;

const STATUS = {
  watching: 'Watching',
  off: 'Auto-read off',
  loading: 'Loading OCR…',
  reading: 'Reading…',
  none: 'No Japanese text found',
  nobox: 'Box not set',
};

/** `fresh`: boot from power-on and ignore the autosave (Start over in the library). */
export function Play(props: { rom: RomMeta; bytes?: Uint8Array; fresh?: boolean; onExit(): void }) {
  const { settings, update } = useSettings();
  const [rom, setRom] = useState(props.rom);
  const [emu, setEmu] = useState<Emu | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<PanelTab>('text');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [readPause, setReadPause] = useState(false);
  const [fast, setFast] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hints, setHints] = useState(readHints);
  const [notice, setNotice] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const sramTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const newLines = useRef(0);
  const reader = useReader(rom, emu, () => {
    const { pauseOnRead, quiz } = settingsRef.current;
    if (pauseOnRead) setReadPause(true);
    // Pop quiz (design §2.8): an open dialog pauses the game and takes the keyboard.
    if (quiz.popQuiz && ++newLines.current % quiz.popQuizEvery === 0) setDialog((d) => d ?? { kind: 'popquiz' });
  }, (msg) => say(msg));

  // Latest record: updates from timers and cleanups must not write back a stale copy.
  const romRef = useRef(rom);
  const updateRom = (patch: Partial<RomMeta>) => {
    const next = { ...romRef.current, ...patch };
    romRef.current = next;
    setRom(next);
    void openDb().then((db) => putRom(db, next));
  };

  const say = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((n) => (n === msg ? '' : n)), 3000);
  };

  // ── Saves ──
  async function writeSram(e: Emu) {
    clearTimeout(sramTimer.current);
    sramTimer.current = undefined;
    const bytes = new Uint8Array(e.readSram()); // copy out of emulator memory before sending it over IPC
    if (worthSaving(bytes)) await platform.writeSave(saveName(rom.fileName, 'sav'), bytes);
  }

  async function saveSlot(e: Emu, slot: number) {
    await platform.writeSave(saveName(rom.fileName, `state${slot}`), await e.saveState());
  }

  /** Flush the battery save and write the autosave state (unmount or window close). Both calls start synchronously. */
  function leave(e: Emu) {
    const jobs = [sramTimer.current !== undefined ? writeSram(e) : null, settingsRef.current.autosaveSec ? saveSlot(e, AUTOSAVE_SLOT) : null];
    return Promise.all(jobs).catch((err: Error) => console.error('Save on exit failed', err));
  }

  // ── Boot ──
  useEffect(() => {
    let live = true;
    let booted: Emu | null = null;
    stage.current!.prepend(canvas);
    (async () => {
      const e = await getEmu();
      const bytes = props.bytes ?? (await platform.readRom(rom.fileName));
      const sram = await platform.readSave(saveName(rom.fileName, 'sav'));
      if (!live) return;
      await e.loadRom(bytes, sram);
      // Resume from the autosave. Without this the autosave timer would overwrite it with the title screen.
      const auto = settingsRef.current.autosaveSec && !props.fresh ? await platform.readSave(saveName(rom.fileName, `state${AUTOSAVE_SLOT}`)) : null;
      if (auto)
        await e.loadState(auto).then(
          () => say('Resumed where you left off'),
          () => {}, // a state that no longer loads: start from the title screen
        );
      if (props.fresh) say('Started from the beginning');
      booted = e;
      e.onSramChange(() => {
        if (!live) return; // a late callback from a game that was closed must not write this game's save
        // The callback may fire before the game finishes writing: wait for it to go quiet.
        clearTimeout(sramTimer.current);
        sramTimer.current = setTimeout(() => writeSram(e).catch((err: Error) => say(`Could not write the save file: ${err.message}`)), 1000);
      });
      setEmu(e);
      updateRom({ lastPlayedAt: Date.now() });
      if (!rom.regions) setDialog({ kind: 'boxes' });
      stage.current?.focus();
    })().catch((err: Error) => setError(err.message));

    const onUnload = () => booted && void leave(booted);
    addEventListener('beforeunload', onUnload);
    return () => {
      live = false;
      removeEventListener('beforeunload', onUnload);
      if (booted) {
        void leave(booted);
        booted.setKeys(0);
        booted.pause();
      }
      canvas.remove();
    };
  }, []);

  // ── Whole-pixel scaling, placed on whole device pixels ──
  useEffect(() => {
    const el = stage.current!;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const dpr = devicePixelRatio;
      const s = fitScale(width, height, dpr);
      Object.assign(canvas.style, {
        width: `${(240 * s) / dpr}px`,
        height: `${(160 * s) / dpr}px`,
        left: `${Math.floor((width * dpr - 240 * s) / 2) / dpr}px`,
        top: `${Math.floor((height * dpr - 160 * s) / 2) / dpr}px`,
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Run state ──
  const halted = !!dialog || readPause;
  useEffect(() => {
    if (emu) halted ? emu.pause() : emu.resume();
  }, [emu, halted]);
  useEffect(() => emu?.setSpeed(fast ? FAST : settings.speed), [emu, fast, settings.speed]);

  // ── Play time: counted while the game runs, stored every 30 s and when it stops ──
  // shortcut: closing the window drops up to 30 s of play time; flush on beforeunload if that matters.
  const running = !!emu && !halted;
  useEffect(() => {
    if (!running) return;
    let since = Date.now();
    const flush = () => {
      const now = Date.now();
      updateRom({ playMs: (romRef.current.playMs ?? 0) + (now - since) });
      since = now;
    };
    const t = setInterval(flush, 30_000);
    return () => {
      clearInterval(t);
      flush();
    };
  }, [running]);
  useEffect(() => (emu as { setVolume?(v: number): void } | null)?.setVolume?.(muted ? 0 : 1), [emu, muted]);

  useEffect(() => {
    if (!emu || !settings.autosaveSec) return;
    const t = setInterval(() => void saveSlot(emu, AUTOSAVE_SLOT).catch(() => {}), settings.autosaveSec * 1000);
    return () => clearInterval(t);
  }, [emu, settings.autosaveSec]);

  async function quickSave() {
    if (!emu) return;
    try {
      await saveSlot(emu, 1);
      say('Saved to slot 1');
    } catch (err) {
      say(`Could not save: ${(err as Error).message}`);
    }
  }

  // A new engine re-reads the current box at once, so the difference shows. Not under a dialog:
  // there Test read is the comparison, and a read already running would make it come back empty.
  const engineWas = useRef(settings.ocrEngine);
  useEffect(() => {
    if (engineWas.current === settings.ocrEngine) return;
    engineWas.current = settings.ocrEngine;
    if (!dialog) void reader.readNow(undefined, true);
  }, [settings.ocrEngine]);

  async function readText() {
    setReadPause(false);
    await reader.readNow();
  }

  // ── Keyboard and gamepad (design §3). Only on the Text tab with no dialog open. ──
  const live = useRef({ readText, quickSave });
  live.current = { readText, quickSave };
  const gameInput = !!emu && tab === 'text' && !dialog;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS' && !isTyping(e)) {
        e.preventDefault();
        if (!e.repeat) void live.current.quickSave();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!gameInput || !emu) return;
    const held = new Set<string>();
    let padBits = 0;
    const fastBy = new Set<'key' | 'pad'>();
    const push = () => emu.setKeys(keyMask(held, settings.keys) | padBits);
    const setFastBy = (src: 'key' | 'pad', on: boolean) => {
      on ? fastBy.add(src) : fastBy.delete(src);
      setFast(fastBy.size > 0);
    };
    const isGameKey = (code: string) => GBA_BUTTONS.some((b) => settings.keys[b] === code);

    const down = (e: KeyboardEvent) => {
      // The OCR select keeps focus when its list is closed without a choice; the arrow keys would then change
      // the engine. A game key there goes back to the game (an open list takes its keys itself).
      const onOcr = (e.target as Element | null)?.closest?.('.play-ocr') && isGameKey(e.code) && !['Enter', 'Space', 'Tab'].includes(e.code);
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (onOcr) stage.current?.focus();
      else if (isTyping(e)) return;
      // A focused button keeps Enter/Space, and Tab keeps moving focus, except when the game itself has focus.
      const onGame = e.target === document.body || e.target === stage.current;
      if (!onGame && ['Enter', 'Space', 'Tab'].includes(e.code)) return;
      if (e.code === 'Tab' && e.shiftKey) return;
      const k = settings.keys;
      if (e.code === k.readText) {
        e.preventDefault();
        if (!e.repeat) void live.current.readText();
      } else if (e.code === k.fastForward) {
        e.preventDefault();
        setFastBy('key', true);
      } else if (isGameKey(e.code)) {
        e.preventDefault();
        held.add(e.code);
        setReadPause(false);
        push();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === settings.keys.fastForward) setFastBy('key', false);
      if (held.delete(e.code)) push();
    };
    const releaseAll = () => {
      held.clear();
      push();
      setFastBy('key', false);
    };

    let raf = 0;
    let readWas = false;
    const poll = () => {
      const p = document.hasFocus() ? navigator.getGamepads().find((g) => g?.connected) : null;
      const bits = p ? padMask(p, settings.pad) : 0;
      if (bits !== padBits) {
        if (bits & ~padBits) setReadPause(false);
        padBits = bits;
        push();
      }
      const read = !!p && padDown(p, settings.pad.readText);
      if (read && !readWas) void live.current.readText();
      readWas = read;
      const ff = !!p && padDown(p, settings.pad.fastForward);
      if (ff !== fastBy.has('pad')) setFastBy('pad', ff);
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);

    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', releaseAll);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', releaseAll);
      emu.setKeys(0);
      setFast(false);
    };
  }, [gameInput, emu, settings.keys, settings.pad]);

  /** After a mouse click on a bar button, give the keyboard back to the game. */
  const toGame = (e: MouseEvent) => {
    if (e.detail) stage.current?.focus();
  };

  const k = settings.keys;
  const hintList: [string, string][] = [
    [keyLabel(k.a), 'A'],
    [keyLabel(k.b), 'B'],
    [`${keyLabel(k.up)}${keyLabel(k.down)}${keyLabel(k.left)}${keyLabel(k.right)}`, 'D-pad'],
    [keyLabel(k.start), 'Start'],
    [keyLabel(k.select), 'Select'],
    [`${keyLabel(k.l)} ${keyLabel(k.r)}`, 'L R'],
    [keyLabel(k.fastForward), 'Fast (hold)'],
  ];

  const panelStyle = { '--text-scale': settings.textSize } as CSSProperties;
  const status = reader.status;

  return (
    <div className="play" data-side={settings.panelSide} style={{ '--panel-w': `${settings.panelWidth}px` } as CSSProperties}>
      <section className="play-game" aria-label="Game">
        <div className="play-stage" ref={stage} tabIndex={0} aria-label="Game screen. Use the game keys here.">
          {!emu && !error && <p className="play-dim">Starting…</p>}
          {error && (
            <div className="play-error" role="alert">
              <p>The game could not start: {error}</p>
              <button className="play-btn" onClick={props.onExit}>
                Back to games
              </button>
            </div>
          )}
          {readPause && <p className="play-paused">Paused. Press any game key to go on.</p>}
        </div>

        {hints && (
          <p className="play-hints">
            {hintList.map(([key, what]) => (
              <span key={what}>
                <kbd>{key}</kbd> {what}
              </span>
            ))}
            <button
              className="play-link"
              onClick={() => {
                setHints(false);
                try {
                  localStorage.setItem(HINTS, 'off');
                } catch {}
              }}
            >
              Hide
            </button>
          </p>
        )}

        <div className="play-bar">
          <button className="play-btn" disabled={!emu} onClick={(e) => (toGame(e), quickSave())}>
            Save <kbd>Ctrl+S</kbd>
          </button>
          <button
            className="play-btn play-btn-primary play-read"
            disabled={!emu}
            onClick={(e) => (toGame(e), readText())}
          >
            Read text <kbd>{keyLabel(k.readText)}</kbd>
          </button>
          <button
            className="play-btn play-icon"
            aria-pressed={muted}
            aria-label="Mute"
            title={muted ? 'Sound off' : 'Sound on'}
            onClick={(e) => (toGame(e), setMuted(!muted))}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button className="play-btn" onClick={() => setDialog({ kind: 'menu' })}>
            Menu
          </button>
          <label className="play-ocr">
            OCR
            <select
              value={settings.ocrEngine}
              onChange={(e) => {
                update({ ocrEngine: e.target.value as OcrEngineId });
                stage.current?.focus(); // like toGame: the game keys work again at once
              }}
            >
              {OCR_ENGINES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <span className="play-spacer" />
          <span className="play-notice" role="status">
            {notice}
          </span>
          <span
            className="play-chip"
            data-status={status}
            role="status"
            title={
              status === 'none'
                ? `No Japanese text found in the box. Check Settings → Text boxes, or press ${keyLabel(k.readText)} to try again.`
                : undefined
            }
          >
            <span className="play-dot" aria-hidden="true" /> {STATUS[status]}
          </span>
          {(status === 'nobox' || status === 'none') && (
            <button className="play-link" onClick={() => setDialog({ kind: 'boxes' })}>
              {status === 'nobox' ? 'Mark the text box' : 'Check the box'}
            </button>
          )}
        </div>
      </section>

      <aside className="play-panel" style={panelStyle} aria-label="Study panel">
        <div className="play-tabs" role="tablist">
          {(['text', 'flashcards', 'quiz'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              id={`play-tab-${t}`}
              aria-selected={tab === t}
              aria-controls="play-tabpanel"
              className="play-tab"
              onClick={(e) => {
                setTab(t);
                if (t === 'text') toGame(e);
              }}
            >
              {t === 'text' ? 'Text' : t === 'flashcards' ? 'Flashcards' : 'Quiz'}
            </button>
          ))}
          <span className="play-spacer" />
          <button className="play-btn play-icon" aria-label="Settings" title="Settings" onClick={() => setDialog({ kind: 'settings' })}>
            ⚙
          </button>
        </div>
        <div className="play-tabpanel" id="play-tabpanel" role="tabpanel" aria-labelledby={`play-tab-${tab}`}>
          {tab === 'text' ? (
            <TextTab
              rom={rom}
              lines={reader.lines}
              index={reader.index}
              onIndex={reader.setIndex}
              onLineChange={reader.changeLine}
              onLineDelete={reader.deleteLine}
            />
          ) : tab === 'flashcards' ? (
            <FlashcardsTab rom={rom} />
          ) : (
            <QuizTab rom={rom} />
          )}
        </div>
      </aside>

      {dialog?.kind === 'menu' && emu && (
        <GameMenu
          rom={rom}
          emu={emu}
          hints={hints}
          onHints={(on) => {
            setHints(on);
            try {
              localStorage.setItem(HINTS, on ? 'on' : 'off');
            } catch {}
          }}
          onSaveSlot={(slot) => saveSlot(emu, slot)}
          onNavigate={setDialog}
          onExit={props.onExit}
          say={say}
        />
      )}
      {dialog?.kind === 'popquiz' && <PopQuiz onDone={() => setDialog(null)} />}
      {dialog?.kind === 'boxes' && (
        <BoxesDialog
          rom={rom}
          emu={emu}
          canvas={canvas}
          side={settings.panelSide}
          readNow={reader.readNow}
          onSave={(regions) => {
            updateRom({ regions });
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'settings' && (
        <SettingsDialog
          section={dialog.section}
          rom={rom}
          emu={emu}
          readNow={reader.readNow}
          onRomChange={updateRom}
          onMarkBoxes={() => setDialog({ kind: 'boxes' })}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
