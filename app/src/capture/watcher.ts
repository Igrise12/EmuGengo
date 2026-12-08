import type { Img } from './png.ts';

/** Starts calling `fn` every `ms`; returns a stop function. Tests pass a fake one. */
export type Every = (fn: () => void, ms: number) => () => void;

const realEvery: Every = (fn, ms) => {
  const id = setInterval(fn, ms);
  return () => clearInterval(id);
};

export const CHECK_MS = 100;
// 5, not the planned 3: Gyakuten Saiban pauses 170–350 ms mid-line at punctuation, and 3 checks read half lines.
export const SETTLE_CHECKS = 5;

/**
 * Watches the text regions and calls `read` once per settled screen: the frame's `key` (the regions' hash,
 * or the text found in a wide box) has been the same for `checks` checks in a row and differs from the last
 * screen read. So typewriter text is read once, when it stops changing, and an unchanged screen is not read
 * again. An empty key is a screen with nothing to read. While a slow key is being worked out, checks are skipped.
 */
export class TextWatcher {
  private last = '';
  private same = 0;
  private lastRead = '';
  private busy = false;
  private checking = false;
  private stop: (() => void) | null = null;

  constructor(
    private frame: () => Img,
    private key: (frame: Img) => string | Promise<string>,
    private read: (frame: Img) => Promise<void>,
    private every: Every = realEvery,
    private ms = CHECK_MS,
    private checks = SETTLE_CHECKS,
  ) {}

  start(): void {
    this.stop ??= this.every(() => this.check(), this.ms);
  }

  dispose(): void {
    this.stop?.();
    this.stop = null;
  }

  /** One check; public so a test (or a paused emulator) can step it. */
  check(): void {
    if (this.checking) return;
    const f = this.frame();
    const k = this.key(f);
    if (typeof k === 'string') return this.settle(f, k);
    this.checking = true;
    // A key that fails (the finder's model did not load) is a check that saw nothing; disposed meanwhile: drop it.
    void k.then((h) => this.stop && this.settle(f, h), () => {}).finally(() => (this.checking = false));
  }

  private settle(f: Img, h: string): void {
    this.same = h === this.last ? this.same + 1 : 1;
    this.last = h;
    if (h && this.same >= this.checks && h !== this.lastRead && !this.busy) void this.run(f, h);
  }

  /** Read now: skips the settle check. */
  async readNow(): Promise<void> {
    const f = this.frame();
    // A key that fails still gets its read: the read reports what is wrong.
    return this.run(f, await Promise.resolve(this.key(f)).catch(() => ''));
  }

  private async run(f: Img, h: string): Promise<void> {
    this.busy = true;
    this.lastRead = h;
    try {
      await this.read(f);
    } finally {
      this.busy = false;
    }
  }
}
