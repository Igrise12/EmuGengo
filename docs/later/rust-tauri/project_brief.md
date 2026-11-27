# Project Brief — Local GBA Text Reader

> Working name: **TBD**. Do not use the "Emulingo" name, logo, art, copy, demo ROMs or code.
> `../bundles/` is reference material only; nothing in it ships.
> Updated 2026-11-28 (third update): **Rust (Tauri 2) instead of Electron**. Evidence:
> [`reference-analysis.md`](reference-analysis.md), [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md).
> The larger earlier plan (LLM translation, voice, companions, cloud providers) is parked in
> [`later/`](later/README.md).

## Decisions so far

| Decision | Date |
|---|---|
| Japanese → English UI only, no other languages | 2026-11-26 |
| No LLM for now; OCR + dictionary + rules instead | 2026-11-27 |
| Text goes into a side panel, with word and sentence interaction, flashcards and a quiz | 2026-11-28 |
| Your lookup tool is **Yomitan** (not Jisho) | 2026-11-28 |
| It will be a **desktop app** | 2026-11-28 |
| ROMs live in the **`GBA/`** folder | 2026-11-28 |
| **No Anki**: flashcards exist only inside the app | 2026-11-28 |
| Links to Google Translate / DeepL: **wanted, later** | 2026-11-28 |
| Built with **Rust (Tauri 2)**, not Electron | 2026-11-28 |

**Consequence of the Rust decision:** Tauri uses the system web view (WebKitGTK on Linux), which
cannot load Yomitan. Yomitan therefore works through a **live browser panel** (the app serves the
text on `127.0.0.1`; you open it in your browser). If Yomitan *inside the same window* is a
must-have, Electron is the only proven route. See the "Open questions" below.

## One line

Play **Japanese** Game Boy Advance games in a **desktop app** written in Rust. Where emulingo.com has
a *Translate* button, ours **grabs the on-screen text** with ordinary OCR and puts it in a side
panel. You can **interact with every word and every sentence**, turn them into **flashcards**, and
**quiz** yourself. **Yomitan** works on the same text in your browser. No AI model, no cloud, no GPU.

## Current scope

1. **Shell + Play**: a Tauri app that runs a GBA emulator, lists the ROMs in the `GBA/` folder,
   keeps saves as files, and supports keyboard and gamepad.
2. **Grab text**: you mark the dialogue box (and optionally the speaker-name box) once per game;
   the app reads it when the text finishes drawing, or when you press **Space**.
3. **Text panel** beside the game (right by default, can be moved left): each line appears as words
   with furigana over the kanji, and a short dictionary meaning under each word.
4. **Words**: hover for a grammar hint; click for a word card with **Meaning**, **Grammar** and
   **Characters** (kanji) tabs; mark a word **Learning / Known / Ignored**; add it to flashcards
   with one click.
5. **Sentences**: play it aloud (system voice), copy, fix the OCR text, save as a sentence card with
   a screenshot, delete.
6. **Yomitan via a browser panel**: the same lines are served live on `127.0.0.1`; open the page in
   your browser and hover words with Yomitan and your own dictionaries.
7. **Flashcards**: spaced repetition with FSRS, Flip and grade Again/Hard/Good/Easy, a daily
   new-card limit, notes, suspend, sort and filter. They live only in the app.
8. **Quiz**: vocab, expression and listening questions, with choosable direction, difficulty and
   source, built from your own words.
9. **Backup**: save a copy of the database file and restore it.

Japanese only. The interface and explanations are English.

## What replaces the AI

emulingo.com uses AI for four things. We replace each with something deterministic:

| Reference (AI) | Ours |
|---|---|
| Translation of each line | **None.** Sentence tools instead (voice, copy, fix text, save); Yomitan covers lookups |
| Word gloss and word card | `lindera` tokens + **JMdict** dictionary |
| Grammar tips | Our own **rules table** |
| Quiz wrong answers | **Rule-based** look-alike and sound-alike generation |

**Honest limit:** a dictionary cannot pick the meaning that fits *this* line. We show the most
likely sense plus **Other meanings**, and the card's meaning is editable. There is no full-sentence
English translation until an LLM is added later.

## Not in scope now

- English translation of whole lines; AI contextual meanings (parked in `later/`)
- **Anki** or any flashcard export or integration
- **Sentence links to Google Translate / DeepL**: wanted, but later (they would send the sentence to
  that site, so they will be opt-in)
- Yomitan inside the app window (not possible with a system web view; see above)
- Companions, pronunciation check, speech-to-text, cloud voices
- Cloud providers, accounts, sync, payments, XP/Quest/streak gamification
- Distributing ROMs; you put your own legally dumped `.gba` files in `GBA/`

## Why this shape

- Reading the text is a problem OCR can solve; understanding words is a dictionary problem; the
  learning loop is plain software. Nothing needs a model, so nothing needs a GPU, a key or a network.
- A **Rust core** keeps the heavy, testable logic (tokenizing, dictionary, FSRS, quiz, storage) in one
  fast, typed place, with a single SQLite file as the data store.
