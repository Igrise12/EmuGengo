# Architecture — Local GBA Text Reader

> Updated 2026-11-28 (third update): **Rust (Tauri 2) shell and core**, React web view, Yomitan
> through a **browser panel**. No LLM, no Electron, no Node backend. Evidence:
> [`reference-analysis.md`](reference-analysis.md) (emulingo.com),
> [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md). Versions and crates:
> [`tech-stack.md`](tech-stack.md). The earlier full architecture (Fastify, Ollama, TTS/STT,
> cloud providers) is in [`later/architecture.md`](later/architecture.md).

**A Tauri 2 desktop app.** A **Rust core** owns files, the database, the tokenizer, the dictionary,
flashcards and the quiz. A **web view** (React) draws the UI and runs the emulator and the baseline
OCR. The two talk through Tauri IPC. The core also serves a **browser panel** on loopback so
Yomitan can be used in your own browser.

## 0. Process layout

```
┌──────────────── Web view (WebKitGTK, React) ────────────────┐        ┌── Your browser ──┐
│ mGBA WASM → canvas → TextWatcher → preprocess → tesseract.js │        │ Yomitan installed │
│ Panel UI: Text · Flashcards · Quiz · Settings                │        │ http://127.0.0.1: │
└──────────────┬───────────────────────────────▲──────────────┘        │  <port>  (panel)  │
        invoke │ (commands)             events │                        └────────▲─────────┘
┌──────────────▼───────────────────────────────┴──────────────┐                  │ WebSocket
│ Rust core (src-tauri)                                        │──── axum ────────┘
│  roms · saves · nlp (lindera, wana_kana, grammar rules)      │  (127.0.0.1 only, read-only)
│  dict (SQLite) · study (fsrs, quiz) · db (rusqlite) · hook   │
│  optional: OCR engines behind a trait                        │
└───────┬───────────────────────────────┬─────────────────────┘
        │ files                         │ SQLite
   GBA/*.gba, GBA/saves/        app.db (yours)   dict.db (built once, read-only)
```

### IPC commands (Rust ⇄ web view)

| Command | In → Out |
|---|---|
| `list_roms()` | → `[{ file, title, sha1, lastPlayedAt, cardCount }]` |
| `read_rom(file)` / `read_save(rom, slot)` / `write_save(rom, slot, bytes)` | files in `GBA/` |
| `analyze_line(text, romId)` | recognized text → `AnalyzedLine` (below), in **one** call |
| `word_card(tokenId \| surface, line)` | → senses, other meanings, kanji info, matched grammar |
| `add_card(...)`, `set_status(term, status)`, `edit_card(...)` | write to `app.db` |
| `due_cards(limit, sort, filter)`, `grade_card(id, grade)` | FSRS review |
| `build_quiz(opts)` | → questions with options |
| `history_add(line)`, `history_list(romId, before, limit)` | recognized lines |
| `settings_get()`, `settings_set(patch)` | one JSON document |
| `ocr_read(png)` *(optional)* | for a Rust OCR engine |
| `hook_info()`, `open_panel_in_browser()` | browser-panel URL and launcher |

```ts
// shape returned by analyze_line (hand-written TS type mirrors the Rust struct)
interface AnalyzedLine {
  text: string;
  tokens: { surface: string; base: string; readingHira: string; romaji: string;
            pos: string; posDetail: string; conjType: string; conjForm: string;
            isName: boolean; gloss?: string; known: 'new'|'learning'|'known'|'ignored';
            ruby: { text: string; rt?: string }[] }[];   // ruby only over kanji runs
  grammar: { id: string; level?: string; title: string; note: string; example?: string;
             from: number; to: number }[];                // token range
  newWords: number[];                                      // token indexes for "+ word" chips
}
```

## 1. What we take from the reference

Observed from emulingo.com's client code (`../bundles/`) and screenshots:

| Reference does | We do |
|---|---|
| React SPA in a browser | React web view inside **Tauri** |
| GBA.js emulator | mGBA WASM (GBA.js as fallback) |
| Canvas capture at 720×480, no smoothing | Same idea: crop, sharp upscale, then OCR |
| Panel with Translations / Flashcards / Quiz tabs | Same tabs: **Text / Flashcards / Quiz** |
| Word card: Meaning / Grammar / Characters; Learning / Known / Ignored | Same structure, from a dictionary, not AI |
| FSRS in the browser; cards in `localStorage` | **FSRS in Rust** (`fsrs` crate); cards in **SQLite** |
| AI: translate, tokens, glosses, grammar, quiz distractors | **Not used.** See §3.4–3.8 |
| Firebase, Stripe, `/api/*`, XP/Quest | **Not used** |

## 2. Data flow overview

