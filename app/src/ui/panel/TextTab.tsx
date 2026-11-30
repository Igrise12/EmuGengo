// Text tab (docs/design.md §2.3–2.6): the current line as words, hover tip, word card, chips, tools.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AnalyzedLine, Card, CardStatus } from '../../contracts.ts';
import { analyze } from '../../nlp/analyze.ts';
import { openDb } from '../../store/db.ts';
import { allCards } from '../../store/stores.ts';
import { addSentence, addWord, editCard, normalizeTerm } from '../../study/cards.ts';
import { speak } from '../../voice/speak.ts';
import { isTyping, useSettings, type TextTabProps } from '../shared.tsx';
import {
  aidsFor,
  cardFor,
  cardIndex,
  copyText,
  dictToken,
  grammarBox,
  groupWords,
  keyLabel,
  notesFor,
  pickChips,
  posClass,
  termOf,
  type Word,
} from './logic.ts';
import { WordCard } from './WordCard.tsx';
import './panel.css';

const NO_VOICE = 'No Japanese voice is installed. Add one to speech-dispatcher, then try again.';
const WORDS_OFF = 'Words are off: turn on Words to use this';

export function TextTab({ rom, lines, index, onIndex, onLineChange, onLineDelete }: TextTabProps) {
  const { settings, update } = useSettings();
  const i = index >= 0 && index < lines.length ? index : lines.length - 1;
  const line = lines[i];

  const [analysis, setAnalysis] = useState<{ text: string; result: AnalyzedLine }>();
  const [cards, setCards] = useState(() => new Map<string, Card>());
  const [added, setAdded] = useState(() => new Set<string>());
  const [tip, setTip] = useState<{ word: Word; el: HTMLElement }>();
  const [open, setOpen] = useState<{ word: Word; el: HTMLElement }>();
  const [edit, setEdit] = useState<{ kind: 'fix' | 'note'; draft: string }>();
  const [message, setMessage] = useState('');
  const timer = useRef(0);

  const refreshCards = async () => setCards(cardIndex(await allCards(await openDb())));

  // Cards may change in the other tabs, so reload them with each line.
  useEffect(() => {
    refreshCards();
    setAdded(new Set());
    setEdit(undefined);
    setMessage('');
  }, [line?.id]);

  useEffect(() => {
    if (!line || !settings.parsing) return;
    let live = true;
    analyze(line.text, rom.names).then((result) => live && setAnalysis({ text: line.text, result }));
    return () => {
      live = false;
    };
  }, [line?.text, rom.names, settings.parsing]);

  // Follow new lines while the newest one is shown.
  const prevLen = useRef(lines.length);
  useEffect(() => {
    if (lines.length > prevLen.current && index >= prevLen.current - 1) onIndex(lines.length - 1);
    prevLen.current = lines.length;
  }, [lines.length]);

  const play = (text: string) => {
    if (!speak(text, settings.voice)) setMessage(NO_VOICE);
  };

  // Panel keys (V, B, N). Not while typing or while the word card is open.
  const keys = useRef({ play: () => {}, older: () => {}, newer: () => {} });
  keys.current = {
    play: () => line && play(line.text),
    older: () => i > 0 && onIndex(i - 1),
    newer: () => i < lines.length - 1 && onIndex(i + 1),
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Shift') hideTip(); // Shift+hover belongs to Yomitan
      if (isTyping(e) || open || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const action = { [settings.keys.playVoice]: 'play', [settings.keys.olderLine]: 'older', [settings.keys.newerLine]: 'newer' }[e.code] as
        | 'play'
        | 'older'
        | 'newer'
        | undefined;
      if (action) keys.current[action]();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [settings.keys, open]);

  const hideTip = () => {
    clearTimeout(timer.current);
    setTip(undefined);
  };
  const showTip = (word: Word, el: HTMLElement, delay: number) => {
    clearTimeout(timer.current);
    if (settings.hoverTip) timer.current = window.setTimeout(() => setTip({ word, el }), delay);
  };

  // Words off: no result, so the line is plain text and everything built on words is hidden.
  const result = settings.parsing && analysis?.text === line?.text ? analysis?.result : undefined;
  const words = result ? groupWords(result.tokens) : [];
  const chips = pickChips(words, cards, added);
  const notes = result && settings.grammarBox ? grammarBox(result.grammar, settings.grammarLevelCutoff) : [];
  const context = line && { text: line.text, image: line.image };

  const setStatus = async (word: Word, status: CardStatus) => {
    await addWord(await openDb(), dictToken(word.head), rom.id, context, status);
    await refreshCards();
  };
  const saveMeaning = async (word: Word, meaning: string) => {
    const db = await openDb();
    const card = cardFor(cards, word.head) ?? (await addWord(db, dictToken(word.head), rom.id, context, 'learning'));
    await editCard(db, card.id, { meaning });
    await refreshCards();
  };
  const addChip = async (word: Word) => {
    setAdded((s) => new Set(s).add(normalizeTerm(termOf(word.head))));
    await setStatus(word, 'learning');
  };

  const copy = async (text: string, done: string) => {
    await navigator.clipboard.writeText(text);
    setMessage(done);
  };
  const toggleWords = () => {
    hideTip();
    setOpen(undefined);
    if (edit?.kind === 'note') setEdit(undefined);
    update({ parsing: !settings.parsing });
  };
  const saveEdit = async () => {
    if (!line || !edit) return;
    const draft = edit.draft.trim();
    if (edit.kind === 'fix' && draft && draft !== line.text) onLineChange({ ...line, text: draft, ocrText: line.ocrText ?? line.text });
    if (edit.kind === 'note' && result) {
      await addSentence(await openDb(), line, result.tokens, draft || undefined);
      setMessage('Saved as a sentence card.');
    }
    setEdit(undefined);
  };

  return (
    <section className="panel-text" aria-label="Text">
      <header className="panel-head">
        <button type="button" onClick={() => line && play(line.text)} disabled={!line}>
          ▶ Play <kbd>{keyLabel(settings.keys.playVoice)}</kbd>
        </button>
        <span className="panel-row">
          {/* Only the switch: which words get help stays as the level preset says. */}
          <button
            type="button"
            aria-pressed={settings.furigana}
            disabled={!settings.parsing}
            onClick={() => update({ furigana: !settings.furigana })}
            title={settings.parsing ? 'Furigana over kanji' : WORDS_OFF}
          >
            Furigana
          </button>
          <button type="button" aria-pressed={settings.parsing} onClick={toggleWords} title="Split the line into words with readings, meanings and grammar. Off: plain text.">
            Words
          </button>
        </span>
        <nav className="panel-pager" aria-label="Lines">
          <button type="button" onClick={keys.current.older} disabled={i <= 0} aria-label="Older line">
            ‹
          </button>
          <span aria-live="off">
            {lines.length ? i + 1 : 0}/{lines.length}
          </span>
          <button type="button" onClick={keys.current.newer} disabled={i >= lines.length - 1} aria-label="Newer line">
            ›
          </button>
          <span className="panel-keys" aria-hidden="true">
            <kbd>{keyLabel(settings.keys.olderLine)}</kbd> <kbd>{keyLabel(settings.keys.newerLine)}</kbd>
          </span>
        </nav>
      </header>

      <div className="panel-line" aria-live="polite" aria-busy={!!line && !result && settings.parsing}>
        {!line && <p className="panel-empty">No lines yet. Press {keyLabel(settings.keys.readText)} to read the text box.</p>}
        {line?.speaker && (
          <p className="panel-speaker" lang="ja">
            <span aria-hidden="true">👤 </span>
            {line.speaker}
          </p>
        )}
        {line && !result && (
          <p className="panel-sentence" lang="ja">
            {line.text}
          </p>
        )}
        {result && (
          <p className="panel-sentence" lang="ja">
            {words.map((w) => {
              const card = cardFor(cards, w.head);
              const aids = aidsFor(w, card, settings);
              const runs = w.ruby.map((r, k) => (r.rt && aids.furigana ? <ruby key={k}>{r.text}<rt>{r.rt}</rt></ruby> : r.text));
              if (!w.content) return <span key={w.start} className="panel-plain">{runs}</span>;
              return (
                // Not a <button>: Yomitan does not scan text inside buttons.
                <span
                  key={w.start}
                  className={`panel-word panel-pos-${posClass(w.head)}`}
                  role="button"
                  tabIndex={0}
                  aria-haspopup="dialog"
                  aria-describedby={tip?.word.start === w.start ? 'panel-tip' : undefined}
                  data-gloss={aids.gloss ? w.head.gloss : undefined}
                  data-romaji={aids.romaji ? w.romaji : undefined}
                  onMouseEnter={(e) => !e.shiftKey && showTip(w, e.currentTarget, settings.hoverDelayMs)}
                  onMouseMove={(e) => e.shiftKey && hideTip()}
                  onMouseLeave={hideTip}
                  onFocus={(e) => showTip(w, e.currentTarget, 0)}
                  onBlur={hideTip}
                  onClick={(e) => {
                    hideTip();
                    setOpen({ word: w, el: e.currentTarget });
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    hideTip();
                    setOpen({ word: w, el: e.currentTarget });
                  }}
                >
                  <span className="panel-ja">{runs}</span>
                </span>
              );
            })}
          </p>
        )}
      </div>

      {line && (
        <div className="panel-tools" role="toolbar" aria-label="Sentence tools">
          <button type="button" onClick={() => play(line.text)} title="Play the line" aria-label="Play the line">
            🔊
          </button>
          <button type="button" onClick={() => setEdit({ kind: 'fix', draft: line.text })} aria-expanded={edit?.kind === 'fix'} title="Fix the text">
            ✎ Fix
          </button>
          <button type="button" onClick={() => copy(line.text, 'Copied.')} title="Copy the line">
            ⧉ Copy
          </button>
          <button type="button" disabled={!result} onClick={() => result && copy(copyText(result.tokens, true), 'Copied with furigana.')} title={settings.parsing ? 'Copy with furigana' : WORDS_OFF}>
            ⧉ + furigana
          </button>
          <span className="panel-spacer" />
          <button type="button" disabled={!result} onClick={() => setEdit({ kind: 'note', draft: '' })} aria-expanded={edit?.kind === 'note'} title={settings.parsing ? 'Save as a sentence card' : WORDS_OFF}>
            💾 Save
          </button>
          <button type="button" onClick={() => onLineDelete(line.id)} title="Delete this line from the history" aria-label="Delete line">
            🗑
          </button>
        </div>
      )}

      {line && edit && (
        <form
          className="panel-edit"
          onSubmit={(e) => {
            e.preventDefault();
            saveEdit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEdit(undefined);
            if (e.key === 'Enter' && e.ctrlKey) saveEdit();
          }}
        >
          <label>
            {edit.kind === 'fix' ? 'Correct the text' : 'Your note or translation (optional)'}
            <textarea
              lang={edit.kind === 'fix' ? 'ja' : undefined}
              autoFocus
              rows={edit.kind === 'fix' ? 3 : 2}
              value={edit.draft}
              onChange={(e) => setEdit({ ...edit, draft: e.target.value })}
            />
          </label>
          {edit.kind === 'fix' && line.ocrText && line.ocrText !== line.text && (
            <p className="panel-dim">
              Read by OCR: <span lang="ja">{line.ocrText}</span>
            </p>
          )}
          <div className="panel-row">
            <button type="submit">{edit.kind === 'fix' ? 'Save text' : 'Save card'}</button>
            <button type="button" onClick={() => setEdit(undefined)}>
              Cancel
            </button>
            <span className="panel-dim">Ctrl+Enter saves · Esc cancels</span>
          </div>
        </form>
      )}

      <p className="panel-message" role="status">
        {message}
      </p>

      {notes.length > 0 && (
        <section className="panel-grammar" aria-label="Grammar in this line">
          {notes.map((n) => (
            <p key={n.id}>
              <span aria-hidden="true">💡 </span>
              <strong lang="ja">{n.title}</strong> <span className="panel-level">{n.level}</span> {n.note}
            </p>
          ))}
        </section>
      )}

      {chips.length > 0 && (
        <ul className="panel-chips" aria-label="New words">
          {chips.map((t) => {
            const w = words.find((x) => x.head === t)!;
            const inCards = !!cardFor(cards, t) || added.has(normalizeTerm(termOf(t)));
            return (
              <li key={termOf(t)}>
                <button type="button" disabled={inCards} onClick={() => addChip(w)} aria-label={inCards ? `${termOf(t)}: in cards` : `Add ${termOf(t)} to cards`}>
                  {inCards ? '✓ ' : '+ '}
                  <span lang="ja">{termOf(t)}</span>
                  {inCards && ' in cards'}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {tip && result && <Tip word={tip.word} el={tip.el} notes={notesFor(result.grammar, tip.word)} />}

      {open && line && result && (
        <WordCard
          word={open.word}
          line={line.text}
          notes={notesFor(result.grammar, open.word)}
          card={cardFor(cards, open.word.head)}
          onStatus={(s) => setStatus(open.word, s)}
          onMeaning={(m) => saveMeaning(open.word, m)}
          onPlay={(text) => play(text)}
          onCopy={(text) => navigator.clipboard.writeText(text)}
          onClose={() => {
            open.el.focus();
            setOpen(undefined);
          }}
        />
      )}
    </section>
  );
}

/** Grammar tip below the word (above it when there is no room): never over the word itself. */
function Tip({ word, el, notes }: { word: Word; el: HTMLElement; notes: ReturnType<typeof notesFor> }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const r = el.getBoundingClientRect();
    const h = tip.offsetHeight;
    const top = r.bottom + 6 + h > innerHeight && r.top - 6 - h > 0 ? r.top - 6 - h : r.bottom + 6;
    tip.style.top = `${top}px`;
    tip.style.left = `${Math.max(4, Math.min(r.left, innerWidth - tip.offsetWidth - 4))}px`;
  });
  const { head } = word;
  return (
    <div ref={ref} id="panel-tip" className="panel-tip" role="tooltip">
      <p>
        <span lang="ja" className="panel-tip-word">
          {word.surface}
        </span>{' '}
        {word.reading !== word.surface && <span lang="ja">{word.reading}</span>}
      </p>
      {head.formLabel && <p>{head.formLabel}</p>}
      {head.base !== head.surface && (
        <p>
          Dictionary form: <span lang="ja">{head.base}</span>
        </p>
      )}
      {notes.map((n) => (
        <p key={n.id}>
          <span lang="ja">{n.title}</span> <span className="panel-dim">{n.note}</span>
        </p>
      ))}
    </div>
  );
}
