# Architecture — Local GBA Language Tutor

Two parts: a **browser frontend** that runs the emulator and UI, and a **localhost backend** that
holds data and talks to local AI runtimes. Nothing calls the internet at runtime.

**Language pair is fixed: Japanese → English.** There are no language fields in the API or
database; prompts, readings and voices are Japanese-specific.

## 1. Reference: how emulingo.com is built (observed)

From static analysis of its shipped bundles (`../bundles/`, captured 2026-11-25). Client code only;
server behaviour is inferred from what the client sends and its privacy page.

| Concern | Emulingo (cloud) | Ours (local) |
|---|---|---|
| UI | React + React Router, webpack (`translate-react-gbajs`) | React + React Router, Vite, TypeScript |
| Emulator | GBA.js (endrift), pure JS, video in a Web Worker | mGBA WASM (fallback: GBA.js) |
| ROMs | User file in IndexedDB; demo ROMs from `/api/demo-roms/*.gba` | User files in `data/roms/`, served by backend |
| Auth | Firebase Auth + App Check, `Bearer` ID token on every `/api` call | None (bind to 127.0.0.1, optional LAN token for second screen) |
| Data | Firestore + IndexedDB | SQLite file `data/app.db` |
| Translate | `POST /api/translate {imageBase64,…}` → OpenRouter → Gemini (vision) | `POST /api/translate` → Ollama vision model |
| TTS | `POST /api/text2Speech` → OpenAI TTS | Kokoro (Japanese voice), local |
| STT | Server → OpenAI transcription | whisper.cpp server, local |
| Live voice | WebRTC SDP via `/api/companions/voice-session` → OpenAI Realtime | Turn-based STT → LLM → TTS (v1) |
| Payments | Stripe, `402` on quota | None |

Client-observed endpoint set (useful as a feature checklist): `/translate`, `/text2Speech`,
`/translations/history`, `/translation/feedback`, `/reader/lines`, `/reader/word`, `/quiz/options`,
`/quest/quiz-xp`, `/review`, `/learning/spoken-check`, `/games/context`, `/companions/{talk,analyze,capture,line-help,recap,reflect,voice-session}`,
`/me/*`, `/saves/download`, `/learning-data`.

## 2. System overview