```
GBA/*.gba ─▶ mGBA WASM ─▶ <canvas 240×160>
                              │ every ~100 ms: read the marked boxes
                       TextWatcher (web view): settled and new?
                              ▼
                  preprocess ─▶ OcrEngine (tesseract.js, or a Rust engine via ocr_read)
                              ▼ text
              invoke analyze_line ─▶ Rust: lindera tokens → readings → dictionary → grammar rules
                              ▼ AnalyzedLine
   Panel (web view) ──────────┬──────────────▶ browser panel (WebSocket, for Yomitan)
   Text tab: ruby, glosses, hover tip, word card, sentence tools ── add card ──▶ app.db
   Flashcards / Quiz ◀── Rust fsrs + quiz generator ◀── app.db, dict.db
```

## 3. Components

### 3.1 Emulator (`app/src/emu/`, web view)
```ts
interface EmuCore {
  loadRom(bytes: Uint8Array): Promise<void>;
  setKeys(mask: number): void;              // A,B,Select,Start,→,←,↑,↓,R,L
  pause(): void; resume(): void; setSpeed(x: number): void;
  frame(): ImageData;                        // current 240×160 pixels
  readSram(): Uint8Array; onSramChange(cb: () => void): void;
  saveState(): Promise<Uint8Array>; loadState(b: Uint8Array): Promise<void>;
}
```
Default `@thenick775/mgba-wasm`. ROM bytes come from `read_rom`; SRAM and states are written back
with `write_save`. **Verify in M0:** it boots and runs at full speed in WebKitGTK, how to read pixels
back from its canvas (WebGL needs `preserveDrawingBuffer` or a frame-buffer API), and whether it needs
cross-origin isolation headers (and whether Tauri 2 can send them).
**Upgrade path:** our own FFI to libmgba in Rust (no maintained Rust GBA crate exists), which gives
frames in Rust with no canvas read-back.

### 3.2 Text boxes (`app/src/capture/`, web view)
- **Regions** per ROM, in 240×160 pixel space: `dialogue` (required), `speaker` (optional name tag),
  plus a "whole screen" preset for menus. An optional `ignore` rectangle masks the blinking ▼ arrow.
  Stored in `roms.regions_json`.
- **TextWatcher** (every ~100 ms): hash each region's pixels; when unchanged for 3 checks (~300 ms)
  **and** different from the last text read, the text has settled → run OCR. Typewriter text is
  read only once finished. **Space** (Read now) skips the check.
- **Preprocess:** copy the region to a canvas at 4× with `imageSmoothingEnabled = false`, grey, Otsu
  threshold, flip so text is dark on white, add a white border (~10 px). Starting values, tuned on
  the test frames.
- A read produces a **Line** `{ id, romId, at, speaker?, text, frameHash, image? }`; the frame crop is
  kept as a small PNG so cards can show the original screen.

### 3.3 OCR (`app/src/ocr/`, `src-tauri/src/ocr/`)
```ts
interface OcrEngine { read(img: ImageData): Promise<{ lines: string[]; confidence?: number }>; }
```
| Engine | Runs in | When |
|---|---|---|
| `TesseractEngine` | Web view, Web Worker, `jpn` data bundled as an app resource | M2 baseline |
| `RustEngine` | Rust, via `ocr_read(png)` (candidates in `tech-stack.md` §4) | Only if Tesseract misses the target |
| `GlyphEngine` | Exact cell matching against a per-game table | Upgrade for games you replay |

The panel lets the user **edit a line's text**; edits are stored with the frame hash so a glyph
table can learn from them later.

### 3.4 Tokenizer and readings (`src-tauri/src/nlp/tokenize.rs`)
- **`lindera`** with the embedded IPADIC dictionary → tokens with surface, reading (katakana), part
  of speech, detail, conjugation type and form, base form.
- **`wana_kana`** → hiragana (furigana) and romaji.
- **Furigana placement:** split each word into **kanji runs and other runs** (the reference does
  this); ruby only over kanji runs, aligning okurigana by matching the surface's kana suffix
  against the end of the reading (食べた → ruby on 食 only).
- Cache by line text. Character names (proper-noun detail) are marked `isName` and skip the
  dictionary.

### 3.5 Dictionary (`src-tauri/src/dict/`)
- **JMdict** (English) and **KANJIDIC** from the `jmdict-simplified` JSON releases. Start with the
  "common only" JMdict.
- `cargo run --bin build-dict` converts the pinned JSON into **`dict.db`** (SQLite, read-only at
  run time), with indexes on kanji spelling and reading. The raw downloads are not committed.
- **Lookup:** by base form, falling back to the reading. When several entries match, rank by
  part-of-speech match (IPADIC → JMdict tags: 名詞 n, 動詞 v1/v5*/vs, 形容詞 adj-i, 形容動詞 adj-na,
  副詞 adv, 助詞 prt, 接続詞 conj, 感動詞 int, 連体詞 adj-pn), then "common", then entry order. The
  first sense of the top entry is the **gloss under the word**; other senses feed **Other meanings**.
