import { describe, expect, it } from 'vitest';
import type { Img } from './png.ts';
import { regionHash } from './preprocess.ts';
import { SETTLE_CHECKS, TextWatcher } from './watcher.ts';

const regions = { dialogue: { x: 0, y: 0, w: 5, h: 1 } };
const screen = (v: number[]): Img => ({ width: 5, height: 1, data: new Uint8ClampedArray(v.flatMap((x) => [x, x, x, 255])) });

function setup() {
  let current = screen([9, 0, 0, 0, 0]);
  const reads: Img[] = [];
  let tick = () => {};
  const w = new TextWatcher(
    () => current,
    (f) => regionHash(f, regions),
    async (f) => void reads.push(f),
    (fn) => ((tick = fn), () => {}),
  );
  w.start();
  return { w, reads, show: (v: number[]) => (current = screen(v)), tick: (n = 1) => Array.from({ length: n }, () => tick()) };
}

describe('TextWatcher', () => {
  it('reads typewriter text once, after it settles', async () => {
    const s = setup();
    for (const v of [[9, 0, 0, 0, 0], [9, 9, 0, 0, 0], [9, 9, 9, 0, 0], [9, 9, 9, 9, 0]]) {
      s.show(v);
      s.tick(SETTLE_CHECKS - 1); // a pause shorter than the settle time
    }
    expect(s.reads).toHaveLength(0);
    s.tick(1);
    await Promise.resolve();
    expect(s.reads).toHaveLength(1);
    expect([...s.reads[0].data.slice(0, 1)]).toEqual([9]);
    s.tick(20);
    expect(s.reads).toHaveLength(1);
  });

  it('does not re-read an unchanged screen, but reads the next one', async () => {
    const s = setup();
    s.tick(SETTLE_CHECKS + 2);
    await Promise.resolve();
    expect(s.reads).toHaveLength(1);
    s.tick(10);
    expect(s.reads).toHaveLength(1);
    s.show([0, 0, 9, 0, 0]);
    s.tick(SETTLE_CHECKS);
    expect(s.reads).toHaveLength(2);
  });

  it('read now skips the settle check', async () => {
    const s = setup();
    s.show([0, 9, 0, 9, 0]);
    await s.w.readNow();
    expect(s.reads).toHaveLength(1);
    s.tick(SETTLE_CHECKS); // that screen was already read
    expect(s.reads).toHaveLength(1);
  });

  it('settles on a slow key, skips checks while it is worked out, and never reads an empty one', async () => {
    let text = '', asked = 0, tick = () => {};
    const reads: Img[] = [];
    const answers: ((k: string) => void)[] = [];
    const w = new TextWatcher(
      () => screen([0, 0, 0, 0, 0]),
      () => (asked++, new Promise<string>((ok) => answers.push(ok))),
      async (f) => void reads.push(f),
      (fn) => ((tick = fn), () => {}),
      250,
      2,
    );
    w.start();
    const check = async () => {
      tick();
      tick(); // the key is still being worked out: skipped
      answers.pop()!(text);
      await new Promise((r) => setTimeout(r));
    };
    await check();
    await check();
    expect(asked).toBe(2);
    expect(reads).toHaveLength(0); // '' twice: nothing on screen
    text = 'こんにちは';
    await check();
    expect(reads).toHaveLength(0);
    await check();
    expect(reads).toHaveLength(1);
    await check();
    expect(reads).toHaveLength(1);
  });
});
