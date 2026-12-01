# Architecture — EmuGengo

> Updated 2026-11-28 (fourth update): **TypeScript + Electron desktop app**, **Yomitan loaded
> inside the window**. No LLM, no backend of our own. Evidence:
> [`reference-analysis.md`](reference-analysis.md) (emulingo.com) and
> [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md). Packages: [`tech-stack.md`](tech-stack.md).
> The Rust/Tauri architecture is kept in [`later/rust-tauri/`](later/rust-tauri/); the earlier
> LLM-era architecture is in [`later/architecture.md`](later/architecture.md).
> Updated 2026-11-30: three OCR engines (§3.3), packaging (§0), and the planned next update (§9).

**A desktop app.** An Electron shell hosts a web renderer (React). The emulator, OCR, tokenizer,
dictionary, flashcards and quiz all run in the renderer, in TypeScript. The shell adds the `GBA/`
ROM folder, save files, a fixed local address, and **Yomitan** as a loaded extension. There is no
backend of our own and no network use.

## 0. Desktop shell (`desktop/`)

| Piece | Job |
|---|---|
| `main.ts` | Single-instance lock; window; menu (Yomitan → Settings / Search, Open GBA folder); loads Yomitan; IPC handlers for ROMs and saves. Pins `userData` to `~/.config/gba-text-reader` so every build shares one profile (an explicit `--user-data-dir` still wins, for tests). GBA folder: `GBA_DIR` if set, else next to the AppImage file when packaged, else the project's `GBA/` |
| `serve.ts` | Static server (Node `http`) on a **fixed port** on `127.0.0.1`, serving the renderer. Yomitan's content scripts only match `http(s)://` and `file://`, and a fixed origin keeps IndexedDB between runs. Sends COOP/COEP only if the emulator needs them (untested against Yomitan's popup; see the Yomitan doc) |
| `yomitan-shim.cjs` | Preload that adds the missing `chrome.permissions` (frames and service workers) |
| `preload.cjs` | `contextBridge` exposing a small `window.platform` to the renderer: `listRoms()`, `readRom(name)`, `readSave(name)`, `writeSave(name, bytes)`, `openGbaFolder()`, and in dev builds `saveTestFrame(game, png, text)` (writes to `test/frames/`) |
| `scripts/fetch-yomitan.ts` | Pinned Yomitan release → `<userData>/yomitan` (SHA-256 checked, licence kept, not committed) |
| `package.json` `build` + `before-build.cjs` | `npm run dist` → one AppImage in `release/` (electron-builder). The app name comes from `productName`; `desktopName` is the window's desktop id. `before-build.cjs` stops electron-builder from copying `node_modules`: the renderer is already bundled and the shell needs only Electron |

The renderer talks to the shell **only** through `window.platform` (`app/src/platform/`), so it can
still run in an ordinary browser during development (file picker + IndexedDB fallback). The two
`.cjs` preload files stay CommonJS because Electron loads preloads that way.

## 1. What we take from the reference

Observed from emulingo.com's client code (`../bundles/`) and screenshots:

| Reference does | We do |
|---|---|
| React SPA in a browser | React renderer (Vite) inside **Electron** (Chromium), so Yomitan can load |
| GBA.js emulator | mGBA WASM (GBA.js as fallback) |
| Canvas capture at 720×480, no smoothing | Same idea: crop, sharp upscale, then OCR |
| Panel with Translations / Flashcards / Quiz tabs | Same tabs: **Text / Flashcards / Quiz** |
| Word card: Meaning / Grammar / Characters; Learning / Known / Ignored | Same structure, from a dictionary, not AI |
| FSRS in the browser; cards in `localStorage` | `ts-fsrs` in the renderer; cards in **IndexedDB** |
| AI: translate, tokens, glosses, grammar, quiz distractors | **Not used.** See §3.4–3.8 |
| Firebase, Stripe, `/api/*`, XP/Quest | **Not used** |

## 2. System overview