- **Characters tab:** KANJIDIC meanings, readings, stroke count, JLPT level.
- Attribution to EDRDG in the About dialog.

### 3.6 Grammar hints (`src-tauri/src/nlp/grammar.rs`)
Deterministic. Part-of-speech and conjugation labels → English (the ~12 IPADIC forms that occur;
raw label otherwise). `grammar-rules.json` (a resource, ~100 entries to start) matches a **window of
tokens** and carries a title, note, example and **JLPT level**:
```json
{ "id": "te-iru", "level": "N5",
  "match": [{"form": "連用タ接続|連用形", "pos": "動詞"}, {"surface": "て|で"}, {"basic_form": "いる"}],
  "title": "〜ている", "note": "Action in progress, or a state that continues.", "example": "食べている — is eating" }
```
First batch: particles (は が を に で の と も か ね よ ぞ…), ます/です, ない, た, たい, て-form, ている,
れる/られる, ば/たら, sentence-final particles. Rule text is written by us.

### 3.7 Vocabulary and flashcards (`src-tauri/src/study/`)
- **`cards` table** (fields follow what the reference stores, plus our additions):
  ```sql
  CREATE TABLE cards(
    id INTEGER PRIMARY KEY, kind TEXT CHECK(kind IN ('word','expression','sentence')),
    term TEXT, term_norm TEXT, reading TEXT, romaji TEXT, meaning TEXT, pos TEXT,
    rom_id TEXT, status TEXT CHECK(status IN ('learning','known','ignored')),
    srs_json TEXT, next_review_at INTEGER,
    times_correct INTEGER DEFAULT 0, times_wrong INTEGER DEFAULT 0,
    note TEXT, tags TEXT, suspended INTEGER DEFAULT 0, known_at INTEGER,
    context_text TEXT, context_image BLOB,
    created_at INTEGER, updated_at INTEGER, deleted_at INTEGER);   -- soft delete
  CREATE UNIQUE INDEX cards_term ON cards(term_norm, kind) WHERE deleted_at IS NULL;
  CREATE INDEX cards_due ON cards(next_review_at) WHERE status='learning' AND suspended=0;
  ```
- **Dedup** by normalized term (kana folding, trim); adding an existing term updates it.
- **Status:** *learning* = in the review queue; *known* = no reviews; *ignored* = no help, no
  reviews, hidden from quizzes and glosses.
- **Scheduler:** the `fsrs` crate. Grading writes the new `srs_json` and `next_review_at` and appends
  a row to `review_log` (cardId, at, grade, durationMs, state before/after, for stats and undo).
- **Daily new-card limit** (default 10). **Sort:** Due first / Newest / A–Z / Weakest / Most missed.
  **Filter:** game, status, tag.
- **Sentence cards:** front = the sentence and screenshot; back = reading + your own note (no machine
  translation). Word cards show the context line as an example.

### 3.8 Quiz generator (`src-tauri/src/study/quiz.rs`)
Replaces the reference's server-made distractors with rules.
- **Pool:** your cards with status `learning` or `known`. **Source:** *Mixed* (~60 % from the last 30
  lines/reviews, the rest from all), *Recent*, *Everything*.
- **Types:** *Vocab*, *Expression*, *Listening* (speak the term with `speechSynthesis`, pick the
  meaning or written form). **Direction:** what it means / how to say it / both.
- **Distractors** (candidates from your cards, then common JMdict entries):
  - **Easy:** random words, different part of speech, unrelated gloss.
  - **Normal:** same part of speech, plus a **sound-alike** (reading edit distance ≤ 2) or
    **look-alike** (shares a kanji), or a related gloss.
  - **Hard:** nearest sound-alikes (distance ≤ 1, or same reading with different kanji),
    same-kanji look-alikes, and **rule-made misspellings** (swap voiced/unvoiced marks, drop or add
    a small っ, long-vowel mistakes). Readings hidden until the answer.
