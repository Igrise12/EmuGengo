# Design — EmuGengo

> Scope updated 2026-11-28: text panel with word and sentence interaction, flashcards, quiz.
> Reference screenshots: [`reference/play-user-screenshot.png`](reference/play-user-screenshot.png)
> and [`reference/play-guest-picker.png`](reference/play-guest-picker.png). Facts behind this
> design are in [`reference-analysis.md`](reference-analysis.md).
> Feature behaviour follows the reference; the **visual identity is our own**.
> The earlier design (translation panel, companions, second screen) is in
> [`later/design.md`](later/design.md).
> Updated 2026-11-30: OCR picker and Furigana / Words switches (§2.3); planned next update (§9).

## 1. Principles

1. **The game is the lesson.** Text appears next to the game by itself; learning actions are one
   click away and never pause the game unless you ask.
2. **Plain text first.** Japanese is selectable text, so **Yomitan** (loaded inside the app) can
   scan it.
3. **Explain, don't translate.** We show how a word is built and what it means; there is no
   machine translation of whole lines.
4. **Honest about uncertainty.** OCR and dictionary picks can be wrong: make it easy to fix the
   text, see other meanings, and edit a card.
5. **Keyboard and gamepad first**, like the reference.

## 2. Screens

```
Library   – games found in the GBA/ folder, continue last
Play      – game + panel (Text · Flashcards · Quiz), main screen
Settings  – dialog over Play (see §8)
```
Two views and a dialog; plain component state, no router.

### 2.1 Library
Every `.gba` in the `GBA/` folder is shown as a cartridge card (title from the ROM header, last
played, play time, card count). Buttons: **Open GBA folder** and **Open file…** (for a ROM stored elsewhere).
Per game: **Play** (never played) or **Continue** (resumes the autosave) and **Start over** (boots from
power-on and ignores the autosave, after a confirmation; the game's own `.sav` and slots 1–3 are kept,
the autosave is replaced once you play); remove from the list. Play time counts while the game runs
(not while paused by a dialog or after a read). Note: "Put your own legally dumped ROMs in the GBA
folder."

### 2.2 First time in a game: mark the text boxes
1. Overlay on the paused game: "Drag a box around the **dialogue text**."
2. Optional second step: "Drag a box around the **speaker name**" (skip allowed).
3. Optional **Ignore area** for the blinking ▼ arrow.
4. **Test read** shows the cleaned-up image and the OCR result.
5. Saved per game; presets **Bottom box** and **Whole screen**; editable in Settings → Text boxes.

### 2.3 Play (main screen)

Panel on the **right** by default, switchable to the left (Settings → Panel). Layout:
```
┌───────────────────────────────────────────┬─────────────────────────────────────┐
│                                           │ [ Text ] Flashcards  Quiz        ⚙  │
│        ┌─────────────────────┐            │ ▶ Play  V        ‹  1/12  ›   B N   │
│        │                     │            │ ┌─────────────────────────────────┐ │
│        │   GBA screen        │            │ │ 👤 ナギサ船長                    │ │
│        │   (whole pixels)    │            │ │ りく が 見えた ぞ ! さあ、        │ │
│        │                     │            │ │ land  is vis. (gloss under)     │ │
│        └─────────────────────┘            │ │ とうちゃく だ。                  │ │
│  z A  x B  ↑↓←→ D-pad  Enter Start  …     │ │ arrival                          │ │
│                                           │ │ 🔊  ✎ fix  ⧉ copy         💾  🗑  │ │
│ [ Save Ctrl+S ]  [ Read text  Space ]  🔇 ☰│ ├─────────────────────────────────┤ │
│                                           │ │ 💡 ぞ — masculine sentence-final │ │
│                                           │ │ particle that adds emphasis      │ │
│                                           │ │ [+ りく] [+ 見える] [+ とうちゃく] │ │
│  ● Watching                               │ └─────────────────────────────────┘ │
└───────────────────────────────────────────┴─────────────────────────────────────┘
```
Narrow screens: game on top, panel below. The controls hint row can be hidden.

**Bottom bar:** **Save** (Ctrl+S), **Read text** (Space; a big button like the reference's
Translate), mute, **Menu**, and an **OCR** picker (Tesseract · manga-ocr · MeikiOCR). Picking an
engine does not interrupt the game: the current box is read again at once, and the new read
replaces the last line. Status chip: `Watching` · `Loading OCR…` · `Reading…` ·
`No Japanese text found` · `Box not set`.

**Panel header:** **Play (V)** reads the current line aloud; pager `‹ 1/12 ›` with **B** (older)
and **N** (newer); the latest line is shown by default. Two switches (added 2026-11-30, not in
the sketch above): **Furigana** shows or hides the readings without changing the level preset;
**Words** turns the word breakdown off, leaving the plain line (no words, furigana, meanings,
grammar box or word chips), and the tools that need words are disabled until it is on again.

### 2.4 A line row (the sentence)
- Optional speaker name row (from the speaker box).
- The line as word tokens: **furigana over kanji only**; a **short gloss under each word** (setting:
  *Meanings under words* on/off); content words get a dotted underline to show they are
  interactive. Particles and punctuation are shown plain.
