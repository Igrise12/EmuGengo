# EmuGengo

**Learn Japanese by playing Japanese retro games.**

EmuGengo is a desktop app that runs an emulator next to a reading panel. When a dialogue box
finishes drawing, the app reads it with OCR and shows each line as words with furigana and a
short English meaning. Click a word to study it, turn it into a flashcard, and quiz yourself on
the words you met in your own games.

Everything after the game picture (OCR, dictionary, flashcards, quiz) works the same whatever
console drew it. **Game Boy Advance**, **Nintendo DS**, **PlayStation** and **PSP** games run today;
**Super Famicom (SNES)** is next (see [Roadmap](#roadmap)).

It runs fully offline. There is no AI model, no server, no account and no GPU requirement.

| Console | Status |
|---|---|
| Game Boy Advance | Supported (mGBA) |
| Nintendo DS | Supported (DeSmuME); both screens, touch with the mouse |
| PlayStation | Supported (PCSX-ReARMed); use the BIOS of your own console (without one the core's built-in replacement runs fewer games) |
| PSP | Supported (PPSSPP), without save states for now: save inside the game |
| Super Famicom / SNES | Planned, next |

## Features

**Play**
- The emulators run inside the app as WebAssembly, with keyboard and gamepad support, **pause**,
  fast-forward, save states and saves kept as real files
- A home screen with the games in your games folder, by console, with the last screenshot, the line
  you stopped on and the play time per game
- **Continue** where you left off, or **Start over** from power-on (your in-game save and save
  slots are kept)
- Tested with Gyakuten Saiban, Final Fantasy VI Advance and Mother 3 (GBA); Gyakuten Saiban and
  Dragon Quest VI (NDS); Final Fantasy VII, Breath of Fire IV and Tokimeki Memorial (PS1);
  Final Fantasy IV and Sakura Taisen 1 & 2 (PSP)

**Read the game's text**
- Mark the dialogue box (and the speaker-name box) once per game
- The text is read automatically when it finishes drawing, or when you press **Space**
- Three OCR engines you can switch while playing: **MeikiOCR**, **manga-ocr** and **Tesseract**,
  all running inside the app (ONNX Runtime and WebAssembly, no Python)
- An **enlarge before reading** setting per console (1× to 4×) for small text
- Line history: step back and forward through earlier lines

**Understand it**
- Each line is split into words (kuromoji) with **furigana** over the kanji and a gloss from **JMdict**
- Hover a word for a grammar hint; click it for a word card with **Meaning**, **Grammar** and **Characters** (KANJIDIC) tabs
- Mark words **Learning / Known / Ignored**; Known words stop getting help
- Sentence tools: read aloud with the system voice, copy, fix the OCR text, save with a screenshot
- **Yomitan** runs inside the window: Shift+hover any word to use your own Yomitan dictionaries
- Furigana and Words switches turn the reading aids off when you want a challenge

**Remember it**
- Flashcards with **FSRS** spaced repetition (Again / Hard / Good / Easy), a daily new-card limit, notes, suspend, sort and filter
- Quiz: vocabulary, expression and listening questions, built from your own words, with rule-based wrong answers
- Backup and restore everything as one JSON file

## OCR accuracy

Characters read wrong on the current test frames (Gyakuten Saiban):

| Engine | Characters wrong |
|---|---|
| MeikiOCR | 0.9 % |
| Tesseract | 8.4 % |
| manga-ocr | 9.3 % |

Run `npm run ocr:score -- <game> <engine> [enlarge 1-4]` to measure an engine on your own frames in `test/frames/`.

## Getting started

Linux only for now. Requires Node 26, and `7z` for unpacking the emulator cores.

```sh
npm install
npm run fetch:yomitan   # once: downloads the pinned Yomitan build (GPL, kept outside the repo)
npm run build:dict      # once: builds the JMdict, KANJIDIC and kuromoji data
npm run setup:ocr       # once: Tesseract data and the OCR models (about 143 MB)
npm run setup:cores     # once: the NDS, PS1 and PSP emulator cores (about 50 MB, GPL, kept outside the repo)
npm run dev             # run in development
```

Put your own legally dumped games in the console's folder. No games or BIOS files are included.

| Folder | Files |
|---|---|
| `GBA/` | `.gba` |
| `NDS/` | `.nds` |
| `PS1/` | one folder per game with its `.cue` and `.bin` files; the BIOS of your own console in `PS1/BIOS/` (for example `SCPH1001.BIN`) |
| `PSP/` | `.iso` or `.cso` |

A game may sit directly in the folder or one folder below it. Saves go to `saves/` inside each
console's folder. `GAMES_DIR=<folder>` points the app at another folder holding the four.

Other commands:

```sh
npm run build && npm start   # production build
npm run dist                 # AppImage in release/
npm test                     # unit tests (vitest)
npm run typecheck
```

## Controls

Default bindings for GBA. Each console has its own bindings (on PlayStation and PSP, ○ and ✕ take
the keys and pad buttons of A and B):

| GBA | Keyboard | Gamepad |
|---|---|---|
| D-pad | Arrow keys | D-pad / left stick |
| A / B | Z / X | South / East |
| L / R | A / S | LB / RB |
| Start / Select | Enter / `\` | Start / Back |
| Read text | Space | Y |
| Fast-forward (hold) | Tab | RT |
| Pause / resume | P | X |
| Older / newer line | B / N | |
| Play line voice | V | |

All bindings can be changed in Settings.

## How it works

```
emulator frame → text box settles → crop + threshold → OCR → kuromoji + furigana → JMdict → panel
                                                                                   ↘ flashcards (FSRS) / quiz
```

- **Shell:** Electron 44 serves the app on a fixed local address; Yomitan is loaded as an unmodified extension.
- **App:** Vite + React + TypeScript. The emulator, capture, OCR, tokenizer, dictionary and study
  logic all run in the renderer; data is kept in IndexedDB.

Design documents: [architecture](docs/architecture.md), [UI design](docs/design.md),
[tech stack](docs/tech-stack.md), [project brief](docs/project_brief.md).

## Roadmap

- **Super Famicom / SNES**
- Save states for PSP
- A redesign of the play screen (the home screen is done)

## Limits

- A dictionary cannot pick the sense that fits a particular line: the most likely meaning is shown
  first, with the other meanings one click away. There is no whole-sentence translation.
- No Anki export; flashcards live inside the app.
- OCR depends on the game's font and text box; mark the box tightly and check it with Test read.
  The engines were tuned on one GBA game; NDS and PSP text was only spot-checked (MeikiOCR read it
  best), PS1 text not at all. Enlarging the text before reading did not help on the frames measured.
- Leaving an NDS, PS1 or PSP game reloads the window (the emulator core can load one game per start).
- A PlayStation or PSP disc is held in memory while it runs: a 1.8 GB PSP game needs about 2.2 GB.