```
┌──────────────────────── Browser (localhost:5173 / served by backend) ───────────────────────┐
│  React app                                                                                 │
│  ┌───────────────┐  frame   ┌──────────────┐  POST /api/translate  ┌──────────────────────┐ │
│  │ Emulator core │────────▶│ Capture      │──────────────────────▶│ Translation panel    │ │
│  │ (mGBA WASM)   │  canvas  │ 240×160 → 3× │                       │ regions/vocab/tip    │ │
│  └──────┬────────┘          └──────────────┘                       └─────────┬────────────┘ │
│         │ saves/ROM bytes                                     word tap / TTS / quiz         │
└─────────┼──────────────────────────────────────────────────────────────────┼───────────────┘
          │ HTTP (127.0.0.1)                                                  │
┌─────────▼──────────────────────────── Backend (Node/TS, Fastify) ─────────▼───────────────┐
│  /api/roms  /api/saves  /api/translate  /api/tts  /api/stt  /api/reader  /api/srs  ...     │
│  SQLite (data/app.db)   files (data/roms, data/saves, data/audio-cache)                    │
│        │                         │                          │                              │
│        ▼                         ▼                          ▼                              │
│   Ollama :11434            Kokoro TTS server :8880     whisper.cpp server :8178            │
│   vision + text LLM        (Japanese voice)            (STT, M4)                           │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

Why a backend at all: SQLite, filesystem saves, and a single place to hold model config and
prompts. The browser never talks to Ollama directly (avoids CORS setup and keeps prompts server-side).

## 3. Components

### 3.1 Frontend (`web/`)
- **Vite 8 + React 19 + TypeScript 7 + React Router 8 + Tailwind 4** (versions in `tech-stack.md`).
- **Emulator adapter** (`web/src/emu/`): one interface so the core can be swapped.
  ```ts
  interface EmuCore {
    loadRom(bytes: Uint8Array): Promise<void>;
    setKeys(mask: number): void;            // A,B,Select,Start,→,←,↑,↓,R,L
    pause(): void; resume(): void; setSpeed(x: number): void;
    canvas(): HTMLCanvasElement;            // 240×160 framebuffer
    saveState(): Promise<Uint8Array>; loadState(b: Uint8Array): Promise<void>;
    readSram(): Uint8Array; onSramChange(cb: () => void): void;
  }
  ```
  Default: mGBA WASM build (verify package/licence, e.g. `@thenick775/mgba-wasm`, MPL-2.0).
  Fallback: GBA.js (BSD-2-Clause) — what the reference uses.
- **Capture**: draw canvas onto a 720×480 canvas, `imageSmoothingEnabled = false`, PNG base64.
  Optional crop rectangle (dialogue box) stored per game.
- **State**: React context + small stores; server data via fetch hooks. No Redux.
- **Second screen (M5)**: `BroadcastChannel('panel')` for a pop-out window; WebSocket via
  backend for another LAN device.

### 3.2 Backend (`server/`)
- **Node 26 LTS + Fastify 5 + better-sqlite3** (see `tech-stack.md`). Serves the built frontend in production.
- Binds `127.0.0.1` by default. `--lan` binds `0.0.0.0` and requires a pairing code (M5).
- Modules: `roms`, `saves`, `translate`, `tts`, `stt`, `reader`, `srs`, `companions`, `settings`.
- **AI provider interface** so Ollama can be swapped for llama.cpp server / LM Studio
  (all expose OpenAI-compatible or similar HTTP):
  ```ts
  interface VisionLLM { describe(imagePng: Buffer, prompt: string, schema: object): Promise<unknown> }
  interface TextLLM   { chat(messages: Msg[], schema?: object): Promise<unknown> }
  interface TTS       { speak(text: string, voice?: string, speed?: number): Promise<Buffer> }   // Japanese
  interface STT       { transcribe(audio: Buffer): Promise<string> }                            // Japanese
  ```

### 3.3 AI runtimes

Each job (vision, text, TTS, STT) has its own provider setting: a **local** runtime (default,
below) or a **free cloud** provider (Gemini / OpenRouter / Groq / Google Cloud TTS, see
`tech-stack.md` §4.4). Cloud providers plug into the same interfaces through one
OpenAI-compatible adapter plus small REST adapters for TTS. A job can list a fallback chain, for
example `["gemini", "ollama"]`: on `429` (quota), timeout, or offline, the next provider is tried.

Local runtimes (installed by the user):
| Job | Default | Notes |
|---|---|---|
| Vision OCR + translate | Ollama `qwen3-vl:4b` (fits 8 GB) | Configurable; see `tech-stack.md` §4 |
| Text (reader, quiz, companions) | Same model | Only one model in VRAM, so no swapping |
| TTS | Kokoro-FastAPI sidecar on CPU, Japanese voice | — |
| STT | whisper.cpp, Japanese (`-l ja`) | M4 only |
| Readings | kuromoji + wanakana, always on | Deterministic furigana/romaji beat VLM guesses |

## 4. Translate flow (core loop)

1. User presses **T** (or the button). Frontend pauses emulation optionally (setting).
2. Capture frame → PNG base64 (≈ 720×480). Compute SHA-256 of the raw 240×160 RGBA.
3. `POST /api/translate`:
   ```json
   { "image": "<base64 png>", "frameHash": "…", "gameId": "…", "level": "beginner" }
   ```
4. Backend: if `frameHash` is cached → return cached row. Else call VisionLLM with the prompt
   and **JSON schema** (Ollama `format`). Validate; on invalid JSON retry once.
5. Reading pass: kuromoji tokenizes each region and vocab term; wanakana turns the katakana
   readings into hiragana (furigana) and romaji. This overwrites whatever readings the model gave.
6. Store in `translations`, upsert vocab, return:
   ```json
   {
     "id": "…", "original": "…", "pronunciation": "…", "translation": "…", "tip": "…",
     "confidence": 0.92, "model": "…", "promptVersion": "v1",
     "regions": [{ "kind": "dialogue|speaker|choice|ui|other", "original": "…",
                   "reading": "…", "romanization": "…", "translation": "…", "confidence": 0.9 }],
     "vocab":   [{ "term": "…", "reading": "…", "romanization": "…", "meaning": "…",
                   "partOfSpeech": "…", "kind": "word|expression" }]   // max 6
   }
   ```
   (This shape mirrors the fields the reference client validates; the prompt is ours.)
7. Frontend renders the panel; auto-voice setting calls `/api/tts` for the dialogue region.
8. Pop-quiz counter increments; every N translations, open a quiz on recent vocab.

Error contract: `422 {code:"no_text"}` when no Japanese text is found; `503 {code:"model_unavailable"}`
when Ollama is down (UI shows "start Ollama" help).

## 5. Local API

| Method & path | Purpose | Milestone |
|---|---|---|
| `GET/POST/DELETE /api/roms` | List / upload / remove ROMs (stores file + header code + SHA-1) | M1 |
| `GET /api/roms/:id/file` | ROM bytes for the emulator | M1 |
| `GET/PUT /api/saves/:romId/:slot` | SRAM + save state blobs, `slot=auto|1..n` | M1 |
| `POST /api/translate` | See §4 | M2 |
| `GET /api/translations?gameId&before&limit` | History | M2 |
| `POST /api/translations/:id/feedback` | Accurate / not accurate / corrected text | M2 |
| `POST /api/tts` | `{text, voice?, speed?}` → `audio/wav`, Japanese voice (disk-cached by hash) | M2 |
| `POST /api/reader/word` | Meaning of one word in its line | M3 |
| `GET /api/vocab`, `PATCH /api/vocab/:id` | Vocab list, status learning/known/ignore | M3 |
| `GET /api/srs/due`, `POST /api/srs/:id/review` | Flashcards (FSRS or SM-2) | M3 |
| `POST /api/quiz` | Build N questions from recent vocab | M3 |
| `POST /api/stt` | Audio → text | M4 |
| `POST /api/speech/check` | Compare transcript to target line, score | M4 |
| `POST /api/companions/:id/talk` | Chat turn with a character (context = recent lines) | M4 |
| `GET/PUT /api/settings` | All settings in one JSON doc | M1 |
| `POST /api/backup/export`, `/import` | Zip of `data/` | M3 |

## 6. Data model (SQLite)

```sql
roms(id TEXT PK, title TEXT, header_code TEXT, sha1 TEXT UNIQUE, file_path TEXT, added_at INT, last_played_at INT)
saves(rom_id TEXT, slot TEXT, kind TEXT CHECK(kind IN ('sram','state')), path TEXT, updated_at INT, PRIMARY KEY(rom_id,slot,kind))
translations(id TEXT PK, rom_id TEXT, frame_hash TEXT, created_at INT,
             original TEXT, translation TEXT, tip TEXT, regions_json TEXT, model TEXT, prompt_version TEXT,
             feedback TEXT, corrected TEXT)
