// Settings dialog (design §8). Flashcards, Quiz and Data come from ui/study/StudySettings.
import { useEffect, useState, type ReactNode } from 'react';
import { CONSOLE_LIST, CONSOLES, consoleOf, consoleSettings, withConsole } from '../../consoles/index.ts';
import { defaultSettings, OCR_ENGINES, type EmuCore, type Line, type OcrEngineId, type Regions, type RomMeta, type Settings, type SystemId } from '../../contracts.ts';
import { platform } from '../../platform/index.ts';
import { useSettings } from '../shared.tsx';
import { StudySettings } from '../study/StudySettings.tsx';
import { TestRead } from './BoxesDialog.tsx';
import { SPEEDS, TEXT_SIZES } from './GameMenu.tsx';
import { isWide } from '../../ocr/read.ts';
import { keyLabel, LEVEL_PRESETS, regionPresets, WIDE_NOTE, withRegions, type LevelPreset } from './logic.ts';
import { Modal } from './Modal.tsx';

const SECTIONS = {
  boxes: 'Text boxes',
  reading: 'Reading',
  words: 'Words',
  sentences: 'Sentences',
  flashcards: 'Flashcards',
  quiz: 'Quiz',
  panel: 'Panel',
  controls: 'Controls',
  game: 'Game',
  theme: 'Theme',
  data: 'Data',
};
export type Section = keyof typeof SECTIONS;

interface Props {
  section?: Section;
  /** The game being played; absent when opened from the Library. */
  rom?: RomMeta;
  emu?: EmuCore | null;
  readNow?(regions?: Regions): Promise<Line | null>;
  onRomChange?(patch: Partial<RomMeta>): void;
  onMarkBoxes?(): void;
  onClose(): void;
}

