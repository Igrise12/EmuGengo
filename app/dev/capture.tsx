// Manual test page for M2: load a ROM, play, and watch auto-reads (or press Space / "Read now").
// Also driven over CDP: window.dev exposes the emulator, regions and read functions.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { encodePng, type Img } from '../src/capture/png.ts';
import { TextWatcher } from '../src/capture/watcher.ts';
import type { Regions } from '../src/contracts.ts';
import { createEmu, type Emu } from '../src/emu/index.ts';
import { readText } from '../src/ocr/read.ts';
import { TesseractEngine } from '../src/ocr/tesseract.ts';

// Gyakuten Saiban (measured in M2): text box inside its frame, name tag, ▼ arrow at the bottom centre.
const DEFAULT: Regions = {
  dialogue: { x: 4, y: 114, w: 232, h: 44 },
  speaker: { x: 3, y: 102, w: 43, h: 10 },
  ignore: { x: 114, y: 151, w: 12, h: 7 },
};
const KEYS: Record<string, number> = { KeyZ: 0, KeyX: 1, Backslash: 2, Enter: 3, ArrowRight: 4, ArrowLeft: 5, ArrowUp: 6, ArrowDown: 7, KeyS: 8, KeyA: 9 };

interface Row { text: string; ms: number; url?: string }

// One engine (one worker) for the page: creating it inside render would start a worker per render.
const engine = new TesseractEngine();

function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [emu, setEmu] = useState<Emu>();
  const [regionsText, setRegionsText] = useState(JSON.stringify(DEFAULT));
  const [rows, setRows] = useState<Row[]>([]);
  const regions = useRef(DEFAULT);
  const watcher = useRef<TextWatcher>(null);

  useEffect(() => {
    void createEmu(canvas.current!).then(setEmu);
  }, []);

  useEffect(() => {
    if (!emu) return;
    const read = async (frame: Img) => {
      const t = performance.now();
      const r = await readText(frame, regions.current, engine);
      const ms = performance.now() - t;
      const row = r.found ? { text: `${r.speaker ? `[${r.speaker}] ` : ''}${r.text}`, ms, url: URL.createObjectURL(r.image) } : { text: `(${r.reason})`, ms };
      setRows((rs) => [row, ...rs].slice(0, 50));
      return row;
    };
    const w = new TextWatcher(() => emu.frame(), () => regions.current, async (f) => void (await read(f)));
    watcher.current = w;
    let mask = 0;
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.type === 'keydown') return void w.readNow();
      if (!(e.code in KEYS)) return;
      e.preventDefault();
      mask = e.type === 'keydown' ? mask | (1 << KEYS[e.code]) : mask & ~(1 << KEYS[e.code]);
      emu.setKeys(mask);
    };
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    Object.assign(window, {
      dev: {
        emu,
        engine: engine,
        watcher: w,
        read,
        setRegions: (r: Regions) => (regions.current = r),
        loadRom: (bytes: Uint8Array) => emu.loadRom([{ name: 'game.gba', bytes }]),
        framePng: async () => btoa(Array.from(await encodePng(emu.frame()), (b) => String.fromCharCode(b)).join('')),
      },
    });
    return () => {
      w.dispose();
      removeEventListener('keydown', key);
      removeEventListener('keyup', key);
    };
  }, [emu]);

  return (
    <div style={{ display: 'flex', gap: 16 }}>
      <div>
        <canvas ref={canvas} width={240} height={160} style={{ width: 480, height: 320, imageRendering: 'pixelated' }} />
        <div>
          <input type="file" accept=".gba" onChange={async (e) => emu?.loadRom([{ name: 'game.gba', bytes: new Uint8Array(await e.target.files![0].arrayBuffer()) }])} />
        </div>
        <label>
          <input type="checkbox" onChange={(e) => (e.target.checked ? watcher.current?.start() : watcher.current?.dispose())} /> auto read
        </label>{' '}
        <button onClick={() => watcher.current?.readNow()}>Read now (Space)</button>
        <div>
          <textarea
            value={regionsText}
            cols={60}
            rows={3}
            onChange={(e) => {
              setRegionsText(e.target.value);
              try {
                regions.current = JSON.parse(e.target.value);
              } catch {
                // keep the last valid regions while typing
              }
            }}
          />
        </div>
        <small>Z=A X=B Enter=Start \=Select A/S=L/R arrows=D-pad</small>
      </div>
      <ol style={{ listStyle: 'none', padding: 0 }}>
        {rows.map((r, i) => (
          <li key={i} style={{ marginBottom: 8 }}>
            {r.url && <img src={r.url} style={{ imageRendering: 'pixelated', width: 240 * 1.5 }} />}
            <div style={{ fontSize: 20 }}>{r.text}</div>
            <small>{r.ms.toFixed(0)} ms</small>
          </li>
        ))}
      </ol>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
