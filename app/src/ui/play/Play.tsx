// Play (design §2.3): game canvas, bottom bar, status chip, and the Text · Flashcards · Quiz panel.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { encodePng } from '../../capture/png.ts';
import { consoleOf, consoleSettings } from '../../consoles/index.ts';
import { OCR_ENGINES, type ConsoleDef, type EmuCore, type OcrEngineId, type RomMeta, type SystemId } from '../../contracts.ts';
import { platform } from '../../platform/index.ts';
import { openDb } from '../../store/db.ts';
import { putRom } from '../../store/stores.ts';
import { TextTab } from '../panel/TextTab.tsx';
import { isTyping, useSettings, type PanelTab } from '../shared.tsx';
import { FlashcardsTab } from '../study/FlashcardsTab.tsx';
import { PopQuiz, QuizTab } from '../study/QuizTab.tsx';
import { BoxesDialog } from './BoxesDialog.tsx';
import { GameMenu } from './GameMenu.tsx';
import { Screens } from './Screens.tsx';
import { AUTOSAVE_SLOT, fitScale, keyLabel, keyMask, nextBoxSet, noStatesNote, padDown, padMask, saveName, worthSaving } from './logic.ts';
import { SettingsDialog, type Section } from './SettingsDialog.tsx';
import { useReader } from './useReader.ts';

// One canvas and one core per console for the page's lifetime: a core owns a WebGL context and threads on its
// canvas. mGBA swaps games in place; a libretro core runs one game per page (ConsoleDef.reloadOnExit).
const cores = new Map<SystemId, { canvas: HTMLCanvasElement; core?: Promise<EmuCore> }>();
function slotOf(def: ConsoleDef) {
  let slot = cores.get(def.id);
  if (!slot) {
    const canvas = Object.assign(document.createElement('canvas'), { className: 'play-canvas', width: def.size.w, height: def.size.h });
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Game screen');
    sizeCanvas(canvas, def, 1, 0, 0);
    cores.set(def.id, (slot = { canvas }));
  }
  return slot;
}

/**
 * RetroArch sizes its drawing buffer to the canvas's CSS size × devicePixelRatio, so the CSS size stays one
 * frame in device pixels and a transform enlarges it (every console, one rule).
 */
function sizeCanvas(canvas: HTMLCanvasElement, def: ConsoleDef, s: number, left: number, top: number) {
  Object.assign(canvas.style, {
    width: `${def.size.w / devicePixelRatio}px`,
    height: `${def.size.h / devicePixelRatio}px`,
    transform: `scale(${s})`,
    // Between whole sizes, sharp pixels come out uneven: smooth them.
    imageRendering: Number.isInteger(s) ? 'pixelated' : 'auto',
    left: `${left}px`,
    top: `${top}px`,
  });
}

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

/** Frames the core drew in the last second. Its own component: the tick must not redraw the whole screen. */
function Fps({ emu }: { emu: EmuCore }) {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let was = emu.frames();
    let at = performance.now();
    const t = setInterval(() => {
      const [now, t1] = [emu.frames(), performance.now()];
      setFps(Math.round(((now - was) * 1000) / (t1 - at)));
      [was, at] = [now, t1];
    }, 1000);
    return () => clearInterval(t);
  }, [emu]);
  // Not a status region: a screen reader would announce it every second.
  return (
    <span className="play-fps" title="Frames per second">
      {fps} fps
    </span>
  );
}

