# Reference Analysis — emulingo.com `/play`

Second pass, 2026-11-28, done with REA. It adds what the first pass (landing page, 2026-11-25)
missed: the play screen's side panel, the word card, flashcards, quiz and the vocab data model.
Everything here comes from the shipped client code and one screenshot; nothing was clicked past
the game picker, no account was created and no translation was requested.

**This is design input only.** Do not copy its code, prompts, copy, art or demo ROMs. Our app has
its own name and look (see `project_brief.md`).

## 1. How this was analyzed

| Step | Tool | Result |
|---|---|---|
| Passive page inspection of `https://emulingo.com/play` in an isolated headless browser (no login) | `inspect_web_page`, `capture_web_screenshot` | Guest `/play` is a **game picker**; evidence `ev_7b3406f5…`, `ev_4b595336…` |
| Application graph of the 7 chunks that hold the play, reader, quiz and review code | `analyze_javascript_application` (selected `source_paths`) | 104 modules, 1,526 findings; evidence `ev_20d84d7e…`. **Coverage partial**: the semantic graph hit its node limit and 27 other files were out of scope |
| Feature trace for "flashcard" | `trace_application_feature` | 449 nodes, 672 edges; evidence `ev_dabcc53c…`. Mostly low-confidence references, so it located code but gave few facts |
| Direct reading of the located modules | search + manual reading of the minified code | Source of the facts below |
| User's screenshot of a logged-in `/play` session | `reference/play-user-screenshot.png` | Layout and the translation panel |

The first attempt (all 35 chunks at once) exhausted REA's memory budget. The investigation was
checkpointed to disk and reset, and the analysis re-run on the 7 relevant chunks.

Limits: static analysis only; no API traffic was observed; server behaviour is inferred from what
the client sends. "Observed" below means seen in the client code or the screenshot.

## 2. The play screen

See `reference/play-user-screenshot.png`.

