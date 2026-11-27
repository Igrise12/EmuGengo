# Tech Stack — Local GBA Language Tutor

Versions were checked on npm on 2026-11-25. The lockfile pins exact versions; upgrade on purpose,
not by accident.

Target machine: Linux (CachyOS), **RTX 4060 8 GB VRAM**, Node 26. Every pick below must fit that
box with the emulator, browser, and models all running at once.

Language scope: **Japanese → English only**, so every language-specific pick is Japanese-only.

## Summary

| Layer | Pick | Why |
|---|---|---|
| Language | TypeScript 7 everywhere | One language for UI, server, and shared schemas |
| Runtime | Node 26 LTS | Runs `.ts` files directly (type stripping), so no build step or `tsx` for the server |
| Frontend | Vite 8 + React 19 + React Router 8 + Tailwind 4 | Standard, fast, well known |
| Emulator | mGBA WASM (`@thenick775/mgba-wasm`) | Accurate core, save states, actively maintained |
| Backend | Fastify 5 + better-sqlite3 | Small, fast, synchronous SQLite is simple |
| Validation | Zod 4 | One schema gives both the Ollama JSON format and response validation |
| Vision / text AI | Ollama + `qwen3-vl:4b` | Strongest OCR among Ollama vision models that fit 8 GB |
| TTS | Kokoro-FastAPI sidecar | Natural Japanese voices, runs on CPU |
| STT | whisper.cpp `whisper-server`, `-l ja` | Fast local Japanese transcription, CPU OK |
| Readings | kuromoji + wanakana | Deterministic furigana and romaji, more reliable than model guesses |
| SRS | ts-fsrs | Modern spaced-repetition scheduler |
| Free cloud option | Gemini / OpenRouter (vision), Groq (STT), Google Cloud TTS | Per-job switch in Settings when not running locally (§4.4) |
| Tests | Vitest 5 + Playwright 1.65 | Unit tests + browser end-to-end tests |

## 1. Frontend (`web/`)

| Package | Version | Licence | Use |
|---|---|---|---|
| `vite` | 8.3.8 | MIT | Dev server + build |
| `@vitejs/plugin-react` | 6.3.0 | MIT | React fast refresh |
| `react`, `react-dom` | 19.3.1 | MIT | UI |
| `react-router` | 8.5.3 | MIT | Routes (`/`, `/play/:romId`, `/review`, `/settings`, `/panel`) |
| `tailwindcss`, `@tailwindcss/vite` | 4.3.5 | MIT | Styling, with theme tokens as CSS variables |
| `@tanstack/react-query` | 5.108.4 | MIT | Server data: history, vocab, settings |
| `zustand` | 5.1.0 | MIT | Client state: emulator status, panel, current translation |
| `@thenick775/mgba-wasm` | 2.6.0 | **MPL-2.0** | GBA emulator core |

Built into the browser, so no packages needed: Canvas 2D (capture), Gamepad API, MediaRecorder
(mic), BroadcastChannel (pop-out panel), Web Speech API (optional live captions).

**Emulator fallback:** `gbajs` 1.1.2 (BSD-2-Clause, last published 2022). It is the core the
reference app uses. Keep it behind the `EmuCore` interface only if mGBA WASM causes trouble.

**MPL-2.0 note:** you can use mGBA WASM in a closed or differently licensed app. If you modify
mGBA's own files, those files must stay MPL-2.0 and their source must be shared.

## 2. Backend (`server/`)

| Package | Version | Licence | Use |
|---|---|---|---|
| `fastify` | 5.12.8 | MIT | HTTP server (logs with pino, which ships with Fastify) |
| `@fastify/static` | 10.1.12 | MIT | Serves the built frontend and ROM files |
| `@fastify/multipart` | 10.1.9 | MIT | ROM upload, audio upload (STT) |
| `@fastify/websocket` | 11.3.7 | MIT | Second-screen panel (M5) |
| `better-sqlite3` | 13.2.0 | MIT | Database (`data/app.db`) |
| `zod` | 4.6.7 | MIT | Request + model output validation; `z.toJSONSchema()` feeds Ollama's `format` |
| `ollama` | 0.6.4 | MIT | Ollama client (vision + chat, `keep_alive`, `format`) |
| `ts-fsrs` | 6.0.1 | MIT | Flashcard scheduling (M3) |
| `kuromoji` | 0.1.2 | Apache-2.0 | Japanese tokenizer + readings (old but stable; ships its own dictionary) |
| `wanakana` | 5.3.1 | MIT | Katakana → hiragana / romaji |
| `archiver` | 8.0.0 | MIT | Backup export to `.zip` (M3, optional, since copying `data/` also works) |

