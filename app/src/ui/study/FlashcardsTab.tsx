// Flashcards tab (docs/design.md §2.7): review, card tools, browse list.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { State } from 'ts-fsrs';
import type { Card, Grade, RomMeta } from '../../contracts.ts';
import { openDb } from '../../store/db.ts';
import { allCards, listRoms } from '../../store/stores.ts';
import { deleteCard, editCard, setStatus, setSuspended } from '../../study/cards.ts';
import { browseCards, queueCounts, reviewQueue, type CardFilter, type CardSort } from '../../study/queue.ts';
import { gradeCard, previewGrades, undoLastGrade } from '../../study/srs.ts';
import { speak } from '../../voice/speak.ts';
import { useSettings, type StudyTabProps } from '../shared.tsx';
import { BlobImg, Dialog, studyKey, usePad } from './common.tsx';
import { afterEdit, afterGrade, afterUndo, flip, formatInterval, startReview, type Review } from './logic.ts';
import './study.css';

const SORTS: Record<CardSort, string> = {
  due: 'Due first',
  newest: 'Newest',
  az: 'A–Z',
  weakest: 'Weakest',
  missed: 'Most missed',
};
const GRADES = ['Again', 'Hard', 'Good', 'Easy'];
const NO_VOICE = 'No Japanese voice is installed, so nothing can play.';

type Counts = Awaited<ReturnType<typeof queueCounts>>;