- **Hover** a word: grammar tip (see §2.5). **Click**: word card (§2.6).
- **Grammar box** under the line: the notes for the patterns found in the line (like the
  reference's tip box), one per pattern, with level (N5…N1).
- **"+ word" chips**: one per new content word (max ~6), click to add a flashcard; a chip
  becomes "✓ in cards" once added.
- **Sentence tools:**
  - 🔊 play the line (browser Japanese voice)
  - ✎ **fix text**: edit the OCR text inline (re-tokenizes immediately; stored as a correction)
  - ⧉ copy (plain text; furigana optional)
  - *(later)* **Google Translate ↗ / DeepL ↗**: opt-in link-outs that send the sentence to that
    site. Not built yet.
  - 💾 **save as sentence card** (with the screenshot; asks for your own note/translation, optional)
  - 🗑 delete the line from history
- **Yomitan:** hold **Shift** and hover any word in the panel to open Yomitan's popup with your own
  dictionaries. Our own hover tip works on plain hover, so the two do not collide. The game screen
  is pixels, so Yomitan only works on the panel text.

### 2.5 Hover tip
Appears 150 ms after the pointer rests on a word (also on keyboard focus; tap on touch).
```
┌─────────────────────────────┐
│ 食べました   たべました        │
│ verb · past, polite         │
│ Dictionary form: 食べる       │
│ ます  polite ending           │
│ た    past                    │
└─────────────────────────────┘
```
Part of speech and form in English, base form, and the matched grammar notes. The card never covers
the word. Setting: turn it off if you prefer Yomitan alone.

### 2.6 Word card (click a word)
A sheet over the panel, modeled on the reference's word card.
- **Header:** part of speech (+ JLPT level when known), the word with furigana, reading and romaji,
  "Dictionary form", a play button, close.
- **Status switch:** **Learning · Known · Ignored**, with a one-line note per state:
  "No card for this word" · "Card added, first review still to come" · "Being reviewed" ·
  "You know this word" · "Hidden: no meaning shown, never reviewed" (our own wording, not the
  reference's). Choosing **Learning** adds the card.
- **Tabs:**
  - **Meaning:** "Here" (the best-ranked sense), **Other meanings** (the remaining senses and
    entries), **Examples** (the context line from the game, plus any example sentences the dictionary
    release includes), and an **Edit meaning** field for the card.
  - **Grammar:** the word's form ("past of 食べる") and matched patterns, each with title, level
    and note. Shown only when there is something to show.
  - **Characters:** each kanji's meanings, readings, stroke count and level (KANJIDIC).
- **Notices:** "Not in the dictionary" for names and slang (offer *Edit meaning*); a note that the
  dictionary reading differs from the text that was read, when the OCR'd form and its reading disagree.
- **Footer:** Copy. (Yomitan stays one Shift+hover away.)

### 2.7 Flashcards tab
```
┌────────────────────────────────────────┐
│ Due 8 · New 3/10 · Total 54   sort ▾ ⛭ │
│ ┌────────────────────────────────────┐ │
│ │            見えた                    │ │  front: the word (furigana optional)
│ │   "りくが 見えたぞ！" (context)       │ │         and the line it came from
│ │                                    │ │
│ │              [ Flip  Space ]       │ │
│ └────────────────────────────────────┘ │
│  back: みえた · is visible (見える)     │
│        screenshot of the frame         │
│  [Again 1] [Hard 2] [Good 3] [Easy 4]  │  each shows the next interval
└────────────────────────────────────────┘
```
- **Review:** Flip (Space / gamepad A), grade with **1–4** (Enter = the highlighted one), **H**
  plays the word, gamepad B = Again. Undo last grade.
- **Card tools:** edit meaning, add a note and tags, suspend, mark known, delete (soft).
- **Browse list:** search, filter (game, status, tag), sort **Due first · Newest · A–Z ·
  Weakest · Most missed**.
- **Settings:** daily new-card limit, show context line on front, show screenshot on back.
- Empty state: "Nothing due. Play a bit and add words with the + chips."

### 2.8 Quiz tab
- **Setup:** type (**Vocab · Expressions · Listening**), direction (**Both ways · What it means ·
  How to say it**), difficulty (**Easy · Normal · Hard**, each with a one-line help like the
  reference), source (**Mixed · Recent · Everything**), number of questions.
- **Question:** the prompt, 3–5 options (keys 1–5), instant right/wrong feedback with a short
  cheer line, a progress bar and a streak counter. Listening questions play the audio first.
- **Summary:** score, the words you missed, "Add missed words to reviews".
- **Pop quiz while playing** (optional): every N lines, a small quiz pauses the game.
- Needs at least 4 usable words; otherwise: "Add a few more words first."

### 2.9 Game menu
Save / load (slots + autosave; a game resumes from its autosave when opened), game speed, fullscreen, text size, controls, open Settings. The
window menu has **Yomitan → Settings / Search** (Yomitan's own windows) and **Open GBA folder**.

## 3. Controls

| GBA | Keyboard (as in the reference) | Gamepad |
|---|---|---|
| D-pad | Arrow keys | D-pad / left stick |
| A / B | Z / X | South / East |
| L / R | A / S | LB / RB |
| Start / Select | Enter / `\` | Start / Back |
| **Read text** | **Space** | Y |
| Play line voice | V | — |
| Older / newer line | B / N | — |
| Save | Ctrl+S | — |
| Fast-forward (hold) | Tab | RT |

Panel keys do not fire while a text field is focused. All bindings are rebindable.

## 4. Learning logic

- A word is *new* until it has a card or a status. Known and Ignored words get no chips; Ignored
  words also get no gloss.
- Furigana shows on kanji words by default; a level preset (All words / New words / Furigana only /
  No help; the idea follows the reference, the names are ours) sets which aids are on. Words marked
  Learning keep their aids; Known and Ignored words lose them under the middle two presets.
- The grammar box lists only patterns above your chosen level cutoff if you set one.
- FSRS decides review timing; the app never overrides it except through suspend and Known.

## 5. Visual design

- **Mood:** handheld-era warmth with a calm, readable panel; the game keeps crisp pixels.
- **Game canvas:** whole-pixel scaling only, `image-rendering: pixelated`.
- **Type:** Noto Sans JP (self-hosted, offline) for Japanese; a humanist sans for English UI; a
  pixel face only for small labels. Japanese is the largest text in the panel; furigana ~50 %.
- **Colour:** tokens on `:root`, light and dark themes, dark by default. A subtle colour per
  part of speech on the underline; colour is never the only signal.
- **Motion:** ≤ 150 ms, off under `prefers-reduced-motion`.

## 6. Accessibility

- Everything reachable by keyboard; visible focus; the hover tip opens on focus; the word card is a
  dialog with focus trapping and Esc to close.
- The line list is an `aria-live="polite"` region so new lines are announced.
- Real `<ruby>`/`<rt>` markup and `lang="ja"`.
- Flashcard grading and quiz answers are fully keyboard-operable.
- Text size affects the panel, not the game canvas.

## 7. Copy and tone

Short and plain. Errors say what happened and what to do:
"No Japanese text found in the box. Check Settings → Text boxes, or press Space to try again."

## 8. Settings

| Section | Contents |
|---|---|
| Text boxes | Redraw dialogue/speaker boxes, ignore area, presets, **OCR engine**, **Test read**, **Save test frame** (dev), auto-read on/off |
| Reading | Furigana, romaji, meanings under words, grammar box, level preset |
| Words | Hover tip on/off and delay, status defaults, per-game names list, Yomitan on/off, open Yomitan settings |
| Sentences | Voice. (Google Translate / DeepL link-outs: later) |
| Flashcards | Daily new cards, context on front, screenshot on back, FSRS target retention |
| Quiz | Default type / direction / difficulty / source, pop quiz on/off and frequency, sound |
| Panel | Side (right/left), width, text size |
| Controls | Keyboard and gamepad bindings |
| Game | Autosave interval, speed, pause on read (off by default) |
| Theme | Light / dark / system |
| Data | Export / import backup (JSON), clear history, dictionary status and attribution |

## 9. Planned: next update (not built)

See [`project_brief.md`](project_brief.md) → *Next update* for scope and open questions.

### 9.1 Pause

- A **Pause / Resume** button in the bottom bar, a key and a pad button (rebindable, listed in
  Settings → Controls and in the hint row).
- While paused: a visible "Paused" mark over the game, the same way pause-on-read shows
  "Paused. Press any game key to go on." today. **Read text** and the whole panel keep working.
- To decide: whether a game key resumes (as pause-on-read does) or only the pause control does;
  whether losing window focus pauses.

### 9.2 More consoles

- **Library:** each game shows its console; games of every console in one list.
- **Play:** the game area follows the console's screen (GBA 240×160, SNES 256×224, NDS two 256×192 screens,
  PS1 and PSP larger and not always one fixed size). NDS needs a layout for two screens next to
  the panel, and pointer input on the touch screen.
- **Mark the text boxes:** drawn on the console's own screen; for NDS, on either screen.
- **Controls:** per-console button sets and hint rows; analog sticks for PS1 and PSP.

### 9.3 UX revamp

Scope not set. Rough spots noted on 2026-11-30, as inputs:

- The bottom bar wraps onto a second row at the default window size, and the panel header does
  too since the Furigana and Words switches were added.
- Notices disappear after 3 seconds (too fast for an error message) and can sit behind a dialog.
- A game's first start opens "Mark the text boxes" before the game has been seen.
- Reading one box with several engines adds duplicate lines unless the ▼ arrow is marked as an
  ignore area; the app does not say so.
- Buttons use emoji as icons (🔊 ✎ ⧉ 💾 🗑).

The principles in §1 still hold: the game is the lesson, Japanese stays plain selectable text, and
the visual identity is our own, not the reference's.
