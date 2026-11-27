# Tech Stack — Local GBA Text Reader

> Updated 2026-11-28 (third update): **Rust (Tauri 2) instead of Electron.** Versions were checked
> on crates.io and npm on 2026-11-28; lockfiles pin exact versions. Evidence for the Yomitan part
> is in [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md). The earlier stack (Fastify,
> SQLite via Node, Ollama, Kokoro, whisper.cpp, free cloud providers) is in
> [`later/tech-stack.md`](later/tech-stack.md).

**This machine:** CachyOS, **Wayland**, RTX 4060 (driver 620.70.06), WebKitGTK **2.54.3**
(`webkit2gtk-4.1`, the version Tauri 2 needs) already installed, Node 26, **Rust not installed
yet** (`rustc` and `cargo` are missing). No GPU is needed by the app itself.

## The one trade-off to know

Tauri draws its window with the **system web view** (WebKitGTK on Linux), not Chromium. Chrome
extensions, including **Yomitan, cannot be loaded inside that window** (I found no proven way;
see `yomitan-in-desktop-app.md`). So Yomitan works through a **live browser panel**: the Rust app
serves the text panel on `127.0.0.1`, and you open it in the browser where Yomitan is installed.
If Yomitan *inside the same window* is a must-have, Electron is the only proven route.

## What runs where

| Piece | Runs in | Pick |
|---|---|---|
| Window, menu, files | Rust | **Tauri 2.12.7** |
| UI (panel, flashcards, quiz) | Web view | React 19 + Vite 8 + TypeScript 7 |
| Emulator | Web view (WASM) | mGBA WASM `@thenick775/mgba-wasm` 2.6.0 |
| Frame watch + preprocess | Web view | Canvas 2D |
| OCR (baseline) | Web view | `tesseract.js` 7 |
| OCR (upgrade, optional) | Rust | An `OcrEngine` trait; candidates in §4 |
| Tokenizer, readings, furigana | Rust | `lindera` 7 (embedded IPADIC) + `wana_kana` 5 |
| Dictionary | Rust + SQLite | JMdict/KANJIDIC → `dict.db`, `rusqlite` 0.43 |
| Grammar hints | Rust | Our rules table (JSON) |
| Flashcards | Rust + SQLite | `fsrs` 7.0.0 |
| Quiz generator | Rust | Our own code |
| Storage | Rust | One SQLite file (`app.db`); ROMs and saves as files in `GBA/` |
| Browser panel for Yomitan | Rust | `axum` 0.8 (HTTP + WebSocket) on loopback |
| Voice | Web view | `speechSynthesis` `ja-JP` (to verify) |
| Gamepad | Web view | Gamepad API (fallback: `gilrs` in Rust) |
| Tests | Rust + web | `cargo test`, Vitest 5 |

## 1. Rust crates

| Crate | Version | Licence | Use |
|---|---|---|---|
| `tauri` | 2.12.7 | Apache-2.0 OR MIT | Shell, IPC commands, window |
| `lindera` | 7.0.0 (feature `embed-ipadic`) | MIT | Tokenizer: surface, reading, part of speech, base form, conjugation. The dictionary is built into the binary (feature list also has `embed-unidic`) |
| `wana_kana` | 5.0.0 | MIT | Katakana → hiragana / romaji |
| `rusqlite` | 0.43.0 (feature `bundled`) | MIT | `app.db` and `dict.db`; no system SQLite needed |
| `fsrs` | 7.0.0 | BSD-3-Clause | Flashcard scheduling (the open-spaced-repetition Rust implementation) |
| `axum` | 0.8.9 | MIT | Browser panel server (HTTP + WebSocket) |
| `serde`, `serde_json` | 1.0.x | MIT OR Apache-2.0 | IPC and JSON |
| `gilrs` *(optional)* | 0.11.2 | Apache-2.0/MIT | Gamepad fallback if the web view lacks the Gamepad API |
| SHA-1 crate | not checked | | Hash ROMs for identity |

`lindera` also lists `lindera-ipadic` 7.0.0 and `lindera-unidic` 7.0.0 (both MIT). Check the
licence of the **IPADIC dictionary data** itself before shipping. API details for `fsrs` 7 and
`lindera` 7 were not read; they are listed in §6.