- **Layout:** a side panel next to the game (left in the reference), the GBA screen, a controls
  hint row (Z=A, X=B, arrows, Enter=Start, `\`=Select, A=L, S=R), then **Save** (Ctrl+S), a big
  **Translate** button (Space), a mute button and a **Menu**.
- **Panel tabs:** **Translations · Flashcards · Quiz**, plus a settings button. A **Quest** tab
  exists but is feature-flagged ("coming later").
- **Panel header:** a **Play (V)** button, pager `‹ 1/1 ›` with keys **B** (previous) and **N**
  (next).
- **A translation entry:** speaker name with its English meaning, then the dialogue as words
  with **furigana above kanji only**, a **short gloss under each word** (dotted underline), the
  English translation of the whole line, a **grammar tip** box, **"+ word" chips** (add to
  flashcards), and 👍 / 👎 / delete.
- **Guest `/play`:** `reference/play-guest-picker.png`. "Bring your own game" (`.gba` file or
  drop), plus three demo cartridges (a language dropdown on each; one has Beginner/Standard).
- **Second screen:** the same panel can run in its own window or on another device (`/panel/*`
  routes, a pair code, a placement setting).

## 3. Word interaction (observed)

- **Tap a word** → a word card:
  - header: part of speech · level, the word (with furigana), reading/romaji, "Dictionary form",
    a play button;
  - a **status switch: Learning / Known / Ignored**, with a note per state ("Not in your cards
    yet", "In your cards · not reviewed yet", "In your reviews", "Marked known", "Ignored · no
    help, no reviews");
  - tab **Meaning**: "Here" (the meaning in this line), "Other meanings", "Examples", usage note;
  - tab **Grammar**: the word's form ("past of 食べる") and grammar patterns, each with a title,
    level and note;
  - tab **Characters**: per-kanji information;
  - a warning "This reading couldn't be checked — compare it with the game" when a reading is
    unverified.
- **How it is produced:** `POST /api/reader/lines` returns tokens for a line (text, lemma,
  reading, romanization, pos, gloss), cached in `localStorage` (last 120). `POST /api/reader/word`
  returns the card for one word (surface, lemma, reading, pos, gloss, line, translation). Both are
  server (AI) calls. **That is the part we replace** with kuromoji, a dictionary and a rules table.
- **Furigana:** a Japanese check splits a word into **kanji runs and other runs**, so ruby goes
  only over kanji (見えた → み over 見). We should do the same, not ruby over the whole word.

## 4. Flashcards (observed)

- **Scheduler: FSRS**, bundled in chunk 959 (states New/Learning/Review/Relearning, ratings
  Again/Hard/Good/Easy). This is the algorithm in the `ts-fsrs` package we already chose.
  It runs **in the browser**; the server's `/review` endpoint only reports XP (`{correct}`).
- **Card (`vocabItems`):** `id`, `term`, `kind` (word | expression), `reading`, `romanization`,
  `meaning` (max 200 chars), `partOfSpeech`, `gameId`, `context` (the line it came from),
  `example` {original, translation, gameId, source: "game"}, `createdAt`, `updatedAt`, `srs` (the
  FSRS card), `strength`, `nextReviewAt`, `timesCorrect`, `timesWrong`, `stage`, optional `note`,
  `tags`, `suspended`, `knownAt`; deletes are **soft** (`deletedAt`).
- **Behaviour:** duplicates are merged by a normalized term; a **daily new-card limit**
  (`emulingoNewCardsToday`); sort **Due first / Newest / A–Z / Weakest / Most missed**.
- **Review screen:** **Flip** (Space or pad A), grade with keys **1–4** (Enter = highlighted),
  **H** plays the word, pad B = Again. A **"Say it"** mode records speech for a pronunciation
  check (server speech-to-text, so out of scope for us).

## 5. Quiz (observed)

- **Question types:** Vocab, Expression, **Listening** (plays the audio, you pick the answer).
- **Direction:** both ways / what it means / how to say it.
- **Difficulty:** Easy ("other words you've met, clearly different"), Normal ("look or sound
  alike, related ideas"), Hard ("trickiest look-alikes, false friends and misspellings";
  readings hidden until you answer). The option count per level was not extracted.
- **Source:** Mixed (about 60 % from your last 30 translations and reviews, the rest from every
  word met), Recent, Everything.
- **Distractors come from the server:** `POST /api/quiz/options` returns per item
  `soundAlikes`, `neighbors`, `traps`, `misspellings`, `twists`, `synonyms`, `equivalents`,
  cached locally. **We must generate these by rules** (see `architecture.md` §3.8).
- **Extras:** streak counting, a quiz sound toggle, and an optional **pop quiz while you play**
  (every ~N translations, game paused).

## 6. Other observed facts

- Settings include: reader mode and presets (Starter / Building / Reading / Immersion / Custom),
  meanings under words, readings above words, show explanations, pop quizzes, panel placement and
  width, theme, controls, and "share screenshots to improve translations".
- Local storage is mostly `localStorage` keys (`vocabItems`, `emulingoReaderLines`,
  `emulingoStudyDays`, `emulingoNewCardsToday`, `emulingoLearnerPreferences`, panel keys …) and
  one IndexedDB (`indexedDB`, store `files`) for ROMs and saves. It syncs to Firestore for signed-in
  users (per-user collections, including `studyDays`).
- Gamification: XP, "Quest", streaks, paywall. Not needed.

## 7. What we take and what we change

| Reference feature | Ours |
|---|---|
| AI translation of each line | **Dropped** (no LLM for now). Sentence tools instead (copy, edit, voice, save as card; Google Translate / DeepL links later) |
| AI word tokens + glosses | kuromoji tokens + **JMdict** glosses |
| AI "Here" meaning (in context) | Dictionary senses, ranked by part of speech. Honest limit: no context-aware pick |
| AI grammar tips | Our **rules table** (form + patterns, with level) |
| Characters tab | **KANJIDIC** data |
| FSRS in the browser | **Same**, with `ts-fsrs` |
| AI quiz distractors | **Rule-based** distractors from your cards and the dictionary |
| Listening quiz / play button | Browser `speechSynthesis` (`ja-JP`) |
| "Say it" pronunciation check | Parked (needs speech-to-text) |
| Firestore sync, XP, Quest, paywall | **Dropped** |
| `localStorage` for cards | **IndexedDB** (larger, structured) |

## 8. Unknowns

- Exact option counts per quiz difficulty, FSRS parameters used, and daily limits.
- What the server prompts do, and how it chooses the "Here" meaning.
- Anything behind the login that is not in the client bundles.
- 27 chunks were not graph-analyzed (emulator, Firebase, landing, i18n); the semantic graph for
  the 7 analyzed chunks is truncated, so absence of a finding is not evidence of absence.
