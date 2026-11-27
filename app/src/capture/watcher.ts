import type { Regions } from '../contracts.ts';
import type { Img } from './png.ts';
import { regionHash } from './preprocess.ts';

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
 * Watches the text regions and calls `read` once per settled screen: the regions' hash has been the
 * same for SETTLE_CHECKS checks in a row and differs from the last screen read. So typewriter text is
 * read once, when it stops changing, and an unchanged screen is not read again.
 */
export class TextWatcher {
  private last = '';
  private same = 0;
  private lastRead = '';
  private busy = false;
  private stop: (() => void) | null = null;

  constructor(
    private frame: () => Img,
    private regions: () => Regions,
    private read: (frame: Img) => Promise<void>,
    private every: Every = realEvery,
  ) {}

  start(): void {
    this.stop ??= this.every(() => this.check(), CHECK_MS);
  }

  dispose(): void {
    this.stop?.();
    this.stop = null;
  }

  /** One check; public so a test (or a paused emulator) can step it. */
  check(): void {
    const f = this.frame();
    const h = regionHash(f, this.regions());
    this.same = h === this.last ? this.same + 1 : 1;
    this.last = h;
    if (this.same >= SETTLE_CHECKS && h !== this.lastRead && !this.busy) void this.run(f, h);
  }

  /** Read now: skips the settle check. */
  readNow(): Promise<void> {
    const f = this.frame();
    return this.run(f, regionHash(f, this.regions()));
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
