# Project Brief — EmuGengo

> Name: **EmuGengo** (chosen 2026-11-29). Do not use the "Emulingo" name, logo, art, copy, demo ROMs or code.
> Internal ids stay `gba-text-reader` (npm package, data folder `~/.config/gba-text-reader`, database,
> backup format): renaming them would orphan the saved cards and Yomitan's dictionaries.
> `../bundles/` is reference material only; nothing in it ships.
> Updated 2026-11-28 (fourth update): **TypeScript + Electron desktop app**. Rust (Tauri) was
> researched and set aside; its write-up is in [`later/rust-tauri/`](later/rust-tauri/).
> Evidence: [`reference-analysis.md`](reference-analysis.md), [`yomitan-in-desktop-app.md`](yomitan-in-desktop-app.md).
> The larger LLM-era plan is parked in [`later/`](later/README.md).
> Updated 2026-11-30: three OCR engines, in-game Furigana and Words switches and the
> **EmuGengo Testing** AppImage are on branch `testing`. What comes next is in
> [Next update (planned)](#next-update-planned).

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
| Three OCR engines, switchable while playing: Tesseract, manga-ocr and **MeikiOCR** (the best on the first game). They run inside the app; no Python sidecar | 2026-11-30 |
| Test builds are an **AppImage** called **EmuGengo Testing** that shares the main app's data | 2026-11-30 |
| Next update: a **pause control**, more consoles, and a **UX revamp** | 2026-11-30 |
| Consoles for the next update: **SNES, NDS, PS1, PSP** (PS2 and GameCube cannot run inside the app; a captured native emulator would be a separate feature, not planned) | 2026-12-01 |
| 0.3.0 adds **NDS, PS1 and PSP**; SNES is postponed | 2026-12-03 |
| Figma scope for 0.3.0: the **Home screen is rebuilt from the draft**; on Play only the **Pause button and the "Paused" overlay** follow it | 2026-12-03 |
| If the PSP core had been too slow, 0.3.0 would have shipped NDS + PS1 only (not needed: PSP runs at full speed, but **without save states**) | 2026-12-03 |
| **One games folder** holds `GBA/`, `NDS/`, `PS1/`, `PSP/`, each with its own `saves/`; the PS1 BIOS is in `PS1/BIOS/` | 2026-12-03 |
| Pause: key **P**, a pad button per console, no pause by itself when the window loses focus | 2026-12-03 |

## One line

Play **Japanese** Game Boy Advance games in a **desktop app**. Where emulingo.com has a *Translate*
button, ours **grabs the on-screen text** with ordinary OCR and puts it in a side panel. You can
**interact with every word and every sentence**, turn them into **flashcards**, and **quiz**
yourself. **Yomitan** works on the panel text from inside the app. No AI model, no cloud, no GPU.

## Current scope

1. **Desktop shell + Play**: an Electron app that runs **GBA, NDS, PS1 and PSP** games, lists the
   games in the `GBA/`, `NDS/`, `PS1/` and `PSP/` folders on a home screen (last screenshot, the
   line you stopped on, play time), keeps saves as files, and supports keyboard and gamepad with
   bindings per console, **pause** and fast-forward. PSP has no save states yet.
2. **Grab text**: you mark the dialogue box (and optionally the speaker-name box) once per game; the
   app reads it when the text finishes drawing, or when you press **Space**. Three OCR engines can
   be switched while playing (**OCR** in the play bar), and the text can be **enlarged before
   reading** (1× to 4×, per console).
3. **Text panel** beside the game (right by default, can be moved left): each line appears as words
   with furigana over the kanji, and a short dictionary meaning under each word. **Furigana** and
   **Words** switches in the panel header turn the furigana, or the whole word breakdown, off and
   on while playing (Words off = the plain line, which Yomitan can still scan).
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
10. **Packaged app**: `npm run dist` builds one AppImage. It uses the same data as the unpackaged
    app and keeps the games folders next to its own file. The version badge opens **What's new**.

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

Status 2026-11-30: M0–M5 are built. Still open from M2: the 20–30 labelled frames from your own
play (all OCR numbers so far come from 10 provisional smoke frames).

| Milestone | Delivers | Done when |
|---|---|---|
| **M0 Shell** | Electron window, local fixed-address server, Yomitan loaded with its shim, `GBA/` folder listing | Shift+hover on a word in a test page opens Yomitan's popup, and a dictionary imported in Yomitan survives a restart |
| **M1 Play** | mGBA WASM, ROM from `GBA/`, saves as files, controls, fast-forward | A ROM boots; saves survive a restart |
| **M2 Grab text** | Box setup, auto-read, Tesseract OCR, text panel with line history, test-frame capture, OCR test harness | Tesseract and one second engine measured on the same 20–30 frames from your game |
| **M3 Words** | kuromoji, furigana, JMdict + KANJIDIC, hover tip, word card, Learning/Known/Ignored, add-to-flashcards, sentence tools | Every content word has a meaning; a word becomes a card in ≤ 2 clicks |
| **M4 Flashcards** | FSRS review screen, daily limit, sort/filter, notes, suspend, backup | A reviewed card comes back on the date FSRS gives; data survives restart |
| **M5 Quiz** | Generator, three question types, direction/difficulty/source, optional pop quiz while playing | A 10-question quiz built from your own cards, with sensible wrong answers |
| **Done 2026-11-30: OCR engines** | manga-ocr and MeikiOCR inside the app (ONNX, no sidecar), switchable in game; Furigana and Words switches; AppImage build | Measured on the smoke frames: Tesseract 8.4 %, manga-ocr 9.3 %, MeikiOCR 0.9 % characters wrong |
| **Any time: glyph table** | Per-game exact character matching | Only if MeikiOCR misses the target on your own frames |
| **Done 2026-12-03: 0.3.0** | NDS, PS1 and PSP (libretro cores behind one adapter, a console registry), Pause, the new Home screen, OCR upscale, the in-app devlog | Measured: every core runs its test games at 60 fps (`tech-stack.md` §11). PSP save states do not work |
| **Next: SNES** | One more console (see below) | A Super Famicom game boots, saves, and its text is read into the panel |
| **Next: Play screen redesign** | The rest of the Figma draft (see below) | You decide |
| **Later: sentence links** | Opt-in "Open in Google Translate / DeepL" buttons | You decide when |

## Next update (planned)

Nothing in this section is built. Code-level notes are in [`architecture.md`](architecture.md) §9,
screen notes in [`design.md`](design.md) §9, core measurements in [`tech-stack.md`](tech-stack.md) §11.

### 1. SNES

Postponed from 0.3.0. It needs one more libretro core behind the adapter that already runs NDS,
PS1 and PSP, and one more entry in the console registry. **To check first:** the core's licence
(Snes9x forbids commercial use, bsnes is GPL-3.0; both from memory) and that it runs under the
app's cross-origin headers.

### 2. What 0.3.0 left open on the new consoles

- **PSP save states** do not work with the current PPSSPP build; saving inside the game does.
- **OCR on the new consoles is only spot-checked.** The engines and the preprocessing were tuned
  on one GBA game. On 6 NDS frames and 2 PSP text screens MeikiOCR read best, and enlarging the
  text (2×, 3×) never beat 1× (`architecture.md` §3.2). PS1 text is unmeasured. Collect test frames
  per console (*Save test frame*) and run `npm run ocr:score`. Coloured "thought" text on NDS
  (light blue) was not found at all.
- **Analog sticks** are not mapped; the gamepad's left stick acts as the D-pad.
- **NDS screens** are always stacked; other layouts are not built.
- Leaving an NDS, PS1 or PSP game reloads the window, because the core can load one game per start.

### 3. Play screen redesign

- 0.3.0 rebuilt the Home screen from the Figma draft and took only the Pause button and the
  "Paused" overlay from the draft's Play screen. The rest of Play is unchanged.
- **Rough spots seen on 2026-11-30** (inputs, not a plan): the play bar wraps onto a second row at
  the default window size; the Text tab header wraps too; notices vanish after 3 seconds, too fast
  for an error message, and can be hidden behind an open dialog; the first start of a game opens
  "Mark the text boxes" before you have seen the game; comparing OCR engines adds duplicate lines
  unless the ▼ arrow is marked as an ignore area; buttons use emoji as icons.

## Success criteria

- Works offline once installed. The app itself makes no outgoing requests.
- Yomitan popup works on panel text, and its dictionaries persist across restarts (measured in M0).
- Japanese text read with **≥ 90 % character accuracy** on your own test frames. The baseline is
  unknown until M2; do not treat 90 % as achieved. Measured 2026-11-30 on the 10 smoke frames
  only: Tesseract 91.6 %, manga-ocr 90.7 %, MeikiOCR 99.1 % (its settings were tuned on those same
  frames). Your own frames are still to measure.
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
  - **The NDS, PS1 and PSP cores are GPL** (DeSmuME, PCSX-ReARMed and PPSSPP are GPL-2.0-or-later;
    they run inside RetroArch, GPL-3.0-or-later, as built by EmulatorJS, GPL-3.0). They are
    downloaded by `npm run setup:cores`, not committed; the AppImage contains them. Fine for
    personal use; if the app is ever shared, they carry GPL obligations like Yomitan.
  - **Yomitan is GPL-3.0.** Fine for personal use. If the app is ever shared, Yomitan's part
    carries GPL obligations (see `yomitan-in-desktop-app.md`). Not legal advice.
  - JMdict and KANJIDIC are © EDRDG, licensed **CC BY-SA 4.0** (confirm against the release's
    licence file). The app must show attribution.
  - OCR models: manga-ocr is Apache-2.0. **MeikiOCR's model weights are LGPL-3.0** per their model
    cards (its code is Apache-2.0, and its README calls the models "permissive"). The models are
    downloaded by `npm run setup:ocr`, not committed; the AppImage contains them.
- **Language:** Japanese only.
- **Dictionary quality:** kuromoji's IPADIC is old; character names and game slang are not in
  JMdict, so they show as "name" or "not found".
- **Size:** Electron adds roughly 100 MB; the OCR models add 143 MB; the three cores add 50 MB.
- **Memory:** a PS1 or PSP disc is held in memory while it runs (a 1.76 GB PSP game: about 2.2 GB).

## Risks

| Risk | Mitigation |
|---|---|
| **OCR misreads small pixel fonts, and your first game mixes kanji, hiragana and katakana** (the main risk; kanji are the hardest case for Tesseract) | Crop, 4× sharp upscale, black-and-white; test Tesseract and a sidecar (manga-ocr) on the same frames **early in M2**; expect to end with a per-game glyph table because the game uses one fixed font. Line text is editable and corrections can feed the glyph table |
| MeikiOCR's 0.9 % error rate was tuned on 10 frames of one game, so the real rate is unknown | Collect the 20–30 frame set and run `npm run ocr:score` on it; a glyph table is the fallback |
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
3. **SNES.** Which game do you want to play first (it becomes the test game)?
4. **Test frames for NDS, PS1 and PSP.** A few frames with their correct text per console, so the
   OCR engines and the upscale default can be measured.
5. **Play screen redesign.** What bothers you most today, and is it the layout, the look, or both?
