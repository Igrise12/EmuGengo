// Settings dialog (design §8). Flashcards, Quiz and Data come from ui/study/StudySettings.
import { useEffect, useState, type ReactNode } from 'react';
import { defaultSettings, OCR_ENGINES, type EmuCore, type Line, type OcrEngineId, type Regions, type RomMeta, type Settings } from '../../contracts.ts';
import { platform } from '../../platform/index.ts';
import { useSettings } from '../shared.tsx';
import { StudySettings } from '../study/StudySettings.tsx';
import { TestRead } from './BoxesDialog.tsx';
import { SPEEDS, TEXT_SIZES } from './GameMenu.tsx';
import { GBA_BUTTONS, keyLabel, LEVEL_PRESETS, REGION_PRESETS, type LevelPreset } from './logic.ts';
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
      return (
        <>
          <Check label="Read the text box automatically" checked={s.autoRead} onChange={(v) => update({ autoRead: v })} />
          <p>
            {rom.regions
              ? `Dialogue box: ${fmt(rom.regions.dialogue)}. Speaker box: ${fmt(rom.regions.speaker)}. Ignore area: ${fmt(rom.regions.ignore)}.`
              : 'No text box set for this game yet.'}
          </p>
          <div className="play-row">
            <button className="play-btn play-btn-primary" onClick={onMarkBoxes}>
              Mark the text boxes…
            </button>
            <button className="play-btn" onClick={() => onRomChange({ regions: REGION_PRESETS.bottom })}>
              Bottom box
            </button>
            <button className="play-btn" onClick={() => onRomChange({ regions: REGION_PRESETS.whole })}>
              Whole screen
            </button>
            {rom.regions?.ignore && (
              <button className="play-btn" onClick={() => onRomChange({ regions: { ...rom.regions!, ignore: undefined } })}>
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
      return <Controls />;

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

const ACTIONS: [string, string][] = [
  ['a', 'A'],
  ['b', 'B'],
  ['l', 'L'],
  ['r', 'R'],
  ['start', 'Start'],
  ['select', 'Select'],
  ['up', 'Up'],
  ['down', 'Down'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['readText', 'Read text'],
  ['fastForward', 'Fast-forward (hold)'],
  ['playVoice', 'Play line voice'],
  ['olderLine', 'Older line'],
  ['newerLine', 'Newer line'],
];
const PAD_ACTIONS = new Set<string>([...GBA_BUTTONS, 'readText', 'fastForward']);

/** Keyboard and gamepad rebinding. A binding taken by another action is cleared there. */
function Controls() {
  const { settings: s, update } = useSettings();
  const [wait, setWait] = useState<{ action: string; pad: boolean } | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!wait || wait.pad) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        const keys = Object.fromEntries(Object.entries(s.keys).map(([a, c]) => [a, c === e.code ? '' : c]));
        update({ keys: { ...keys, [wait.action]: e.code } });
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
        // -1, not a deleted key: getSettings() would bring the default back.
        const pad = Object.fromEntries(Object.entries(s.pad).map(([a, b]) => [a, b === now[0] ? -1 : b]));
        update({ pad: { ...pad, [wait.action]: now[0] } });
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
      <p className="play-dim">Choose Change, then press the new key or gamepad button. Esc cancels.</p>
      <table className="play-binds">
        <thead>
          <tr>
            <th scope="col">Action</th>
            <th scope="col">Keyboard</th>
            <th scope="col">Gamepad</th>
          </tr>
        </thead>
        <tbody>
          {ACTIONS.map(([a, label]) => (
            <tr key={a}>
              <th scope="row">{label}</th>
              <td>
                <button className="play-btn" onClick={() => setWait({ action: a, pad: false })} aria-label={`${label}: ${keyLabel(s.keys[a])}. Change`}>
                  {wait?.action === a && !wait.pad ? 'Press a key…' : keyLabel(s.keys[a])}
                </button>
              </td>
              <td>
                {PAD_ACTIONS.has(a) && (
                  <button
                    className="play-btn"
                    onClick={() => (setMsg(''), setWait({ action: a, pad: true }))}
                    aria-label={`${label}: gamepad ${s.pad[a] ?? 'none'}. Change`}
                  >
                    {wait?.action === a && wait.pad ? 'Press a button…' : (s.pad[a] ?? -1) < 0 ? '—' : `Button ${s.pad[a]}`}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {msg && <p role="status">{msg}</p>}
      <button className="play-btn" onClick={() => update({ keys: defaultSettings.keys, pad: defaultSettings.pad })}>
        Reset to defaults
      </button>
      <p className="play-dim">The left stick also moves the D-pad. Ctrl+S always saves.</p>
    </>
  );
}

function pressed(): number[] {
  const p = navigator.getGamepads().find((g) => g?.connected);
  return p ? p.buttons.flatMap((b, i) => (b.pressed || b.value > 0.5 ? [i] : [])) : [];
}
