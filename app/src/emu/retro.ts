// NDS, PS1 and PSP: one libretro core (EmulatorJS's build of RetroArch) behind EmuCore.
// The core's Emscripten module is driven directly; EmulatorJS's own loader, UI and storage are not used.
// Core files come from app/public/cores/ (scripts/setup-cores.ts), never from the network.
import type { EmuCore, GameFile, Size } from '../contracts.ts';

export interface RetroOpts {
  /** Folder under /cores/ and prefix of `<core>_libretro.js`. */
  core: string;
  size: Size;
  /** RetroPad id of each button, in the console's button order (bit i of setKeys). */
  pad: number[];
  /** Extension RetroArch gives the game's save file, e.g. `.dsv`. Unset: the save is a folder (`saveDir`). */
  savExt?: string;
  /** Folder under /data/saves/ that holds the game's saves (PSP); packed into one file for readSram. */
  saveDir?: string;
  /** Core options, written before the core starts. */
  options?: Record<string, string>;
  /** False: asking this core for a state fails or hangs the page (PPSSPP), so it is never asked. */
  states?: false;
  /** The core's data files are listed in /cores/<core>/assets.json and go to this folder (PPSSPP). */
  assetsTo?: string;
}

interface FS {
  writeFile(path: string, data: Uint8Array | string, opts?: { canOwn?: boolean }): void;
  readFile(path: string): Uint8Array;
  mkdirTree(path: string): void;
  readdir(path: string): string[];
  stat(path: string): { mode: number };
  isDir(mode: number): boolean;
  analyzePath(path: string): { exists: boolean };
}

interface RetroModule {
  FS: FS;
  /** A copy of the running game's state; throws when the core cannot make one. */
  EmulatorJSGetState(): Uint8Array;
  callbacks: { setupCoreSettingFile?(path: string): void };
  callMain(args: string[]): void;
  cwrap(name: string, ret: string | null, args: string[]): (...a: (string | number)[]) => never;
}

declare global {
  // Defined by the core's script.
  var EJS_Runtime: ((arg: object) => Promise<RetroModule>) | undefined;
}

const SAVES = '/data/saves';

// On-screen messages ("State loaded") would be drawn into the frame the OCR reads.
const CFG = `savefile_directory = "${SAVES}"
system_directory = "/"
sort_savefiles_enable = false
sort_savefiles_by_content_enable = false
autosave_interval = 0
block_sram_overwrite = false
video_vsync = true
video_smooth = false
video_font_enable = false
video_gpu_screenshot = false
audio_latency = 64
fastforward_ratio = 3.0
slowmotion_ratio = 3.0
`;

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';

/** Every file under `dir`, as [path relative to dir, bytes]. */
export function walk(fs: FS, dir: string, rel = ''): [string, Uint8Array][] {
  if (!fs.analyzePath(dir).exists) return [];
  return fs
    .readdir(dir)
    .filter((n) => n !== '.' && n !== '..')
    .sort()
    .flatMap((n) => (fs.isDir(fs.stat(`${dir}/${n}`).mode) ? walk(fs, `${dir}/${n}`, `${rel}${n}/`) : [[`${rel}${n}`, fs.readFile(`${dir}/${n}`)] as [string, Uint8Array]]));
}

