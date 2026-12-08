import mGBA from '@thenick775/mgba-wasm';
import type { EmuCore, GameFile } from '../contracts.ts';

// mGBA's own button numbering is the GBA KEYINPUT bit order.
const KEYS = ['a', 'b', 'select', 'start', 'right', 'left', 'up', 'down', 'r', 'l'];

/** Buttons whose state differs between two KEYINPUT masks, with their new state. */
export function keyChanges(prev: number, next: number): [name: string, down: boolean][] {
  return KEYS.flatMap((k, i) => (((prev ^ next) >> i) & 1 ? [[k, ((next >> i) & 1) === 1] as [string, boolean]] : []));
}

const ROM = '/data/games/rom.gba';
const SAV = '/data/saves/rom.sav';
const STATE = '/data/states/rom.ss0';

export async function createEmu(canvas: HTMLCanvasElement): Promise<Emu> {
  // Created before mGBA asks for it, so mGBA gets this context: frame() can then read the last drawn
  // frame at any time, not only inside the frame that drew it.
  canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: false, antialias: false });
  const m = await mGBA({ canvas });
  // Plain in-memory folders instead of FSInit(): saves live in GBA/saves/ via platform, not in IndexedDB.
  for (const d of ['/data', '/data/games', '/data/saves', '/data/states']) m.FS.mkdir(d);
  return new Emu(m, canvas);
}

export class Emu implements EmuCore {
  private keys = 0;
  private drawn = 0;
  private sramChanged: (() => void) | null = null;
  private out = new OffscreenCanvas(240, 160).getContext('2d', { willReadFrequently: true })!;

  constructor(
    private m: Awaited<ReturnType<typeof mGBA>>,
    private canvas: HTMLCanvasElement,
  ) {}

  /** `sram`: the game's existing `.sav`, if any. */
  async loadRom(files: GameFile[], sram?: Uint8Array | null): Promise<void> {
    const { FS } = this.m;
    this.m.quitGame();
    FS.writeFile(ROM, files[0].bytes);
    if (sram) FS.writeFile(SAV, sram);
    else if (FS.analyzePath(SAV).exists) FS.unlink(SAV);
    // Auto-states would silently restore an old session on load; rewind costs a snapshot per frame.
    this.m.setCoreSettings({ autoSaveStateEnable: false, restoreAutoSaveStateOnLoad: false, rewindEnable: false });
    if (!this.m.loadGame(ROM)) throw new Error('mGBA could not load this ROM.');
    // Our own key handling drives input; stop mGBA's built-in keyboard bindings.
    this.m.toggleInput(false);
    this.keys = 0;
    // The core starts on its own thread; until it has drawn a frame, states can be neither saved nor loaded.
    const callbacks = (frame: (() => void) | null) =>
      this.m.addCoreCallbacks({ videoFrameEndedCallback: frame, saveDataUpdatedCallback: () => this.sramChanged?.() });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('The game did not start.')), 5000);
      callbacks(() => (clearTimeout(t), resolve()));
    });
    callbacks(() => void this.drawn++);
  }

  setKeys(mask: number): void {
    for (const [k, down] of keyChanges(this.keys, mask)) (down ? this.m.buttonPress : this.m.buttonUnpress)(k);
    this.keys = mask;
  }

  pause(): void {
    this.m.pauseGame();
  }

  resume(): void {
    this.m.resumeGame();
  }

  setSpeed(x: number): void {
    // mGBA: N > 1 is N× fast forward, negative N is 1/|N| speed.
    this.m.setFastForwardMultiplier(x >= 1 ? Math.round(x) : -Math.round(1 / x));
  }

  /** 0 = silent, 1 = normal. */
  setVolume(v: number): void {
    this.m.setVolume(v);
  }

  frame(): ImageData {
    this.out.drawImage(this.canvas, 0, 0, 240, 160);
    return this.out.getImageData(0, 0, 240, 160);
  }

  frames(): number {
    return this.drawn;
  }

  readSram(): Uint8Array {
    return this.m.getSave() ?? new Uint8Array(0);
  }

  onSramChange(cb: () => void): void {
    this.sramChanged = cb;
  }

  async saveState(): Promise<Uint8Array> {
    if (!this.m.saveState(0)) throw new Error('mGBA could not save a state.');
    return this.m.FS.readFile(STATE);
  }

  async loadState(b: Uint8Array): Promise<void> {
    this.m.FS.writeFile(STATE, b);
    if (!this.m.loadState(0)) throw new Error('mGBA could not load this state.');
  }
}
