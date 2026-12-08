# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

EmuGengo: a local, offline Japanese text reader for GBA, NDS, PS1 and PSP games. Electron desktop app
(Linux only for now): emulator cores in the window, OCR of the game's text boxes, a text panel with dictionary help, FSRS flashcards and a
quiz, plus Yomitan loaded inside the window. No LLM, no backend, no network requests, no Anki export.

Branch `testing` holds the newest work and builds as "EmuGengo Testing" (`productName` in `package.json`);
`main` is the last stable state. Decisions, status and open questions: [docs/project_brief.md](docs/project_brief.md).

## Commands

```sh
npm run fetch:yomitan   # one-time: pinned Yomitan build → <userData>/yomitan (not committed, GPL)
npm run build:dict      # one-time: JMdict/KANJIDIC → app/public/dict-data/, kuromoji dict → app/public/dict/
npm run setup:ocr       # Tesseract files → app/public/tesseract/, OCR models (143 MB, once) → app/public/ocr-models/ (also run by build)
npm run setup:cores     # NDS/PS1/PSP cores (50 MB, once, needs 7z) → app/public/cores/ (also run by build)
npm run dev             # tsc the shell, then Electron with --dev (starts Vite in-process)
npm run build && npm start
npm run typecheck       # renderer + scripts, then desktop/ (two tsconfigs)
npm test                # vitest run
npx vitest run app/src/study/quiz.test.ts      # one file
npx vitest run -t "distractors"                # by test name
npm run ocr:score -- smoke tesseract [scale]   # CER over test/frames/<game>/; engines: tesseract, manga-ocr, meiki; scale = OCR upscale 1-4
npm run dist            # build + AppImage → release/ (name comes from productName in package.json)
```

Node 26 runs the `.ts` scripts directly (type stripping): imports use `.ts` extensions and
`desktop/` is `erasableSyntaxOnly` (no enums, namespaces or parameter properties).

## Architecture

Full design: [docs/architecture.md](docs/architecture.md) (components, stores, flows),
[docs/design.md](docs/design.md) (UI), [docs/tech-stack.md](docs/tech-stack.md) (pinned versions and why),
[docs/yomitan-in-desktop-app.md](docs/yomitan-in-desktop-app.md). `docs/later/` is parked, older plans
(LLM era, Rust/Tauri): not current. When behaviour changes, update the matching doc in the same change.

- **`desktop/`** — Electron main process. `serve.ts` serves the renderer on the **fixed origin
  `http://127.0.0.1:38417`** (`APP_PORT`); IndexedDB and Yomitan data are tied to that origin, so never
  change the port. Pages must be cross-origin isolated (COOP/COEP) because mGBA's threads need
  SharedArrayBuffer; `serve.ts` and `app/vite.config.ts` must send the same headers. `preload.cjs`
  and `yomitan-shim.cjs` stay CommonJS (Electron preloads).
- **`desktop/files.ts`** — disk side of `window.platform`. Names from the page are untrusted: console id,
  then at most two path parts, each a bare name, with an allowed ending. Its console table (folders,
  endings) must match `app/src/consoles/` (a test compares them). Games are read in ranges ≤ 64 MiB.
- **`app/`** — Vite + React renderer. Emulator, capture, OCR, tokenizer, dictionary, study logic all
  run here. It reaches the shell **only** through `window.platform` (`app/src/platform/`), which has a
  browser fallback so the renderer also runs in a plain browser.
- **`app/src/consoles/`** — the console registry: one `ConsoleDef` per console (frame size, buttons,
  default keys/pad, file endings, how to find id/title and the files to load, `createCore`). Screens read
  `consoleOf(rom)` and `consoleSettings(settings, id)`; sizes, buttons and file rules are written nowhere
  else. Per-console user settings live in `settings.consoles[id]` (`keys`, `pad`, `ocrScale`).
- **`app/src/emu/`** — `index.ts` is mGBA (GBA); `retro.ts` is the one adapter for the libretro cores
  (DeSmuME, PCSX-ReARMed, PPSSPP: RetroArch wasm built by EmulatorJS, driven directly, GPL). Rules it
  depends on: the canvas keeps the console's size in CSS pixels and is enlarged with a CSS transform
  (RetroArch renders at the CSS size); one game per page, so leaving such a game reloads the window;
  PSP has no save states (`ConsoleDef.states`). Measurements: `docs/tech-stack.md` §11.
