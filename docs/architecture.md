# Architecture — EmuGengo

> Updated 2026-11-28 (fourth update): **TypeScript + Electron desktop app**, **Yomitan loaded
> inside the window**. No LLM, no backend of our own. Evidence:
> [`reference-analysis.md`](reference-analysis.md) (emulingo.com) and
> [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md). Packages: [`tech-stack.md`](tech-stack.md).
> The Rust/Tauri architecture is kept in [`later/rust-tauri/`](later/rust-tauri/); the earlier
> LLM-era architecture is in [`later/architecture.md`](later/architecture.md).
> Updated 2026-11-30: three OCR engines (§3.3), packaging (§0), and the planned next update (§9).
> Updated 2026-12-03 (0.3.0): four consoles behind a console registry (§3.1), games folders (§0, §3.10),
> pause, OCR upscale (§3.2); what is still planned is in §9.

**A desktop app.** An Electron shell hosts a web renderer (React). The emulator, OCR, tokenizer,
dictionary, flashcards and quiz all run in the renderer, in TypeScript. The shell adds the games
folders (`GBA/`, `NDS/`, `PS1/`, `PSP/`), save files, a fixed local address, and **Yomitan** as a
loaded extension. There is no
backend of our own and no network use.

## 0. Desktop shell (`desktop/`)

| Piece | Job |
|---|---|
| `main.ts` | Single-instance lock; window; menu (Yomitan → Settings / Search, Open games folder); loads Yomitan; IPC handlers for games and saves. Pins `userData` to `~/.config/gba-text-reader` so every build shares one profile (an explicit `--user-data-dir` still wins, for tests). Games folder (it holds `GBA/`, `NDS/`, `PS1/`, `PSP/`): `GAMES_DIR` if set, else the folder of the AppImage file when packaged, else the project folder |
| `files.ts` | The disk side of `window.platform`. Every name comes from the page and is checked: a console id, then a name of at most two parts (`Game.nds`, `Folder/Game.cue`), each a bare file name, with an ending that console may read. Games are listed from each console's folder and one folder below it (not `saves/` or `BIOS/`). A game is read in ranges of at most 64 MiB, because a disc image does not fit in one message |
| `serve.ts` | Static server (Node `http`) on a **fixed port** on `127.0.0.1`, serving the renderer. Yomitan's content scripts only match `http(s)://` and `file://`, and a fixed origin keeps IndexedDB between runs. Sends COOP/COEP only if the emulator needs them (untested against Yomitan's popup; see the Yomitan doc) |
| `yomitan-shim.cjs` | Preload that adds the missing `chrome.permissions` (frames and service workers) |
| `preload.cjs` | `contextBridge` exposing a small `window.platform` to the renderer: `listRoms()`, `romSize(system, name)`, `readRom(system, name, offset, length)`, `readSave(system, name)`, `writeSave(system, name, bytes)`, `openGamesFolder()`, and in dev builds `saveTestFrame(game, png, text)` (writes to `test/frames/`) |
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
game file ─▶ the console's core ─▶ <canvas at the console's size>   (GBA 240×160 · NDS 256×384 · PS1 640×480 · PSP 480×272)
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
  Files: GBA/ NDS/ PS1/ PSP/ with saves/ in each · IndexedDB: roms (metadata), history, vocab, reviewLog,
         settings, dict, (glyphs)
  Yomitan (loaded extension): Shift+hover on any panel word → its popup
  Browser speechSynthesis (ja-JP): play word / line / listening questions