- A **desktop** app reads ROMs straight from `GBA/` and stores saves as real files.
- The emulator stays WASM in the web view because no maintained Rust GBA emulator crate exists.

## Who it is for

One learner on their own desktop computer (Linux first) who already uses **Yomitan** in their browser.

## Milestones

| Milestone | Delivers | Done when |
|---|---|---|
| **M0 Spike** | Install Rust; a Tauri window on this machine (Wayland + NVIDIA); mGBA WASM boots a ROM from `GBA/` in the web view; `lindera` returns furigana for a test line; the browser panel opens and Yomitan pops up on a word | All four work |
| **M1 Play** | ROM list, saves as files, controls, fast-forward | A ROM boots; saves survive a restart |
| **M2 Grab text** | Box setup, auto-read, Tesseract OCR, text panel with line history, OCR test harness | Baseline accuracy measured on 20–30 of your own frames |
| **M3 Words** | `analyze_line`, furigana, JMdict + KANJIDIC, hover tip, word card, Learning/Known/Ignored, add-to-flashcards, sentence tools, browser panel | Every content word has a meaning; a word becomes a card in ≤ 2 clicks |
| **M4 Flashcards** | FSRS review screen, daily limit, sort/filter, notes, suspend, database backup | A reviewed card comes back on the date FSRS gives; data survives restart |
| **M5 Quiz** | Generator, three question types, direction/difficulty/source, optional pop quiz while playing | A 10-question quiz built from your own cards, with sensible wrong answers |
| **Any time: OCR upgrade** | A Rust OCR engine (manga-ocr-rs, PaddleOCR, …) or a per-game glyph table | Only if M2's baseline misses the target |
| **Later: sentence links** | Opt-in "Open in Google Translate / DeepL" buttons | You decide when |

## Success criteria

- Works offline once installed. The app itself makes no outgoing requests.
- Yomitan popup works on the browser panel (measured in M0).
- Japanese text read with **≥ 90 % character accuracy** on your own test frames. The baseline is
  unknown until M2; do not treat 90 % as achieved.
- A dictionary meaning found for **≥ 90 % of nouns, verbs and adjectives** in the test lines
  (measured in M3).
- Our hover tip and word card appear within 100 ms (target, unmeasured).
- Review data survives restart and can be backed up and restored.
- No GPU, no background services.

## Constraints

- **Toolchain:** Rust is not installed on this machine yet; Node 26 is. WebKitGTK 2.54.3 is installed.
- **Platform:** Linux first (Wayland, NVIDIA). Windows and macOS are untested.
- **Legal:**
  - mGBA is MPL-2.0; no BIOS shipped; no ROMs shipped.
  - JMdict and KANJIDIC are © EDRDG, licensed **CC BY-SA 4.0** (confirm against the release's
    licence file). The app must show attribution.
  - Yomitan is GPL-3.0; with the browser-panel plan we do not bundle it.
  - Check the licence of the IPADIC data embedded by `lindera`.
- **Language:** Japanese only.
- **Dictionary quality:** IPADIC is old; character names and game slang are not in JMdict, so they
  show as "name" or "not found".

## Risks

| Risk | Mitigation |
|---|---|
| **OCR misreads small pixel fonts** (the main risk) | Crop, 4× sharp upscale, black-and-white; measure; escalate to a Rust OCR engine, then a glyph table. Line text is editable and corrections can feed the glyph table |
| **WebKitGTK problems**: speed, canvas read-back, Wayland/NVIDIA rendering, headers for threaded WASM | M0 is a spike for exactly these; fallback is libmgba through our own FFI, or Electron |
| **No Yomitan inside the window** | Browser panel; our own word card works without it; Electron remains the proven alternative |
| Rust OCR crates are young and untested for Japanese | The baseline is Tesseract in the web view; Rust engines only after a measured need |
| Dictionary picks the wrong sense | Prefer common entries and a matching part of speech; show Other meanings; let the user edit the card |
| Quiz wrong answers are weak with few cards | Pad from common dictionary words; refuse to start under 4 candidates; Easy mode uses plain random picks |
| Blinking "next" arrow stops the box from settling | Keep it out of the crop or mask it; **Space** reads on demand |
| System voice for Japanese may be missing on Linux (needs speech-dispatcher) | Verify in M0/M3; Play and Listening are optional features |
| Port for the browser panel is taken | Fixed port in settings with a clear error |

## Open questions

1. **Is Yomitan in the same window a must-have?** With Rust (Tauri) it is not possible today; you
   would open the panel page in your browser. If that is not acceptable, say so and the shell goes
   back to Electron (the docs keep that evidence).
2. **First game.** `GBA/` is empty right now. When you add the ROM, tell me the title: kana-only games
   are easy for OCR, kanji-heavy ones are hard, and that decides how soon the OCR upgrade matters.
3. **Windows too?** The project sits on a Windows drive but everything here is Linux-first.
