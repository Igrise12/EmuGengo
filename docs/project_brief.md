# Project Brief — EmuGengo

> Name: **EmuGengo** (chosen 2026-11-29). Do not use the "Emulingo" name, logo, art, copy, demo ROMs or code.
> Internal ids stay `gba-text-reader` (npm package, data folder `~/.config/gba-text-reader`, database,
> backup format): renaming them would orphan the saved cards and Yomitan's dictionaries.
> `../bundles/` is reference material only; nothing in it ships.
> Updated 2026-11-28 (fourth update): **TypeScript + Electron desktop app**. Rust (Tauri) was
> researched and set aside; its write-up is in [`later/rust-tauri/`](later/rust-tauri/).
> Evidence: [`reference-analysis.md`](reference-analysis.md), [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md).
> The larger LLM-era plan is parked in [`later/`](later/README.md).

## Decisions so far

| Decision | Date |
|---|---|
| Japanese → English UI only, no other languages | 2026-11-26 |
| No LLM for now; OCR + dictionary + rules instead | 2026-11-27 |
| Text goes into a side panel, with word and sentence interaction, flashcards and a quiz | 2026-11-28 |
| Your lookup tool is **Yomitan** (not Jisho) | 2026-11-28 |
| It is a **desktop app**, not a website | 2026-11-28 |
| ROMs live in the **`GBA/`** folder | 2026-11-28 |
| **No Anki**: flashcards exist only inside the app | 2026-11-28 |
| Links to Google Translate / DeepL: **wanted, later** | 2026-11-28 |
| **TypeScript + Electron** (Rust/Tauri considered: no Yomitan in the window, thin emulator and OCR options) | 2026-11-28 |
| First game: **Gyakuten Saiban (Japan) (Rev 1)**, already in `GBA/`; it uses kanji, hiragana and katakana | 2026-11-28 |
| **Linux only** for now (Windows and macOS are out of scope until you ask) | 2026-11-28 |
| Your Yomitan dictionary is **JMdict**; ours is JMdict too (English) | 2026-11-28 |
| App name: **EmuGengo** | 2026-11-29 |

## One line

Play **Japanese** Game Boy Advance games in a **desktop app**. Where emulingo.com has a *Translate*
button, ours **grabs the on-screen text** with ordinary OCR and puts it in a side panel. You can
**interact with every word and every sentence**, turn them into **flashcards**, and **quiz**
yourself. **Yomitan** works on the panel text from inside the app. No AI model, no cloud, no GPU.

## Current scope

1. **Desktop shell + Play**: an Electron app that runs a GBA emulator, lists the ROMs in the `GBA/`
   folder, keeps saves as files, and supports keyboard and gamepad.
2. **Grab text**: you mark the dialogue box (and optionally the speaker-name box) once per game; the
   app reads it when the text finishes drawing, or when you press **Space**.
3. **Text panel** beside the game (right by default, can be moved left): each line appears as words
   with furigana over the kanji, and a short dictionary meaning under each word.
4. **Words**: hover for a grammar hint; click for a word card with **Meaning**, **Grammar** and
   **Characters** (kanji) tabs; mark a word **Learning / Known / Ignored**; add it to flashcards
   with one click.
5. **Sentences**: play it aloud (system voice), copy, fix the OCR text, save as a sentence card with
   a screenshot, delete.
6. **Yomitan inside the app**: Yomitan is loaded unmodified as an extension, so **Shift+hover** on
   any panel word opens its popup with your own dictionaries.
7. **Flashcards**: spaced repetition with FSRS, Flip and grade Again/Hard/Good/Easy, a daily
   new-card limit, notes, suspend, sort and filter. They live only in the app.
8. **Quiz**: vocab, expression and listening questions, with choosable direction, difficulty and
   source, built from your own words.
9. **Backup**: export and import everything as one JSON file.

Japanese only. The interface and explanations are English.

## What replaces the AI

emulingo.com uses AI for four things. We replace each with something deterministic:

| Reference (AI) | Ours |
|---|---|
| Translation of each line | **None.** Sentence tools instead (voice, copy, fix text, save); Yomitan covers lookups |
| Word gloss and word card | `kuromoji` tokens + **JMdict** dictionary |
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
- Companions, pronunciation check, speech-to-text, cloud voices
- Cloud providers, accounts, sync, payments, XP/Quest/streak gamification
- Rust modules: only if a measurement shows a bottleneck (see `tech-stack.md` §4)
- Distributing ROMs; you put your own legally dumped `.gba` files in `GBA/`

## Why this shape

- Reading the text is a problem OCR can solve; understanding words is a dictionary problem; the
  learning loop is plain software. Nothing needs a model, so nothing needs a GPU, a key or a network.
- **TypeScript + Electron** is the only stack where every part has proof behind it: Yomitan loads
  inside the window (someone has done it on Linux), mGBA ships as WASM, and Tesseract, kuromoji and
  FSRS all exist as JavaScript libraries.
- A **desktop** app reads ROMs straight from `GBA/` and stores saves as real files.
- We write no server of our own: the Electron shell serves the app locally.

## Who it is for

One learner on their own desktop computer (Linux first) who already uses **Yomitan**.

## First game

**Gyakuten Saiban (Japan) (Rev 1)**, the Japanese *Phoenix Wright: Ace Attorney*, is already in
`GBA/`. Only its 192-byte header was read: title `GYAKUTEN_SAI`, game code `ASBJ`, maker `08`,
version 1, 8 MB, header checksum valid. You said it uses kanji, hiragana and katakana. It is a
text-heavy courtroom adventure with many character names and legal terms.

