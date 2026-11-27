# Reference Analysis — emulingo.com `/play`

Second pass, 2026-11-28, done with REA. It adds what the first pass (landing page, 2026-11-25)
missed: the play screen's side panel, the word card, flashcards, quiz and the vocab data model.
A third pass (same day, §9) adds the numbers: quiz recipe, FSRS settings, presets, controls,
capture and saves.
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
  readings hidden until you answer). Option counts: 3 / 4 / 5 (see §9.1).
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

Resolved by the third pass (§9): option counts per difficulty, FSRS parameters, daily limits,
pop-quiz cadence, reader presets, controls, capture format, emulator core. Still open:

- What the server prompts do, how it chooses the "Here" meaning, and how it builds the distractor
  lists (`soundAlikes`, `neighbors`, `traps` …). Only their client-side caps and use are known.
- Which part of the screen the server reads: the client always sends the whole screen; the
  speaker / dialogue / choice regions come back from the server.
- Whether pop quizzes fire for an ordinary signed-in user with Quest off. The trigger takes a
  "require Quest" flag whose controlling value (a play-screen flag) was not resolved (§9.1).
- What sets the card `stage` field when present (server-provided curriculum stage; only the
  fallback by kind / part of speech is known).
- Exact content of the "Save" path (`quick` slot vs. cloud copy) and whether any periodic local
  autosave exists elsewhere (none found in the play chunk; see §9.5).
- Anything behind the login that is not in the client bundles.
- Static analysis only: none of this was observed running.

## 9. Third pass (2026-11-28)

Method: plain text search over `bundles/` plus a throwaway line-breaking reformat in a scratch
directory (outside the project), then reading the located modules. No REA call was needed this
time and no web page was opened. Confidence: **observed** = read directly in the client code;
**inferred** = follows from code read but depends on a link not fully traced; **not found** =
searched, with the search terms given. Chunk numbers are the webpack chunk file prefixes.

### 9.1 Quiz (chunks 623, 153, 940, 774, main)

**Options per difficulty (observed, 623 + 940):** Easy **3**, Normal **4**, Hard **5** (the
correct answer plus 2 / 3 / 4 distractors). The setup screen's help text reads these numbers
from the same table. Hard also hides readings until answered.

**Setup defaults (observed, 623; saved in `localStorage` `emulingoPracticeQuiz`):**
size **20**, selectable **5 / 10 / 15 / 20 / 25 / 30**; types all three (Vocab, Expressions,
Listening; empty selection falls back to all); direction **Both ways**; source **Mixed**;
difficulty **Normal**. Actual count = min(chosen size, questions the pool can make), at least 1.

**Minimum to start (observed, 153):** **10 words** in the pool; otherwise the quiz refuses
("start at 10 words"). (The "at least 4 cards" message seen elsewhere belongs to the hidden
Quest feature, chunk 361, and to the pop quiz, not to this quiz.)

**Pool (observed, 623):** words come from two places, merged by language + normalized term:
(a) the vocab lists attached to past translations, (b) flashcards that are not deleted or
suspended and have a term and meaning. Kind mapping: word → Vocab; expression / phrase /
sentence → Expressions; letters are skipped. Lines (for listening) are dialogue/choice regions of
past translations, 3–90 characters, with a translation.

**"Recent" (observed, 623):** a word is recent if it came from one of the **30 newest
translations**, or its card is among the **30 most recently reviewed** cards.
- *Mixed:* round(**60 %** × count) drawn from recent items, the rest from non-recent items, then
  recent again if short.
- *Recent:* recent items first, then the rest. *Everything:* all shuffled equally.
- Within a group, items are shuffled.

**Question building (observed, 623):**
| Type / form | Prompt | Options |
|---|---|---|
| Vocab or Expression, "what it means" | the term in the learning language (reading shown unless Hard) | meanings |
| Vocab or Expression, "how to say it" | the meaning | terms, each with its reading |
| Both ways | each question picks one of the two at random (50/50) | |
| Listening, word ("hear word") | audio of the term | terms (written forms) |
| Listening, line ("hear line") | audio of a game line | line translations |
| Listening, build ("order the words") | audio of a line | word tiles to put in order; only for space-separated languages with 2–9 words, so never for Japanese (falls back to "hear line") |
- When Listening is mixed with Vocab/Expressions, about **20 %** of the questions are listening;
  of those about **60 %** are lines (at least 1 if there are 2+), the rest single words. Items
  whose audio is already cached are preferred for listening.
