# Tech Stack — EmuGengo

> Updated 2026-11-28 (fourth update): **TypeScript + Electron desktop app.** Rust (Tauri) was
> researched and set aside; that snapshot is in [`later/rust-tauri/`](later/rust-tauri/). Versions
> were checked on npm and GitHub on 2026-11-28; the lockfile pins exact versions. Evidence for the
> Yomitan part is in [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md).
> Updated 2026-11-30: OCR engines measured (§6), AppImage packaging, candidates for the next update (§11).

**This machine:** CachyOS on **Wayland**, RTX 4060, Node 26. No GPU is needed by the app. Electron
downloads its own Chromium (about 100 MB). **Linux only for now.**

## Summary

| Layer | Pick | Why |
|---|---|---|
| Language | **TypeScript 7** for everything (main process, preload, renderer, scripts) | One language; every library we need exists and is proven |
| Desktop shell | **Electron 44.x**, with Node's built-in `http` for a local static server | Chromium, so **Yomitan loads inside the window**; filesystem access for `GBA/` |
| Lookup tool | **Yomitan** (unmodified Chrome build, pinned release) loaded as an extension | You already use it; works on the panel text |
| Renderer | Vite 8 + React 19 | Plain web app inside the shell |
| Emulator | mGBA WASM (`@thenick775/mgba-wasm`) | Accurate core, save states |
| OCR | `tesseract.js` 7 + Japanese data, plus manga-ocr and MeikiOCR on `onnxruntime-web`; switchable in game | Offline once set up; MeikiOCR reads the pixel font best |
| Tokenizer | `kuromoji` | Words, readings, part of speech, conjugation |
| Kana | `wanakana` | Katakana → hiragana / romaji |
| Dictionary | **JMdict + KANJIDIC** (`jmdict-simplified` JSON), in IndexedDB | Glosses, word card, flashcards |
| Grammar hints | Our rules table (JSON) | Deterministic |
| Flashcards | `ts-fsrs` | FSRS, as in the reference |
| Quiz | Our own generator | Rule-based distractors |
| Voice | `speechSynthesis` (`ja-JP`) | No install, no key (needs a Japanese system voice on Linux; to verify) |
| Storage | ROMs and saves as files in `GBA/`; everything else in IndexedDB | Real files for the game, simple storage for the rest |
| Tests | Vitest 5 | OCR scorer, furigana, FSRS wrapper, quiz generator |

## 1. Packages

| Package | Version | Licence | Use |
|---|---|---|---|
| `electron` | 44.11.6 (npm tag `44-x-y`; the reference PR verified 44.7.0; latest is 45.5.0, untested with Yomitan) | MIT | Desktop shell |
| `electron-builder` | 26.18.0 | MIT | AppImage build (`npm run dist`) |
| `vite` | 8.3.8 | MIT | Renderer dev server and build |
| `@vitejs/plugin-react` | 6.3.0 | MIT | React refresh |
| `react`, `react-dom` | 19.3.1 | MIT | UI |
| `typescript` | 7.0.2 | Apache-2.0 | Type checking and compiling the shell |
| `@thenick775/mgba-wasm` | 2.6.0 | **MPL-2.0** | GBA emulator core |
| `tesseract.js` | 7.0.0 | Apache-2.0 | OCR engine |
| `@tesseract.js-data/jpn` | 1.0.0 | MIT (as listed on npm) | Japanese OCR data, bundled as an app resource |
| `onnxruntime-web` | 1.31.0-dev.20260914-8d85527a0 | MIT | Runs the two ONNX OCR engines (WASM, in its own worker) |
| manga-ocr model *(downloaded, not npm)* | `onnx-community/manga-ocr-base-ONNX` @ f902340, vocabulary from `kha-white/manga-ocr-base` | Apache-2.0 | OCR engine |
| MeikiOCR models *(downloaded, not npm)* | `rtr46/meiki.text.detect.v0` @ a9cffa4, `rtr46/meiki.txt.recognition.v0` @ a28cf58 | **LGPL-3.0** (model cards; the code repo is Apache-2.0) | OCR engine |
| `kuromoji` | 0.1.2 | Apache-2.0 | Tokenizer; dictionary files in `public/dict/` |
| `wanakana` | 5.3.1 | MIT | Kana conversion |
| `ts-fsrs` | 6.0.1 | MIT | Flashcard scheduling |
| `vitest` | 5.1.2 | MIT | Unit tests |

Built in, so no packages: Canvas 2D, Gamepad API, IndexedDB, Web Workers, `speechSynthesis`, and
Node's `http` and `fs` in the main process.

**Fallbacks:** emulator `gbajs` 1.1.2 (BSD-2-Clause, last published 2022); tokenizer
`@sglkc/kuromoji` 1.1.0 (Apache-2.0) if the original fights the Vite build.
**Not chosen:** `electron-vite` 6.0.0 (MIT) would simplify the build, but the shell is only four
small files, so plain `tsc` is enough.
**MPL-2.0 note:** mGBA WASM can be used in an app under another licence; modified mGBA files stay
MPL-2.0 with their source shared.