- **`app/src/contracts.ts`** — shared types for every module (EmuCore, ConsoleDef, Platform, Line, Card,
  Settings, …). Code against it. `contracts.ts` and `app/src/ui/shared.tsx` are marked "do not edit" for
  sub-agents; changes there go through the orchestrating session.
- **Pipeline:** emulator frame → `capture/watcher.ts` (region hash unchanged for 5 checks and new →
  settled) → `capture/preprocess.ts` (crop at the console's `ocrScale`, default 1×, max-of-RGB grey,
  3-level Otsu, dark-on-white) →
  `ocr/` (engine picked in game: Tesseract, manga-ocr or MeikiOCR; `engines.ts` is the registry, `ort.ts`
  the one shared ONNX Runtime setup) → Line → `nlp/` (kuromoji + wanakana, furigana alignment, grammar rules
  in `nlp/grammar/grammar-rules.json`) → `dict/` (JMdict in IndexedDB, POS-ranked lookup) → panel.
  A dialogue box over half the frame (Whole screen) is not one text box: `ocr/read.ts` finds the text
  lines with MeikiOCR's detector first, reads only those, and the watcher compares its text, not a hash.
- **Study:** `study/` — cards (dedup by normalized term), `ts-fsrs` scheduling, rule-based quiz
  distractors. Quiz answers update counters only, not FSRS state (deliberate).
- **Storage:** games and saves are real files in `GBA/`, `NDS/`, `PS1/`, `PSP/` and their `saves/`
  (PS1 BIOS in `PS1/BIOS/`; all git-ignored, never commit); everything else is IndexedDB (`store/`). Backup = JSON export of every store except `dict`.
- **`app/dev/*.html`** — manual test pages (capture, core, panel, study, ocr-manga, ocr-meiki) served by the
  dev server; not part of the app.
- **`bundles/`** — the reference site's client code, for study only; git-ignored, never copy from it
  into the app. UI wording and visual identity are our own.

## Running and driving the app for verification

- `GAMES_DIR=<folder>` overrides the folder that holds `GBA/`, `NDS/`, `PS1/`, `PSP/`; point tests at a
  scratch folder (symlink the games into it) so saves never land in the real `saves/` folders.
- The real profile `~/.config/gba-text-reader/` has Yomitan and its dictionary; every build (dev, `npm start`,
  the AppImage) is pinned to it in `desktop/main.ts`. A scratch `--user-data-dir` still wins, but gets a
  different extension id with no dictionary.
- The AppImage keeps the four console folders next to its own file (`GAMES_DIR` still overrides).
- Drive with `npx electron . --user-data-dir=<scratch> --remote-debugging-port=9333` (after
  `npm run build`) and CDP. The real profile holds the user's cards: never clear its storage, and do not
  read text or change settings in it during a test. Close via `window.close()` / `Browser.close`, not
  `pkill -f electron` (it matches the calling shell).
- The app holds a single-instance lock and the fixed port, and the user often has it open: check
  `ss -ltnp | grep 38417` first. If it is busy, do not kill it; test in browser mode on another port
  (`npx vite --config app/vite.config.ts --port 38424 --strictPort`, open that URL with Electron on a
  scratch profile, load the ROM through the library's file input). `npm run build` empties `dist/` under
  a running `npm start`, so tell the user to restart it. Parallel runs need separate Vite ports.
- The user's launcher (`~/.local/share/applications/emugengo-testing.desktop`) starts
  `EmuGengo Testing.AppImage` in the repo root; after `npm run dist`, copy `release/*.AppImage` over it.

## Releasing a version

Bump `version` in `package.json` and add an entry at the top of `app/src/devlog.ts` (a test checks they
match; the app shows the list under the version badge as "What's new").

## Planned next (not built)

Scope and open questions: [docs/project_brief.md](docs/project_brief.md) → *Next update*; code notes:
[docs/architecture.md](docs/architecture.md) §9; screens: [docs/design.md](docs/design.md) §9.

1. **SNES** — one more `ConsoleDef` and libretro core. No core has been chosen or run: test it under the
   app's COOP/COEP headers first, check its licence, pin it in `scripts/setup-cores.ts`.
2. **PSP save states** — the current PPSSPP build fails on them; try a newer build before anything else.
3. **Play screen redesign** — only Home, the Pause button and the "Paused" overlay follow the Figma
   draft so far; ask the user what the rest covers before changing screens.

Cores are bundled, never fetched at run time; no BIOS or games are shipped.