- The order-the-words question adds 1 / 2 / 3 decoy tiles for Easy / Normal / Hard.
- Four short options with no readings are laid out in two columns.

**Distractor recipe (observed, 623).** Each question has one "slot" per distractor; each slot is
a priority list of categories; the first acceptable candidate wins.
- Categories: *sound* (server sound-alikes), *near* (server neighbours), *trap* (server false
  friends; only for "what it means"), *spell* (server misspellings; only for "how to say it", not
  listening), *twist* (server altered sentences; lines only), *deckForm* (your other words whose
  normalized form is ≥ 40 % similar by edit distance, bonus for same lemma and same part of
  speech), *deckKind* (your other words of the same kind, same part of speech first, then similar
  length), *deckLine* (your other lines with overlapping words and the same end punctuation),
  *deckPlain* (random other words, preferring clearly different forms and same part of speech).
- Slots per difficulty, words, "what it means":
  Easy: plain, plain · Normal: trap→sound, near→deckKind, deckForm→sound→near ·
  Hard: trap→sound, sound→deckForm, near, near→deckForm→sound.
- Words, "how to say it": Easy: plain, plain · Normal: sound, sound→deckForm, near→deckForm ·
  Hard: sound, sound, near→deckForm, spell→deckForm→sound.
- Listening line: Normal: twist, twist, deckLine · Hard: twist, twist, twist→deckLine, deckLine.
- Listening word: Normal: sound, sound→deckForm, deckForm→sound · Hard: sound, sound,
  sound→deckForm, deckForm.
- Expressions override the word tables (Normal/Hard) with neighbour-first lists, e.g. "what it
  means" Hard: near, near→sound, sound, sound→deckKind.
- **Shortfall rule:** if a slot finds nothing, it tries a per-difficulty fallback list
  (e.g. Normal "what it means": sound, near, deckForm, deckKind, deckLine, deckPlain; Easy uses
  deck categories only). If still short, the fallback list is run again with the length-similarity
  check relaxed. A question with **fewer than 2 distractors is dropped**; if no question survives,
  the quiz shows a "couldn't build a quiz yet" error.
- **Rejection rules:** an option is dropped when it is empty, a duplicate, the answer itself,
  equivalent to the answer (same after removing leading articles; one contains the other when
  both ≥ 3 chars; or one's content words are a subset of the other's), shares a long prefix with
  the answer term (all but 2 chars, min 3; misspellings exempt), or has a meaning equivalent to the
  answer's. In the strict pass the option's length must be ≥ 30 % of the answer's. At most one
  homophone is allowed, and none for kana-only targets or "hear word".
- **Japanese kana rule:** when the answer is a kana-only term and the options are terms, kanji
  distractors are shown in their kana reading (katakana if the answer is katakana), so the script
  does not give the answer away.
- **Server timing (observed, 153):** Easy never asks the server. Normal/Hard send up to 30 items
  per request (request timeout 45 s) and wait at most **12 s** before starting with what they
  have; questions not yet reached are rebuilt when late results arrive. Candidate lists are cached
  in `localStorage` (`emulingoQuizCandidates8`, 1,200 entries, LRU) and prefetched (60 items in
  batches of 30) once the pool has 10 words. Client caps per item: sound-alikes 5, neighbours 5,
  traps 2, misspellings 2, twists 3, synonyms 6, equivalents 4.

**Answer keys (observed, 623):** 1…N answer, Enter next, Esc leave (skip for pop quiz); pad
D-pad, A choose, B leave.

**Streak (observed, 940):** consecutive correct answers in the current run; a wrong answer
resets it to 0; the best run is also kept. Highlighted from 2 upward. No cross-session quiz
streak (the "Streak N days" elsewhere is a study-day streak, Quest chunk).

**Effect on scheduling (observed, 623 + main) — this contradicts our architecture note:** a
quiz answer *does* touch FSRS for words that have a card. Wrong → the card is graded **Again**.
Right → graded **Good, but only if the card is currently due**; a right answer on a not-yet-due
card changes nothing. `timesCorrect` / `timesWrong` are **not** incremented by quizzes (only by
flashcard reviews). Quiz-only words without a card are not affected.

**Pop quiz (observed, main + 940 + 774):**
- Setting "How often": **Off / Light ≈30 / Normal ≈15 / Frequent ≈8** translations; default
  **Normal** (so on); turning the checkbox on sets Normal.
