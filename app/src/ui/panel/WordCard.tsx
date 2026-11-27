// Word card (docs/design.md §2.6): a dialog over the panel. Not a modal <dialog>: the top layer
// would sit above Yomitan's popup, which must stay one Shift+hover away.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Card, CardStatus, GrammarNote, KanjiInfo } from '../../contracts.ts';
import { lookupKanji } from '../../dict/dict.ts';
import { MEANING_MAX } from '../../study/cards.ts';
import { readingMismatch, statusNote, type Word } from './logic.ts';

interface Props {
  word: Word;
  /** The line the word came from. */
  line: string;
  notes: GrammarNote[];
  card?: Card;
  onStatus(s: CardStatus): void;
  onMeaning(m: string): void;
  onPlay(text: string): void;
  onCopy(text: string): void;
  onClose(): void;
}

const STATUSES: [CardStatus, string][] = [
  ['learning', 'Learning'],
  ['known', 'Known'],
  ['ignored', 'Ignored'],
];
const KANJI = /[㐀-䶿一-鿿豈-﫿]/gu;

export function WordCard({ word, line, notes, card, onStatus, onMeaning, onPlay, onCopy, onClose }: Props) {
  const { head } = word;
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'meaning' | 'grammar' | 'characters'>('meaning');
  const [meaning, setMeaning] = useState(card?.meaning ?? head.gloss ?? '');
  const [kanji, setKanji] = useState<KanjiInfo[]>();
  const literals = [...new Set([...word.surface.matchAll(KANJI), ...head.base.matchAll(KANJI)].map((m) => m[0]))];
  const [pos, form] = (head.formLabel ?? head.pos).split(' · ');
  const hasGrammar = !!form || notes.length > 0 || head.base !== head.surface;
  const [best, ...others] = head.entries;
  const dictReading = head.base === head.surface ? word.reading : (best?.kana[0] ?? '');

  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    if (tab === 'characters' && !kanji)
      Promise.all(literals.map(lookupKanji)).then((r) => setKanji(r.filter((k): k is KanjiInfo => !!k)));
  }, [tab]);

  // Focus stays inside; Esc closes.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
    if (e.key !== 'Tab') return;
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, [tabindex="0"]')];
    const [first, last] = [items[0], items[items.length - 1]];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div ref={ref} className="panel-card" role="dialog" aria-modal="true" aria-labelledby="panel-card-word" tabIndex={-1} onKeyDown={onKeyDown}>
      <header className="panel-card-head">
        <p className="panel-dim">{pos}</p>
        <h2 id="panel-card-word" lang="ja">
          {word.ruby.map((r, k) => (r.rt ? <ruby key={k}>{r.text}<rt>{r.rt}</rt></ruby> : r.text))}
        </h2>
        <p>
          {word.reading && word.reading !== word.surface && <span lang="ja">{word.reading} · </span>}
          <span>{word.romaji}</span>
        </p>
        {head.base !== head.surface && (
          <p>
            Dictionary form: <span lang="ja">{head.base}</span>
          </p>
        )}
        <div className="panel-row">
          <button type="button" onClick={() => onPlay(head.base)} aria-label="Play the word">
            🔊
          </button>
          <button type="button" className="panel-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
      </header>

      <div className="panel-switch" role="group" aria-label="Status">
        {STATUSES.map(([s, label]) => (
          <button key={s} type="button" aria-pressed={card?.status === s} onClick={() => card?.status !== s && onStatus(s)}>
            {card?.status === s && '● '}
            {label}
          </button>
        ))}
      </div>
      <p className="panel-dim" aria-live="polite">
        {statusNote(card)}
      </p>

      <div className="panel-tabs" role="group" aria-label="Sections">
        <button type="button" aria-pressed={tab === 'meaning'} onClick={() => setTab('meaning')}>
          Meaning
        </button>
        {hasGrammar && (
          <button type="button" aria-pressed={tab === 'grammar'} onClick={() => setTab('grammar')}>
            Grammar
          </button>
        )}
        {literals.length > 0 && (
          <button type="button" aria-pressed={tab === 'characters'} onClick={() => setTab('characters')}>
            Characters
          </button>
        )}
      </div>

      {tab === 'meaning' && (
        <div className="panel-card-body">
          {!best && <p className="panel-notice">Not in the dictionary. Names and slang often are not; add your own meaning below.</p>}
          {readingMismatch(head) && <p className="panel-notice">This reading comes from the dictionary and differs from the text that was read. The OCR may have misread the word.</p>}
          {best && (
            <>
              <h3>Here</h3>
              <p>{best.senses[0]?.gloss.join('; ')}</p>
            </>
          )}
          {((best?.senses.length ?? 0) > 1 || others.length > 0) && (
            <>
              <h3>Other meanings</h3>
              <ul>
                {best?.senses.slice(1).map((s, k) => (
                  <li key={k}>{s.gloss.join('; ')}</li>
                ))}
                {others.map((e) => (
                  <li key={e.id}>
                    <span lang="ja">{[e.kanji[0], e.kana[0]].filter(Boolean).join(' · ')}</span>: {e.senses.map((s) => s.gloss[0]).join('; ')}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>Example</h3>
          <p lang="ja">{line}</p>
          <label className="panel-meaning">
            Meaning on your card
            <textarea rows={2} maxLength={MEANING_MAX} value={meaning} onChange={(e) => setMeaning(e.target.value)} />
          </label>
          <div className="panel-row">
            <button type="button" onClick={() => onMeaning(meaning.trim())} disabled={!meaning.trim() || meaning.trim() === card?.meaning}>
              Save meaning
            </button>
            {!card && <span className="panel-dim">Adds the word to your cards.</span>}
          </div>
        </div>
      )}

      {tab === 'grammar' && (
        <div className="panel-card-body">
          <p>
            {head.formLabel}
            {head.base !== head.surface && (
              <>
                {' '}
                of <span lang="ja">{head.base}</span>
              </>
            )}
          </p>
          {notes.map((n) => (
            <section key={n.id}>
              <h3>
                <span lang="ja">{n.title}</span> <span className="panel-level">{n.level}</span>
              </h3>
              <p>{n.note}</p>
              <p className="panel-dim" lang="ja">
                {n.example}
              </p>
            </section>
          ))}
        </div>
      )}

      {tab === 'characters' && (
        <div className="panel-card-body">
          {!kanji && <p className="panel-dim">Loading…</p>}
          {kanji?.length === 0 && <p className="panel-dim">No character data for this word.</p>}
          {kanji?.map((k) => (
            <section key={k.literal} className="panel-kanji">
              <p lang="ja" className="panel-kanji-literal">
                {k.literal}
              </p>
              <div>
                <p>{k.meanings.join(', ')}</p>
                <p>
                  On: <span lang="ja">{k.on.join('、') || '–'}</span> · Kun: <span lang="ja">{k.kun.join('、') || '–'}</span>
                </p>
                <p className="panel-dim">
                  {k.strokes && `${k.strokes} strokes`}
                  {k.jlpt && ` · JLPT ${k.jlpt} (old scale)`}
                </p>
              </div>
            </section>
          ))}
        </div>
      )}

      <footer className="panel-row">
        <button
          type="button"
          onClick={() => onCopy([head.base, dictReading !== head.base && dictReading, card?.meaning || head.gloss].filter(Boolean).join(' '))}
        >
          ⧉ Copy
        </button>
      </footer>
    </div>
  );
}