```
GBA/*.gba ─▶ mGBA WASM ─▶ <canvas 240×160>
                              │ every ~100 ms: read the marked boxes
                       ┌──────▼───────┐  settled and new?
                       │ TextWatcher  │───────────────┐
                       └──────────────┘               ▼
                                          preprocess ─▶ OcrEngine (Tesseract · manga-ocr · MeikiOCR)
                                                        ▼ lines
                          kuromoji tokens ─▶ dictionary lookup (JMdict) ─▶ grammar rules
                                                        ▼
  ┌──────────────── Panel (React) ───────────────────────────────────────────┐
  │ Text tab ─ line rows: ruby, gloss under words, hover tip, word card,      │
  │            sentence tools          ── add card ──▶ Vocab store            │
  │ Flashcards tab ◀── FSRS (ts-fsrs) ◀── Vocab store ──▶ Quiz generator     │
  └───────────────────────────────────────────────────────────────────────────┘
  Files: GBA/*.gba, GBA/saves/ · IndexedDB: roms (metadata), history, vocab, reviewLog,
         settings, dict, (glyphs)
  Yomitan (loaded extension): Shift+hover on any panel word → its popup
  Browser speechSynthesis (ja-JP): play word / line / listening questions
```

## 3. Components

### 3.1 Emulator (`app/src/emu/`)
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
Default `@thenick775/mgba-wasm`. ROM bytes come from `platform.readRom`; SRAM and states are
written back with `platform.writeSave`. **Verify in M0:** how to read pixels back from its canvas
(WebGL needs `preserveDrawingBuffer` or a frame-buffer API), and whether it needs cross-origin
isolation headers. In Electron we serve the page ourselves, so we can send them, but test that they
do not break Yomitan's popup.
**Upgrade path (only if WASM is too slow):** native mGBA via its libretro core and the `retro-rs`
crate as a sidecar (see `later/rust-tauri/`).

### 3.2 Text boxes (`app/src/capture/`)
- **Regions** per ROM, in 240×160 pixel space: `dialogue` (required), `speaker` (optional name tag,
  as in the reference), plus a "whole screen" preset for menus. An optional `ignore` rectangle masks
  the blinking ▼ arrow.
- **TextWatcher** (every ~100 ms): hash each region's text mask; when the hash is unchanged for
  5 checks (~500 ms) **and** differs from the last text read, the text has settled → run OCR.
  Typewriter text is therefore read only once finished. **Space** (Read now) skips the check.
  (5, not 3: Gyakuten Saiban pauses 170–350 ms at punctuation. If a box is still read in two
  parts, the second read replaces the first.)
- **Preprocess** (measured on 10 smoke frames, 2026-11-28): crop at 1× (upscaling made Tesseract
  worse: 39 % error at 4×, 14 % at 1×), grey = the brightest of R, G, B (luma hid the green text),
  three-level Otsu (the text box is see-through), text dark on white, white border of 10 px.
  Drop-shadowed text (FF6, SMT2: light glyph, dark shadow one pixel right and down) takes the class
  that sits up-left of the other; before 2026-12-01 the shadow was taken and these games read nothing.
  To be re-tuned on the user's test frames.
- A read produces a **Line** `{ id, romId, at, speaker?, text, frameHash, image? }`; the frame crop
  is kept as a small PNG blob so cards can show the original screen.
- **Test frames (dev tool):** Settings → Text boxes → *Save test frame* stores the full 240×160
  frame, your regions and the correct text you type into `test/frames/<game>/`. 20–30 of these from
  Gyakuten Saiban are what the OCR score runs on.

### 3.3 OCR (`app/src/ocr/`)
```ts
interface OcrEngine { read(img: ImageData): Promise<{ lines: string[]; confidence?: number }>; }
```
Three engines, chosen while playing (**OCR** in the play bar, or Settings → Text boxes;
`Settings.ocrEngine`). `engines.ts` creates each one on first use; switching does not restart the
game or the watcher, and re-reads the current box. Smoke-frame scores (10 frames, 214 characters,
2026-11-30; `npm run ocr:score -- smoke <engine>`):

