# Design — Local GBA Language Tutor

Product and UX design. Feature behaviour follows what we observed in the reference app's UI strings
and client code; the **visual identity is our own** (no copied names, art, fonts pairing or copy).

## 1. Principles

1. **The game is the lesson.** Never pull the player out longer than needed; panels sit beside the
   game, quizzes are short and optional.
2. **One button to understand.** Translate is always one key / one tap away.
3. **Help scales with level.** Readings, meanings and tips can be dialled from "starter" to
   "immersion".
4. **Local and honest.** Show when a model is loading or slow; never fake progress.

## 2. Screens & navigation

```
/            Library     – your ROMs, continue last game, add ROM
/start       Onboarding  – Japanese level, model check, first ROM
/play/:romId Play        – emulator + translation panel (main screen)
/review      Review      – history, vocab, flashcards, quiz
/settings    Settings    – sectioned (see §6)
/panel       Panel only  – translation panel for a second window / device (M5)
```

### 2.1 Onboarding (first run)
No language pickers: the app is Japanese → English only.
1. Pick **Japanese level**: complete beginner (kana not learned yet) / beginner / intermediate /
   advanced. Feeds the prompt and the reader preset.
2. **Model check**: ping Ollama, list installed models, recommend one; show VRAM hint. Block
   Translate (not play) until a vision model is available.
3. Add a Japanese ROM (drag-drop `.gba`), with a short "where to get a game legally" note.

### 2.2 Library
- Grid of cartridges: title (from header), last played, save count. Click → Play.
- "Insert a new game" tile. Per-game menu: rename, delete, export saves.

### 2.3 Play (main screen)

Desktop (≥ 1024 px):
```
┌───────────────────────────────────────────────┬──────────────────────────────┐
│ ☰ Game menu        Game title        ⏩ 1×  💾 │  TRANSLATION        ◀ 12/40 ▶│
│                                               │ ┌──────────────────────────┐ │
│          ┌───────────────────────┐            │ │ [Speaker] ナナミ          │ │
│          │                       │            │ │ おはよう！ きょうは…      │ │
│          │   GBA screen 3×       │            │ │ ohayō! kyō wa…           │ │
│          │   (integer scaled)    │            │ │ Good morning! Today…  🔊 │ │
│          │                       │            │ ├──────────────────────────┤ │
│          └───────────────────────┘            │ │ 💡 tip: きょう = today    │ │
│                                               │ │ [きょう] [おはよう] [+4]  │ │
│     [ T  Translate current screen ]           │ └──────────────────────────┘ │
│  on-screen D-pad / A B / L R  (touch only)    │ 👍 👎  ✎ correct   🗑        │
└───────────────────────────────────────────────┴──────────────────────────────┘
```
Mobile / narrow: game on top, panel as a bottom sheet (collapsed = translation line only; tap to
expand). On-screen controls shown on touch devices, hidden with keyboard/gamepad.

**Translation panel content**, in order:
- **Regions** grouped by kind: speaker name, dialogue, choices (each choice its own row), UI text.
  Each row: Japanese (large, furigana above kanji via `<ruby>`) → romaji (optional, small) →
  English translation.
- **🔊** per row (TTS). Speaker name has its own play button.
- **Tip** (one sentence, toggleable).
- **Vocab chips** (≤ 6). Tap → word card (reading, meaning in this line, part of speech,
  status Learning / Known / Ignore, "add to flashcards").
- **History pager** ◀ ▶ and "jump to latest".
- Feedback: accurate / not accurate / correct the text (stored, used for a future few-shot set).