What that means for the plan:
- **OCR is the main risk.** Kanji in a small pixel font are the hardest case for Tesseract. M2
  therefore tests Tesseract and a second engine on the same frames from this game, and a per-game
  glyph table is the likely end state, because the game draws every character from one fixed font.
- **Names are not in JMdict.** A per-game names list merges character names into one token.
- **Not yet seen (check in M2):** where the text box sits, whether it shows a name tag and a blinking
  arrow, whether kanji carry furigana, and how choices and menus look.
- It is the test ROM for M0 and M1 (boots in the emulator, saves work).

## Milestones

| Milestone | Delivers | Done when |
|---|---|---|
| **M0 Shell** | Electron window, local fixed-address server, Yomitan loaded with its shim, `GBA/` folder listing | Shift+hover on a word in a test page opens Yomitan's popup, and a dictionary imported in Yomitan survives a restart |
| **M1 Play** | mGBA WASM, ROM from `GBA/`, saves as files, controls, fast-forward | A ROM boots; saves survive a restart |
| **M2 Grab text** | Box setup, auto-read, Tesseract OCR, text panel with line history, test-frame capture, OCR test harness | Tesseract and one second engine measured on the same 20–30 frames from your game |
| **M3 Words** | kuromoji, furigana, JMdict + KANJIDIC, hover tip, word card, Learning/Known/Ignored, add-to-flashcards, sentence tools | Every content word has a meaning; a word becomes a card in ≤ 2 clicks |
| **M4 Flashcards** | FSRS review screen, daily limit, sort/filter, notes, suspend, backup | A reviewed card comes back on the date FSRS gives; data survives restart |
| **M5 Quiz** | Generator, three question types, direction/difficulty/source, optional pop quiz while playing | A 10-question quiz built from your own cards, with sensible wrong answers |
| **Any time: OCR upgrade** | A Python or Rust OCR sidecar, or a per-game glyph table | Only if M2's baseline misses the target |
| **Later: sentence links** | Opt-in "Open in Google Translate / DeepL" buttons | You decide when |

## Success criteria

- Works offline once installed. The app itself makes no outgoing requests.
- Yomitan popup works on panel text, and its dictionaries persist across restarts (measured in M0).
- Japanese text read with **≥ 90 % character accuracy** on your own test frames. The baseline is
  unknown until M2; do not treat 90 % as achieved.
- A dictionary meaning found for **≥ 90 % of nouns, verbs and adjectives** in the test lines
  (measured in M3).
- Our hover tip and word card appear within 100 ms (target, unmeasured).
- Review data and card history survive restart and can be exported and restored.
- No GPU, no background services.

## Constraints

- **Platform:** **Linux only for now** (Wayland, NVIDIA). The Yomitan-in-Electron evidence is
  Linux-only; Windows and macOS are out of scope until you ask.
- **Legal:**
  - mGBA is MPL-2.0; no BIOS shipped; no ROMs shipped.
  - **Yomitan is GPL-3.0.** Fine for personal use. If the app is ever shared, Yomitan's part
    carries GPL obligations (see `yomitan-in-desktop-app.md`). Not legal advice.
  - JMdict and KANJIDIC are © EDRDG, licensed **CC BY-SA 4.0** (confirm against the release's
    licence file). The app must show attribution.
- **Language:** Japanese only.
- **Dictionary quality:** kuromoji's IPADIC is old; character names and game slang are not in
  JMdict, so they show as "name" or "not found".
- **Size:** Electron adds roughly 100 MB.

## Risks

| Risk | Mitigation |
|---|---|
| **OCR misreads small pixel fonts, and your first game mixes kanji, hiragana and katakana** (the main risk; kanji are the hardest case for Tesseract) | Crop, 4× sharp upscale, black-and-white; test Tesseract and a sidecar (manga-ocr) on the same frames **early in M2**; expect to end with a per-game glyph table because the game uses one fixed font. Line text is editable and corrections can feed the glyph table |
| Character names and legal terms are not in JMdict (the first game is a courtroom adventure full of names) | A per-game names list merges name tokens before lookup; unknown names show as "name" |
| **Yomitan in Electron breaks** (needs a shim and a fixed address; an update could break it) | Pin Electron 44.x and a tested Yomitan release; build M0 first; our own word card works without it |
| **Cross-origin headers vs Yomitan's popup** (if the emulator needs them) | Untested anywhere I found; test in M0 before building more |
| Dictionary picks the wrong sense | Prefer common entries and a matching part of speech; show Other meanings; let the user edit the card |
| Quiz wrong answers are weak with few cards | Pad from common dictionary words; refuse to start under 4 candidates; Easy mode uses plain random picks |
| Blinking "next" arrow stops the box from settling | Keep it out of the crop or mask it; **Space** reads on demand |
| The WASM emulator is too slow or can't be read back in Electron | Check in M0/M1; fallback is native mGBA via libretro as a sidecar |
| System voice for Japanese may be missing on Linux (needs speech-dispatcher) | Verify in M0/M3; Play and Listening are optional features |
| Data lost if the local address or port changes (IndexedDB is per origin) | Fixed port stored in config; single-instance lock; JSON backup |

## Open questions

Answered 2026-11-28: first game (Gyakuten Saiban, in `GBA/`), Linux only, JMdict in Yomitan.

1. **Test frames.** Once M1 runs, play and use *Save test frame* to collect 20–30 frames (dialogue,
   name tag, choices, a menu) and type the correct text for each. Everything in M2 is measured on them.
2. **Characters' names.** Do you want the names list prefilled from the game's main cast, or built as
   you play? (It is a per-game list you can edit.)