**No ORM.** There are about eight tables, so plain SQL in `server/src/db/schema.sql` plus a small
migrations folder is enough. Add Drizzle (`drizzle-orm` 0.45.4) only if the queries grow painful.

**Running TypeScript:** `node server/src/main.ts` works on Node 26 with no build step. Turn on
`"erasableSyntaxOnly": true` in tsconfig (no `enum`, no `namespace`, no parameter properties) so
everything stays strippable. Type-check with `tsc --noEmit` (TypeScript 7.0.2).

## 3. Shared (`shared/`)

Zod schemas used by both sides: `TranslationResult`, `Region`, `VocabItem`, `Settings`, API
request bodies. The frontend imports the TypeScript types; the server uses the schemas at runtime.

## 4. Local AI runtimes (installed separately, not npm)

### 4.1 Ollama: vision + text
- Install: `paru -S ollama-cuda` (CachyOS/Arch) or the official installer. Run `ollama serve`.
- **Default model: `qwen3-vl:4b`** (about 3.3 GB). Use it for translation **and** text jobs
  (reader, quiz, companions), so only one model sits in VRAM.
- Try `qwen3-vl:8b` if accuracy is poor. It is tight on 8 GB once the context is added.
- Alternatives: `gemma4:e4b` (faster, but extracts less text in published comparisons) and
  `glm-ocr` (0.9B OCR specialist, untested on Japanese).
- **Avoid Llama 3.2 Vision**: reported broken on recent Ollama versions.
- Settings: `keep_alive: "30m"`, `temperature: 0`, `format: <JSON schema from Zod>`.
- Pick the model with numbers: run the golden-screenshot script (architecture §11) against each
  candidate before choosing.

### 4.2 TTS: Kokoro-FastAPI sidecar
- Kokoro-82M served by the Kokoro-FastAPI project (Docker or Python). It exposes an
  OpenAI-style `/v1/audio/speech` endpoint on `:8880`.
- Run it **on CPU** to leave VRAM for the vision model. An 82M model is fast enough for one line.
- Use one of Kokoro's Japanese voices (`jf_*` female, `jm_*` male); pick by ear in M2.
- Japanese pronunciation comes from Kokoro's Japanese text-to-phoneme step, which can misread
  kanji. If a line sounds wrong, send the kuromoji kana reading instead of the kanji text.
- `kokoro-js` (npm 1.2.1, last published 2025) runs in Node, but it is unclear whether it
  supports Japanese voices. The sidecar is the safe pick.

### 4.3 STT: whisper.cpp (M4)
- `whisper-server` from whisper.cpp (AUR `whisper.cpp`, or build with CUDA).
- Model `ggml-small` on CPU by default with `-l ja`; `medium` if the CPU is fast enough. A
  Japanese-tuned Whisper (e.g. kotoba-whisper, if a ggml build is available) is worth testing.
- The browser records `audio/webm` (Opus). Start `whisper-server` with `--convert`, which needs
  **ffmpeg**, or convert to 16 kHz WAV on the server.

### 4.4 Free cloud alternatives (not local)

Each AI job (vision, text, TTS, STT) can be switched to a **free cloud provider** in Settings →
Models. Local stays the default. Use cloud when the GPU is busy or missing, on a laptop, or to
compare quality.