States: idle · capturing · thinking (spinner with elapsed seconds) · result · no text found ·
model offline (inline help with the command to start Ollama) · cloud quota used up ("Gemini's
free quota is used up for today, switched to local").

A small badge on the panel shows where the last result came from (**Local** / **Cloud: Gemini**),
so the player always knows whether data left the machine.

**Game menu**: save game (slots + autosave), load, game speed, sound, auto-voice, controls/keys,
fullscreen, text size ±, flashcards, quiz, tips, panel window.

### 2.4 Word reader (M3)
Tap any word in the original line → popover with reading and meaning **in that line's context**
(`/api/reader/word`). Kuromoji already splits the line into words, so tap targets are exact even
though Japanese has no spaces. Options from settings: furigana above words, meanings under words,
scope all words / new words only / kanji words only.

### 2.5 Review (M3)
Tabs: **History** (searchable list of lines, filter by game), **Words** (vocab with status),
**Flashcards** (SRS due queue; grades Again/Hard/Good/Easy), **Quiz**.

Quiz types (observed in reference): **Vocab**, **Expression**, **Listening** (play TTS, pick
meaning). Direction: what it means / how to say it / both. Difficulty easy/normal/hard. Source:
recent / everything. Pop quiz while playing: 3–5 questions every ~N translations (light/normal/often),
game paused while answering, feedback lines like "Nice!", "Correct!".

### 2.6 Companions (M4)
Characters from the current game you can chat or talk with in Japanese (with English help on tap).
- **Add someone on screen**: capture frame, crop a 64×64 avatar, VLM proposes name/persona from
  recent lines.
- **Phone UI**: contacts list → chat or call. Call = turn-based voice: hold-to-talk (or VAD),
  live captions via Web Speech API if available, reply spoken by TTS.
- **Ask the tutor** ("what did they say?", "how do I say…?") as a separate helper character.
- After a session: **recap** with phrases learned, "say it this way" corrections, rating of each
  of your lines (Brilliant → Blunder scale is a fun idea from the reference; keep or simplify).
- Conversations stored locally only; toggle "keep conversations".

### 2.7 Second screen (M5)
"Open panel window" (pop-out, same browser) or "Pair another device": show a URL + 6-digit code;
the phone shows the panel and updates live. Good for dual-screen handhelds.

## 3. Controls

| GBA | Keyboard default | Gamepad |
|---|---|---|
| D-pad | Arrow keys | D-pad / left stick |
| A / B | X / Z | South / East |
| L / R | A / S | LB / RB |
| Start / Select | Enter / Backspace | Start / Back |
| **Translate** | **T** | RS click / Y |
| Fast-forward (hold) | Space | RT |
| Save / Load quick | F5 / F8 | — |
| Replay last line audio | V | — |

All rebindable in Settings → Controls (Gamepad API).

## 4. Learning logic

- **Level → prompt**: complete-beginner gets short literal translations + more tips; advanced
  gets natural translations, tips only for idioms.
- **Reader presets**: Starter / Building / Reading / Immersion / Custom → which aids are on
  (readings, meanings, line romanization) and for which words (all / new / off).
- **Focus**: balanced / speaking / reading / kanji (biases tips and quiz types).
- **Kana stage**: complete beginners see romaji everywhere until they turn it off; a kana-reading
  quiz type covers hiragana/katakana met in play.
- **Vocab status**: new words auto-added as Learning; Known/Ignore hide them from quizzes and
  "new words only" aids.
- **SRS**: FSRS (or SM-2 for simplicity) on vocab marked for flashcards.

## 5. Visual design

Our own identity — retro-friendly but clean, not a copy of the reference.
- **Mood**: handheld-era warmth, crisp pixels for the game, modern readable UI around it.
- **Game canvas**: integer scaling only, `image-rendering: pixelated`, optional subtle LCD shader.
- **Type**: one pixel display face for headings/buttons (sparingly), one humanist sans for English
  UI, and a Japanese face for original text (e.g. Noto Sans JP), self-hosted for offline use.
  Japanese text is the largest text in the panel; furigana uses `<ruby>`/`<rt>` at ~50 % size.
- **Colour**: tokens on `:root` with light and dark themes; dark default while playing.
  Region kinds colour-coded subtly (speaker, dialogue, choice, UI). Quiz types get a colour each.
- **Motion**: short (≤ 150 ms), disabled under `prefers-reduced-motion`.

## 6. Settings (sections)

| Section | Contents |
|---|---|
| Game | Pause on translate, auto-save interval, game speed, screen filter |
| Level | Japanese level (no language pickers: Japanese → English only) |
| Reading | Furigana on/off, romaji on/off, show tips |
| Word reader | On/off, preset, focus, aids, scope |
| Quizzes | Pop quizzes on/off, frequency, size |
| Audio | Master/game/voice volume, auto-voice, Japanese voice, speech rate |
| Controls | Keyboard + gamepad bindings, show on-screen keys |
| Theme | Light / dark / system, text size |
| Models | Per job (vision, text, TTS, STT): **Local** or **Free cloud** provider + fallback order; Ollama URL and models; cloud API keys (masked); TTS voice; test buttons; keep-alive. Each cloud choice shows a "sends screenshots/audio off this machine" note and today's remaining quota when the provider reports it |
| Second screen | Pop-out panel, pair device, stop sharing |
| Companions | Show companions, keep conversations |
| Data | Export / import backup, delete learning data, clear translation cache |

All settings are local; no "syncs when signed in" scopes needed.

## 7. Accessibility

- Every control reachable by keyboard; visible focus.
- Translation panel is an `aria-live="polite"` region; new result announced.
- TTS for every line doubles as a screen-reader-independent read-aloud.
- Text size control affects the panel (not the game canvas).
- Colour is never the only signal for region kind or quiz correctness.

## 8. Copy & tone

Friendly, short, game-flavoured but not cutesy. Errors say what happened and what to do:
"Couldn't reach the model — is Ollama running? `ollama serve`".