/** A folder's files as one byte array: [u32 path length, path, u32 size, bytes] per file. */
export function packDir(files: [string, Uint8Array][]): Uint8Array {
  const named = files.map(([p, b]) => [new TextEncoder().encode(p), b] as const);
  const out = new Uint8Array(named.reduce((n, [p, b]) => n + 8 + p.length + b.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of named.flat()) {
    view.setUint32(at, part.length, true);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

export function unpackDir(bytes: Uint8Array): [string, Uint8Array][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [];
  for (let at = 0; at + 4 <= bytes.length; ) {
    const n = view.getUint32(at, true);
    if (at + 4 + n > bytes.length) throw new Error('This save file is damaged.');
    parts.push(bytes.subarray(at + 4, at + 4 + n));
    at += 4 + n;
  }
  const files: [string, Uint8Array][] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) files.push([new TextDecoder().decode(parts[i]), parts[i + 1]]);
  return files;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export async function createRetro(canvas: HTMLCanvasElement, opts: RetroOpts): Promise<Retro> {
  Object.assign(canvas, { width: opts.size.w, height: opts.size.h });
  // Created before the core asks for it, so the core gets this context: frame() can then read the last drawn
  // frame at any time (same reason as in emu/index.ts).
  canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: false, antialias: false });
  const base = `/cores/${opts.core}`;
  // The core plays every audio buffer straight into its AudioContext's destination. Until the game runs, a new
  // context gets a gain node in that place, so setVolume has something to turn.
  const gains: GainNode[] = [];
  const Real = window.AudioContext;
  window.AudioContext = function (o?: AudioContextOptions) {
    const ctx = new Real(o);
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    Object.defineProperty(ctx, 'destination', { value: gain });
    gains.push(gain);
    return ctx;
  } as unknown as typeof AudioContext;
  await new Promise<void>((resolve, reject) => {
    // A classic script: the core starts its threads from its own URL (document.currentScript).
    const s = Object.assign(document.createElement('script'), { src: `${base}/${opts.core}_libretro.js` });
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`The ${opts.core} core is missing. Run "npm run setup:cores".`));
    document.head.append(s);
  });
  // RetroArch reads a pointer position in canvas pixels, but the page shows the canvas enlarged: stop the real
  // event and hand RetroArch a copy with the position scaled back (the NDS touch screen).
  for (const type of ['mousedown', 'mousemove', 'mouseup'])
    canvas.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted) return; // the copy
        e.stopImmediatePropagation();
        const r = canvas.getBoundingClientRect();
        const k = canvas.clientWidth / r.width;
        const { clientX: x, clientY: y, button, buttons } = e as MouseEvent;
        canvas.dispatchEvent(new MouseEvent(type, { clientX: r.left + (x - r.left) * k, clientY: r.top + (y - r.top) * k, button, buttons }));
      },
      true,
    );
  const log: string[] = [];
  const print = (line: string) => void (log.push(line), log.length > 400 && log.shift());
  // RetroArch sizes its picture to this element, not to the canvas: an unseen box of the frame size keeps the
  // canvas at the frame size however the page scales it.
  const parent = document.createElement('div');
  parent.style.cssText = `position:fixed;left:0;top:0;width:${opts.size.w / devicePixelRatio}px;height:${opts.size.h / devicePixelRatio}px;visibility:hidden;pointer-events:none`;
  document.body.append(parent);
  const m = await globalThis.EJS_Runtime!({ noInitialRun: true, canvas, parent, callbacks: {}, arguments: [], preRun: [], postRun: [], print, printErr: print, getSavExt: () => opts.savExt ?? '.srm' });
  const write = (path: string, data: Uint8Array | string) => (m.FS.mkdirTree(dirOf(path)), m.FS.writeFile(path, data, { canOwn: true }));
  write('/home/web_user/.config/retroarch/retroarch.cfg', CFG);
  const options = Object.entries(opts.options ?? {}).map(([k, v]) => `${k} = "${v}"\n`).join('');
  // The core names its own options file and asks for it to be filled.
  m.callbacks.setupCoreSettingFile = (path) => write(path, options);
  if (opts.assetsTo) {
    const names: string[] = await (await fetch(`${base}/assets.json`)).json();
    await Promise.all(names.map(async (n) => write(`${opts.assetsTo}/${n}`, new Uint8Array(await (await fetch(`${base}/assets/${n}`)).arrayBuffer()))));
  }
  return new Retro(m, canvas, opts, write, log, gains, () => (window.AudioContext = Real));
}

export class Retro implements EmuCore {
  private keys = 0;
  private speed = 1;
  private savePath = '';
  private saved: Uint8Array = new Uint8Array(0);
  private sramChanged: (() => void) | null = null;
  private out: OffscreenCanvasRenderingContext2D;
  private f;
  /** The core's recent console output, for error messages and the dev page. */
  readonly log: string[];