| Engine | Where | Error rate | Per read |
|---|---|---|---|
| `TesseractEngine` | Its own Web Worker, `jpn` data in `public/tesseract/` | 8.4 % | ~50 ms |
| `MangaOcrEngine` (manga-ocr, quantized ONNX) | ONNX Runtime Web's proxy worker; greedy decoding in `manga.ts` | 9.3 % | ~500 ms |
| `MeikiEngine` (MeikiOCR: line detector + character recogniser, ONNX) | Same runtime (`ort.ts` holds the one shared setup) | 0.9 % | ~100 ms |
| `GlyphEngine` *(not built)* | Exact match of character cells against a per-game table | | |

All three get the black-on-white text mask (the raw colour crop scored worse for both ONNX engines).
MeikiOCR's settings were tuned on these 10 frames of one game, so expect its real rate to be
higher. manga-ocr invents text on empty boxes; its confidence (cube of the mean token
probability) keeps those under `read.ts`'s threshold. Models are downloaded once by
`npm run setup:ocr` into `public/ocr-models/` (pinned revision, SHA-256 checked, not committed).

Every engine's files are served by the app itself, so the app stays offline. The panel lets the user **edit a line's text**; edits are stored with
the frame hash so a glyph table can learn from them later.

### 3.4 Tokenizer and readings (`app/src/nlp/tokenize.ts`)
- `kuromoji` → tokens with `surface_form`, `reading` (katakana), `pos`, `pos_detail_1`,
  `conjugated_type`, `conjugated_form`, `basic_form`. Dictionary files are static assets in
  `public/dict/`. If bundling fights Vite, use the `@sglkc/kuromoji` fork.
- `wanakana` turns katakana readings into hiragana (furigana) and romaji.
- **Furigana placement:** split each word into **kanji runs and other runs** (the reference does
  this); ruby only over kanji runs, aligning okurigana by matching the surface's kana suffix against
  the end of the reading (食べた → ruby on 食 only).
- Cache by line text. Character names (`pos_detail_1 = 固有名詞`) are marked as names and skip the
  dictionary.
- **Per-game names list** (optional, `roms.names[]`): names you add (the game's characters, for
  example) are merged into one name token before lookup, because they are not in JMdict and kuromoji
  may split them.

### 3.5 Dictionary (`app/src/dict/`)
- **JMdict** (English) and **KANJIDIC** from the `jmdict-simplified` JSON releases. Start with the
  "common only" JMdict.
- `scripts/build-dict.ts` converts the pinned JSON into compact index files in
  `public/dict-data/`; on first run the app imports them into IndexedDB (`dict` stores) with a
  progress bar. The raw downloads are not committed.
- **Lookup:** by `basic_form`, falling back to the reading. When several entries match, rank by
  part-of-speech match (IPADIC → JMdict tags: 名詞 n, 動詞 v1/v5*/vs, 形容詞 adj-i, 形容動詞 adj-na,
  副詞 adv, 助詞 prt, 接続詞 conj, 感動詞 int, 連体詞 adj-pn), then "common", then entry order. The
  first sense of the top entry is the **gloss under the word**; other senses feed **Other meanings**.
- **Characters tab:** KANJIDIC meanings, readings, stroke count, JLPT level.
- Attribution to EDRDG in the About dialog.

### 3.6 Grammar hints (`app/src/nlp/grammar/`)
Deterministic. Part-of-speech and conjugation labels → English (the ~12 IPADIC forms that occur; raw
label otherwise). `grammar-rules.json` (~100 entries to start) matches a **window of tokens** and
carries a title, note, example and **JLPT level**:
```json
{ "id": "te-iru", "level": "N5",
  "match": [{"form": "連用タ接続|連用形", "pos": "動詞"}, {"surface": "て|で"}, {"basic_form": "いる"}],
  "title": "〜ている", "note": "Action in progress, or a state that continues.", "example": "食べている — is eating" }
```
First batch: particles (は が を に で の と も か ね よ ぞ…), ます/です, ない, た, たい, て-form, ている,
れる/られる, ば/たら, sentence-final particles. Rule text is written by us.