| Job | Free cloud pick | Free allowance (as reported Nov 2026, check the live page) | Card needed |
|---|---|---|---|
| Vision + translate | **Google Gemini API** (AI Studio key), Flash / Flash-Lite models | Set per project and shown on the AI Studio rate-limit page. Reports range from **20 to 1,500 requests/day** | No |
| Vision (backup) | **OpenRouter** `:free` vision models (e.g. Gemma 4 31B) | 20 req/min, **50 req/day** (1,000/day after US$10 of credits bought, ever). The free model list changes often | No |
| Text (reader, quiz, companions) | Same provider as vision | Shares the same daily quota | No |
| STT | **Groq** `whisper-large-v3` | 20 req/min, **2,000 req/day**, 28,800 audio seconds/day | No |
| TTS | **Google Cloud Text-to-Speech** | 4 M chars/month on Standard voices, 1 M on Neural2 / Chirp 3 HD (Japanese voices included) | Yes (billing account) |
| TTS (alt) | **Azure Speech** F0 tier | 500 k neural chars/month | Account needed; card usually asked at sign-up |
| TTS (zero setup) | Browser `speechSynthesis` with a `ja-JP` voice | Free. In Chrome the "Google 日本語" voice is a cloud voice; other browsers use OS voices | No |

**How it fits the code:**
- Gemini, OpenRouter, and Groq all expose an **OpenAI-compatible** `/chat/completions` (and Groq
  `/audio/transcriptions`) API. One small `fetch`-based "openai-compatible" adapter covers all
  three, so no extra SDKs are needed. Pass the JSON schema as `response_format` and always
  validate with Zod, because providers differ in how strictly they follow schemas.
- Google and Azure TTS are plain REST calls with an API key, one adapter each.
- Browser `speechSynthesis` runs in the frontend, not through `/api/tts`.
- API keys live in `data/secrets.json` (git-ignored, server only, never sent to the browser).

**Trade-offs to accept:**
- **Privacy:** screenshots, lines, and recordings leave the machine. On Google's free Gemini tier,
  submitted data may be used to improve Google's products. Settings must show this next to each
  cloud choice.
- **Quota:** a play session can use hundreds of translations. A 20–50/day cap runs out fast. The
  frame-hash cache helps; set a **fallback order** (e.g. Gemini → local Ollama) for when a quota
  is used up (`429`).
- **Churn:** free models and limits change without notice. Keep the model name in config, not
  in code.
- **Online only:** cloud jobs fail offline. The app falls back to local, or disables the
  feature and says why.

### 4.5 VRAM budget (8 GB)

| Item | Approx. VRAM |
|---|---|
| Browser + desktop | ~0.5–1 GB |
| `qwen3-vl:4b` weights | ~3.3 GB |
| KV cache / image tokens (8k context) | ~1–2 GB |
| Kokoro, whisper | 0 (CPU) |
| **Total** | **~5–6.5 GB**, leaving headroom |

With `qwen3-vl:8b` (≈ 6 GB of weights) the total exceeds 8 GB. Ollama would spill to CPU, so
expect it to be slow.

## 5. Tooling

| Tool | Version | Use |
|---|---|---|
| npm workspaces | npm 12 | Monorepo: `web`, `server`, `shared` |
| `typescript` | 7.0.2 | Type checking (`tsc --noEmit` in CI) |
| `vitest` | 5.1.2 | Unit tests (validator, SRS, prompt parser, readings) |
| `@playwright/test` | 1.65.1 | End-to-end tests with a stubbed `VisionLLM` |

Linting and formatting: pick one tool later (ESLint + Prettier, or Biome). It is not needed for M1.

## 6. Dev & run

```bash
# one time
ollama pull qwen3-vl:4b
docker run -d -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu   # check the current image tag
npm install

# dev: Vite on :5173 proxies /api to Fastify on :3000
npm run dev

# prod: Fastify serves web/dist and /api on 127.0.0.1:3000
npm run build && npm start
```

`npm start` runs a health check of Ollama, TTS, and STT on boot and logs which features are
disabled when one is missing. Emulation still works if every AI runtime is down.

## 7. Not used, on purpose

| Skipped | Reason |
|---|---|
| Firebase, Stripe, analytics, reCAPTCHA | No cloud, no accounts, no payments |
| Next.js / SSR | Single local user, so a plain SPA is enough |
| Redux | Zustand + React Query cover the state |
| Electron / Tauri | Localhost web app first; a wrapper can come later |
| Docker for the app itself | Node runs it directly; only the TTS sidecar uses Docker, and that is optional |
| Separate OCR engine (Tesseract, PaddleOCR) | The vision model reads and translates in one call. Revisit only if accuracy is poor |
