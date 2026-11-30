// Manual test page for the manga-ocr engine: pick a 240×160 frame PNG and read its text box.
// Also driven over CDP: window.dev.read(url) reads a frame and reports the longest main-thread stall.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { decodePng } from '../src/capture/png.ts';
import type { Regions } from '../src/contracts.ts';
import { MangaOcrEngine } from '../src/ocr/manga.ts';
import { readText } from '../src/ocr/read.ts';

// Gyakuten Saiban, as test/frames/smoke/region.json.
const REGIONS: Regions = {
  dialogue: { x: 4, y: 114, w: 232, h: 44 },
  speaker: { x: 3, y: 102, w: 43, h: 10 },
  ignore: { x: 114, y: 151, w: 12, h: 7 },
};

const engine = new MangaOcrEngine();

// Longest main-thread task while a read runs, from a MessageChannel ping loop (unlike rAF and timers it is
// not throttled in a hidden window). The emulator would freeze for that long.
async function read(bytes: Uint8Array, regions = REGIONS) {
  let last = performance.now(), stall = 0, on = true;
  const ch = new MessageChannel();
  ch.port1.onmessage = () => {
    const now = performance.now();
    stall = Math.max(stall, now - last);
    last = now;
    if (on) ch.port2.postMessage(0);
  };
  ch.port2.postMessage(0);
  const t = performance.now();
  const r = await readText(await decodePng(bytes), regions, engine);
  on = false;
  return { ...r, image: undefined, ms: Math.round(performance.now() - t), maxStallMs: Math.round(stall) };
}

Object.assign(window, { dev: { read: async (url: string, regions?: Regions) => read(new Uint8Array(await (await fetch(url)).arrayBuffer()), regions) } });

function Page() {
  const [out, setOut] = useState('pick a frame');
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTicks((n) => n + 1), 100);
    return () => clearInterval(id);
  }, []);
  return (
    <div>
      <h3>manga-ocr</h3>
      <input type="file" accept="image/png" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        setOut('reading…');
        setOut(JSON.stringify(await read(new Uint8Array(await f.arrayBuffer())), null, 1));
      }} />
      <p>ticks (keeps counting if the page is not frozen): {ticks}</p>
      <pre>{out}</pre>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