## 2. Web (renderer) packages

| Package | Version | Licence | Use |
|---|---|---|---|
| `@tauri-apps/cli` | 2.12.6 | Apache-2.0 OR MIT | `tauri dev` / `tauri build` |
| `@tauri-apps/api` | 2.12.5 | Apache-2.0 OR MIT | `invoke` and events from the UI |
| `vite` | 8.3.8 | MIT | Dev server and build (two entries: app and browser panel) |
| `@vitejs/plugin-react` | 6.3.0 | MIT | React refresh |
| `react`, `react-dom` | 19.3.1 | MIT | UI |
| `typescript` | 7.0.2 | Apache-2.0 | Types |
| `@thenick775/mgba-wasm` | 2.6.0 | **MPL-2.0** | GBA emulator core |
| `tesseract.js` | 7.0.0 | Apache-2.0 | Baseline OCR |
| `@tesseract.js-data/jpn` | 1.0.0 | MIT (as listed on npm) | Japanese OCR data, bundled as an app resource |
| `vitest` | 5.1.2 | MIT | Unit tests |

**Moved to Rust, no longer JS:** `kuromoji`, `wanakana`, `ts-fsrs`, IndexedDB.
**MPL-2.0 note:** mGBA WASM can be used in an app under another licence; modified mGBA files stay
MPL-2.0 with their source shared.

## 3. The emulator stays WASM (and why)

No maintained Rust GBA emulator crate turned up on crates.io. What exists is for *making* GBA
games (`agb`, `gba_test`, `bevy_mod_gba`), for the original Game Boy (`boytacean`), or immature
(`mgba` 0.1.0 with 174 downloads, `rusty-boy-advance` last updated 2019). There is no `libmgba-sys`.

- **Default:** mGBA WASM in the web view, as before.
- **Upgrade path (later, only if needed):** our own FFI to **libmgba** (C, MPL-2.0), built in
  `build.rs`. Benefits: native speed, frames available in Rust with no canvas read-back, audio
  through `cpal` 0.18.2, gamepad through `gilrs`. Cost: build and binding work we would own.

## 4. OCR in Rust: what exists

None of these was tested on Japanese or on GBA pixel fonts, and all need model files whose size and
licence were not checked. The baseline stays `tesseract.js` in the web view until measurements say
otherwise.

| Crate | Version | Note |
|---|---|---|
| `ocrs` | 0.14.0 | **Ruled out: its README says it recognizes the Latin alphabet only** |
| `manga-ocr-rs` | 1.0.0 (MIT, 2026-07-09) | Rust port aimed at manga text; best fit for short game lines on paper |
| `manga-ocr` | 0.5.1 | From the `koharu` manga-translation project |
| `oar-ocr` | 0.11.0 | OCR and document layout in Rust |
| `ocr-rs` | 2.4.1 | PaddleOCR models over the MNN engine |
| `paddle-ocr-rs` | 0.6.1 (Apache-2.0, 2025) | PaddleOCR over ONNX |
| `sceptre` | 0.10.5 | EasyOCR reimplementation over ONNX |
| `tesseract-rs` | 0.4.2 (MIT, 2026-11-26) | Bindings to Tesseract itself |
| `ort` | 2.0.0-rc.15 | ONNX Runtime wrapper (release candidate), the base for the ONNX ones |

Plan: define `trait OcrEngine`; ship the web view's Tesseract first; add a Rust engine only if the
M2 test (`scripts/ocr-score`) misses the target, then compare candidates on the same test frames.

## 5. Yomitan with a Rust app

| Option | Verdict |
|---|---|
| **Browser panel** (axum serves a live text page; open it in your browser) | **Chosen.** Yomitan scans any web page, and a live text page is the usual way people use it with game text |
| Yomitan inside the Tauri window | Not possible on Linux as far as I found: WebKitGTK is not Chromium. `wry` has an extensions-path setting, but I found no proof that Chrome extensions load on Linux, and one report says loading Yomitan-style extensions failed on Windows WebView2 |
| Tauri's **CEF** runtime (Chromium inside Tauri) | `tauri-runtime-cef` is at **3.0.0-alpha.7** (2026-11-06) over `cef` 158.0.0. Alpha, and Yomitan on CEF is untested. Watch, do not rely |
| Electron | The only proven in-window route (see the Yomitan doc). Rejected for now because you prefer Rust |

