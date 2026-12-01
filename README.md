# EmuGengo

**Learn Japanese by playing Japanese retro games.**

EmuGengo is a desktop app that runs an emulator next to a reading panel. When a dialogue box
finishes drawing, the app reads it with OCR and shows each line as words with furigana and a
short English meaning. Click a word to study it, turn it into a flashcard, and quiz yourself on
the words you met in your own games.

Everything after the game picture (OCR, dictionary, flashcards, quiz) works the same whatever
console drew it. **Game Boy Advance** is supported today; **Super Famicom (SNES)**, **Nintendo DS**,
**PlayStation** and **PSP** are next (see [Roadmap](#roadmap)).

It runs fully offline. There is no AI model, no server, no account and no GPU requirement.

| Console | Status |
|---|---|
| Game Boy Advance | Supported (mGBA) |
| Super Famicom / SNES | Planned, next |
| Nintendo DS | Planned |
| PlayStation | Planned |
| PSP | Planned |

## Features

**Play**
- The emulator runs inside the app (mGBA as WebAssembly for GBA today), with keyboard and gamepad
  support, fast-forward, save states and saves kept as real files
- A library of the games in your ROM folder (`GBA/` today), with play time per game
- **Continue** where you left off, or **Start over** from power-on (your in-game save and save
  slots are kept)
- Tested with Gyakuten Saiban, Final Fantasy VI Advance and Mother 3

**Read the game's text**
- Mark the dialogue box (and the speaker-name box) once per game
- The text is read automatically when it finishes drawing, or when you press **Space**
- Three OCR engines you can switch while playing: **MeikiOCR**, **manga-ocr** and **Tesseract**,
  all running inside the app (ONNX Runtime and WebAssembly, no Python)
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

Run `npm run ocr:score -- <game> <engine>` to measure an engine on your own frames in `test/frames/`.

## Getting started

Linux only for now. Requires Node 26.

```sh
npm install
npm run fetch:yomitan   # once: downloads the pinned Yomitan build (GPL, kept outside the repo)
npm run build:dict      # once: builds the JMdict, KANJIDIC and kuromoji data
npm run setup:ocr       # once: Tesseract data and the OCR models (about 143 MB)
npm run dev             # run in development
```

Put your own legally dumped `.gba` files in `GBA/` (other consoles will get their own folders when
they are added). No games or BIOS files are included.

Other commands:

```sh
npm run build && npm start   # production build
npm run dist                 # AppImage in release/
npm test                     # unit tests (vitest)
npm run typecheck
```

## Controls

Default bindings for GBA:

| GBA | Keyboard | Gamepad |
|---|---|---|
| D-pad | Arrow keys | D-pad / left stick |
| A / B | Z / X | South / East |
| L / R | A / S | LB / RB |
| Start / Select | Enter / `\` | Start / Back |
| Read text | Space | Y |
| Fast-forward (hold) | Tab | RT |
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

- **More consoles**, easiest first: Super Famicom / SNES, then Nintendo DS (two screens), PlayStation,
  and PSP. The emulator cores will be bundled with the app, never downloaded at run time; no BIOS or
  games are shipped.
- Pause control (button, key and pad button)
- A UX revamp

## Limits

- A dictionary cannot pick the sense that fits a particular line: the most likely meaning is shown
  first, with the other meanings one click away. There is no whole-sentence translation.
- No Anki export; flashcards live inside the app.
- OCR depends on the game's font and text box; mark the box tightly and check it with Test read.
