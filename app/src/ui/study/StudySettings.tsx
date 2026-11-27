// Settings dialog sections Flashcards, Quiz and Data (docs/design.md §8).
import { useEffect, useState, type ReactNode } from 'react';
import type { Settings } from '../../contracts.ts';
import { exportBackup, importBackup } from '../../store/backup.ts';
import { STORES, openDb, req } from '../../store/db.ts';
import { clearHistory, getSettings } from '../../store/stores.ts';
import { useSettings, type SettingsSectionProps } from '../shared.tsx';
import { Dialog } from './common.tsx';
import { QUIZ_SIZES } from './QuizTab.tsx';
import './study.css';

export function StudySettings({ section }: SettingsSectionProps) {
  return section === 'flashcards' ? <FlashcardSettings /> : section === 'quiz' ? <QuizSettings /> : <DataSettings />;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="study-field">
      <span>
        {label}
        {hint && <small className="study-hint"> {hint}</small>}
      </span>
      {children}
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="study-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Select<T extends string | number>(p: { value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <select
      value={p.value}
      onChange={(e) => p.onChange((typeof p.value === 'number' ? Number(e.target.value) : e.target.value) as T)}
    >
      {p.options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

function FlashcardSettings() {
  const { settings: s, update } = useSettings();
  return (
    <div className="study-settings">
      <Field label="New cards per day">
        <Select
          value={s.newCardsPerDay}
          options={[5, 10, 15, 20, 30, 50].map((n) => [n, String(n)])}
          onChange={(newCardsPerDay) => update({ newCardsPerDay })}
        />
      </Field>
      <Check label="Show the game line on the front" checked={s.contextOnFront} onChange={(contextOnFront) => update({ contextOnFront })} />
      <Check label="Show the screenshot on the back" checked={s.screenshotOnBack} onChange={(screenshotOnBack) => update({ screenshotOnBack })} />
      <Field label="Target retention" hint="Higher means more reviews and fewer forgotten words.">
        <Select
          value={s.targetRetention}
          options={[0.8, 0.85, 0.9, 0.95].map((n) => [n, `${Math.round(n * 100)} %`])}
          onChange={(targetRetention) => update({ targetRetention })}
        />
      </Field>
    </div>
  );
}

function QuizSettings() {
  const { settings: s, update } = useSettings();
  const set = (p: Partial<Settings['quiz']>) => update({ quiz: { ...s.quiz, ...p } });
  return (
    <div className="study-settings">
      <Field label="Type">
        <Select
          value={s.quiz.type}
          options={[['vocab', 'Vocab'], ['expression', 'Expressions'], ['listening', 'Listening']]}
          onChange={(type) => set({ type })}
        />
      </Field>
      <Field label="Direction">
        <Select
          value={s.quiz.direction}
          options={[['both', 'Both ways'], ['meaning', 'What it means'], ['say', 'How to say it']]}
          onChange={(direction) => set({ direction })}
        />
      </Field>
      <Field label="Difficulty">
        <Select
          value={s.quiz.difficulty}
          options={[['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]}
          onChange={(difficulty) => set({ difficulty })}
        />
      </Field>
      <Field label="Words from">
        <Select
          value={s.quiz.source}
          options={[['mixed', 'Mixed'], ['recent', 'Recent'], ['everything', 'Everything']]}
          onChange={(source) => set({ source })}
        />
      </Field>
      <Field label="Questions">
        <Select value={s.quiz.count} options={QUIZ_SIZES.map((n) => [n, String(n)])} onChange={(count) => set({ count })} />
      </Field>
      <Check label="Pop quiz while playing" checked={s.quiz.popQuiz} onChange={(popQuiz) => set({ popQuiz })} />
      <Field label="Pop quiz every" hint="lines read">
        <Select
          value={s.quiz.popQuizEvery}
          options={[8, 15, 20, 30, 50].map((n) => [n, `${n} lines`])}
          onChange={(popQuizEvery) => set({ popQuizEvery })}
        />
      </Field>
      <Check label="Sound on right and wrong answers" checked={s.quiz.sound} onChange={(sound) => set({ sound })} />
    </div>
  );
}

interface DictMeta {
  release: string;
  dictDate: string;
  words: number;
  kanji: number;
}

function DataSettings() {
  const { update } = useSettings();
  const [msg, setMsg] = useState<{ text: string; error?: boolean }>();
  const [pending, setPending] = useState<{ name: string; text: string }>();
  const [confirmClear, setConfirmClear] = useState(false);
  const [dict, setDict] = useState<{ meta?: DictMeta; installed?: boolean; attribution?: string; error?: boolean }>();

  useEffect(() => {
    Promise.all([
      fetch('/dict-data/meta.json').then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch('/dict-data/ATTRIBUTION.txt').then((r) => (r.ok ? r.text() : Promise.reject())),
      openDb().then((db) => req(db.transaction(STORES.settings).objectStore(STORES.settings).get('dictVersion'))),
    ]).then(
      ([meta, attribution, version]) => setDict({ meta, attribution, installed: version === meta.version }),
      () => setDict({ error: true }),
    );
  }, []);

  async function exportFile() {
    const text = await exportBackup(await openDb());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `gba-text-reader-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    setMsg({ text: 'Backup saved.' });
  }

  async function importFile() {
    if (!pending) return;
    try {
      const db = await openDb();
      const n = await importBackup(db, pending.text);
      // The settings in memory are now stale: take the imported ones so a later change does not overwrite them.
      update(await getSettings(db));
      setMsg({ text: `Backup restored: ${n.vocab} cards, ${n.reviewLog} reviews, ${n.history} lines, ${n.roms} games.` });
    } catch (e) {
      setMsg({ text: `${(e as Error).message} Nothing was changed.`, error: true });
    }
  }

  return (
    <div className="study-settings">
      <h3>Backup</h3>
      <p className="study-hint">Your cards, reviews, line history, games and settings, as one JSON file.</p>
      <div className="study-buttons">
        <button type="button" onClick={exportFile}>
          Export backup
        </button>
        <label className="study-file">
          Import backup…
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) setPending({ name: file.name, text: await file.text() });
            }}
          />
        </label>
      </div>

      <h3>History</h3>
      <div className="study-buttons">
        <button type="button" onClick={() => setConfirmClear(true)}>
          Clear line history
        </button>
      </div>
      <p className={msg?.error ? 'study-error' : 'study-msg'} role={msg?.error ? 'alert' : 'status'}>
        {msg?.text}
      </p>

      <h3>Dictionary</h3>
      {!dict ? (
        <p>Checking…</p>
      ) : dict.error || !dict.meta ? (
        <p className="study-error">The dictionary files are missing. Reinstall the app.</p>
      ) : (
        <>
          <p>
            JMdict and KANJIDIC2, release {dict.meta.release.split('+')[0]} ({dict.meta.dictDate}):{' '}
            {dict.meta.words.toLocaleString()} words, {dict.meta.kanji.toLocaleString()} kanji.{' '}
            {dict.installed ? 'Installed.' : 'Not installed yet: it is set up the next time the app starts.'}
          </p>
          <pre className="study-attribution">{dict.attribution}</pre>
        </>
      )}

      {pending && (
        <Dialog title="Replace everything?" onClose={() => setPending(undefined)}>
          <p>
            Importing <strong>{pending.name}</strong> replaces <strong>all</strong> your cards, reviews, line history,
            games and settings with the ones in the file. This cannot be undone.
          </p>
          <p className="study-hint">Export a backup first if you might want the current data back.</p>
          <div className="study-buttons">
            <button className="study-danger" onClick={importFile}>
              Replace everything
            </button>
            <button autoFocus>Cancel</button>
          </div>
        </Dialog>
      )}
      {confirmClear && (
        <Dialog title="Clear line history?" onClose={() => setConfirmClear(false)}>
          <p>This deletes every line read from every game. Your cards stay.</p>
          <div className="study-buttons">
            <button
              className="study-danger"
              onClick={() => openDb().then(clearHistory).then(() => setMsg({ text: 'Line history cleared.' }))}
            >
              Clear history
            </button>
            <button autoFocus>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
