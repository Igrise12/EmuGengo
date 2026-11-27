// Quiz tab (docs/design.md §2.8) and the pop quiz shown over the game.
import { useEffect, useRef, useState } from 'react';
import type { Card } from '../../contracts.ts';
import { openDb } from '../../store/db.ts';
import { allCards, getCard, recentActivity } from '../../store/stores.ts';
import { applyQuizResults, setStatus, setSuspended } from '../../study/cards.ts';
import { OPTION_COUNT, buildQuiz, type Question, type QuizSettings } from '../../study/quiz.ts';
import { speak } from '../../voice/speak.ts';
import { useSettings, type StudyTabProps } from '../shared.tsx';
import { Dialog, studyKey } from './common.tsx';
import { answer, answered, nextQuestion, samplePadding, startRun, type Run } from './logic.ts';
import './study.css';

const TYPES = { vocab: 'Vocab', expression: 'Expressions', listening: 'Listening' };
const DIRECTIONS = { both: 'Both ways', meaning: 'What it means', say: 'How to say it' };
const DIFFICULTIES = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const DIFFICULTY_HELP = {
  easy: `${OPTION_COUNT.easy} choices. The wrong ones are other words, clearly different.`,
  normal: `${OPTION_COUNT.normal} choices that look or sound alike, or mean something close.`,
  hard: `${OPTION_COUNT.hard} choices: near look-alikes and misspellings. Readings hidden until you answer.`,
};
const SOURCES = { mixed: 'Mixed', recent: 'Recent', everything: 'Everything' };
export const QUIZ_SIZES = [5, 10, 15, 20, 25, 30];
const CHEERS = ['Right!', 'Nice!', 'Good one!', 'Yes!', 'Spot on!'];
const NO_VOICE = 'No Japanese voice is installed, so nothing can play.';

async function makeQuiz(options: QuizSettings) {
  const db = await openDb();
  const [cards, recent, padding] = await Promise.all([allCards(db), recentActivity(db), samplePadding(db)]);
  return buildQuiz({ cards, recent, padding, options, random: Math.random });
}