- **3 questions**, built from your cards (not deleted/suspended/known); needs **≥ 4** such cards.
  Candidates: newest cards of the current game if it has ≥ 3, else all; the 12 newest or those
  added in the last 2 days, at most 24.
- Counting: a counter in `localStorage` (`emulingoPopQuizCount`) goes up only when a translation
  found text. When it reaches the threshold the quiz opens **8 s** later; if the page is hidden
  or something else is open it retries every 3 s; the counter then resets to 0. The game pauses.
- *Inferred / open:* the trigger takes a "require Quest" flag, so for some users it may only run
  with Quest on.

### 9.2 Flashcards (chunks 985, main, 959)

- **Library:** `ts-fsrs` (FSRS-6, 21 weights) bundled in 959. **Parameters (observed, main):**
  requested retention **0.9**, fuzz **off**; everything else is the library default:
  maximum interval **36,500 days**, short-term scheduling **on**, learning steps **1 min, 10 min**,
  relearning step **10 min**, **default weights** (no custom weights found).
- **Daily limits (observed, main + 985 + 361):** new cards per day **10** (choices **5 / 10 /
  20**); daily goal **20** reviews (choices **10 / 20 / 40**) caps the session queue unless the
  user chooses to keep going. Queue = due cards (oldest due first) + up to (new limit − new
  already started today) new cards (oldest added first), then cut to the remaining goal.
  "New today" is a list of card ids per local date (`emulingoNewCardsToday`, ≤ 200 ids); a card
  counts when it is graded for the first time.
- **New card:** due **immediately** (due time = creation time), strength 0, counters 0, no FSRS
  state stored until first review (an empty FSRS card with that due time is made on demand).
- **Strength (observed, main):** 0 unless the FSRS state is Review; then by scheduled interval:
  ≥ 1 day → 1, ≥ 3 → 2, ≥ 7 → 3, ≥ 14 → 4, ≥ 30 → 5. "Mastered" = strength 5. "Mature" =
  Review with interval ≥ 21 days; "stable" (Quest) = known or interval ≥ 7 days.
- **Stage (observed, main):** a stored stage if present; else by kind: letter/character 1,
  expression 2, phrase 3, sentence 5, verb (part of speech contains "verb") 4, other words 2. Used
  by Quest and quiz bookkeeping, not by scheduling.
- **Word status from cards (observed, main):** Known if any card for that word has `knownAt`;
  Ignored if all its cards are suspended; Learning if any card was reviewed or has a non-New FSRS
  state; otherwise New; no card = unseen.
- **Sorts (observed, 985):** *Due first* = next review time ascending, Known/Ignored last.
  *Newest* = created descending. *A–Z* = locale collator, accent/case-insensitive.
  *Weakest* = strength ascending, then more `timesWrong` first. *Most missed* = FSRS lapses
  descending (falls back to `timesWrong`), then `timesWrong` descending.
- **Duplicate merge (observed, main):** term normalized by Unicode NFKC, trim, locale lowercase.
  **No kana folding.** Scope: same game and same learning language. Adding a duplicate does
  nothing (the existing card is kept unchanged). Store keeps at most 2,000 records; soft-deleted
  ones are purged after **90 days**. Context line stored up to 240 chars, meaning up to 200,
  note 500, tags 12 × 32.
- **Undo (not found):** searched the review component and all chunks for "undo"; only the Quest
  word-order question has an undo (Backspace). No grade undo.
- **Review session (observed, 985):** Flip = Space / Enter / pad A; flipping also speaks the
  word (except in listening mode, which auto-plays on show). After flip: 1–4 grade, ←/→ move the
  highlight, Enter grades the highlighted one (default **Good**), H plays, pad B = Again. Each
  grade button shows its next interval (m / h / d / w / mo / y). **Again re-inserts the card 3
  positions later** in the same session. Keys ignored while typing in a field.