CREATE UNIQUE INDEX tr_cache ON translations(frame_hash, prompt_version);
vocab(id TEXT PK, term TEXT UNIQUE, reading TEXT, romaji TEXT, meaning TEXT, pos TEXT, kind TEXT,
      status TEXT DEFAULT 'learning', first_seen_translation TEXT, seen_count INT)
srs(vocab_id TEXT PK, due_at INT, stability REAL, difficulty REAL, reps INT, lapses INT, last_review INT)
companions(id TEXT PK, rom_id TEXT, name TEXT, persona TEXT, avatar_png BLOB, memory TEXT)
messages(id TEXT PK, companion_id TEXT, role TEXT, text TEXT, created_at INT)
settings(key TEXT PK, value_json TEXT)
```

Files: `data/roms/<sha1>.gba`, `data/saves/<romId>/<slot>.{sav,state}`, `data/audio/<hash>.wav`.

## 7. Configuration

`data/config.json` (editable in Settings → Models):
```json
{
  "ollamaUrl": "http://127.0.0.1:11434",
  "visionModel": "<ollama vision model tag>",
  "textModel": "<same or smaller>",
  "tts": { "url": "http://127.0.0.1:8880", "voice": "<Kokoro Japanese voice>", "speed": 1.0 },
  "stt": { "url": "http://127.0.0.1:8178", "model": "small", "language": "ja" },
  "keepAlive": "30m"
}
```
`keepAlive` keeps the model in VRAM between translations so only the first call pays load time.

Provider choice and fallback per job (cloud entries are optional; comments are for illustration only):
```jsonc
{
  "providers": {
    "vision": ["ollama"],                        // or ["gemini", "ollama"]
    "text":   ["ollama"],
    "tts":    ["kokoro"],                        // or ["google-tts", "kokoro"], or "browser"
    "stt":    ["whisper"]                        // or ["groq", "whisper"]
  },
  "cloud": {
    "gemini":     { "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai", "model": "<flash model>" },
    "openrouter": { "baseUrl": "https://openrouter.ai/api/v1", "model": "<vision model>:free" },
    "groq":       { "baseUrl": "https://api.groq.com/openai/v1", "model": "whisper-large-v3" },
    "google-tts": { "voice": "<ja-JP voice name>" }
  }
}
```
API keys go in `data/secrets.json` (server only, git-ignored), never in `config.json` or the browser.

## 8. Repository layout

```
web/            React app (Vite)
  src/emu/      core adapter + input + capture
  src/features/ play, translate, reader, srs, quiz, companions, settings, panel
server/         Fastify app
  src/ai/       provider interfaces + ollama, kokoro, whisper implementations
  src/prompts/  versioned prompt files (translate.v1.md …)
  src/db/       schema.sql + migrations
data/           runtime data (git-ignored)
docs/           these documents
bundles/        reference bundles from analysis (never imported)
```

## 9. Performance notes

- Upscaling 3× nearest-neighbour before the VLM materially helps pixel fonts; don't send JPEG.
- Cache by frame hash: re-pressing translate on the same screen is instant.
- Pre-warm the model on app start (`/api/generate` with empty prompt, `keep_alive`).
- TTS audio cached on disk by `hash(text, voice, speed)`.
- Emulator runs in the main thread's rAF (mGBA WASM) or worker (GBA.js); translation is async
  and never blocks frames.

## 10. Security & privacy

- Default bind 127.0.0.1; no CORS beyond same origin.
- LAN mode: random 6-digit pairing code → session token; read-only panel scope.
- No telemetry. No outbound requests except to configured runtimes. With every job set to local,
  nothing leaves the machine; a cloud provider is only called when the user picks it.
- ROM uploads: check size ≤ 32 MB and GBA header checksum; store by hash, never execute server-side.

## 11. Testing

- Unit: response validator, SRS scheduler, prompt-output parser (fixtures of good/bad model JSON),
  reading pass (kanji, kana-only, katakana loanwords, names).
- Golden screenshots: a folder of captured Japanese frames (dialogue, menus, choices, kana-only
  text) with expected text; a script scores OCR accuracy per model so model swaps are measurable.
- E2E (Playwright): load homebrew test ROM, translate a fixture frame with a stubbed VisionLLM.