```

## 3. Components

### 3.1 Consoles and emulator cores (`app/src/consoles/`, `app/src/emu/`)

**The console registry.** Everything that differs between consoles is one `ConsoleDef` object per
file in `app/src/consoles/` (`gba.ts`, `nds.ts`, `ps1.ts`, `psp.ts`; `index.ts` exports `CONSOLES`,
`consoleOf(rom)`, `consoleSettings(settings, id)`):

| Field | Use |
|---|---|
| `id`, `name`, `longName`, `exts` | `gba` / `GBA` (also the folder name) / `Game Boy Advance` / `.gba` |
| `size` | The frame and the text-box pixel space. Fixed per console: GBA 240×160, NDS 256×384 (both screens, top above bottom, so a text box can be on either screen), PS1 640×480 (the core scales every video mode to it), PSP 480×272 |
| `buttons` | The console's buttons in `setKeys` bit order, with labels for the UI |
| `keys`, `pad`, `ocrScale`, `bottomBox` | Defaults: keyboard, gamepad, OCR upscale, the "Bottom box" preset |
| `states` | False for PSP: the core cannot save states, so there is no autosave and no save slots |
| `screens` | Only NDS: the two parts of the frame that are separate screens, with their names. A console that has it gets *Arrange the screens*; nothing else in the app asks which console runs |
| `reloadOnExit` | True for the libretro cores: one game per page, so leaving the game reloads the window |
| `createCore(canvas)` | Loads the core (a lazy import, so a console's code loads on first use) |
| `info(name)` | Id and title without reading a whole disc: GBA hashes the file (as before 0.3, so old cards and history stay linked); the others hash the first MiB and add the size. NDS reads the title from its header; PS1 and PSP use the file name |
| `files(name)` | The files the core needs: the ROM; for PS1 the `.cue`, every track it names, and the first BIOS found in `PS1/BIOS/` |

Screens read the running game's console (`consoleOf(rom)`); sizes, buttons and file rules are not
written anywhere else (a screen names a console only for a default or a special case, e.g. the
NDS help line in the text boxes dialog). Adding a console is one new file there plus its entry in `desktop/files.ts`.

**Settings per console:** `settings.consoles[id] = { keys, pad, ocrScale }` holds only what the
user changed; `consoleSettings()` lays it over the defaults. Bindings saved before 0.3 (GBA buttons
in the global `settings.keys` / `settings.pad`) are still read for GBA. Keyboard keys for panel
actions (Read text, Pause, Fast-forward, …) are global; gamepad buttons, including those three,
are per console because the pads differ.

```ts
interface EmuCore {
  loadRom(files: GameFile[], sram?: Uint8Array | null): Promise<void>; // files[0] boots
  setKeys(mask: number): void;              // bit i = ConsoleDef.buttons[i]
  pause(): void; resume(): void; setSpeed(x: number): void; setVolume(v: number): void;
  frame(): ImageData;                        // current picture at ConsoleDef.size
  frames(): number;                          // frames drawn so far; Play shows the change per second
  readSram(): Uint8Array; onSramChange(cb: () => void): void;
  saveState(): Promise<Uint8Array>; loadState(b: Uint8Array): Promise<void>;
}
```

Two implementations:
- **`emu/index.ts`: mGBA** (`@thenick775/mgba-wasm`) for GBA. One emulator for the app's lifetime;
  `loadRom` swaps games in place.
- **`emu/retro.ts`: the libretro adapter** for NDS (DeSmuME), PS1 (PCSX-ReARMed) and PSP (PPSSPP).
  Each core is RetroArch compiled to WebAssembly with one libretro core, as built by EmulatorJS
  (`npm run setup:cores` puts them in `app/public/cores/`; `tech-stack.md` §11 has the measurements).
  The adapter loads the core's Emscripten module itself and calls its exported functions: buttons
  (`simulate_input`), main loop on/off (pause), fast-forward and slow motion, save state, and the
  Emscripten file system for the game's files and saves. What it has to work around:
  - RetroArch sets its picture to the canvas's **CSS size**, so the canvas keeps the console's size
    in CSS pixels and `Play.tsx` enlarges it with a CSS transform. Any other CSS size would change
    the frame and break the text-box coordinates.
  - Both cores get a `webgl2` context created first with `preserveDrawingBuffer`, so `frame()` can
    copy the canvas at any time, also while paused.
  - RetroArch's keyboard handling is switched off, or it would take every key typed in the panel.
  - NDS touch: mouse events on the canvas are re-sent with their position scaled back to console
    pixels (the core reads positions in unscaled canvas pixels).
  - NDS screens arranged by the player (`ui/play/Screens.tsx`, `RomMeta.screens`): the core still draws
    one 256×384 canvas, and capture, OCR, text boxes and save states read it as before. The canvas is
    only hidden (`visibility: hidden`); one small canvas per screen copies its part every animation
    frame, placed by `placeScreen` (`ui/play/logic.ts`). A pointer on a copy is sent to the core's
    canvas as a mouse event at the same point of the frame. A game without a layout takes none of this.
  - Sound goes straight to the core's audio context; the adapter puts a gain node in between.
  - The game's own save: a file (`.dsv`, `.srm`) or, for PSP, a folder packed into one blob. The
    core does not say when it changes, so the adapter compares it every 5 seconds.
  - A whole disc image is written into the core's in-memory file system (no second copy is kept).
  - PSP runs on PPSSPP's **software renderer** (core option `ppsspp_backend = none`, set in
    `consoles/psp.ts`). With the hardware renderer this build emulates on a second thread and
    loses part of the sound on the way to the main thread (`tech-stack.md` §11).

**Frames per second:** `EmuCore.frames()` counts drawn frames (mGBA: its frame-ended callback;
libretro: RetroArch's frame count). `Play.tsx` shows the change per second in the bottom bar, as
page text, never drawn into the game picture (the OCR reads that).

Game bytes come from `platform.readRom` in ranges (`consoles/files.ts`); the game's save and the
save states are written back with `platform.writeSave`.

**Pause** is one more reason in `Play.tsx`'s `halted` value (next to an open dialog and
pause-on-read): a play-bar button, the key in `settings.keys.pause` (default `P`) and the pad
button in the console's `pad.pause`. Only those resume the game. Reading the text box works while
paused, because `frame()` does.

### 3.2 Text boxes (`app/src/capture/`)
- **Regions** per game, in the console's frame space (`ConsoleDef.size`): `dialogue` (required), `speaker` (optional name tag,
  as in the reference), plus a "whole screen" preset (see *Wide boxes* below). An optional `ignore`
  rectangle masks the blinking ▼ arrow; in a wide box, text lines centred in it are left out.
- **TextWatcher** (every ~100 ms): hash each region's text mask; when the hash is unchanged for
  5 checks (~500 ms) **and** differs from the last text read, the text has settled → run OCR.
  Typewriter text is therefore read only once finished. **Space** (Read now) skips the check.
  (5, not 3: Gyakuten Saiban pauses 170–350 ms at punctuation. If a box is still read in two
  parts, the second read replaces the first.)
- **Wide boxes** (`ocr/read.ts`, 2026-12-07): a dialogue box over half the frame or more (`isWide`: the
  Whole screen preset, one whole NDS screen) is not read as one text box. One threshold over a whole
  screen loses the text (Breath of Fire IV, PS1: every engine read nothing), and its mask changes
  with the scenery, so it never settled. Instead, as GameSentenceMiner does, MeikiOCR's line
  detector runs on the frame's own colours (`MeikiEngine.detect`, through `getFinder`, whichever
  engine is chosen), and only the found lines are thresholded and read (`findLines`; `inkOf` takes
  the lines and leaves every other pixel out). Lines get 2 px of padding plus half a line height to
  the right (the detector's box ended before a trailing `‥！`) and grow outwards to a 4 px grid
  (scenery moving elsewhere shifts the boxes by a pixel, which changed the read: 姉, then 妹).
  A second, zoomed-in detector pass was tried and found fewer lines. The Line's image and
  `frameHash` are of the found lines.
  The watcher compares such a box by its text (`wideKey`: the letters MeikiOCR reads in the found
  lines, every 250 ms, settled after 3 equal checks; an empty key is never read). To run the models
  as little as possible it remembers the last frame it looked at: an equal frame runs nothing, lines
  with the same ink run only the detector, and once settled the detector runs on every 4th check
  unless the found lines' pixels changed. A key within a fifth of the last one's characters, and
  not the last one grown longer, counts as the same text read differently and keeps the old key.
  Renderer CPU on Breath of Fire IV (one core = 100 %, MeikiOCR): bottom box 51 %; whole screen
  215 % when every check read the lines, 150 % with the detector on every check, 73 % as built,
  4 % paused. A marked box is still faster and more exact; the dialogs say so when the box is wide.
- **Marked boxes that read nothing** are searched the same way before the read gives up (a portrait
  or frame inside the box spoils the threshold). They are not searched first: on the smoke frames
  that was no better (MeikiOCR 1.4 % against 0.9 %), and the detector misses some lines (NDS
  Gyakuten Saiban's light-blue text). A box with a portrait that reads as *wrong* text is not caught:
  draw the box around the text only, or use Whole screen.
- **Near-equal reads:** `mergeRead` takes a read within a fifth of the last line's characters
  (`ocr/cer.ts` `alike`) as that line read again, since a searched box has no stable hash.
- **Preprocess** (measured on 10 smoke frames, 2026-11-28): crop at 1× (upscaling made Tesseract
  worse: 39 % error at 4×, 14 % at 1×), grey = the brightest of R, G, B (luma hid the green text),
  three-level Otsu (the text box is see-through), text dark on white, white border of 10 px.
  Drop-shadowed text (FF6, SMT2: light glyph, dark shadow one pixel right and down) takes the class
  that sits up-left of the other; before 2026-12-01 the shadow was taken and these games read nothing.
  To be re-tuned on the user's test frames.
  **Upscale:** Settings → Text boxes → *Enlarge text before reading* (1× to 4×, per console,
  `ConsoleSettings.ocrScale`) is passed from `useReader` through `readText` to `preprocess`. The
  default is 1× for every console, because enlarging did not beat 1× on anything measured so far
  (2026-12-03, character error rate at 1× / 2× / 3×; few frames, so a first look only):

  | Frames | MeikiOCR | Tesseract |
  |---|---|---|
  | GBA, 10 smoke frames | 0.9 / 2.3 / 1.4 % | 8.4 / 23 / 39 % (4×) |
  | NDS Gyakuten Saiban, 6 frames | 27 / 28 / 29 % | 32 / 45 / 53 % |
  | PSP Final Fantasy IV, 2 text screens | 3.9 / 3.9 / 5.9 % and 1.6 / 2.4 / 1.6 % | 5.9 / 14 / 23 % and 4.8 / 11 / 13 % |

  The NDS rate is high for two reasons that are not the enlargement: one line of light-blue
  "thought" text was not found at all, and the reference text used `・・・` where the engine writes
  `……`; four of the six lines were read without an error. A smoother enlargement (bilinear on the
  text mask) was tried and was no better. The setting stays for fonts smaller than the ones measured.
- A read produces a **Line** `{ id, romId, at, speaker?, text, frameHash, image? }`; the frame crop
  is kept as a small PNG blob so cards can show the original screen.
- **Test frames (dev tool):** Settings → Text boxes → *Save test frame* stores the full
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
| `roms` | GBA: SHA-1 of the file. Other consoles: SHA-1 of the first MiB (a disc: of its first track) + `-` + size | `system` (missing = GBA), file name (relative to the console's folder), title, addedAt, lastPlayedAt, playMs, `regions` (the boxes read now), `boxSets[]` + `boxSet` (named regions, Next region cycles them; `regions` is a copy of the active one), `screens[]` (NDS: where the player put each screen), `names[]`, `shot` (PNG of the last frame, for the home screen). Game bytes stay in the games folders |
| `history` | `romId/at` | Line (see §3.2); keep the last ~500 per ROM |
| `vocab` | `id` (indexes: `nextReviewAt`, `term`, `romId`) | Card |
| `reviewLog` | `id` | cardId, at, grade, durationMs, state before/after (stats and undo) |
| `settings` | `"settings"` | one JSON object |
| `dict` | entry id / kanji literal | JMdict and KANJIDIC data, plus lookup indexes |
| `glyphs` *(optional)* | `romId/cellHash` | character |

**Files:** games are in `GBA/`, `NDS/`, `PS1/`, `PSP/` (directly, or one folder below; a PlayStation
game is its `.cue` with the `.bin` tracks beside it). Each console folder has its own `saves/`:
the game's own save is `<game>.sav` and save states are `<game>.state<N>` (0 = autosave, 1–3 =
slots), named after the game file without its folder and ending. For GBA the `.sav` is the plain
battery save other emulators read; for NDS it is DeSmuME's `.dsv` content, for PS1 a memory card
image, for PSP the packed save folder. All are read and written through `window.platform`.

**Backup:** Settings → Data exports every store except `dict` as one JSON file and imports it back.
This protects against losing IndexedDB if the local address ever changes. Flashcards exist only
inside the app: there is no Anki or other export.

## 4. Flows

**Read text:** TextWatcher settles → (wide box: find the text lines) → preprocess → OCR → Line (editable) → tokenize → dictionary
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
  src/consoles/ emu/ capture/ ocr/ nlp/ dict/ study/ voice/ store/ platform/ ui/
  src/devlog.ts            what changed per version (the "What's new" dialog)
  src/nlp/grammar/grammar-rules.json
  public/dict/             kuromoji dictionary files
  public/dict-data/        built JMdict/KANJIDIC index files + licence notice
  public/tesseract/        worker, core, jpn data (bundled)
  public/ocr-models/       manga-ocr and MeikiOCR models (downloaded by setup:ocr, not committed)
  public/cores/            NDS, PS1 and PSP cores (downloaded by setup:cores, not committed)
  dev/                     manual test pages (capture, core, panel, study, ocr-manga, ocr-meiki)
scripts/build-dict.ts      jmdict-simplified JSON → compact index files
scripts/setup-ocr.ts       Tesseract files + pinned OCR models → app/public/
scripts/setup-cores.ts     pinned NDS, PS1 and PSP cores → app/public/cores/ (needs 7z)
scripts/ocr-score.ts       run an OCR engine over test/frames, print character error rate
test/frames/<game>/        NN.png (240×160 frame) + NN.txt (correct text) + region.json
GBA/ NDS/ PS1/ PSP/        your games and saves (git-ignored, never shipped)
release/                   AppImage build output (git-ignored)
docs/  bundles/
```