- **Card face (observed, 985).** Without Quest, each review picks one of *recognition*,
  *production*, *cloze* (only if the saved game line contains the term), *listening*, rotating by
  a hash of card id + review count.
  - Front: recognition = the term (ruby only when the reader's readings setting is "all") + a
    part-of-speech chip + the game line with the term highlighted; production = the meaning;
    cloze = the game line with a gap + the meaning as hint; listening = a big play button.
  - Back: term with ruby, transliteration, meaning, dictionary-form chip and grammar chips,
    "Also:" alternative meanings, your note, and the game line with its translation. A footer
    shows saved date, times seen, and lapses.

### 9.3 Reader presets (main, module for reader preferences)

Observed values:
| Preset | Readings above words | Meanings under words | Whole-line pronunciation | Sentence translation | Assume known |
|---|---|---|---|---|---|
| Starter | all words | all words | off | always shown | none |
| Building | new words | new words | off | always shown | basic (N5) |
| Reading | new words | off | off | tap to show | intermediate (N5+N4) |
| Immersion | off | off | off | tap to show | intermediate |
- "New words" means words whose state is unseen / new / learning; Known and Ignored words get
  neither reading nor meaning. "Assume known" treats words not in your cards as known when their
  server level is N5 (basic) or N5–N4 (intermediate), so they also lose aids.
- Default preset is **"Match my level"**: complete beginner → Starter, "refining" → Reading,
  otherwise Building. Choosing any individual option switches the preset to Custom.
- Other reader options and defaults: show words for **Other scripts** (auto) / every language /
  off; focus **Balanced** / Speaking (adds whole-line pronunciation, romaji) / Reading /
  Characters (forces meanings to "new words" if off); word colours **by status** / by part of
  speech / none; open word card **on click** / on hover; learner tip **tap to open** (default) /
  show / off (off turns "show explanations" off); sentence translation also has "hide when I
  know it".
- Meanings under words never show for names or numbers, and are turned off in the compact
  ("dense") layout unless set to "all".

### 9.4 Controls (chunks 846, 623, 153, 940, 985)

- **Keyboard → GBA (observed, 846 + 623):** arrows = D-pad, Enter = Start, Backslash = Select,
  Z = A, X = B, A = L, S = R.
- **Panel / app keys (observed):** Space = translate (key code, so any layout), M = mute,
  Ctrl/Cmd+S = save, V = play the current line, N = newer line, B = older line (at the first one
  it loads earlier history). Flashcard and quiz keys as in §9.1–9.2. Esc closes the menu.
- **Suppression while typing (observed):** handlers return early when the event target is an
  input, textarea, select or content-editable element; the flashcard handler also ignores
  modifier combinations; the panel keys also stop while a word card/modal is open.
- **Gamepad (observed, 623), standard mapping, default "Xbox" layout:** button 0 → GBA B,
  1 → GBA A, 4 and 6 → L, 5 and 7 → R, 8 → Select, 9 → Start, 12–15 → D-pad; left stick (axes
  0/1, threshold 0.5) → D-pad; **button 3 (top) = translate**, **button 2 (left) = play line**;
  right stick vertical (axis 3, dead zone 0.3) scrolls the panel. Pressed = `pressed` or value
  > 0.5. Polled every animation frame with a 100 ms timer fallback; ignored when the window has no
  focus; buttons still held after a pause are ignored until released.
- **"Nintendo" layout** (auto for Switch / Joy-Con / 8BitDo / SN30 names on Safari and AYN /
  Odin / Thor on Android, or chosen): 0 → A, 1 → B, translate = 2, voice = 3.
  Non-standard mapping (not Android): 0 → A, 1 → B, 6/8 → L, 7/9 → R, 10 Select, 11 Start,
  translate 3, voice 4, hat on axis 9.
- **Rebinding (not found):** the only control setting is the pad face layout (Auto / Nintendo /
  Xbox). Searched "remap", "rebind", "keybind" and the preferences schema.
- **Fast-forward (not found as a hold key):** speed is a menu choice **0.5× / 1× / 2× / 3×**,
  default 1×, not persisted. Searched "fast forward", "turbo", "Tab".

### 9.5 Emulator and capture (chunks 846, 153, main, 774)

- **Core (observed, 846):** **gbajs** (Jeffrey Pfau's JavaScript GBA emulator) wrapped by the
  `react-gbajs` React provider; saves are tagged `react-gbajs@1`. Frame pacing: 59.7275 fps,
  driven by animation frames with a 34 ms timer fallback, at most 5 catch-up frames per tick,
  elapsed time capped at 250 ms, scaled by the speed choice.
- **Capture (observed, 153):** the emulator canvas (240×160) is drawn onto a **720×480**
  canvas (3×) with **image smoothing off** and encoded as **PNG** (data URL, base64). The whole
  screen is always sent (falls back to a DOM screenshot library only if no canvas exists).
- **Request (observed, 774):** `POST /translate` with the image, a request id, source language
  (default auto, or guessed from the ROM header's region letter), target language, a
  "share for quality" flag, experience level and game id. A network error or 5xx is retried once
  after 750 ms; a 409 up to 4 times at 750 ms; 429 shows a "translating too quickly" message.
- **Trigger (observed):** **manual only** — Space, the Translate button, the pad's top face
  button, or the second-screen panel. One translation at a time (re-entrancy guard); blocked
  while a quiz/menu is open. **No automatic reading, no frame-change detection, no debounce or
  client cooldown** (searched `getImageData`, "auto translate", timers near capture; the only
  `getImageData` hits are inside the screenshot library and gbajs).
- **Region selection (not found):** no client-side box selection; the server returns regions
  typed speaker / dialogue / choice / ui / other, which the panel lays out.
- **After a translation (observed):** pop-quiz counter +1 if regions were found; the line is
  spoken automatically when "Read translations aloud" is on (default on).
- **Saves (observed, main + 153):** one **quick** slot per game (shown as Quick save / Autosave)
  plus **checkpoint / recovery / manual** slots, of which the **3 newest** are kept. A device-local
  recovery save (IndexedDB key `utilitySave:…`) is written when the app is about to navigate
  away (switch game, go home, crash recovery, checkout), waiting at most 1 s (1.5 s on crash
  recovery); on next boot it is used if newer than the quick slot and from the same session,
  then deleted. **No periodic autosave timer found** in the play chunk. A CPU crash pauses the
  game and disables saving.
- **ROM storage:** IndexedDB, plus a per-device ROM library keyed by SHA-256 in `localStorage`.

### 9.6 Word interaction (chunks 774, 940)

- **Open on click (default) or hover (setting).** Hover opens immediately on mouse enter, and
  only on devices that report hover capability. **No delay found.** ←/→ move between words.
- **Prefetch:** 0.8 s after a line renders, the word cards for up to **3** suggested unseen
  words are requested in the background.
- **"+ word" chips (observed, 940):** taken from the server's vocab list for the translation;
  **at most 3 single words**, expressions and other kinds unlimited. When the reader is on,
  single words that also appear in the line are not shown as chips; they are highlighted in the
  line as "worth collecting" instead. An added chip shows a check mark.
- **Status effects:** colour class per status; Known and Ignored lose readings and meanings in
  "new words" mode; in "all words" mode every word keeps them. Ignored = suspended card.
- **Furigana split (observed, 774):** "kanji" = CJK ideographs (incl. extension A and
  compatibility) plus 々, 〆, ヶ. If the word has no kanji, or the reading (spaces removed) is
  empty, contains kanji or Latin letters, no ruby is drawn. Otherwise the word is cut into
  alternating kanji and non-kanji runs; the non-kanji runs must appear literally in the reading
  (after folding katakana to hiragana on both sides) and each kanji run takes the shortest stretch
  of reading between them. If that pattern does not match the whole reading, the word is shown
  **without ruby** (no whole-word fallback). Ruby text comes out in hiragana. Japanese tokens only
  get ruby when the server marked the reading as verified.

### 9.7 Menu and settings (chunks 153, 142, main)

- **Game menu (observed, 153):** Resume, All settings; tiles **Sound** (on/off), **Auto voice**,
  **Keys** (shown/hidden), **Controls** (keyboard / touch pads), **Fullscreen**,
  **Flashcards** (with due count), **Quiz**; rows **Game speed** (0.5–3×), **Tips** (show tips),
  **Text size** (Small 0.85 / Normal 1 / Large 1.2 / Extra large 1.45), **Panel** (beside /
  below), **Second screen**, **How to play**, **Switch game**.
- **Settings sections (observed, i18n table in main):** Game, Language (app language, explain
  in, level), Reading (show transliteration, show explanations), Word reader (§9.3), Audio (read
  translations aloud, voice, speed Slow 0.75 / Learning 0.9 / Natural 1 / Fast 1.15, test sound),
  Controls (use a keyboard, controller layout), Quizzes (pop quizzes, how often), Second screen,
  Companions, Theme, Privacy & data (export / import backup, delete learning data).
- **Preference defaults (observed, main, `emulingoLearnerPreferences`):** learning language
  auto, explanation language from the browser, show transliteration on, show explanations on,
  speech rate 0.9 (0.5–1.5), game and voice volume 1, read translations aloud on, translation
  text scale 1 (0.75–1.75), pad layout auto, reader per §9.3.

### 9.8 Differences from our current docs

These are reference facts that disagree with what `architecture.md` / `design.md` currently
assume; the decision stays with the developers.
- Quiz results **do** change FSRS in the reference (Again on a miss, Good on a hit when due);
  our docs say "counters only".
- Reference option counts are 3 / 4 / 5 (matches our starting choice); minimum pool is 10 words,
  not 4; quiz size default 20.
- Reference has no hold-to-fast-forward key, no key rebinding, no hover delay, no grade undo, and
  shows at most 3 "+ word" chips for single words (our design says Tab, rebindable, 150 ms,
  undo, ~6).
- Reference dedup does not fold kana and is per game; our design folds kana.
- Reference pop quiz: 3 questions, default every ~15 translations.
- Reference captures the whole screen at 3× PNG with no change detection; reading is manual.

### 9.9 REA verification (2026-11-28)

A bounded check of §9 with REA. No finding in §9 was contradicted, so nothing above was changed.
The REA evidence was checkpointed to the session scratch directory (outside the project) and
the investigation was reset; the browser REA launched was its own temporary process and was
terminated by REA.

**1. Are the saved bundles still what the site ships?** `capture_browser_scenario` loaded
`https://emulingo.com/play` as a guest in REA's own headless Chromium, waited 8 s, and recorded
request URLs only (no bodies, no clicks): evidence `ev_265e78f4…` (summary `ev_3f4f14b2…`).
- The page loaded `main.6c99eb678a431ec930a0.js`, `959.5834af254e7f5bed9b12.js` and chunks
  11, 112, 153, 223, 267, 374, 437, 623, 774, 830, 846, 940, 943. **Every one has the same
  file name and content hash as the copy in `bundles/`.**
- `main` is unchanged, and its chunk-hash table names the not-yet-loaded chunks with the hashes
  saved here (checked for 985 and 361). So 985 and the other lazy chunks are inferred unchanged
  as well. Byte-for-byte comparison was not done (bodies were not captured); webpack content
  hashes in the names stand in for it.
- **New:** `pop-fonts.06af8107f0442ebd78f3.chunk.js`, a font-loading chunk, was not in
  `bundles/`. It is unrelated to the features in §9.
- **Conclusion:** the chunks §9 relies on (623, 153, main, 985, 774, 940, 846) are current.
- On its own, while loading, the page called Firebase identity (anonymous guest session),
  `/api/me`, `/api/companions/voice-session` and a Facebook pixel. These were the page's own
  calls, not actions by the analysis.

**2. The three priority facts.** `analyze_javascript_application` ran on chunks 623, main and
153 only: evidence `ev_010ef425…` (summary `ev_3c7f6551…`). Coverage was partial: the semantic
graph hit its 20,000-nodes-per-file limit, and 31 files were out of scope.
- *Quiz option counts 3/4/5:* **REA could not reach the values.** A seed on "hard" found the
  quiz tables in 623 as object property slots (`ev_df807ed8…`, `ev_8f45d2c6…`), but REA
  records their values as unknown. The inline export object holding 3/4/5 was not surfaced.
  The finding rests on text reading.
- *FSRS retention 0.9, fuzz off:* **REA could not reach it** (`ev_902c8db7…`: no match for
  `request_retention`). The settings are keys of an object literal passed to the library
  constructor, which REA does not record as labels or string arguments, and `main` was at the
  node limit. The finding rests on text reading.
- *Capture path:* **partly confirmed by REA.** REA places the capture function in chunk 153
  (`be`, columns 26683–26940), with its PNG encode call at 26915 (`ev_6c1092e1…`, `ev_77ed100e…`,
  `ev_a5412f2e…`). REA also shows the second PNG call (29046) is in a separate function, which
  the text reading identified as the 64×64 thumbnail cropper (`ev_452a7d59…`). REA did not
  expose the 720×480 size or the smoothing flag. Those rest on text reading.

**3. Do quiz answers change FSRS?** REA traced the review function `L` in main (columns
485167–485777, `ev_2d02e1e5…`, from seed `ev_39834276…` / `ev_3d37f36c…`). REA resolved one
caller inside main: the "remembered / forgot" helper that grades Good or Again. REA **could not
resolve** calls into `L` from other chunks, nor `L`'s own calls into the FSRS module: both go
through webpack's export getters (`(0,x.KG)(…)`), which REA reports as unsupported member-call
targets.
- REA therefore leaves the quiz → FSRS link **inferred**.
- A follow-up text check closes the gap: module 47061 exports `KG` as `L`. The quiz handler in
  623 calls that export with `quiz:true`, and `L` calls the FSRS "next" helper (module 66267).
  So the full chain is observed by reading, not by REA.