/** `fresh`: boot from power-on and ignore the autosave (Start over in the library). */
export function Play(props: { rom: RomMeta; bytes?: Uint8Array; fresh?: boolean; onExit(): void }) {
  const { settings, update } = useSettings();
  const [rom, setRom] = useState(props.rom);
  const def = consoleOf(props.rom);
  const [emu, setEmu] = useState<EmuCore | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<PanelTab>('text');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [readPause, setReadPause] = useState(false);
  const [paused, setPaused] = useState(false);
  /** Arrange the screens (a console with ConsoleDef.screens): the game waits, like under a dialog. */
  const [arranging, setArranging] = useState(false);
  const [fast, setFast] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hints, setHints] = useState(readHints);
  const [notice, setNotice] = useState('');
  /** Where the canvas is drawn in the stage: scale and offset in CSS pixels (for the active region's border). */
  const [view, setView] = useState({ k: 0, left: 0, top: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const sramTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The running core until the game is left; the unload handler and exit() share it. */
  const core = useRef<EmuCore | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const flushPlayTime = useRef<() => Promise<unknown>>(undefined);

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
    return openDb().then((db) => putRom(db, next));
  };

  const say = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((n) => (n === msg ? '' : n)), 3000);
  };

  // ── Saves ──
  async function writeSram(e: EmuCore) {
    clearTimeout(sramTimer.current);
    sramTimer.current = undefined;
    const bytes = new Uint8Array(e.readSram()); // copy out of emulator memory before sending it over IPC
    if (worthSaving(bytes)) await platform.writeSave(def.id, saveName(rom.fileName, 'sav'), bytes);
  }

  async function saveSlot(e: EmuCore, slot: number) {
    await platform.writeSave(def.id, saveName(rom.fileName, `state${slot}`), await e.saveState());
  }

  /** The library's picture of the game. */
  async function saveShot(e: EmuCore) {
    const png = await encodePng(e.frame());
    await updateRom({ shot: new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }) });
  }

  /**
   * Flush the battery save, write the autosave state and the picture (leaving, unmount or window close). All
   * calls start synchronously. A libretro core reports save writes only every 5 s, so its save is always written.
   */
  function leave(e: EmuCore) {
    const jobs = [
      sramTimer.current !== undefined || def.reloadOnExit ? writeSram(e) : null,
      def.states && settingsRef.current.autosaveSec ? saveSlot(e, AUTOSAVE_SLOT) : null,
      saveShot(e),
    ];
    return Promise.all(jobs).catch((err: Error) => console.error('Save on exit failed', err));
  }

  /** Back to games. A libretro core cannot load another game, so the window reloads (it opens on the library). */
  async function exit() {
    if (!def.reloadOnExit) return props.onExit();
    const e = core.current;
    core.current = null; // the unload handler must not save a second time
    await flushPlayTime.current?.(); // the reload runs no effect cleanup
    if (e) await leave(e);
    location.reload();
  }

  // ── Boot ──
  useEffect(() => {
    let live = true;
    const slot = slotOf(def);
    const canvas = slot.canvas;
    stage.current!.prepend(canvas);
    (async () => {
      const e = await (slot.core ??= def.createCore(canvas));
      const files = await def.files(rom.fileName, props.bytes);
      const sram = await platform.readSave(def.id, saveName(rom.fileName, 'sav'));
      if (!live) return;
      await e.loadRom(files, sram);
      // Resume from the autosave. Without this the autosave timer would overwrite it with the title screen.
      const auto =
        def.states && settingsRef.current.autosaveSec && !props.fresh ? await platform.readSave(def.id, saveName(rom.fileName, `state${AUTOSAVE_SLOT}`)) : null;
      if (auto)
        await e.loadState(auto).then(
          () => say('Resumed where you left off'),
          () => {}, // a state that no longer loads: start from the title screen
        );
      if (props.fresh) say('Started from the beginning');
      core.current = e;
      e.onSramChange(() => {
        if (!live) return; // a late callback from a game that was closed must not write this game's save
        // The callback may fire before the game finishes writing: wait for it to go quiet.
        clearTimeout(sramTimer.current);
        sramTimer.current = setTimeout(() => writeSram(e).catch((err: Error) => say(`Could not write the save file: ${err.message}`)), 1000);
      });
      setEmu(e);
      void updateRom({ lastPlayedAt: Date.now() });
      if (!rom.regions) setDialog({ kind: 'boxes' });
      stage.current?.focus();
    })().catch((err: Error) => setError(err.message));

    const onUnload = () => core.current && void leave(core.current);
    addEventListener('beforeunload', onUnload);
    return () => {
      live = false;
      removeEventListener('beforeunload', onUnload);
      const e = core.current;
      core.current = null;
      if (e) {
        void leave(e);
        e.setKeys(0);
        e.pause();
      }
      canvas.remove();
    };
  }, []);

  // ── Whole-pixel scaling, placed on whole device pixels ──
  useEffect(() => {
    const el = stage.current!;
    const { canvas } = slotOf(def);
    const { w, h } = def.size;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const dpr = devicePixelRatio;
      const s = fitScale(width, height, dpr, def.size, def.wholePixels);
      const left = Math.floor((width * dpr - w * s) / 2) / dpr, top = Math.floor((height * dpr - h * s) / 2) / dpr;
      sizeCanvas(canvas, def, s, left, top);
      setView({ k: s / dpr, left, top });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Separate screens (NDS): the game's own layout, or the one being arranged ──
  // Not under Mark the text boxes: it draws the boxes over the whole frame.
  const split = !!def.screens && (!!rom.screens || arranging) && dialog?.kind !== 'boxes';
  useEffect(() => {
    const { canvas } = slotOf(def);
    // Unseen, not removed: the core keeps drawing into it, and Screens shows copies of its parts.
    canvas.style.visibility = split ? 'hidden' : '';
    return () => void (canvas.style.visibility = '');
  }, [split]);

  // ── Run state ──
  const halted = !!dialog || arranging || readPause || paused;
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
      const done = updateRom({ playMs: (romRef.current.playMs ?? 0) + (now - since) });
      since = now;
      return done;
    };
    flushPlayTime.current = flush;
    const t = setInterval(flush, 30_000);
    return () => {
      clearInterval(t);
      flushPlayTime.current = undefined;
      flush();
    };
  }, [running]);
  useEffect(() => emu?.setVolume(muted ? 0 : 1), [emu, muted]);

  // Autosave tick: the state (consoles that have them) and the library picture.
  useEffect(() => {
    if (!emu || !settings.autosaveSec) return;
    const t = setInterval(() => {
      if (def.states) void saveSlot(emu, AUTOSAVE_SLOT).catch(() => {});
      void saveShot(emu).catch(() => {});
    }, settings.autosaveSec * 1000);
    return () => clearInterval(t);
  }, [emu, settings.autosaveSec]);

  async function quickSave() {
    if (!emu) return;
    if (!def.states) return say(noStatesNote(def));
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

  /** Next region (Tab): read the game's next set of boxes. */
  function nextBox() {
    const next = nextBoxSet(romRef.current);
    if (!next) return say('This game has one region. Add more in Mark the text boxes.');
    void updateRom(next);
    say(`Region: ${romRef.current.boxSets![next.boxSet].name}`);
  }

  /** Pause control: only its button, key and pad button resume; Read text and the panel keep working. */
  function togglePause() {
    setReadPause(false);
    setPaused((p) => !p);
  }

  // ── Keyboard and gamepad (design §3). Only on the Text tab with no dialog open. ──
  const live = useRef({ readText, quickSave, togglePause, nextBox });
  live.current = { readText, quickSave, togglePause, nextBox };
  const gameInput = !!emu && tab === 'text' && !dialog && !arranging;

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
    const cs = consoleSettings(settings, def.id);
    const held = new Set<string>();
    let padBits = 0;
    const fastBy = new Set<'key' | 'pad'>();
    const push = () => emu.setKeys(keyMask(held, cs.keys, def.buttons) | padBits);
    const setFastBy = (src: 'key' | 'pad', on: boolean) => {
      on ? fastBy.add(src) : fastBy.delete(src);
      setFast(fastBy.size > 0);
    };
    const isGameKey = (code: string) => def.buttons.some((b) => cs.keys[b.name] === code);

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
      } else if (e.code === k.pause) {
        e.preventDefault();
        if (!e.repeat) live.current.togglePause();
      } else if (e.code === k.nextBox) {
        e.preventDefault();
        if (!e.repeat) live.current.nextBox();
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
    let pauseWas = false;
    const poll = () => {
      const p = document.hasFocus() ? navigator.getGamepads().find((g) => g?.connected) : null;
      const bits = p ? padMask(p, cs.pad, def.buttons) : 0;
      if (bits !== padBits) {
        if (bits & ~padBits) setReadPause(false);
        padBits = bits;
        push();
      }
      const read = !!p && padDown(p, cs.pad.readText);
      if (read && !readWas) void live.current.readText();
      readWas = read;
      const pause = !!p && padDown(p, cs.pad.pause);
      if (pause && !pauseWas) live.current.togglePause();
      pauseWas = pause;
      const ff = !!p && padDown(p, cs.pad.fastForward);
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
  }, [gameInput, emu, settings.keys, settings.pad, settings.consoles]);

  /** After a mouse click on a bar button, give the keyboard back to the game. */
  const toGame = (e: MouseEvent) => {
    if (e.detail) stage.current?.focus();
  };

  const k = settings.keys;
  const gameKeys = consoleSettings(settings, def.id).keys;
  const DPAD = ['up', 'down', 'left', 'right'];
  const hintList: [string, string][] = [
    ...def.buttons.filter((b) => !DPAD.includes(b.name)).map((b): [string, string] => [keyLabel(gameKeys[b.name]), b.label]),
    [DPAD.map((n) => keyLabel(gameKeys[n])).join(''), 'D-pad'],
    [keyLabel(k.fastForward), 'Fast (hold)'],
    ...((rom.boxSets?.length ?? 0) > 1 ? [[keyLabel(k.nextBox), 'Next region'] as [string, string]] : []),
  ];
  // shortcut: no border over separate screens (NDS, Screens.tsx); map the box through rom.screens if it is missed there.
  const shown = !split && !dialog && (rom.boxSets?.length ?? 0) > 1 && rom.regions?.dialogue;

  const panelStyle = { '--text-scale': settings.textSize } as CSSProperties;
  const status = reader.status;

  return (
    <div className="play" data-side={settings.panelSide} style={{ '--panel-w': `${settings.panelWidth}px` } as CSSProperties}>
      <section className="play-game" aria-label="Game">
        <div className="play-stage" ref={stage} tabIndex={0} aria-label="Game screen. Use the game keys here.">
          {split && (
            <Screens
              def={def}
              canvas={slotOf(def).canvas}
              layout={rom.screens}
              arranging={arranging}
              onChange={(screens) => void updateRom({ screens })}
              onDone={() => {
                setArranging(false);
                stage.current?.focus();
              }}
            />
          )}
          {shown && (
            <div
              className="play-region"
              aria-hidden="true"
              style={{ left: view.left + shown.x * view.k, top: view.top + shown.y * view.k, width: shown.w * view.k, height: shown.h * view.k }}
            >
              <span>{rom.boxSets![rom.boxSet ?? 0]?.name}</span>
            </div>
          )}
          {!emu && !error && <p className="play-dim">Starting…</p>}
          {error && (
            <div className="play-error" role="alert">
              <p>The game could not start: {error}</p>
              <button className="play-btn" onClick={() => void exit()}>
                Back to games
              </button>
            </div>
          )}
          {readPause && !paused && !arranging && <p className="play-paused">Paused. Press any game key to go on.</p>}
          {paused && !arranging && (
            <div className="play-pause">
              <h2>Paused</h2>
              <p>Press {keyLabel(k.pause)} or Resume to go on. Read text and the panel keep working.</p>
            </div>
          )}
          <span className="play-sr" role="status">
            {paused ? 'Game paused' : ''}
          </span>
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
          {def.states && (
            <button className="play-btn" disabled={!emu} onClick={(e) => (toGame(e), quickSave())}>
              Save <kbd>Ctrl+S</kbd>
            </button>
          )}
          <button
            className="play-btn play-btn-primary play-read"
            disabled={!emu}
            onClick={(e) => (toGame(e), readText())}
          >
            Read text <kbd>{keyLabel(k.readText)}</kbd>
          </button>
          <button className="play-btn" disabled={!emu} onClick={(e) => (toGame(e), togglePause())}>
            {paused ? 'Resume' : 'Pause'} <kbd>{keyLabel(k.pause)}</kbd>
          </button>
          <button className="play-btn" aria-pressed={!muted} onClick={(e) => (toGame(e), setMuted(!muted))}>
            {muted ? 'Sound off' : 'Sound on'}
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
          {emu && <Fps emu={emu} />}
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
          onArrange={() => {
            setDialog(null);
            setArranging(true);
          }}
          onExit={() => void exit()}
          say={say}
        />
      )}
      {dialog?.kind === 'popquiz' && <PopQuiz onDone={() => setDialog(null)} />}
      {dialog?.kind === 'boxes' && (
        <BoxesDialog
          rom={rom}
          emu={emu}
          canvas={slotOf(def).canvas}
          side={settings.panelSide}
          readNow={reader.readNow}
          onSave={(boxSets, boxSet) => {
            updateRom({ boxSets, boxSet, regions: boxSets[boxSet].regions });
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
