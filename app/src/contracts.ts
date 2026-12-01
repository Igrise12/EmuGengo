// Shared types for every module (docs/architecture.md §0, §3). Code against this file.
// Agents: do not edit it; report a needed change to the orchestrator instead.
import type { Card as FsrsCard } from 'ts-fsrs';

export type { FsrsCard };

/** Fixed loopback port for the renderer. IndexedDB and Yomitan data are tied to this origin. */
export const APP_PORT = 38417;

// ── Emulator (§3.1) ──────────────────────────────────────────────────────────────────────────

export interface EmuCore {
  /** `sram` is an existing `.sav` to start from. */
  loadRom(bytes: Uint8Array, sram?: Uint8Array | null): Promise<void>;
  /** Bit mask in GBA KEYINPUT order: A, B, Select, Start, Right, Left, Up, Down, R, L (bit 0 = A). */
  setKeys(mask: number): void;
  pause(): void;
  resume(): void;
  setSpeed(x: number): void;
  /** Current 240×160 pixels. */
  frame(): ImageData;
  readSram(): Uint8Array;
  onSramChange(cb: () => void): void;
  saveState(): Promise<Uint8Array>;
  loadState(b: Uint8Array): Promise<void>;
}

// ── Desktop shell bridge: window.platform (§0) ───────────────────────────────────────────────

export interface Platform {
  /** `.gba` files in the GBA/ folder. */
  listRoms(): Promise<{ name: string; size: number }[]>;
  readRom(name: string): Promise<Uint8Array>;
  /** A file in GBA/saves/ (e.g. `<rom>.sav`, `<rom>.state1`); null when it does not exist. */
  readSave(name: string): Promise<Uint8Array | null>;
  writeSave(name: string, bytes: Uint8Array): Promise<void>;
  openGbaFolder(): Promise<void>;
  /** Opens Yomitan's own settings window. Absent in the browser fallback. */
  openYomitanSettings?(): Promise<void>;
  /** Dev builds only: writes NN.png, NN.txt and region.json into test/frames/<game>/. */
  saveTestFrame?(game: string, png: Uint8Array, text: string, regions: Regions): Promise<void>;
}

// ── Capture and OCR (§3.2, §3.3) ─────────────────────────────────────────────────────────────

/** A rectangle in 240×160 GBA pixel space. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Regions {
  dialogue: Rect;
  /** Optional speaker-name box. */
  speaker?: Rect;
  /** Optional area masked out before hashing and OCR (the blinking ▼ arrow). */
  ignore?: Rect;
}

export interface Line {
  /** `${romId}/${at}` */
  id: string;
  romId: string;
  at: number;
  speaker?: string;
  /** Current text (after any user fix). */
  text: string;
  /** Original OCR output; set once the user fixes the text. */
  ocrText?: string;
  frameHash: string;
  /** Small PNG of the frame crop. */
  image?: Blob;
}

/** Tesseract, or one of the two ONNX engines: manga-ocr and MeikiOCR. */
export type OcrEngineId = 'tesseract' | 'manga-ocr' | 'meiki';

export const OCR_ENGINES: [OcrEngineId, string][] = [
  ['tesseract', 'Tesseract'],
  ['manga-ocr', 'manga-ocr'],
  ['meiki', 'MeikiOCR'],
];

export interface OcrEngine {
  /** `confidence` is 0–100; readText drops reads under its threshold. Unset counts as 100. */
  read(img: ImageData): Promise<{ lines: string[]; confidence?: number }>;
}

// ── Tokens, dictionary, grammar (§3.4–3.6) ───────────────────────────────────────────────────

/** A piece of a word's surface; `rt` (hiragana) is present only over kanji runs. */
export interface RubyRun {
  text: string;
  rt?: string;
}

export interface Token {
  surface: string;
  /** Dictionary form (kuromoji basic_form; the surface when unknown). */
  base: string;
  /** Hiragana reading of the surface; '' when unknown. */
  reading: string;
  romaji: string;
  /** IPADIC labels as kuromoji gives them, e.g. 名詞 / 固有名詞 / 一段 / 連用形. */
  pos: string;
  posDetail: string;
  conjType: string;
  conjForm: string;
  /** Proper noun, or matched the per-game names list: no dictionary lookup. */
  isName: boolean;
  ruby: RubyRun[];
}

export interface DictSense {
  /** JMdict part-of-speech tags, e.g. n, v1, v5k, adj-i. */
  pos: string[];
  gloss: string[];
}

export interface DictEntry {
  id: string;
  kanji: string[];
  kana: string[];
  common: boolean;
  senses: DictSense[];
}

export interface KanjiInfo {
  literal: string;
  meanings: string[];
  on: string[];
  kun: string[];
  strokes?: number;
  /** JLPT level as KANJIDIC gives it (old 1–4 scale). */
  jlpt?: number;
}

export interface GrammarNote {
  id: string;
  /** N5 … N1 */
  level: string;
  title: string;
  note: string;
  example: string;
  /** Indexes of the first and last token the rule matched. */
  span: [number, number];
}