export function QuizTab(_: StudyTabProps) {
  const { settings } = useSettings();
  const [o, setO] = useState<QuizSettings>(settings.quiz);
  const [questions, setQuestions] = useState<Question[]>();
  const [problems, setProblems] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setO(settings.quiz), [settings.quiz]);
  const set = (p: Partial<QuizSettings>) => setO((x) => ({ ...x, ...p }));

  async function start() {
    setBusy(true);
    try {
      const r = await makeQuiz(o);
      setProblems(r.questions.length ? undefined : r.problems);
      if (r.questions.length) setQuestions(r.questions);
    } finally {
      setBusy(false);
    }
  }

  if (questions)
    return (
      <div className="study-tab">
        <QuizRun questions={questions} onClose={() => setQuestions(undefined)} closeLabel="New quiz" />
      </div>
    );
  const why = problems?.filter((p) => p !== 'Add a few more words first.') ?? [];
  return (
    <div className="study-tab">
      <form
        className="study-setup"
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <Choice legend="Type" value={o.type} options={TYPES} onChange={(type) => set({ type })} />
        <Choice legend="Direction" value={o.direction} options={DIRECTIONS} onChange={(direction) => set({ direction })} />
        <Choice
          legend="Difficulty"
          value={o.difficulty}
          options={DIFFICULTIES}
          help={DIFFICULTY_HELP}
          onChange={(difficulty) => set({ difficulty })}
        />
        <Choice legend="Words from" value={o.source} options={SOURCES} onChange={(source) => set({ source })} />
        <label className="study-field study-inline">
          Questions
          <select value={o.count} onChange={(e) => set({ count: Number(e.target.value) })}>
            {QUIZ_SIZES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="study-primary" disabled={busy}>
          {busy ? 'Building…' : 'Start quiz'}
        </button>
        {problems && (
          <div className="study-refused" role="alert">
            <p>
              <strong>Add a few more words first.</strong>
            </p>
            {why.length > 0 && (
              <ul>
                {why.slice(0, 5).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
    </div>
  );
}

function Choice<K extends string>(p: {
  legend: string;
  value: K;
  options: Record<K, string>;
  help?: Record<K, string>;
  onChange(v: K): void;
}) {
  return (
    <fieldset className={`study-choice${p.help ? ' has-help' : ''}`}>
      <legend>{p.legend}</legend>
      {(Object.keys(p.options) as K[]).map((k) => (
        <label key={k}>
          <input type="radio" name={p.legend} checked={p.value === k} onChange={() => p.onChange(k)} />
          <span>
            {p.options[k]}
            {p.help && <small>{p.help[k]}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** A 3–5 question quiz over the game. Closes itself (calls `onDone`) when it cannot build one. */
export function PopQuiz({ onDone }: { onDone(): void }) {
  const { settings } = useSettings();
  const [questions, setQuestions] = useState<Question[]>();
  useEffect(() => {
    makeQuiz({ ...settings.quiz, count: 3 }).then((r) => (r.questions.length ? setQuestions(r.questions) : onDone()));
  }, []);
  return questions ? (
    <Dialog title="Pop quiz" onClose={onDone}>
      <QuizRun questions={questions} onClose={onDone} closeLabel="Back to the game" />
    </Dialog>
  ) : null;
}

function beep(ok: boolean) {
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.frequency.value = ok ? 880 : 220;
  gain.gain.value = 0.05;
  osc.connect(gain).connect(ac.destination);
  osc.onended = () => ac.close();
  osc.start();
  osc.stop(ac.currentTime + 0.12);
}

// Every button here is type="button": inside the pop quiz's dialog form a submit button would close it.
function QuizRun({ questions, onClose, closeLabel }: { questions: Question[]; onClose(): void; closeLabel: string }) {
  const { settings } = useSettings();
  const root = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const [run, setRun] = useState(startRun);
  const [noVoice, setNoVoice] = useState(false);
  const [shown, setShown] = useState(false);
  const q = run.left ? undefined : questions[run.index];
  const revealed = run.picked !== undefined;

  const play = () => q?.audio && setNoVoice(!speak(q.audio, settings.voice));
  useEffect(() => {
    setShown(false);
    play();
  }, [q]);
  useEffect(() => {
    if (revealed) nextBtn.current?.focus();
  }, [revealed]);

  function choose(i: number) {
    if (!q || revealed) return;
    const ok = i === q.answer;
    setRun(answer(run, q, i));
    openDb().then((db) => applyQuizResults(db, [{ cardId: q.cardId, correct: ok }]));
    if (settings.quiz.sound) beep(ok);
  }
  const next = () => setRun(nextQuestion);
  const leave = () => (answered(run) ? setRun((r) => ({ ...r, left: true })) : onClose());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!q || e.repeat || !studyKey(e, root.current)) return;
      const n = Number(e.key);
      if (!revealed && n >= 1 && n <= q.options.length) choose(n - 1);
      else if (e.key === 'Enter' && revealed) {
        if ((e.target as Element).closest('button, a, select')) return;
        next();
      } else if ((e.key === 'h' || e.key === 'H') && q.audio) play();
      else if (e.key === 'Escape') leave();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!q)
    return (
      <div ref={root}>
        <Summary run={run} onClose={onClose} closeLabel={closeLabel} />
      </div>
    );

  const instruction = q.audio
    ? q.ask === 'meaning'
      ? 'Listen. What does it mean?'
      : 'Listen. Which word did you hear?'
    : q.ask === 'meaning'
      ? 'What does it mean?'
      : 'How do you say it?';
  const showReading = (o: { text: string; reading?: string }) =>
    o.reading && o.reading !== o.text && (!q.hideReadings || revealed);
  const right = run.picked === q.answer;

  return (
    <section className="study-question" ref={root} aria-label="Quiz">
      <div className="study-progress">
        <progress max={questions.length} value={answered(run)} aria-label="Answered" />
        <span>
          {run.index + 1} / {questions.length}
        </span>
        <span className={`study-streak${run.streak >= 2 ? ' is-hot' : ''}`}>Streak {run.streak}</span>
      </div>

      <p className="study-ask">{instruction}</p>
      {q.audio ? (
        <div className="study-listen">
          <button type="button" onClick={play}>
            Play <kbd>H</kbd>
          </button>
          {noVoice && (
            <p className="study-msg">
              {NO_VOICE}{' '}
              {shown || revealed ? (
                <span lang="ja" className="study-shown">
                  {/* What would have been heard: the kana when the options are written words. */}
                  {(q.ask === 'say' && q.options[q.answer].reading) || q.audio}
                </span>
              ) : (
                <button type="button" onClick={() => setShown(true)}>
                  Show the word instead
                </button>
              )}
            </p>
          )}
        </div>
      ) : q.ask === 'meaning' ? (
        <p className="study-term" lang="ja">
          {q.prompt.text}
          {showReading(q.prompt) && <span className="study-prompt-reading">{q.prompt.reading}</span>}
        </p>
      ) : (
        <p className="study-prompt">{q.prompt.text}</p>
      )}

      <ol className="study-options">
        {q.options.map((o, i) => {
          const mark = !revealed ? '' : i === q.answer ? 'is-right' : i === run.picked ? 'is-wrong' : '';
          return (
            <li key={i}>
              <button
                type="button"
                className={`study-option ${mark}`}
                disabled={revealed}
                onClick={() => choose(i)}
              >
                <kbd>{i + 1}</kbd>
                <span lang={q.ask === 'say' ? 'ja' : undefined}>
                  {o.text}
                  {showReading(o) && <small>{o.reading}</small>}
                </span>
                {mark === 'is-right' && <span className="study-mark">✓ Answer</span>}
                {mark === 'is-wrong' && <span className="study-mark">✗ Your pick</span>}
              </button>
            </li>
          );
        })}
      </ol>

      <p className={`study-feedback ${revealed ? (right ? 'is-right' : 'is-wrong') : ''}`} role="status">
        {revealed && (right ? `✓ ${CHEERS[run.score % CHEERS.length]}` : '✗ Not quite. The answer is marked.')}
      </p>
      <div className="study-buttons">
        {revealed && (
          <button type="button" ref={nextBtn} className="study-primary" onClick={next}>
            {run.index + 1 < questions.length ? 'Next' : 'See results'} <kbd>Enter</kbd>
          </button>
        )}
        <button type="button" onClick={leave}>
          Leave <kbd>Esc</kbd>
        </button>
      </div>
    </section>
  );
}

function Summary({ run, onClose, closeLabel }: { run: Run; onClose(): void; closeLabel: string }) {
  const [missed, setMissed] = useState<Card[]>([]);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    openDb()
      .then((db) => Promise.all(run.missed.map((id) => getCard(db, id))))
      .then((cs) => setMissed(cs.filter((c): c is Card => !!c)));
  }, [run.missed]);

  async function addMissed() {
    const db = await openDb();
    for (const c of missed) {
      if (c.status !== 'learning') await setStatus(db, c.id, 'learning');
      if (c.suspended) await setSuspended(db, c.id, false);
    }
    setAdded(true);
  }

  const total = answered(run);
  return (
    <section className="study-summary" aria-label="Quiz results">
      <p className="study-score">
        {run.score} / {total} right
      </p>
      <p>
        Best streak {run.best}
        {run.left && ' · left early'}
      </p>
      {missed.length > 0 ? (
        <>
          <h3>Missed</h3>
          <ul className="study-missed">
            {missed.map((c) => (
              <li key={c.id}>
                <span lang="ja" className="study-missed-term">
                  {c.term}
                </span>{' '}
                <span lang="ja">{c.reading}</span> — {c.meaning}
              </li>
            ))}
          </ul>
          <button type="button" onClick={addMissed} disabled={added}>
            {added ? '✓ Added to reviews' : 'Add missed words to reviews'}
          </button>
        </>
      ) : (
        total > 0 && <p>No misses. Well done!</p>
      )}
      <div className="study-buttons">
        <button type="button" className="study-primary" autoFocus onClick={onClose}>
          {closeLabel}
        </button>
      </div>
    </section>
  );
}
