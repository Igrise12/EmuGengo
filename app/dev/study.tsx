// Manual test page for the Flashcards and Quiz tabs and their settings. Seeds a deck on first load;
// `?reset` wipes the database, `?view=quiz|flashcards|flashcards-settings|quiz-settings|data` picks a screen.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AnalyzedToken, DictEntry, Line, RomMeta } from '../src/contracts.ts';
import { importDict } from '../src/dict/dict.ts';
import { DB_NAME, openDb } from '../src/store/db.ts';
import { allCards, putLine, putRom } from '../src/store/stores.ts';
import { addSentence, addWord, applyQuizResults, editCard, setStatus, setSuspended } from '../src/study/cards.ts';
import { gradeCard } from '../src/study/srs.ts';
import type { Grade } from '../src/contracts.ts';
import { SettingsProvider } from '../src/ui/shared.tsx';
import { FlashcardsTab } from '../src/ui/study/FlashcardsTab.tsx';
import { PopQuiz, QuizTab } from '../src/ui/study/QuizTab.tsx';
import { StudySettings } from '../src/ui/study/StudySettings.tsx';
import '../src/ui/theme.css';

const DAY = 86_400_000;
const AA: RomMeta = { id: 'rom-aa', fileName: 'gyakuten.gba', title: 'GYAKUTEN SAIBAN', addedAt: Date.now() - 40 * DAY, names: [] };
const PK: RomMeta = { id: 'rom-pk', fileName: 'pocket.gba', title: 'POCKET MONSTERS', addedAt: Date.now() - 40 * DAY, names: [] };

// term, reading, meaning, IPADIC pos, game, context line
const WORDS: [string, string, string, string, RomMeta, string?][] = [
  ['見える', 'みえる', 'to be visible', '動詞', AA, 'りくが 見えたぞ！ さあ、とうちゃくだ。'],
  ['弁護士', 'べんごし', 'lawyer', '名詞', AA, '新米の弁護士です。'],
  ['検事', 'けんじ', 'prosecutor', '名詞', AA, '検事側の準備は完了しています。'],
  ['証拠', 'しょうこ', 'evidence', '名詞', AA, 'この証拠を見てください。'],
  ['証人', 'しょうにん', 'witness', '名詞', AA, '証人を入廷させてください。'],
  ['裁判', 'さいばん', 'trial', '名詞', AA],
  ['裁判長', 'さいばんちょう', 'presiding judge', '名詞', AA, '裁判長！ 待ってください！'],
  ['事件', 'じけん', 'incident; case', '名詞', AA],
  ['犯人', 'はんにん', 'culprit', '名詞', AA, '犯人はあなただ！'],
  ['無罪', 'むざい', 'not guilty', '名詞', AA],
  ['調べる', 'しらべる', 'to investigate', '動詞', AA, '現場を調べてみよう。'],
  ['見せる', 'みせる', 'to show', '動詞', AA],
  ['見る', 'みる', 'to see', '動詞', AA],
  ['信じる', 'しんじる', 'to believe', '動詞', AA, '依頼人を信じるんだ。'],
  ['怪しい', 'あやしい', 'suspicious', '形容詞', AA],
  ['きっと', 'きっと', 'surely', '副詞', AA],
  ['証言', 'しょうげん', 'testimony', '名詞', AA],
  ['博士', 'はかせ', 'professor; doctor', '名詞', PK, 'オーキド博士が待っているよ。'],
  ['旅', 'たび', 'journey', '名詞', PK],
  ['草むら', 'くさむら', 'tall grass', '名詞', PK, '草むらに入ると野生のポケモンが飛び出すぞ！'],
  ['野生', 'やせい', 'wild', '名詞', PK],
  ['勝負', 'しょうぶ', 'match; battle', '名詞', PK, 'さあ、勝負だ！'],
  ['道具', 'どうぐ', 'tool; item', '名詞', PK],
  ['逃げる', 'にげる', 'to run away', '動詞', PK, 'うまく逃げ切れた！'],
  ['戦う', 'たたかう', 'to fight', '動詞', PK],
  ['捕まえる', 'つかまえる', 'to catch', '動詞', PK],
  ['強い', 'つよい', 'strong', '形容詞', PK],
  ['大きい', 'おおきい', 'big', '形容詞', PK],
  ['早い', 'はやい', 'early; fast', '形容詞', PK],
  ['とても', 'とても', 'very', '副詞', PK],
  ['もう', 'もう', 'already; anymore', '副詞', PK],
  ['学校', 'がっこう', 'school', '名詞', PK],
];
const EXPRESSIONS: [string, string, string, RomMeta][] = [
  ['異議あり', 'いぎあり', 'objection!', AA],
  ['ちょっと待った', 'ちょっとまった', 'hold it!', AA],
  ['よろしくお願いします', 'よろしくおねがいします', 'nice to meet you; please treat me well', PK],
  ['お疲れ様', 'おつかれさま', 'thanks for your hard work', AA],
  ['ありがとう', 'ありがとう', 'thank you', PK],
];

const tok = (base: string, reading: string, gloss: string, pos: string, exp = false): AnalyzedToken => {
  const entry: DictEntry = { id: base, kanji: [], kana: [reading], common: true, senses: [{ pos: [exp ? 'exp' : 'n'], gloss: [gloss] }] };
  return { surface: base, base, reading, romaji: '', pos, posDetail: '', conjType: '', conjForm: '', isName: false, ruby: [], entries: [entry], gloss };
};