/** A token with its dictionary result. `entries` is ranked best first (§3.5). */
export interface AnalyzedToken extends Token {
  entries: DictEntry[];
  /** First gloss of the best entry: the short meaning shown under the word. */
  gloss?: string;
  /** English form label, e.g. "verb · past, polite". */
  formLabel?: string;
}

export interface AnalyzedLine {
  tokens: AnalyzedToken[];
  grammar: GrammarNote[];
}

// ── Study (§3.7) ─────────────────────────────────────────────────────────────────────────────

export type CardStatus = 'learning' | 'known' | 'ignored';

export interface Card {
  id: string;
  kind: 'word' | 'expression' | 'sentence';
  /** Dictionary form (word) or the full line (sentence). */
  term: string;
  reading: string;
  romaji: string;
  /** ≤ 200 characters, editable. */
  meaning: string;
  pos: string;
  romId: string;
  context?: { text: string; image?: Blob };
  status: CardStatus;
  srs: FsrsCard;
  /** Indexed. Milliseconds since epoch. */
  nextReviewAt: number;
  timesCorrect: number;
  timesWrong: number;
  note?: string;
  tags?: string[];
  suspended?: boolean;
  knownAt?: number;
  createdAt: number;
  updatedAt: number;
  /** Soft delete. */
  deletedAt?: number;
}

/** 1 Again · 2 Hard · 3 Good · 4 Easy */
export type Grade = 1 | 2 | 3 | 4;

export interface ReviewLog {
  id: string;
  cardId: string;
  at: number;
  grade: Grade;
  durationMs: number;
  before: FsrsCard;
  after: FsrsCard;
}

// ── Stored records (§3.10) ───────────────────────────────────────────────────────────────────

export interface RomMeta {
  /** SHA-1 of the file. */
  id: string;
  fileName: string;
  /** From the ROM header. */
  title: string;
  addedAt: number;
  lastPlayedAt?: number;
  /** Time the game has been running (not paused), in milliseconds. */
  playMs?: number;
  regions?: Regions;
  /** Per-game names merged into one token before lookup. */
  names: string[];
}

export type QuizType = 'vocab' | 'expression' | 'listening';
export type QuizDirection = 'both' | 'meaning' | 'say';
export type QuizDifficulty = 'easy' | 'normal' | 'hard';
export type QuizSource = 'mixed' | 'recent' | 'everything';

export interface Settings {
  autoRead: boolean;
  ocrEngine: OcrEngineId;
  /** Off: the Text tab shows the line as plain text (no words, furigana, meanings or grammar). */
  parsing: boolean;
  furigana: boolean;
  romaji: boolean;
  glossUnderWords: boolean;
  grammarBox: boolean;
  levelPreset: 'starter' | 'building' | 'reading' | 'immersion' | 'custom';
  /** Hide grammar notes easier than this level. */
  grammarLevelCutoff?: 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
  hoverTip: boolean;
  hoverDelayMs: number;
  /** speechSynthesis voice URI; unset = first ja-JP voice. */
  voice?: string;
  newCardsPerDay: number;
  contextOnFront: boolean;
  screenshotOnBack: boolean;
  targetRetention: number;
  quiz: {
    type: QuizType;
    direction: QuizDirection;
    difficulty: QuizDifficulty;
    source: QuizSource;
    count: number;
    popQuiz: boolean;
    popQuizEvery: number;
    sound: boolean;
  };
  panelSide: 'right' | 'left';
  panelWidth: number;
  /** Panel text scale, 1 = default. */
  textSize: number;
  /** Action name → KeyboardEvent.code. */
  keys: Record<string, string>;
  /** Action name → Gamepad button index. */
  pad: Record<string, number>;
  autosaveSec: number;
  speed: number;
  pauseOnRead: boolean;
  theme: 'light' | 'dark' | 'system';
}

/** Key and pad defaults follow docs/design.md §3. */
export const defaultSettings: Settings = {
  autoRead: true,
  ocrEngine: 'tesseract',
  parsing: true,
  furigana: true,
  romaji: false,
  glossUnderWords: true,
  grammarBox: true,
  levelPreset: 'building',
  hoverTip: true,
  hoverDelayMs: 150,
  newCardsPerDay: 10,
  contextOnFront: true,
  screenshotOnBack: true,
  targetRetention: 0.9,
  quiz: {
    type: 'vocab',
    direction: 'both',
    difficulty: 'normal',
    source: 'mixed',
    count: 10,
    popQuiz: false,
    popQuizEvery: 20,
    sound: true,
  },
  panelSide: 'right',
  panelWidth: 420,
  textSize: 1,
  keys: {
    a: 'KeyZ',
    b: 'KeyX',
    l: 'KeyA',
    r: 'KeyS',
    start: 'Enter',
    select: 'Backslash',
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
    readText: 'Space',
    playVoice: 'KeyV',
    olderLine: 'KeyB',
    newerLine: 'KeyN',
    fastForward: 'Tab',
  },
  pad: {
    a: 0,
    b: 1,
    readText: 3,
    l: 4,
    r: 5,
    fastForward: 7,
    select: 8,
    start: 9,
    up: 12,
    down: 13,
    left: 14,
    right: 15,
  },
  autosaveSec: 30,
  speed: 1,
  pauseOnRead: false,
  theme: 'dark',
};