## 6. Testing

- **OCR score** (`scripts/ocr-score.ts`): per frame, crop with `region.json`, preprocess, run the
  engine, compare with `NN.txt`; print character error rate per frame and overall. Run it for
  each engine on the same frames (`npm run ocr:score -- <game> <tesseract|manga-ocr|meiki> [upscale]`).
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

## 9. Still planned (not built)

0.3.0 built the pause control, the NDS, PS1 and PSP consoles and the new home screen. What is left:

- **SNES.** One more `ConsoleDef` and one more libretro core behind `emu/retro.ts`
  (`tech-stack.md` §11). No core has been run yet.
- **PSP save states.** The PPSSPP build fails when asked for a state (`tech-stack.md` §11). Until
  a build works, `ConsoleDef.states` is false for PSP.
- **Analog sticks** (PS1, PSP). Only the digital buttons are mapped; the left stick of the gamepad
  acts as the D-pad.
- **NDS screen layout.** Both screens are always shown stacked; side by side or one screen larger
  is not built.
- **Options per core** (PSP internal resolution, PS1 enhancements). `settings.consoles[id]` and
  `ConsoleDef` are where they would go; none has a user yet. A higher PSP render size would also
  change the frame size the text boxes are measured in.
- **Play screen redesign.** Only the home screen, the Pause button and the "Paused" overlay follow
  the Figma draft. `contracts.ts` (Settings) and `ui/shared.tsx` stay the shared contract, and the
  panel text must stay real selectable text, not inside buttons, or Yomitan stops scanning it.
- **Test frames per console.** `test/frames/` holds GBA frames only; NDS and PSP were spot-checked
  with a few throw-away frames (§3.2), PS1 not at all.