## 6. Things to verify first (M0 spike)

| Question | Why |
|---|---|
| Install Rust (`rustup`) and run `tauri dev`: does the window render on **Wayland + NVIDIA**? | Some NVIDIA/Wayland setups need web-view workarounds (my recollection, not verified) |
| Does mGBA WASM boot a ROM in WebKitGTK at full speed, and can the canvas be read back? | The whole Play and OCR path depends on it |
| Can Tauri 2 set COOP/COEP response headers, and does mGBA WASM need them? | Threaded WASM may need cross-origin isolation |
| `lindera` 7 `embed-ipadic` output: reading, part of speech, base form, conjugation form | Our furigana and grammar rules use these fields |
| `fsrs` 7 API (create card, schedule, serialize) | Card storage depends on it |
| Does `speechSynthesis` work in WebKitGTK with a Japanese voice (needs speech-dispatcher)? | Play and Listening questions |
| Does the Gamepad API work in WebKitGTK? | Otherwise use `gilrs` |
| Yomitan popup on `http://127.0.0.1:<port>` in your browser | Confirms the browser-panel plan |

None of these was tested; they come from package metadata and search results.

## 7. Dictionary data (not a crate)

- **Source:** [`scriptin/jmdict-simplified`](https://github.com/scriptin/jmdict-simplified)
  releases: JMdict (English), a "common only" JMdict, and KANJIDIC as JSON. Releases are weekly;
  **pin one release** in the `build-dict` binary and show its version in About.
- **Build:** `cargo run --bin build-dict` converts the pinned JSON into `dict.db` (SQLite).
- **Licence:** JMdict and KANJIDIC belong to the Electronic Dictionary Research and Development
  Group (EDRDG) under **CC BY-SA 4.0**. Show attribution, ship the licence text, keep any
  modified dictionary data under the same licence. This summary comes from secondary sources;
  read the licence file in the release before shipping.
- **Size:** unknown. Start with "common only" and measure.
- **Format (verify against the pinned release):** words with `kanji[]`, `kana[]`, `sense[]` (each
  with `partOfSpeech[]` and `gloss[]`); kanji with `literal` and meanings/readings/stroke
  count/JLPT level.
- Yomitan keeps its **own** dictionaries in your browser; ours is separate.

## 8. Dev and run

```bash
# one time (CachyOS is Arch-based; `rustup` from the repos is my assumption, check the wiki)
sudo pacman -S rustup && rustup default stable
npm install
cargo run --bin build-dict     # pinned jmdict-simplified JSON → dict.db
npm run tauri dev              # Vite + the Rust shell
npm run tauri build            # release bundle (AppImage/deb as configured)
cargo test                     # tokenizer, furigana, rules, FSRS, quiz, dictionary, db
npm test                       # Vitest: preprocess, settle logic
npm run ocr:score              # OCR accuracy on test/frames
```
Put your ROMs in `GBA/` (git-ignored; never shipped).

## 9. Not used, on purpose

| Skipped | Reason |
|---|---|
| Electron, `electron-builder` | You prefer Rust; the cost is no Yomitan inside the window |
| Tauri's CEF runtime | Alpha; Yomitan on it unproven |
| `ocrs` | Latin alphabet only |
| Leptos / Dioxus (Rust UI) | The emulator and Tesseract are JS/WASM anyway; revisit only if you want zero JS in the UI |
| SQLx / Diesel | `rusqlite` is enough for a local file |
| IndexedDB, Node backend, Fastify | Replaced by Rust + SQLite |
| `kuromoji`, `wanakana`, `ts-fsrs` | Replaced by `lindera`, `wana_kana`, `fsrs` |
| Yomitan API | Needs Python and a running browser |
| Anki or any export | Decision: flashcards live only in the app |
| Any LLM | Parked in `later/` |
| Tailwind, React Router, TanStack Query, Zustand | Two views and local state; not needed |