export function SettingsDialog(props: Props) {
  const [section, setSection] = useState<Section>(props.section ?? (props.rom ? 'boxes' : 'reading'));
  return (
    <Modal title="Settings" onClose={props.onClose} className="play-settings">
      <div className="play-settings-body">
        <nav aria-label="Settings sections">
          <ul>
            {(Object.keys(SECTIONS) as Section[]).map((s) => (
              <li key={s}>
                <button className="play-nav" aria-current={s === section ? 'page' : undefined} onClick={() => setSection(s)}>
                  {SECTIONS[s]}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <section className="play-settings-section" aria-label={SECTIONS[section]}>
          <h3>{SECTIONS[section]}</h3>
          <SectionBody {...props} section={section} />
        </section>
      </div>
    </Modal>
  );
}

function Check({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="play-choice">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

function Radio<T extends string | number>({ legend, value, options, onChange }: { legend: string; value: T; options: [T, ReactNode][]; onChange(v: T): void }) {
  return (
    <fieldset className="play-group">
      <legend>{legend}</legend>
      {options.map(([v, label]) => (
        <label key={String(v)} className="play-choice">
          <input type="radio" name={legend} checked={value === v} onChange={() => onChange(v)} /> {label}
        </label>
      ))}
    </fieldset>
  );
}

function SectionBody({ section, rom, emu, readNow, onRomChange, onMarkBoxes }: Props & { section: Section }) {
  const { settings: s, update } = useSettings();
  const needGame = <p className="play-dim">Open a game to change this.</p>;

  switch (section) {
    case 'boxes':
      if (!rom || !onRomChange) return needGame;
      const def = consoleOf(rom);
      const presets = regionPresets(def);
      return (
        <>
          <Check label="Read the text box automatically" checked={s.autoRead} onChange={(v) => update({ autoRead: v })} />
          <p>
            {rom.regions
              ? `${rom.boxSets && rom.boxSets.length > 1 ? `Region: ${rom.boxSets[rom.boxSet ?? 0].name} (${keyLabel(s.keys.nextBox)} switches). ` : ''}Dialogue box: ${fmt(rom.regions.dialogue)}. Speaker box: ${fmt(rom.regions.speaker)}. Ignore area: ${fmt(rom.regions.ignore)}.`
              : 'No text box set for this game yet.'}
          </p>
          {rom.regions && isWide(rom.regions.dialogue, def.size) && <p className="play-dim">{WIDE_NOTE}</p>}
          <div className="play-row">
            <button className="play-btn play-btn-primary" onClick={onMarkBoxes}>
              Mark the text boxes…
            </button>
            <button className="play-btn" onClick={() => onRomChange(withRegions(rom, presets.bottom))}>
              Bottom box
            </button>
            <button className="play-btn" onClick={() => onRomChange(withRegions(rom, presets.whole))}>
              Whole screen
            </button>
            {rom.regions?.ignore && (
              <button className="play-btn" onClick={() => onRomChange(withRegions(rom, { ...rom.regions!, ignore: undefined }))}>
                Remove ignore area
              </button>
            )}
          </div>
          <label className="play-field">
            OCR engine (compare them with Test read)
            <select value={s.ocrEngine} onChange={(e) => update({ ocrEngine: e.target.value as OcrEngineId })}>
              {OCR_ENGINES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="play-field">
            Enlarge text before reading
            <select
              value={consoleSettings(s, def.id).ocrScale}
              onChange={(e) => update({ consoles: withConsole(s, def.id, { ocrScale: Number(e.target.value) }) })}
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? '1× (off)' : `${n}×`}
                </option>
              ))}
            </select>
          </label>
          <p className="play-dim">Small text often reads better enlarged: compare with Test read.</p>
          {readNow && <TestRead regions={rom.regions ?? null} rom={rom} emu={emu ?? null} readNow={readNow} />}
        </>
      );

    case 'reading': {
      const custom = (patch: Partial<Settings>) => update({ ...patch, levelPreset: 'custom' });
      return (
        <>
          <Radio
            legend="Level"
            value={s.levelPreset}
            options={[
              ...(Object.entries(LEVEL_PRESETS) as [LevelPreset, (typeof LEVEL_PRESETS)[LevelPreset]][]).map(
                ([k, p]) => [k, <><b>{p.label}</b> <span className="play-dim">{p.help}</span></>] as [Settings['levelPreset'], ReactNode],
              ),
              ['custom', <b>Custom</b>],
            ]}
            onChange={(v) => (v === 'custom' ? update({ levelPreset: v }) : update({ levelPreset: v, furigana: LEVEL_PRESETS[v].furigana, glossUnderWords: LEVEL_PRESETS[v].glossUnderWords }))}
          />
          <Check label="Furigana over kanji" checked={s.furigana} onChange={(v) => custom({ furigana: v })} />
          <Check label="Meanings under words" checked={s.glossUnderWords} onChange={(v) => custom({ glossUnderWords: v })} />
          <Check label="Romaji" checked={s.romaji} onChange={(v) => update({ romaji: v })} />
          <Check label="Grammar box under the line" checked={s.grammarBox} onChange={(v) => update({ grammarBox: v })} />
          <label className="play-field">
            Hide grammar notes easier than
            <select
              value={s.grammarLevelCutoff ?? ''}
              onChange={(e) => update({ grammarLevelCutoff: (e.target.value || undefined) as Settings['grammarLevelCutoff'] })}
            >
              <option value="">Show all</option>
              {['N4', 'N3', 'N2', 'N1'].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        </>
      );
    }

    case 'words':
      return (
        <>
          <Check label="Show a tip when the pointer rests on a word" checked={s.hoverTip} onChange={(v) => update({ hoverTip: v })} />
          <label className="play-field">
            Tip delay (ms)
            <input
              type="number"
              min={0}
              max={2000}
              step={50}
              value={s.hoverDelayMs}
              onChange={(e) => update({ hoverDelayMs: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
          {platform.openYomitanSettings && (
            <button className="play-btn" onClick={() => platform.openYomitanSettings!()}>
              Open Yomitan settings
            </button>
          )}
          {rom && onRomChange ? <Names rom={rom} onChange={(names) => onRomChange({ names })} /> : needGame}
        </>
      );

    case 'sentences':
      return <Voices value={s.voice} onChange={(voice) => update({ voice })} />;

    case 'flashcards':
    case 'quiz':
    case 'data':
      return <StudySettings section={section} />;

    case 'panel':
      return (
        <>
          <Radio legend="Panel side" value={s.panelSide} options={[['right', 'Right'], ['left', 'Left']]} onChange={(v) => update({ panelSide: v })} />
          <label className="play-field">
            Panel width: {s.panelWidth}px
            <input type="range" min={300} max={720} step={20} value={s.panelWidth} onChange={(e) => update({ panelWidth: Number(e.target.value) })} />
          </label>
          <Radio legend="Text size" value={s.textSize} options={TEXT_SIZES.map(([l, v]) => [v, l])} onChange={(v) => update({ textSize: v })} />
        </>
      );

    case 'controls':
      return <Controls rom={rom} />;

    case 'game':
      return (
        <>
          <label className="play-field">
            Autosave
            <select value={s.autosaveSec} onChange={(e) => update({ autosaveSec: Number(e.target.value) })}>
              <option value={0}>Off</option>
              {[15, 30, 60, 120, 300].map((n) => (
                <option key={n} value={n}>
                  Every {n < 60 ? `${n} s` : `${n / 60} min`}
                </option>
              ))}
            </select>
          </label>
          <Radio legend="Game speed" value={s.speed} options={SPEEDS.map((v) => [v, `${v}×`])} onChange={(v) => update({ speed: v })} />
          <Check label="Pause the game after each line is read" checked={s.pauseOnRead} onChange={(v) => update({ pauseOnRead: v })} />
        </>
      );

    case 'theme':
      return (
        <Radio
          legend="Theme"
          value={s.theme}
          options={[['dark', 'Dark'], ['light', 'Light'], ['system', 'Same as the system']]}
          onChange={(v) => update({ theme: v })}
        />
      );
  }
}

const fmt = (r?: { x: number; y: number; w: number; h: number }) => (r ? `${r.w}×${r.h} at ${r.x},${r.y}` : 'none');

function Names({ rom, onChange }: { rom: RomMeta; onChange(names: string[]): void }) {
  const [text, setText] = useState(rom.names.join('\n'));
  return (
    <label className="play-field">
      Names in {rom.title || rom.fileName}, one per line (read as one word, no dictionary lookup)
      <textarea
        lang="ja"
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onChange([...new Set(text.split('\n').map((n) => n.trim()).filter(Boolean))])}
      />
    </label>
  );
}

function Voices({ value, onChange }: { value?: string; onChange(v: string | undefined): void }) {
  const [voices, setVoices] = useState(() => speechSynthesis.getVoices());
  useEffect(() => {
    const load = () => setVoices(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  const ja = voices.filter((v) => v.lang.startsWith('ja'));
  return ja.length === 0 ? (
    <p>No Japanese voice is installed. On Linux, install a Japanese voice for speech-dispatcher, then restart the app.</p>
  ) : (
    <label className="play-field">
      Voice
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">First Japanese voice</option>
        {ja.map((v) => (
          <option key={v.voiceURI} value={v.voiceURI}>
            {v.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Panel actions: keyboard keys for all consoles, gamepad buttons (readText, fastForward, pause) per console. */
const PANEL: [string, string][] = [
  ['readText', 'Read text'],
  ['fastForward', 'Fast-forward (hold)'],
  ['pause', 'Pause'],
  ['nextBox', 'Next region'],
  ['playVoice', 'Play line voice'],
  ['olderLine', 'Older line'],
  ['newerLine', 'Newer line'],
];
const PAD_PANEL = new Set(['readText', 'fastForward', 'pause']);

/** `map` with `action` bound to `to`, as only the entries that change: an action that had `to` gets `none`. */
export function rebind<T>(map: Record<string, T>, action: string, to: T, none: T): Record<string, T> {
  const next = Object.entries(map).map(([a, v]): [string, T] => [a, a === action ? to : v === to ? none : v]);
  return Object.fromEntries([...next, [action, to] as [string, T]].filter(([a, v]) => map[a] !== v));
}

/** Settings with one console's buttons, gamepad map and the panel keys back at their defaults. */
export function resetControls(s: Settings, id: SystemId): Partial<Settings> {
  const { keys: _k, pad: _p, ...rest } = s.consoles[id] ?? {};
  const consoles = { ...s.consoles, [id]: rest };
  // Settings from before 0.3 keep the GBA bindings in the global maps: consoleSettings() would still apply them.
  if (id !== 'gba') return { consoles, keys: { ...s.keys, ...defaultSettings.keys } };
  return { consoles, keys: { ...defaultSettings.keys }, pad: {} };
}

/** `consoles` with `code` taken off every button of the consoles other than `except`: a panel key works on all of them. */
export function freeKey(s: Settings, consoles: Settings['consoles'], code: string, except: SystemId): Settings['consoles'] {
  const out = { ...consoles };
  for (const c of CONSOLE_LIST) {
    if (c.id === except) continue;
    const taken = Object.entries(consoleSettings(s, c.id).keys).filter(([, k]) => k === code);
    if (taken.length) out[c.id] = { ...out[c.id], keys: { ...out[c.id]?.keys, ...Object.fromEntries(taken.map(([a]) => [a, ''])) } };
  }
  return out;
}

/** Keyboard and gamepad rebinding for one console. A binding taken by another action is cleared there. */
function Controls({ rom }: { rom?: RomMeta }) {
  const { settings: s, update } = useSettings();
  const [id, setId] = useState<SystemId>(rom ? consoleOf(rom).id : 'gba');
  const [wait, setWait] = useState<{ action: string; pad: boolean } | null>(null);
  const [msg, setMsg] = useState('');
  const def = CONSOLES[id];
  const own = consoleSettings(s, id);
  const actions: [string, string][] = [...def.buttons.map((b): [string, string] => [b.name, b.label]), ...PANEL];
  const isButton = (a: string) => a in def.keys;
  const keyOf = (a: string) => (isButton(a) ? own.keys[a] : s.keys[a]);

  useEffect(() => {
    if (!wait || wait.pad) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        const all = Object.fromEntries(actions.map(([a]) => [a, keyOf(a) ?? '']));
        const changed = Object.entries(rebind(all, wait.action, e.code, ''));
        const mine = Object.fromEntries(changed.filter(([a]) => isButton(a)));
        const panel = Object.fromEntries(changed.filter(([a]) => !isButton(a)));
        const consoles = withConsole(s, id, { keys: { ...s.consoles[id]?.keys, ...mine } });
        update({ keys: { ...s.keys, ...panel }, consoles: isButton(wait.action) ? consoles : freeKey(s, consoles, e.code, id) });
      }
      setWait(null);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [wait]);

  useEffect(() => {
    if (!wait?.pad) return;
    const until = performance.now() + 8000;
    let raf = 0;
    // Ignore buttons already held when listening starts (e.g. the one that pressed "Change").
    const start = new Set(pressed());
    const poll = () => {
      const now = pressed().filter((i) => !start.has(i));
      start.forEach((i) => !pressed().includes(i) && start.delete(i));
      if (now.length) {
        // -1, not a deleted key: consoleSettings() would bring the default back.
        update({ consoles: withConsole(s, id, { pad: { ...s.consoles[id]?.pad, ...rebind(own.pad, wait.action, now[0], -1) } }) });
        setWait(null);
      } else if (performance.now() > until) {
        setMsg('No gamepad button was pressed.');
        setWait(null);
      } else raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [wait]);

  return (
    <>
      <label className="play-field">
        Console
        <select value={id} onChange={(e) => (setWait(null), setId(e.target.value as SystemId))}>
          {CONSOLE_LIST.map((c) => (
            <option key={c.id} value={c.id}>
              {c.longName}
            </option>
          ))}
        </select>
      </label>
      <p className="play-dim">Choose Change, then press the new key or gamepad button. Esc cancels. Panel keys are the same for every console.</p>
      <table className="play-binds">
        <thead>
          <tr>
            <th scope="col">Action</th>
            <th scope="col">Keyboard</th>
            <th scope="col">Gamepad</th>
          </tr>
        </thead>
        <tbody>
          {actions.map(([a, label]) => (
            <tr key={a}>
              <th scope="row">{label}</th>
              <td>
                <button className="play-btn" onClick={() => setWait({ action: a, pad: false })} aria-label={`${label}: ${keyLabel(keyOf(a))}. Change`}>
                  {wait?.action === a && !wait.pad ? 'Press a key…' : keyLabel(keyOf(a))}
                </button>
              </td>
              <td>
                {(isButton(a) || PAD_PANEL.has(a)) && (
                  <button
                    className="play-btn"
                    onClick={() => (setMsg(''), setWait({ action: a, pad: true }))}
                    aria-label={`${label}: gamepad ${(own.pad[a] ?? -1) < 0 ? 'none' : own.pad[a]}. Change`}
                  >
                    {wait?.action === a && wait.pad ? 'Press a button…' : (own.pad[a] ?? -1) < 0 ? '—' : `Button ${own.pad[a]}`}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {msg && <p role="status">{msg}</p>}
      <button className="play-btn" onClick={() => update(resetControls(s, id))}>
        Reset the {def.name} buttons and the panel keys
      </button>
      <p className="play-dim">The left stick also moves the D-pad. Ctrl+S always saves.</p>
    </>
  );
}

function pressed(): number[] {
  const p = navigator.getGamepads().find((g) => g?.connected);
  return p ? p.buttons.flatMap((b, i) => (b.pressed || b.value > 0.5 ? [i] : [])) : [];
}
