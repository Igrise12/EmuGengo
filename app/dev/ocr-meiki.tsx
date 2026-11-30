// Manual test page for MeikiOCR in the browser: pick a frame, read its dialogue box (Gyakuten Saiban regions).
// Also driven over CDP: window.dev.read(png bytes) returns the result, the time and the longest main-thread stall.
import { decodePng } from '../src/capture/png.ts';
import type { Regions } from '../src/contracts.ts';
import { MeikiEngine } from '../src/ocr/meiki.ts';
import { readText } from '../src/ocr/read.ts';

const REGIONS: Regions = {
  dialogue: { x: 4, y: 114, w: 232, h: 44 },
  speaker: { x: 3, y: 102, w: 43, h: 10 },
  ignore: { x: 114, y: 151, w: 12, h: 7 },
};
const engine = new MeikiEngine();
const out = document.getElementById('out')!;

async function read(png: Uint8Array) {
  // requestAnimationFrame gaps while the read runs: long ones mean the page froze.
  let stall = 0, last = performance.now(), done = false;
  const tick = (t: number) => {
    stall = Math.max(stall, t - last);
    last = t;
    if (!done) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const t = performance.now();
  const r = await readText(await decodePng(png), REGIONS, engine);
  const ms = performance.now() - t;
  done = true;
  const result = { found: r.found, text: r.found ? r.text : r.reason, speaker: r.found ? r.speaker : undefined, ms: Math.round(ms), stall: Math.round(stall) };
  out.textContent = JSON.stringify(result, null, 1) + '\n' + out.textContent;
  return result;
}

document.getElementById('file')!.addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) await read(new Uint8Array(await f.arrayBuffer()));
});
Object.assign(window, { dev: { read: (b64: string) => read(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))) } });
