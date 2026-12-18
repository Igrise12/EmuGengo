// Shared types for every module (docs/architecture.md §0, §3). Code against this file.
// Agents: do not edit it; report a needed change to the orchestrator instead.
import type { Card as FsrsCard } from 'ts-fsrs';

export type { FsrsCard };

/** Fixed loopback port for the renderer. IndexedDB and Yomitan data are tied to this origin. */
export const APP_PORT = 38417;

// ── Emulator (§3.1) ──────────────────────────────────────────────────────────────────────────

export type SystemId = 'gba' | 'nds' | 'ps1' | 'psp';

export interface Size {
  w: number;
  h: number;
}

/** One file of a game as the core sees it: the ROM, a disc's cue sheet, one of its tracks, a BIOS. */
export interface GameFile {
  name: string;
  bytes: Uint8Array;
}

export interface EmuCore {
  /** `files[0]` boots; the rest sit beside it (a cue's tracks, a BIOS). `sram` is the game's existing save. */
  loadRom(files: GameFile[], sram?: Uint8Array | null): Promise<void>;
  /** Bit i = ConsoleDef.buttons[i] (GBA: KEYINPUT order, bit 0 = A). */
  setKeys(mask: number): void;
  pause(): void;
  resume(): void;
  setSpeed(x: number): void;
  /** 0 = silent, 1 = normal. */
  setVolume(v: number): void;
  /** Current picture at the console's frame size (ConsoleDef.size). */
  frame(): ImageData;
  /** Frames drawn since the game started; the Play screen shows the change per second. */
  frames(): number;
  readSram(): Uint8Array;
  onSramChange(cb: () => void): void;
  saveState(): Promise<Uint8Array>;
  loadState(b: Uint8Array): Promise<void>;
}

// ── Consoles (app/src/consoles/) ─────────────────────────────────────────────────────────────

export interface ConsoleButton {
  /** Action name in the key and pad maps, e.g. `a`, `circle`, `up`. */
  name: string;
  label: string;
  /** RetroPad id for libretro cores; mGBA ignores it. */
  id: number;
}

/** Everything that differs between consoles. One object per console in app/src/consoles/. */
export interface ConsoleDef {
  id: SystemId;
  /** Short name, also the games folder: `GBA`. */
  name: string;
  longName: string;
  /** Lower-case file endings a game of this console has, e.g. `.gba`, `.cue`. */
  exts: string[];
  /** Frame and text-box pixel space. NDS: both screens, stacked. */
  size: Size;
  /** In setKeys bit order. */
  buttons: ConsoleButton[];
  /** Default keyboard codes for the buttons. */
  keys: Record<string, string>;
  /** Default gamepad buttons: the console's buttons plus readText, fastForward and pause. -1 = none. */
  pad: Record<string, number>;
  /** Default OCR upscale (ConsoleSettings.ocrScale). */
  ocrScale: number;
  /** The "Bottom box" preset of Mark the text boxes. */
  bottomBox: Rect;
  /** Pixel art (GBA): the picture is enlarged by whole numbers only, so it stays sharp. Others fill the space. */
  wholePixels: boolean;
  /** Leaving the game reloads the window: a libretro core loads one game per page. */
  reloadOnExit: boolean;
  /** False: the core cannot save states (PSP), so there is no autosave and no save slots; the game's own saves still work. */
  states: boolean;
  /** The frame's separate screens (NDS). A console that has them lets each be placed and sized per game (RomMeta.screens). */
  screens?: (Rect & { name: string })[];
  createCore(canvas: HTMLCanvasElement): Promise<EmuCore>;
  /** Id and title without reading a whole disc image. `bytes`: a file picked with Open file. */
  info(name: string, bytes?: Uint8Array): Promise<{ id: string; title: string }>;
  /** The files loadRom needs, the booting one first. */
  files(name: string, bytes?: Uint8Array): Promise<GameFile[]>;
}

/** What the user can set per console. Read through consoleSettings() in app/src/consoles/. */
export interface ConsoleSettings {
  /** Button name → KeyboardEvent.code. */
  keys: Record<string, string>;
  /** Button name, readText, fastForward or pause → Gamepad button index; -1 = none. */
  pad: Record<string, number>;
  /** How many times the text box is enlarged before OCR, 1–4. */
  ocrScale: number;
}

