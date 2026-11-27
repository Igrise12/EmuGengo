# Project Brief — Local GBA Language Tutor

> Working name: **TBD**. Do not use the "Emulingo" name, logo, art, fonts set, copy, demo ROMs or code.
> The files in `../bundles/` are reference material from our analysis only; nothing in them ships.

## One line

Play **Japanese** Game Boy Advance games in the browser and press one button to get the current
screen's text read, translated into **English** and explained by AI models running **entirely on
your own machine**.

**Language scope: Japanese → English only.** No other learning languages, no other explanation
languages, English-only UI. This keeps prompts, readings, voices and tests focused on one pair.

## Why

The reference product (emulingo.com) proves the idea works: games give you motivating, repetitive,
context-rich text. But it needs an account, a subscription, a cloud backend, and sends every
screenshot to third-party AI providers (OpenRouter → Gemini, OpenAI for voice). We want the same
learning loop with:

- **No account, no quota, no payment.**
- **No network after setup (in local mode).** Screenshots, recordings and learning history never
  leave the machine unless you switch a job to a cloud provider.
- **Your own models.** Swap vision/LLM/TTS/STT models freely.
- **Free cloud as an option, not a requirement.** Any AI job can use a free cloud tier (Gemini,
  OpenRouter, Groq, Google Cloud TTS) when local hardware isn't enough. Local stays the default,
  and the app warns that cloud mode sends data off the machine.

## Who it is for

One learner on their own computer (desktop/laptop, optionally a handheld or tablet on the same LAN
as a second screen). Comfortable installing Ollama (or similar) once.

## Goals

1. Emulate GBA games in the browser with saves, fast-forward, keyboard and gamepad.
2. "Translate screen": capture the frame, run a local vision model, show the Japanese text, its
   reading (furigana + romaji), the English translation, a short learner tip and up to 6 vocab items.
3. Read lines aloud with local TTS.
4. Keep a history of every translated line; tap words for meaning in context.
5. Turn met vocabulary into flashcards and short pop quizzes (spaced repetition).
6. Later: AI "companions" (characters from the game you can chat/talk with), pronunciation
   checks, a second-screen panel.

## Non-goals

- Any language other than Japanese (source) and English (translation/explanations).
- UI translations: the app interface is English only.
- Accounts, cloud sync, payments, analytics, App Check, rate limiting.
- Distributing ROMs. Users bring their own legally dumped `.gba` files.
- Real-time duplex voice calls (v1 uses turn-based voice: speak → transcribe → reply → speak).
- Mobile app stores. It is a local web app.
- Pixel-perfect clone of the reference UI. Same features, our own look.

## Scope by milestone

| Milestone | Delivers | Done when |
|---|---|---|
| **M1 Play** | Emulator, ROM library, save slots + autosave, controls, fast-forward | A ROM boots, saves survive reload |
| **M2 Translate** | Capture → local VLM → structured result panel, history, Japanese TTS | Japanese dialogue box translated in < 5 s on target GPU |
| **M3 Learn** | Word reader (tap a word), vocab list, flashcards with SRS, pop quizzes | Quiz pulls only words met in play |
| **M4 Companions** | Chat with on-screen characters in the target language, turn-based voice, pronunciation check (STT) | Can hold a 5-turn spoken exchange offline |
| **M5 Second screen** | Translation panel in its own window / on another LAN device | Panel on a phone updates when you translate on the PC |

## Success criteria

- In local mode, works with the network cable unplugged (after models are downloaded).
- Switching a job between local and free cloud is a setting change, with no code change.
- Translate latency p50 ≤ 5 s, p95 ≤ 10 s on the dev machine (RTX 4060, 8 GB) with the default model.
- Japanese text (kana and kanji) read correctly on ≥ 90 % of dialogue screens.
- Furigana correct for ≥ 95 % of words (deterministic reading pass, not model guesses).
- Backup = copy one data folder.

## Constraints

- **Hardware**: a vision-language model needs a GPU (≈ 8–16 GB VRAM for 7–12B models) or a fast
  Apple Silicon Mac. CPU-only is possible but slow; the app must say so.
- **Legal**: emulator core licence must allow our use (GBA.js is BSD-2-Clause, mGBA is MPL-2.0;
  confirm before adopting). No Nintendo BIOS shipped; use the core's HLE BIOS.
- **Languages**: Japanese → English only. Games are Japanese-language ROMs; translations, tips
  and UI are English.

## Risks

| Risk | Mitigation |
|---|---|
| Local VLMs misread small pixel fonts | Upscale the 240×160 frame 3× nearest-neighbour (the reference does 720×480); offer a crop-to-dialogue-box option |
| Model returns invalid JSON | Constrained output (Ollama `format` with a JSON schema) + validator + one retry |
| Slow on weak hardware | Configurable smaller model; cache results by frame hash; show progress; or switch the job to a free cloud provider |
| Free cloud quotas are small and change without notice | Cache by frame hash; fallback chain to local on `429`; model names in config, not code |
| Japanese readings wrong from VLM | Always run a kuromoji pass for furigana/romaji; the model only reads and translates |
| Old GBA fonts: kana-only text, no spaces, odd glyphs | Tokenizer handles kana-only text; prompt tells the model the text is GBA-era Japanese |

## Open questions

1. ~~Emulator core~~ → decided: mGBA WASM, GBA.js as fallback (`tech-stack.md`).
2. ~~Backend language~~ → decided: Node 26 / TypeScript (`tech-stack.md`).
3. Do we want a desktop wrapper (Tauri) later, or stay a localhost web app?