## 2. Yomitan (not an npm package)

- **What:** the `yomitan-chrome.zip` asset of a **pinned release** of
  [yomidevs/yomitan](https://github.com/yomidevs/yomitan). Latest seen: **26.11.10.0**
  (2026-11-10). The reference project verified 26.10.12.0 on Electron 44.7.0.
- **How:** `desktop/scripts/fetch-yomitan.ts` downloads the pinned zip, checks its SHA-256 and
  unzips it into `<userData>/yomitan`; the main process loads it with
  `session.extensions.loadExtension` on every launch. A small preload shim adds the missing
  `chrome.permissions`. Details, evidence and risks: `yomitan-in-desktop-app.md`.
- **Licence:** GPL-3.0. Do not commit the extension; fetch it at setup, keep its `LICENSE`, list it
  in About.
- **Not used:** the `yomitan-api` (Python + native messaging + a running browser).

## 3. Why not Rust (summary of the research)

The Rust (Tauri 2) route was researched in full and written up; it is kept in
`later/rust-tauri/`. The downgrades that decided it:

| Downgrade | Detail |
|---|---|
| **No Yomitan inside the window** | Tauri uses the system web view (WebKitGTK on Linux), not Chromium; no proven way to load Chrome extensions. Tauri's CEF runtime (`tauri-runtime-cef` 3.0.0-alpha.7) is alpha |
| No mature Rust GBA emulator crate | The workable route is mGBA's libretro core through the `retro-rs` crate: more code (frame streaming, audio, threads) and unproven here |
| Rust OCR crates are young | `ocrs` recognizes the Latin alphabet only; the others were not tested on Japanese |
| More code overall | A Rust core plus a web UI means two languages |

## 4. Rust can still come later, as a module

Not planned, but the shell leaves room (child process or native addon) if a measurement shows a
bottleneck:

- **Native mGBA** via libretro + `retro-rs` (Apache-2.0, 23 releases, updated 2026-11-10): frames
  and VRAM in native code, native audio. Only if the WASM core is too slow in Electron.
- **A Rust OCR engine** (`manga-ocr-rs` 1.0.0 and others, see the snapshot) as a sidecar process, if
  Tesseract misses the accuracy target. A Python sidecar (manga-ocr, PaddleOCR) is the other option.

## 5. Things to verify first (M0)

| Question | Why |
|---|---|
| Yomitan loads in Electron 44.x with the shim; Shift+hover popup works; an imported dictionary survives restart | The whole Yomitan plan rests on it |
| Do COOP/COEP headers (if mGBA WASM needs them) break Yomitan's popup iframe? | Untested anywhere I found |
| The Electron window runs well on **Wayland + NVIDIA** (it may default to XWayland) | Window and emulator smoothness |
| Reading pixels from the mGBA WASM canvas | The TextWatcher needs frames |
| `kuromoji` bundles under Vite 8 | Otherwise use the `@sglkc/kuromoji` fork |
| `tesseract.js` 7 option names for bundling worker/core/language paths | Needed to stay offline |
| Actual OCR accuracy on your game's font | The main project risk |
| JMdict "common" coverage of your test lines | Decides whether the full file is needed |
| `ts-fsrs` 6 API (scheduler creation, `repeat`, card shape) | Card storage depends on it |
| A Japanese voice exists for `speechSynthesis` in Electron on Linux (speech-dispatcher) | Play and Listening questions |

None of these was tested; they come from package metadata, the reference's code and one
third-party PR.

## 6. OCR: expectation and escalation

Published comparisons are indirect, so we measure our own frames (`scripts/ocr-score.ts`).
Measured 2026-11-30 on the 10 provisional smoke frames (214 characters, one game):

| Engine | Characters wrong | Per read | Notes |
|---|---|---|---|
| Tesseract (`jpn`) | 8.4 % | ~50 ms | The default |
| manga-ocr (quantized ONNX, 117 MB) | 9.3 % | ~500 ms | No better than Tesseract on this pixel font. Full precision (460 MB): 7.5 %, ~900 ms, not used |
| **MeikiOCR** (two ONNX models, 33 MB) | **0.9 %** | ~100 ms | Trained on game text. Settings tuned on these same frames, so the real rate is unknown |

All three run inside the renderer; the two ONNX engines share one `onnxruntime-web` in its own
worker. No Python or sidecar process was needed.

Preprocessing matters as much as the engine. Measured: crop at **1×** (upscaling made Tesseract
worse), brightest-channel grey, three-level threshold, dark text on white, 10 px border. Both ONNX
engines also read this black-on-white image better than the raw colour crop. MeikiOCR additionally
needs its detector input letterboxed, not stretched, and each line box widened by 2 px.

Still possible, not built:

| Step | Engine | Cost |
|---|---|---|
| a | **Per-game glyph table** (exact cell matching; learns from your text edits) | labeling work per game |
| b | **PaddleOCR**, or a Rust OCR engine as a sidecar (see §4) | a model download; build work |

The first game draws every character from one fixed bitmap font, so a glyph table would be exact
once labelled. Whether it is needed depends on MeikiOCR's rate on your own 20–30 frames.

## 7. Dictionary data (not an npm package)

- **Source:** the [`scriptin/jmdict-simplified`](https://github.com/scriptin/jmdict-simplified)
  releases: JMdict (English), a "common only" JMdict, and KANJIDIC as JSON. Releases are weekly;
  **pin one release** in `scripts/build-dict.ts` and show its version in About.
- **Licence:** JMdict and KANJIDIC belong to the Electronic Dictionary Research and Development
  Group (EDRDG) under **CC BY-SA 4.0**. Show attribution, ship the licence text, keep any
  modified dictionary data under the same licence. This summary comes from secondary sources;
  read the licence file in the release before shipping.
- **Size:** unknown. Start with "common only"; measure import time and IndexedDB size.
- **Format (verify against the pinned release):** words with `kanji[]`, `kana[]`, `sense[]` (each
  with `partOfSpeech[]` and `gloss[]`); kanji with `literal` and meanings/readings/stroke
  count/JLPT level.
- Yomitan keeps its **own** dictionary copies inside the extension; ours is separate. You use JMdict
  in Yomitan and we use JMdict (English) too, so glosses should be similar, though the wording may
  differ (not compared).

## 8. Grammar and quiz data (no model)

- kuromoji (IPADIC) supplies part of speech, base form, conjugation type and form.
- We author the label maps (Japanese → English), `grammar-rules.json` (~100 patterns with JLPT
  level) and the quiz rules. Write rule text ourselves.
- Quiz sound-alike and look-alike candidates come from the dictionary (shared readings, shared
  kanji) and an edit-distance function on kana (a few lines, no package).

## 9. Dev and run

```bash
npm install
npm run fetch:yomitan   # pinned Yomitan zip → <userData>/yomitan (checks SHA-256)
npm run build:dict      # one time: pinned jmdict-simplified JSON → public/dict-data/
npm run setup:ocr       # Tesseract files → public/tesseract/, OCR models (143 MB download, once) → public/ocr-models/ (build runs it too)
npm run dev             # Vite dev server on the fixed port + Electron window
npm run build           # renderer → dist/, shell → desktop/dist/
npm start               # Electron serving dist/ on the fixed port
npm run ocr:score       # OCR accuracy on test/frames: -- <game> <tesseract|manga-ocr|meiki>
npm test                # Vitest
npm run dist            # AppImage (electron-builder) → release/
```
Put your ROMs in `GBA/` (git-ignored; never shipped).

## 10. Not used, on purpose

| Skipped | Reason |
|---|---|
| Rust + Tauri | Researched; no Yomitan in the window, thin emulator and OCR options (see §3 and `later/rust-tauri/`) |
| Qt WebEngine (Python or C++) | 6.10+ can load Manifest V3 Chrome extensions, but nobody I found has run Yomitan on it, and packaging is heavier |
| NW.js | Only old evidence (2017) that it does not support browser extensions |
| Tauri's CEF runtime | Alpha |
| Yomitan API | Needs Python and a separate running browser |
| Anki or any export | Decision: flashcards live only in the app |
| Any LLM | Parked in `later/` |
| Backend (Fastify), SQLite, Zod | Nothing needs a server; IndexedDB covers storage |
| React Router, TanStack Query, Zustand, Tailwind | Two views and local state; not needed |
| Speech-to-text, cloud TTS | Pronunciation check and cloud voices are parked |
| Accounts, XP, Quest | Not needed |

## 11. Next update: candidates (not chosen, not verified)

For the planned pause control and UX revamp no new package is expected. For more consoles
(`architecture.md` §9.2), these were found by search on 2026-11-30; **none has been run here**:

| Candidate | What it is | To check before choosing |
|---|---|---|
| libretro cores built for the browser (the RetroArch family) | One common interface for frames, input, saves and save states across consoles | Speed in Electron; loading under COOP/COEP; reading the frame back; each core's licence |
| Nostalgist.js | A loader for those cores | It fetches cores from a CDN by default; they must be bundled and served locally |
| EmulatorJS | A loader with its own core builds; its docs list melonDS for NDS, and PSP (PPSSPP) since 4.2.0 | Same CDN default; its PSP core is described as demanding; which PS1 core it offers was not confirmed |
| melonDS / DeSmuME browser builds | NDS only | Whether a maintained package exists; licence (GPL) |
| Snes9x / bsnes (libretro cores) | SNES only | Licence: Snes9x is non-commercial, bsnes is GPL-3.0 (both from memory; confirm) |
| A native emulator beside the app, with its window captured | Fallback for PSP if the browser build is too slow | Breaks "everything in the renderer"; a separate decision |

Per console: **SNES** 256×224 (a few games use a 512-wide mode), twelve buttons, `.sfc`/`.smc`
files of a few MB; **NDS** two 256×192 screens and touch; **PS1** disc images of hundreds of MB and,
for many games, a BIOS file from your own console; **PSP** 480×272 and the heaviest 3D load.
No BIOS and no games are shipped.