// ── Desktop shell bridge: window.platform (§0) ───────────────────────────────────────────────

export interface Platform {
  /** Games in GBA/, NDS/, PS1/ and PSP/ and one folder below them; `name` is relative to the console's folder. */
  listRoms(): Promise<{ system: SystemId; name: string; size: number }[]>;
  /** Size in bytes of a game, a disc track or a BIOS file (`BIOS/SCPH1001.BIN`); -1 when it does not exist. */
  romSize(system: SystemId, name: string): Promise<number>;
  /** Up to `length` bytes (at most 64 MiB a call) from `offset`: disc images do not fit in one message. */
  readRom(system: SystemId, name: string, offset: number, length: number): Promise<Uint8Array>;
  /** A file in the console's saves/ folder (e.g. `<rom>.sav`, `<rom>.state1`); null when it does not exist. */
  readSave(system: SystemId, name: string): Promise<Uint8Array | null>;
  writeSave(system: SystemId, name: string, bytes: Uint8Array): Promise<void>;
  /** The folder that holds GBA/, NDS/, PS1/ and PSP/. */
  openGamesFolder(): Promise<void>;
  /** Opens Yomitan's own settings window. Absent in the browser fallback. */
  openYomitanSettings?(): Promise<void>;
  /** Dev builds only: writes NN.png, NN.txt and region.json into test/frames/<game>/. */
  saveTestFrame?(game: string, png: Uint8Array, text: string, regions: Regions): Promise<void>;
}

// ── Capture and OCR (§3.2, §3.3) ─────────────────────────────────────────────────────────────

/** Where one screen is drawn: its top-left corner and width as fractions (0–1) of the game area. The height follows from the screen's shape. */
export interface ScreenPos {
  x: number;
  y: number;
  w: number;
}

/** A rectangle in the console's frame space (ConsoleDef.size). */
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

/** One named set of boxes (dialogue, a menu, item text, …): Next region (Tab) switches between a game's sets. */
export interface BoxSet {
  name: string;
  regions: Regions;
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
  /** GBA: SHA-1 of the file. Other consoles: SHA-1 of its first MiB (a cue: of its first track), `-`, its size. */
  id: string;
  /** Missing = 'gba' (records from before 0.3). */
  system?: SystemId;
  /** Relative to the console's folder. */
  fileName: string;
  /** From the ROM header where the console has one, else from the file name. */
  title: string;
  /** PNG of the game's last frame, shown in the library. */
  shot?: Blob;
  addedAt: number;
  lastPlayedAt?: number;
  /** Time the game has been running (not paused), in milliseconds. */
  playMs?: number;
  /** The boxes read now: a copy of boxSets[boxSet] when the game has sets. */
  regions?: Regions;
  /** Every named set of boxes. Missing (games from before 0.4): just `regions`. */
  boxSets?: BoxSet[];
  /** Index in boxSets of the set in `regions`. */
  boxSet?: number;
  /** Where each of ConsoleDef.screens is drawn, in that order. Missing: the frame as the core draws it. */
  screens?: ScreenPos[];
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
  /** Panel action → KeyboardEvent.code: readText, fastForward, pause, nextBox, playVoice, olderLine, newerLine. Settings saved before 0.3 also hold the GBA buttons here. */
  keys: Record<string, string>;
  /** Settings saved before 0.3 only: the GBA gamepad map. */
  pad: Record<string, number>;
  /** What the user changed per console; read through consoleSettings(). */
  consoles: Partial<Record<SystemId, Partial<ConsoleSettings>>>;
  autosaveSec: number;
  speed: number;
  pauseOnRead: boolean;
  theme: 'light' | 'dark' | 'system';
}

/** Panel key defaults follow docs/design.md §3; the consoles' own defaults are in app/src/consoles/. */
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
    readText: 'Space',
    playVoice: 'KeyV',
    olderLine: 'KeyB',
    newerLine: 'KeyN',
    fastForward: 'Backquote',
    pause: 'KeyP',
    nextBox: 'Tab',
  },
  pad: {},
  consoles: {},
  autosaveSec: 30,
  speed: 1,
  pauseOnRead: false,
  theme: 'dark',
};