  constructor(
    private m: RetroModule,
    private canvas: HTMLCanvasElement,
    private opts: RetroOpts,
    private write: (path: string, data: Uint8Array | string) => void,
    log: string[],
    private gains: GainNode[],
    private booted: () => void,
  ) {
    this.log = log;
    this.out = new OffscreenCanvas(opts.size.w, opts.size.h).getContext('2d', { willReadFrequently: true })!;
    const c = (name: string, ret: string | null, args: string[] = []) => m.cwrap(name, ret, args);
    this.f = {
      input: c('simulate_input', null, ['number', 'number', 'number']) as (player: number, id: number, down: number) => void,
      mainLoop: c('toggleMainLoop', null, ['number']) as (on: number) => void,
      keyboard: c('ejs_set_keyboard_enabled', null, ['number']) as (on: number) => void,
      frameCount: c('get_current_frame_count', 'number') as () => number,
      loadState: c('load_state', 'number', ['string', 'number']) as (path: string, slot: number) => number,
      saveFiles: c('cmd_savefiles', null) as () => void,
      fast: c('toggle_fastforward', null, ['number']) as (on: number) => void,
      fastRatio: c('set_ff_ratio', null, ['number']) as (x: number) => void,
      slow: c('toggle_slow_motion', null, ['number']) as (on: number) => void,
      slowRatio: c('set_sm_ratio', null, ['number']) as (x: number) => void,
    };
  }

  /** Once per page: a libretro core cannot unload its game. `files[0]` boots; the rest sit beside it. */
  async loadRom(files: GameFile[], sram?: Uint8Array | null): Promise<void> {
    if (this.savePath) throw new Error('This core already runs a game.');
    const boot = files[0].name;
    this.savePath = this.opts.savExt ? `${SAVES}/${boot.replace(/\.[^.]+$/, '')}${this.opts.savExt}` : `${SAVES}/${this.opts.saveDir}`;
    this.m.FS.mkdirTree(SAVES);
    if (sram?.length) {
      if (this.opts.savExt) this.write(this.savePath, sram);
      else for (const [path, bytes] of unpackDir(sram)) this.write(`${this.savePath}/${path}`, bytes);
      this.saved = sram;
    }
    for (const f of files) this.write(`/${f.name}`, f.bytes);
    // -v: the log is what a "did not start" error can show.
    this.m.callMain(['-v', `/${boot}`]);
    // RetroArch would take every key press on the page, including typing in the panel.
    this.f.keyboard(0);
    const t0 = Date.now();
    while (this.f.frameCount() < 3) {
      if (Date.now() - t0 > 60_000) throw new Error(`The game did not start. ${this.log.slice(-3).join(' ')}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    this.booted();
    // shortcut: the save is polled, not signalled; a core callback would save sooner than 5 s after a write.
    setInterval(() => {
      const now = this.readSram();
      if (now.length && !same(now, this.saved)) (this.saved = now), this.sramChanged?.();
    }, 5000);
  }

  setKeys(mask: number): void {
    this.opts.pad.forEach((id, i) => {
      if (((this.keys ^ mask) >> i) & 1) this.f.input(0, id, (mask >> i) & 1);
    });
    this.keys = mask;
  }

  pause(): void {
    this.f.mainLoop(0);
  }

  resume(): void {
    this.f.mainLoop(1);
  }

  setSpeed(x: number): void {
    // Only what is on is switched off: switching fast-forward off during slow motion leaves the core slow.
    if (this.speed > 1) this.f.fast(0);
    if (this.speed < 1) this.f.slow(0);
    if (x > 1) (this.f.fastRatio(x), this.f.fast(1));
    if (x < 1) (this.f.slowRatio(1 / x), this.f.slow(1));
    this.speed = x;
  }

  setVolume(v: number): void {
    for (const g of this.gains) g.gain.value = v;
  }

  frame(): ImageData {
    const { w, h } = this.opts.size;
    this.out.drawImage(this.canvas, 0, 0, w, h);
    return this.out.getImageData(0, 0, w, h);
  }

  frames(): number {
    return this.f.frameCount();
  }

  readSram(): Uint8Array {
    if (!this.savePath) return new Uint8Array(0);
    this.f.saveFiles();
    if (!this.opts.savExt) return packDir(walk(this.m.FS, this.savePath));
    return this.m.FS.analyzePath(this.savePath).exists ? this.m.FS.readFile(this.savePath) : new Uint8Array(0);
  }

  onSramChange(cb: () => void): void {
    this.sramChanged = cb;
  }

  async saveState(): Promise<Uint8Array> {
    if (this.opts.states === false) throw new Error('This console has no save states yet. Save inside the game.');
    return this.m.EmulatorJSGetState();
  }

  async loadState(b: Uint8Array): Promise<void> {
    if (this.opts.states === false) throw new Error('This console has no save states yet.');
    // shortcut: the core gives no result for a state it cannot load (it returns 0 either way); it then just keeps running.
    this.m.FS.writeFile('/game.state', b);
    this.f.loadState('game.state', 0);
  }
}