### 3.7 Vocabulary and flashcards (`app/src/study/`)
- **Card record** (`vocab` store); fields follow what the reference stores, plus our additions:
  ```ts
  interface Card {
    id: string; kind: 'word' | 'expression' | 'sentence';
    term: string;            // dictionary form (word) or the full line (sentence)
    reading: string; romaji: string; meaning: string;  // meaning ≤ 200 chars, editable
    pos: string; romId: string;
    context?: { text: string; image?: Blob };          // line it came from (+ our screenshot)
    status: 'learning' | 'known' | 'ignored';
    srs: FsrsCard; nextReviewAt: number;               // nextReviewAt is indexed
    timesCorrect: number; timesWrong: number;
    note?: string; tags?: string[]; suspended?: boolean; knownAt?: number;
    createdAt: number; updatedAt: number; deletedAt?: number;   // soft delete, like the reference
  }
  ```
- **Dedup:** normalize the term (kana folding, trim); adding an existing term updates it.
- **Status:** *learning* = in the review queue; *known* = no reviews; *ignored* = no help, no
  reviews, hidden from quizzes and glosses.
- **Scheduler:** `ts-fsrs`. `repeat(card, now)` gives the four outcomes; the chosen grade writes the
  new `srs` and `nextReviewAt` and appends to `reviewLog`.
- **Daily new-card limit** (default 10). **Sort:** Due first / Newest / A–Z / Weakest / Most missed.
  **Filter:** game, status, tag.
- **Sentence cards:** front = the sentence and screenshot, back = reading + your own note (no
  machine translation). Word cards show the context line as an example.

### 3.8 Quiz generator (`app/src/study/quiz.ts`)
Replaces the reference's server-made distractors with rules.
- **Pool:** your cards with status `learning` or `known`. **Source:** *Mixed* (~60 % from the last 30
  lines/reviews, the rest from all), *Recent*, *Everything*.
- **Types:** *Vocab*, *Expression*, *Listening* (speak the term with `speechSynthesis`, pick the
  meaning or written form). **Direction:** what it means / how to say it / both.
- **Distractors** (candidates from your cards, then common JMdict entries):
  - **Easy:** random words, different part of speech, unrelated gloss.
  - **Normal:** same part of speech, plus a **sound-alike** (reading edit distance ≤ 2) or
    **look-alike** (shares a kanji), or a related gloss.
  - **Hard:** nearest sound-alikes (distance ≤ 1, or same reading with different kanji), same-kanji
    look-alikes, and **rule-made misspellings** (swap voiced/unvoiced marks, drop or add a small っ,
    long-vowel mistakes). Readings hidden until the answer.