- Refuse to start with fewer than 4 usable options per question. Option counts per difficulty are
  our choice (3 / 4 / 5 to start; the reference's counts were not extracted).
- **Pop quiz while playing** (optional): every N lines, pause and ask 3–5 questions.
- Results update `times_correct/times_wrong`, not FSRS state (as in the reference).

### 3.9 Voice (`app/src/voice/`, web view)
`speechSynthesis` with a `ja-JP` voice for **Play (V)** and Listening questions. On Linux this
depends on speech-dispatcher having a Japanese voice; **verify in M0/M3**. Pronunciation checking is
out of scope.

### 3.10 Browser panel (`src-tauri/src/hook/`, `app/panel.html`)
- `axum` bound to **127.0.0.1 only** on a fixed port from settings (default chosen once; clear error
  if taken). Routes: `GET /` (the panel page, a second Vite entry reusing `LineRow`), `GET /ws`
  (WebSocket pushing each new `AnalyzedLine`, plus the last N lines on connect).
- Read-only. Plain DOM text with `lang="ja"` and `<ruby>`, no canvas, so **Yomitan** scans it in your
  browser. Our hover tip and word card also work there.
- The panel header's **Browser** button and a menu item open it in the default browser.

### 3.11 Storage (`src-tauri/src/db/`)
- **`app.db`** (SQLite via `rusqlite`, in the OS app-data folder; WAL mode):

  | Table | Contents |
  |---|---|
  | `roms` | `sha1` PK, file name, title, added_at, last_played_at, `regions_json` (the ROM bytes stay in `GBA/`) |
  | `history` | id, rom_id, at, speaker, text, frame_hash, image (keep the last ~500 per ROM) |
  | `cards`, `review_log` | see §3.7 |
  | `settings` | key, value_json |
  | `glyphs` *(optional)* | rom_id, cell_hash, char |

  Schema changes use numbered migrations run at start.
- **`dict.db`**: built once by `build-dict`, read-only, in the app-data folder or shipped as a resource.
- **Files:** ROMs are `GBA/*.gba`. SRAM is `GBA/saves/<rom>.sav` (plain file other emulators can
  read); states are `GBA/saves/<rom>.state<N>`.
- **Backup:** Settings → Data → **Save a copy of the database** (SQLite `VACUUM INTO`) and
  **Restore** (replace `app.db` after a check). Flashcards exist only inside the app: no Anki or
  other export.

## 4. Flows

**Read text:** TextWatcher settles → preprocess → OCR → text → `analyze_line` (tokens, readings,
glosses, grammar) → panel and browser panel; the line is saved in `history`.

**Add a card:** click "+ word" or the word card's Learning button → `add_card` builds a card from the
token (base form, reading, first gloss, pos, context line and frame crop), status `learning`, an
empty FSRS state, due now → the chip becomes "✓ in cards".

**Review:** open Flashcards → `due_cards` (sorted, with the new-card cap) → Flip → grade 1–4 →
`grade_card` (FSRS) → next.

**Quiz:** choose type / direction / difficulty / source → `build_quiz` → answers update counters →
summary with missed words and a button to add them to reviews.

The app makes no network requests in any flow.

## 5. Repository layout

```
src-tauri/                 Rust core
  Cargo.toml  tauri.conf.json
  src/main.rs commands.rs roms.rs saves.rs
  src/nlp/{tokenize.rs,grammar.rs}  src/dict/  src/study/{cards.rs,quiz.rs}
  src/ocr/  src/hook/  src/db/{mod.rs,migrations/}
  src/bin/build-dict.rs    jmdict-simplified JSON → dict.db
  resources/grammar-rules.json  resources/tesseract/ (worker, core, jpn data)
app/                       Vite + React + TypeScript (the web view)
  index.html panel.html    two entries: app and browser panel
  src/emu/ capture/ ocr/ panel/ study/ voice/ platform/
GBA/                       your ROMs and saves (git-ignored, never shipped)
test/frames/<game>/        NN.png (240×160 frame) + NN.txt (correct text) + region.json
scripts/ocr-score.ts       run an OCR engine over test/frames, print character error rate
docs/  bundles/
```

## 6. Testing

- **OCR score** (`scripts/ocr-score.ts`): per frame, crop with `region.json`, preprocess, run the
  engine, compare with `NN.txt`; print character error rate per frame and overall.
- **`cargo test`:**
  - tokenizer fixtures (食べました, 見えた, 学校, katakana, kana-only lines);
  - furigana alignment;
  - each grammar rule on sample sentences;
  - dictionary lookup ranking, and **coverage** (share of nouns/verbs/adjectives in the test lines
    that get a meaning; target ≥ 90 %);
  - FSRS wrapper (a grade moves the due date forward);
  - quiz generator (the right answer appears once, distractors unique and not equal to it,
    difficulty rules);
  - database migrations and the unique/soft-delete rules.
- **Vitest:** preprocessing, settle logic with a fake clock.
- **M0 checks:** the window renders on this machine; a ROM boots from `GBA/`; `analyze_line` returns
  furigana for a test line; the browser panel opens and Yomitan pops up on a word.
- **Manual:** read a line, add a card, review it, restart, quiz.

## 7. Privacy

Everything stays on the machine and the app makes no outgoing requests. The browser panel listens on
loopback only. Links to Google Translate / DeepL are a later, opt-in feature that would send the
sentence to that site. No analytics, no accounts. Yomitan, installed in your browser, follows its own
settings.

## 8. Is a separate backend needed?

No. The Rust core is the only backend, and it lives inside the app. A Rust OCR engine would be a
module in the core. Only the parked LLM features or cross-device sync would need anything more.
