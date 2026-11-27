# Parked plan

These four files are the **earlier, larger plan** (snapshot from 2026-11-26). They are not the
current scope. See `../project_brief.md` for what we are building now.

**Since this snapshot, these items moved back into scope** (rebuilt without an LLM, see
`../architecture.md`): word reader, vocab list, flashcards (FSRS) and quizzes.

Still parked here:

- English translation of lines with a vision/text LLM (local Ollama `qwen3-vl:4b`, or free cloud
  providers: Gemini, OpenRouter, Groq, Google Cloud TTS) and AI contextual word meanings
- Japanese text-to-speech (Kokoro) and speech-to-text (whisper.cpp); pronunciation check
- AI companions with turn-based voice
- Second screen (pairing another device)
- Sentence link-outs to Google Translate / DeepL (wanted; a "later" milestone in the brief)

**`rust-tauri/`** holds the complete Rust (Tauri 2) plan, written 2026-11-28 and set aside the same
day for TypeScript + Electron: no Yomitan inside the window, thin emulator and OCR options. It
includes a crate-by-crate table, the libretro/`retro-rs` emulator route, and the Rust OCR candidates.
Reuse it if you later want a Rust core or a Rust module (see `../tech-stack.md` §4).
- A Node/Fastify + SQLite backend, local API table, data model

The files are not kept in sync with the current docs. Where they disagree, `../` wins.