- Refuse to start with fewer than 4 usable options per question. Option counts per difficulty are
  our choice (3 / 4 / 5 to start; the reference's counts were not extracted).
- **Pop quiz while playing** (optional): every N lines, pause and ask 3–5 questions.
- Results update `timesCorrect/timesWrong`, not FSRS state. (Our choice: the third reference pass
  found that the reference does reschedule the card on a quiz answer.)

### 3.9 Voice (`app/src/voice/`)
`speechSynthesis` with a `ja-JP` voice for **Play (V)** and Listening questions. On Linux this needs
a Japanese voice in speech-dispatcher (Electron has no cloud voices); **verify in M0/M3**.
Pronunciation checking is out of scope.

### 3.10 Storage (`app/src/store/`)
IndexedDB through a small wrapper of our own (or `idb-keyval`), at the fixed origin.

| Store | Key | Value |
|---|---|---|
| `roms` | SHA-1 of the file | file name, title, addedAt, lastPlayedAt, playMs, `regions[]`, `names[]` (metadata only; ROM bytes stay in `GBA/`) |
| `history` | `romId/at` | Line (see §3.2); keep the last ~500 per ROM |
| `vocab` | `id` (indexes: `nextReviewAt`, `term`, `romId`) | Card |
| `reviewLog` | `id` | cardId, at, grade, durationMs, state before/after (stats and undo) |
| `settings` | `"settings"` | one JSON object |
| `dict` | entry id / kanji literal | JMdict and KANJIDIC data, plus lookup indexes |
| `glyphs` *(optional)* | `romId/cellHash` | character |

**Files:** ROMs are `GBA/*.gba`. SRAM saves are `GBA/saves/<rom>.sav` (a plain file other emulators
can read); save states are `GBA/saves/<rom>.state<N>`. All are read and written through
`window.platform`.

**Backup:** Settings → Data exports every store except `dict` as one JSON file and imports it back.
This protects against losing IndexedDB if the local address ever changes. Flashcards exist only
inside the app: there is no Anki or other export.

## 4. Flows

**Read text:** TextWatcher settles → preprocess → OCR → Line (editable) → tokenize → dictionary
lookup + grammar rules per token → push to the panel's Text tab and `history`.

**Add a card:** click "+ word" or the word card's Learning button → build a Card from the token
(base form, reading, first gloss, pos, context line and frame crop), status `learning`, empty FSRS
state, due now → store → the chip becomes "✓ in cards".

**Review:** open Flashcards → query due `learning`, non-suspended cards (sorted, with the new-card
cap) → Flip → grade 1–4 → FSRS → store → next.

**Quiz:** choose type / direction / difficulty / source → generator builds N questions → answers
update counters → summary with missed words and a button to add them to reviews.

The app makes no network requests in any flow.

## 5. Repository layout

```
desktop/                   Electron shell: main.ts, serve.ts, preload.cjs, yomitan-shim.cjs,
                           scripts/fetch-yomitan.ts
app/                       Vite + React + TypeScript (the renderer)
  src/emu/ capture/ ocr/ nlp/ dict/ study/ voice/ store/ platform/ ui/
  src/nlp/grammar/grammar-rules.json
  public/dict/             kuromoji dictionary files
  public/dict-data/        built JMdict/KANJIDIC index files + licence notice
  public/tesseract/        worker, core, jpn data (bundled)
  public/ocr-models/       manga-ocr and MeikiOCR models (downloaded by setup:ocr, not committed)
  dev/                     manual test pages (capture, panel, study, ocr-manga, ocr-meiki)
scripts/build-dict.ts      jmdict-simplified JSON → compact index files
scripts/setup-ocr.ts       Tesseract files + pinned OCR models → app/public/
scripts/ocr-score.ts       run an OCR engine over test/frames, print character error rate
test/frames/<game>/        NN.png (240×160 frame) + NN.txt (correct text) + region.json
GBA/                       your ROMs and saves (git-ignored, never shipped)
release/                   AppImage build output (git-ignored)
docs/  bundles/
```

## 6. Testing

- **OCR score** (`scripts/ocr-score.ts`): per frame, crop with `region.json`, preprocess, run the
  engine, compare with `NN.txt`; print character error rate per frame and overall. Run it for
  each engine on the same frames (`npm run ocr:score -- <game> <tesseract|manga-ocr|meiki>`).
- **Dictionary coverage:** run the test lines through tokenize + lookup and print the share of
  nouns/verbs/adjectives that got a meaning (target ≥ 90 %).
- **Unit (Vitest):** preprocessing, settle logic with a fake clock, furigana alignment (食べた,
  見えた, 学校, katakana, kana-only), grammar rules on sample sentences, the FSRS wrapper (a grade
  moves the due date forward), the quiz generator (right answer present once, distractors unique and
  not equal to it, difficulty rules).
- **M0 check:** start the app, Shift+hover a word on a test page and confirm Yomitan's popup; import a
  dictionary in Yomitan, restart, confirm it is still there; boot a ROM from `GBA/`.
- **Manual:** read a line, add a card, review it, restart, quiz.

## 7. Privacy

Everything stays on the machine and the app makes no outgoing requests. Yomitan has its own
settings (for example online audio sources); review them in Yomitan → Settings. Links to Google
Translate / DeepL are a later, opt-in feature that would send the sentence to that site. No
analytics, no accounts.

## 8. Is a separate backend needed?

No. The Electron main process is small (files, window, extension loading). A sidecar OCR process, if
ever needed, is a local child process. Only the parked LLM features or cross-device sync would need
anything more.

## 9. Planned: next update (not built)

What and why is in [`project_brief.md`](project_brief.md) → *Next update*. This section lists the
code the three features touch.

### 9.1 Pause

`Play.tsx` already folds every pause reason into one value (`halted` = a dialog is open, or
pause-on-read) and calls `emu.pause()` / `emu.resume()` from it. A manual pause is one more reason:
a `paused` state, a play-bar button, and `pause` entries in `Settings.keys` and `Settings.pad`
(`getSettings` merges new defaults into stored settings, so no migration). The TextWatcher keeps
running on the frozen frame, and **Read text** must keep working while paused.

### 9.2 More consoles

Planned consoles, in order: SNES, NDS, PS1, PSP. SNES comes first because it needs only the
general changes below (screen size, buttons, file types), with no second screen, touch, disc
images or BIOS.

Everything from the frame onward (`capture/`, `ocr/`, `nlp/`, `dict/`, `study/`) is
console-independent. The GBA-specific places:

| Place | Assumes | Needs |
|---|---|---|
| `EmuCore` (`contracts.ts`), `emu/index.ts` | 240×160 frame; a 10-bit key mask in GBA order; mGBA's own API | The core reports its screen size(s) and button set; one implementation per core family |
| `ui/play/logic.ts` (`W`, `H`, `GBA_BUTTONS`, `REGION_PRESETS`, `saveName`), `Play.tsx` (canvas 240×160) | One fixed screen, ten buttons, `.gba` → `.sav` names | Sizes and buttons from the running core; analog sticks (PS1, PSP); touch and two screens (NDS) |
| `Rect` / `Regions` (`contracts.ts`), `BoxesDialog.tsx`, `backup.ts` (rect ≤ 240) | Boxes in 240×160 space, one screen | Boxes in the console's own pixel space; for NDS, which screen a box is on |
| `emu/rom.ts`, `RomMeta` | The GBA header gives the title; the id is the file's SHA-1 | A `system` field; a title source per console; no full-file hash for disc images of hundreds of MB |
| `desktop/files.ts`, `platform/index.ts`, `Library.tsx` | Only `*.gba` in `GBA/`; whole ROM read into memory over IPC | Per-console extensions and folders; disc images streamed, not copied through IPC; an optional BIOS folder |
| `test/frames/`, `preprocess.ts` | 240×160 frames, tuned on one pixel font | Frames per console; PS1 and PSP text is larger and smoother, so re-measure the preprocessing and the engines |

Open technical points, to settle with a small test before any design:
- **Cores.** Candidate: libretro cores built for the browser behind one adapter (see
  `tech-stack.md` §11). mGBA can stay on its current package or move to the same adapter.
- **Cross-origin isolation.** The page is isolated (COOP/COEP) for mGBA's threads; each new core
  must load and run under the same headers, with all its files served from the app's own origin.
- **Reading pixels back.** mGBA needed a `preserveDrawingBuffer` WebGL context so `frame()` can
  read the last frame at any time; each core needs the same check.
- **Speed.** PSP is the doubt. The fallback (a native emulator next to the app, with its window
  captured) breaks the "everything in the renderer" shape and is a separate decision.

### 9.3 UX revamp

Scope not set. Whatever it becomes, `contracts.ts` (Settings) and `ui/shared.tsx` stay the shared
contract, and the panel text must stay real selectable text, not inside buttons, or Yomitan stops
scanning it.