async function frame(text: string): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 240;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a8f4e';
  g.fillRect(0, 0, 240, 160);
  g.fillStyle = '#88b7e8';
  g.fillRect(0, 0, 240, 70);
  g.fillStyle = '#f4f4f4';
  g.fillRect(4, 108, 232, 48);
  g.fillStyle = '#203a78';
  g.fillRect(7, 111, 226, 42);
  g.fillStyle = '#fff';
  g.font = '12px "Noto Sans CJK JP", sans-serif';
  g.fillText(text.slice(0, 16), 14, 130);
  g.fillText(text.slice(16, 32), 14, 147);
  return new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
}

async function seed() {
  const db = await openDb();
  if ((await allCards(db)).length) return;
  const now = Date.now();
  await putRom(db, AA);
  await putRom(db, PK);
  const lines: Line[] = [];
  const at = (i: number) => now - 3 * DAY + i * 60_000;
  const grade = (id: string, g: Grade, t: number) => gradeCard(db, id, g, 4000, t);

  for (const [i, [term, reading, meaning, pos, rom, ctx]] of WORDS.entries()) {
    const text = ctx ?? `${term}……？`;
    const image = i === 0 || i === 3 || i === 19 ? await frame(text) : undefined;
    const line: Line = { id: `${rom.id}/${at(i)}`, romId: rom.id, at: at(i), text, frameHash: String(i), image };
    if (ctx) lines.push(line);
    const c = await addWord(db, tok(term, reading, meaning, pos), rom.id, { text, image }, 'learning', now - (40 - i) * DAY);
    // A spread of review states: new, due, learning, mature, not yet due.
    switch (i % 6) {
      case 1:
        await grade(c.id, 3, now - 30 * DAY);
        await grade(c.id, 3, now - 29 * DAY);
        await grade(c.id, 3, now - 20 * DAY);
        break;
      case 2:
        await grade(c.id, 1, now - 2 * DAY);
        break;
      case 3:
        await grade(c.id, 3, now - 6 * DAY);
        await grade(c.id, 3, now - 6 * DAY + 3_600_000);
        break;
      case 4:
        await grade(c.id, 4, now - 30 * DAY);
        break;
      case 5:
        await grade(c.id, 2, now - DAY);
        await grade(c.id, 3, now - DAY + 3_600_000);
        break;
    }
    await editCard(db, c.id, { tags: [rom === AA ? 'court' : 'adventure'] });
    if (i % 5 === 2) await applyQuizResults(db, [{ cardId: c.id, correct: false }, { cardId: c.id, correct: false }, { cardId: c.id, correct: true }]);
  }
  for (const [i, [term, reading, meaning, rom]] of EXPRESSIONS.entries())
    await addWord(db, tok(term, reading, meaning, '感動詞', true), rom.id, { text: `${term}！` }, 'learning', now - (10 - i) * DAY);

  const byTerm = async (t: string) => (await allCards(db)).find((c) => c.term === t)!.id;
  await setStatus(db, await byTerm('見る'), 'known');
  await setStatus(db, await byTerm('学校'), 'known');
  await setStatus(db, await byTerm('もう'), 'ignored');
  await setSuspended(db, await byTerm('裁判'), true);
  await editCard(db, await byTerm('犯人'), { note: 'Shouted in every final trial.' });

  const lineText = 'りくが 見えたぞ！ さあ、とうちゃくだ。';
  const sentence: Line = { id: `${AA.id}/${now - DAY}`, romId: AA.id, at: now - DAY, text: lineText, frameHash: 's', image: await frame(lineText) };
  lines.push(sentence);
  await addSentence(
    db,
    sentence,
    [tok('りく', 'りく', '', ''), tok('が', 'が', '', ''), tok('見えた', 'みえた', '', ''), tok('ぞ！', 'ぞ！', '', ''), tok('さあ、', 'さあ、', '', ''), tok('とうちゃくだ。', 'とうちゃくだ。', '', '')],
    'Land ho! Here we are.',
    now - DAY,
  );
  for (const l of lines) await putLine(db, l);
}

const VIEWS = ['flashcards', 'quiz', 'flashcards-settings', 'quiz-settings', 'data'] as const;
type View = (typeof VIEWS)[number];

function Page() {
  const params = new URLSearchParams(location.search);
  const [view, setView] = useState<View>((params.get('view') as View) ?? 'flashcards');
  const [pop, setPop] = useState(false);
  const rom = params.has('allgames') ? undefined : AA;
  return (
    <SettingsProvider>
      <nav style={{ display: 'flex', gap: 6, padding: 8, flexWrap: 'wrap' }}>
        {VIEWS.map((v) => (
          <button key={v} id={`nav-${v}`} aria-pressed={v === view} onClick={() => setView(v)}>
            {v}
          </button>
        ))}
        <button id="nav-pop" onClick={() => setPop(true)}>
          pop quiz
        </button>
      </nav>
      <div style={{ width: 420, margin: 8, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)' }} key={view}>
        {view === 'flashcards' && <FlashcardsTab rom={rom} />}
        {view === 'quiz' && <QuizTab rom={rom} />}
        {view === 'flashcards-settings' && <StudySettings section="flashcards" />}
        {view === 'quiz-settings' && <StudySettings section="quiz" />}
        {view === 'data' && <StudySettings section="data" />}
      </div>
      {pop && <PopQuiz onDone={() => setPop(false)} />}
    </SettingsProvider>
  );
}

async function main() {
  const root = document.getElementById('root')!;
  if (new URLSearchParams(location.search).has('reset')) {
    await new Promise((r) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = r;
    });
    location.search = '';
    return;
  }
  root.textContent = 'Seeding…';
  await seed();
  await importDict((n, total) => (root.textContent = `Importing dictionary ${n}/${total}…`));
  root.textContent = '';
  (window as unknown as { ready: boolean }).ready = true;
  createRoot(root).render(<Page />);
}
main();