export function FlashcardsTab({ rom }: StudyTabProps) {
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<'review' | 'browse'>('review');
  const [sort, setSort] = useState<CardSort>('due');
  const [filter, setFilter] = useState<CardFilter>({ romId: rom?.id });
  const [search, setSearch] = useState('');
  const [counts, setCounts] = useState<Counts>();
  const [session, setSession] = useState<Review>();
  const [list, setList] = useState<Card[]>([]);
  const [roms, setRoms] = useState<RomMeta[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [editing, setEditing] = useState<Card>();
  const [version, setVersion] = useState(0); // bumped after a change so the browse list reloads

  const refreshCounts = () => openDb().then((db) => queueCounts(db)).then(setCounts);
  const updateSession = (f: (r: Review) => Review) => setSession((s) => s && f(s));

  useEffect(() => {
    openDb().then(async (db) => {
      setSession(startReview(await reviewQueue(db, Date.now(), sort, filter)));
      setRoms(await listRoms(db));
    });
    refreshCounts();
  }, [sort, filter]);

  useEffect(() => {
    openDb().then(async (db) => {
      setList(await browseCards(db, sort, { ...filter, text: search }));
      setTags([...new Set((await allCards(db)).flatMap((c) => (c.deletedAt ? [] : (c.tags ?? []))))].sort());
    });
  }, [sort, filter, search, version]);

  const changed = (c: Card) => {
    updateSession((s) => afterEdit(s, c));
    setVersion((v) => v + 1);
    refreshCounts();
  };
  const setF = (patch: Partial<CardFilter>) => setFilter((f) => ({ ...f, ...patch }));

  return (
    <div className="study-tab" ref={root}>
      <header className="study-head">
        <p className="study-counts">
          Due {session?.queue.length ?? '…'} · New {counts ? `${counts.newToday}/${counts.newLimit}` : '…'} · Total{' '}
          {counts?.total ?? '…'}
        </p>
        <div className="study-switch" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'review'} onClick={() => setView('review')}>
            Review
          </button>
          <button type="button" aria-pressed={view === 'browse'} onClick={() => setView('browse')}>
            All cards
          </button>
        </div>
      </header>

      <div className="study-filters">
        <label>
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as CardSort)}>
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Game
          <select value={filter.romId ?? ''} onChange={(e) => setF({ romId: e.target.value || undefined })}>
            <option value="">All games</option>
            {roms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title || r.fileName}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={filter.status ?? ''}
            onChange={(e) => setF({ status: (e.target.value || undefined) as CardFilter['status'] })}
          >
            <option value="">Any</option>
            <option value="learning">Learning</option>
            <option value="known">Known</option>
            <option value="ignored">Ignored</option>
          </select>
        </label>
        {tags.length > 0 && (
          <label>
            Tag
            <select value={filter.tag ?? ''} onChange={(e) => setF({ tag: e.target.value || undefined })}>
              <option value="">Any</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {view === 'review' ? (
        session && (
          <ReviewPane
            session={session}
            update={updateSession}
            onEdit={setEditing}
            paused={!!editing}
            onGraded={refreshCounts}
            root={root}
          />
        )
      ) : (
        <section className="study-browse" aria-label="All cards">
          <input
            type="search"
            className="study-search"
            placeholder="Search words, readings, meanings, notes"
            aria-label="Search cards"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {list.length ? (
            <ul className="study-list">
              {list.map((c) => (
                <li key={c.id}>
                  <button type="button" className="study-row" onClick={() => setEditing(c)}>
                    <span className="study-row-term" lang="ja">
                      {c.term}
                    </span>
                    <span className="study-row-meaning">{c.kind === 'sentence' ? c.note || 'Sentence' : c.meaning}</span>
                    <span className="study-row-state">{stateLabel(c, Date.now())}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="study-empty">No cards match.</p>
          )}
        </section>
      )}

      {editing && <CardTools card={editing} onClose={() => setEditing(undefined)} onChange={changed} />}
    </div>
  );
}

function stateLabel(c: Card, now: number) {
  const miss = c.timesWrong + c.srs.lapses;
  const s =
    c.status === 'known'
      ? 'Known'
      : c.status === 'ignored'
        ? 'Ignored'
        : c.suspended
          ? 'Suspended'
          : c.srs.state === State.New
            ? 'New'
            : c.nextReviewAt <= now
              ? 'Due'
              : `in ${formatInterval(c.nextReviewAt - now)}`;
  return miss ? `${s} · ${miss} missed` : s;
}

function ReviewPane(props: {
  session: Review;
  update(f: (r: Review) => Review): void;
  onEdit(c: Card): void;
  /** A dialog is open: keys and pad belong to it. */
  paused: boolean;
  onGraded(): void;
  root: RefObject<HTMLDivElement | null>;
}) {
  const { session, update, paused } = props;
  const { settings } = useSettings();
  const card = session.queue[0];
  const [hl, setHl] = useState<Grade>(3);
  const [msg, setMsg] = useState('');
  const shownAt = useRef(0);
  const busy = useRef(false);
  const flipBtn = useRef<HTMLButtonElement>(null);
  const gradeBtns = useRef<(HTMLButtonElement | null)[]>([]);
  const previews = useMemo(
    () => (card && session.flipped ? previewGrades(card.srs, settings.targetRetention, Date.now()) : []),
    [card, session.flipped, settings.targetRetention],
  );

  useEffect(() => {
    shownAt.current = Date.now();
    setHl(3);
    setMsg('');
  }, [card]);
  // Focus follows the card: Flip first, then the highlighted grade, so Enter / Space press it.
  useEffect(() => {
    if (document.activeElement?.closest('input, select, textarea')) return;
    (session.flipped ? gradeBtns.current[hl - 1] : flipBtn.current)?.focus();
  }, [card, session.flipped, hl]);

  const doFlip = () => update(flip);
  const say = () => card && setMsg(speak(card.term, settings.voice) ? '' : NO_VOICE);
  const move = (d: number) => setHl((h) => Math.min(4, Math.max(1, h + d)) as Grade);

  async function guard(f: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try {
      await f();
    } finally {
      busy.current = false;
    }
  }
  const grade = (g: Grade) =>
    guard(async () => {
      if (!card || !session.flipped) return;
      const updated = await gradeCard(await openDb(), card.id, g, Date.now() - shownAt.current);
      update((s) => afterGrade(s, updated, g));
      props.onGraded();
    });
  const undo = () =>
    guard(async () => {
      const id = session.graded.at(-1);
      if (!id) return;
      const restored = await undoLastGrade(await openDb(), id);
      update((s) => (restored ? afterUndo(s, restored) : { ...s, graded: s.graded.slice(0, -1) }));
      props.onGraded();
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card || paused || e.repeat || !studyKey(e, props.root.current)) return;
      const button = (e.target as Element).closest('button, a, select, summary');
      if (e.key === ' ') {
        // Space flips; it must not press a focused grade button, so it is taken from every review button.
        if (button && !button.matches('.study-flip, .study-grade')) return;
        if (!session.flipped) doFlip();
      } else if (e.key === 'Enter') {
        if (button) return; // the focused button presses itself
        if (session.flipped) grade(hl);
        else doFlip();
      } else if (session.flipped && /^[1-4]$/.test(e.key)) grade(Number(e.key) as Grade);
      else if (session.flipped && e.key === 'ArrowLeft') move(-1);
      else if (session.flipped && e.key === 'ArrowRight') move(1);
      else if (e.key === 'h' || e.key === 'H') say();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  usePad((b) => {
    if (!card || paused) return;
    const p = settings.pad;
    if (b === p.a) {
      if (session.flipped) grade(hl);
      else doFlip();
    } else if (session.flipped && b === p.b) grade(1);
    else if (session.flipped && b === p.left) move(-1);
    else if (session.flipped && b === p.right) move(1);
  });

  const undoButton = (
    <button type="button" onClick={undo} disabled={!session.graded.length}>
      Undo last grade
    </button>
  );
  if (!card)
    return (
      <section className="study-empty">
        <p>Nothing due. Play a bit and add words with the + chips.</p>
        {session.graded.length > 0 && undoButton}
      </section>
    );

  const sentence = card.kind === 'sentence';
  const image = card.context?.image;
  return (
    <section className="study-review" aria-label="Review">
      <div className="study-card">
        <p className={sentence ? 'study-sentence' : 'study-term'} lang="ja">
          {card.term}
        </p>
        {sentence
          ? image && <BlobImg blob={image} alt="The game screen this line came from" />
          : settings.contextOnFront &&
            card.context?.text &&
            card.context.text !== card.term && (
              <p className="study-context" lang="ja">
                「{card.context.text}」
              </p>
            )}
        {session.flipped ? (
          <div className="study-back">
            <p>
              <span className="study-reading" lang="ja">
                {card.reading}
              </span>
              {!sentence && card.meaning && <span className="study-meaning"> · {card.meaning}</span>}
            </p>
            {card.note && <p className="study-note">{card.note}</p>}
            {!sentence && settings.screenshotOnBack && image && (
              <BlobImg blob={image} alt="The game screen this word came from" />
            )}
          </div>
        ) : (
          <button type="button" ref={flipBtn} className="study-flip" onClick={doFlip}>
            Flip <kbd>Space</kbd>
          </button>
        )}
      </div>

      {session.flipped && (
        <div className="study-grades" role="group" aria-label="How well did you remember it?">
          {previews.map((p) => (
            <button
              type="button"
              key={p.grade}
              ref={(el) => {
                gradeBtns.current[p.grade - 1] = el;
              }}
              className={`study-grade${p.grade === hl ? ' is-hl' : ''}`}
              data-grade={p.grade}
              onClick={() => grade(p.grade)}
              onFocus={() => setHl(p.grade)}
            >
              <span>
                {GRADES[p.grade - 1]} <kbd>{p.grade}</kbd>
              </span>
              <small aria-label={`next in ${formatInterval(p.intervalMs)}`}>{formatInterval(p.intervalMs)}</small>
            </button>
          ))}
        </div>
      )}

      <div className="study-tools">
        <button type="button" onClick={say}>
          Play <kbd>H</kbd>
        </button>
        <button type="button" onClick={() => props.onEdit(card)}>
          Edit…
        </button>
        {undoButton}
      </div>
      <p className="study-msg" role="status">
        {msg}
      </p>
    </section>
  );
}

function CardTools({ card, onClose, onChange }: { card: Card; onClose(): void; onChange(c: Card): void }) {
  const [meaning, setMeaning] = useState(card.meaning);
  const [note, setNote] = useState(card.note ?? '');
  const [tags, setTags] = useState((card.tags ?? []).join(', '));
  const run = (f: (db: IDBDatabase) => Promise<Card>) => openDb().then(f).then(onChange);
  const save = () =>
    run((db) =>
      editCard(db, card.id, {
        meaning,
        note: note.trim() || undefined,
        tags: tags
          .split(/[,、]/)
          .map((t) => t.trim())
          .filter(Boolean),
      }),
    );

  return (
    <Dialog title={<span lang="ja">{card.term}</span>} onClose={onClose}>
      {card.kind !== 'sentence' && (
        <label className="study-field">
          Meaning
          <textarea maxLength={200} rows={2} value={meaning} onChange={(e) => setMeaning(e.target.value)} />
        </label>
      )}
      <label className="study-field">
        {card.kind === 'sentence' ? 'Your note or translation' : 'Note'}
        <textarea maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="study-field">
        <span>
          Tags <span className="study-hint">(separate with commas)</span>
        </span>
        <input value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>
      <div className="study-buttons">
        <button className="study-primary" onClick={save}>
          Save
        </button>
        <button>Cancel</button>
      </div>
      <div className="study-buttons">
        <button onClick={() => run((db) => setSuspended(db, card.id, !card.suspended))}>
          {card.suspended ? 'Resume reviews' : 'Suspend'}
        </button>
        <button onClick={() => run((db) => setStatus(db, card.id, card.status === 'learning' ? 'known' : 'learning'))}>
          {card.status === 'learning' ? 'Mark known' : 'Back to learning'}
        </button>
        <button className="study-danger" onClick={() => run((db) => deleteCard(db, card.id))}>
          Delete
        </button>
      </div>
    </Dialog>
  );
}
