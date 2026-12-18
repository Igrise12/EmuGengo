// "Mark the text boxes" overlay (design §2.2): drag boxes over the paused game in the console's frame space.
// A game has one or more named regions, each its own set of boxes; Next region (Tab) switches between them in play.
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import type { BoxSet, EmuCore, Line, Rect, Regions, RomMeta } from '../../contracts.ts';
import { consoleOf } from '../../consoles/index.ts';
import { platform } from '../../platform/index.ts';
import { baseName } from '../../consoles/files.ts';
import { isWide } from '../../ocr/read.ts';
import { clampRect, dragRect, regionPresets, toFrame, WIDE_NOTE } from './logic.ts';

type Box = keyof Regions;
type Draft = Partial<Regions>;

const BOXES: { key: Box; label: string; ask: string }[] = [
  { key: 'dialogue', label: 'Dialogue', ask: 'Drag a box around the dialogue text.' },
  { key: 'speaker', label: 'Speaker', ask: 'Optional: drag a box around the speaker name.' },
  { key: 'ignore', label: 'Ignore area', ask: 'Optional: drag a box over the blinking arrow so it is left out.' },
];

interface Props {
  rom: RomMeta;
  emu: EmuCore | null;
  canvas: HTMLCanvasElement;
  side: 'left' | 'right';
  readNow(regions?: Regions): Promise<Line | null>;
  /** All regions, and the index of the one to read now. */
  onSave(sets: BoxSet[], active: number): void;
  onClose(): void;
}

export function BoxesDialog({ rom, emu, canvas, side, readNow, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [sets, setSets] = useState<{ name: string; regions: Draft }[]>(() => rom.boxSets ?? [{ name: 'Main', regions: rom.regions ?? {} }]);
  const [cur, setCur] = useState(rom.boxSet ?? 0);
  const [active, setActive] = useState<Box>('dialogue');
  const draft = sets[cur].regions;
  const setDraft = (f: (d: Draft) => Draft) => setSets((ss) => ss.map((s, i) => (i === cur ? { ...s, regions: f(s.regions) } : s)));
  const pick = (i: number) => {
    setCur(i);
    setActive('dialogue');
  };
  const [box, setBox] = useState(() => canvas.getBoundingClientRect());
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const def = consoleOf(rom);
  const { w: W, h: H } = def.size;
  const presets = regionPresets(def);

  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    // The stage, not the canvas: the canvas keeps its CSS size and is enlarged with a transform.
    const ro = new ResizeObserver(() => setBox(canvas.getBoundingClientRect()));
    ro.observe(canvas.parentElement ?? canvas);
    return () => {
      ro.disconnect();
      d.close();
    };
  }, []);

  const set = (key: Box, r: Rect | undefined) => setDraft((d) => ({ ...d, [key]: r }));

  const down = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    anchor.current = toFrame(e.clientX, e.clientY, box, def.size);
  };
  const move = (e: PointerEvent) => {
    if (anchor.current) set(active, dragRect(anchor.current, toFrame(e.clientX, e.clientY, box, def.size), def.size));
  };
  const up = () => {
    if (!anchor.current) return;
    anchor.current = null;
    // Walk through the steps the first time: dialogue → speaker → ignore.
    const next = BOXES[BOXES.findIndex((b) => b.key === active) + 1];
    if (next && !draft[next.key]) setActive(next.key);
  };

  const ready = draft.dialogue ? (draft as Regions) : null;
  const allReady = sets.every((s) => s.regions.dialogue);
  const nameOf = (i: number) => sets[i].name.trim() || `Region ${i + 1}`;
  const ask = BOXES.find((b) => b.key === active)!.ask;
  const r = draft[active];
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <dialog
      ref={ref}
      className="play-boxes"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="play-boxes-screen"
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        aria-hidden="true"
      >
        {BOXES.map(({ key, label }) => {
          const b = draft[key];
          return (
            b && (
              <div
                key={key}
                className="play-box"
                data-box={key}
                data-active={key === active}
                style={{ left: pct(b.x, W), top: pct(b.y, H), width: pct(b.w, W), height: pct(b.h, H) }}
              >
                <span>{label}</span>
              </div>
            )
          );
        })}
      </div>

      <section className="play-boxes-card" data-side={side}>
        <h2 id={titleId}>Mark the text boxes</h2>
        <p className="play-boxes-ask" aria-live="polite">
          {ask}
        </p>
        {def.id === 'nds' && <p className="play-dim">The picture holds both screens: the top screen above, the touch screen below.</p>}

        <div className="play-row" role="group" aria-label="Region">
          {sets.map((s, i) => (
            <button key={i} className="play-btn" aria-pressed={i === cur} onClick={() => pick(i)}>
              {nameOf(i)}
              {s.regions.dialogue ? '' : ' (no box)'}
            </button>
          ))}
          <button
            className="play-btn"
            onClick={() => {
              setSets((ss) => [...ss, { name: `Region ${ss.length + 1}`, regions: {} }]);
              pick(sets.length);
            }}
          >
            New region
          </button>
        </div>
        <div className="play-row">
          <label className="play-num">
            Name
            <input value={sets[cur].name} maxLength={40} onChange={(e) => setSets((ss) => ss.map((s, i) => (i === cur ? { ...s, name: e.target.value } : s)))} />
          </label>
          {sets.length > 1 && (
            <button
              className="play-btn"
              onClick={() => {
                setSets((ss) => ss.filter((_, i) => i !== cur));
                pick(Math.max(0, cur - 1));
              }}
            >
              Delete region
            </button>
          )}
        </div>

        <div className="play-row" role="group" aria-label="Box to draw">
          {BOXES.map(({ key, label }) => (
            <button key={key} className="play-btn" aria-pressed={key === active} onClick={() => setActive(key)}>
              {label}
              {draft[key] ? ' ✓' : ''}
            </button>
          ))}
        </div>

        <fieldset className="play-group">
          <legend>{BOXES.find((b) => b.key === active)!.label} box, in game pixels</legend>
          <div className="play-row">
            {(['x', 'y', 'w', 'h'] as const).map((f) => (
              <label key={f} className="play-num">
                {f}
                <input
                  type="number"
                  min={0}
                  max={f === 'x' || f === 'w' ? W : H}
                  value={r?.[f] ?? ''}
                  placeholder="–"
                  onChange={(e) => set(active, clampRect({ ...(r ?? { x: 0, y: 0, w: W, h: H }), [f]: Number(e.target.value) }, def.size))}
                />
              </label>
            ))}
            {active !== 'dialogue' && r && (
              <button className="play-btn" onClick={() => set(active, undefined)}>
                Remove
              </button>
            )}
          </div>
        </fieldset>

        <div className="play-row">
          <span>Presets:</span>
          <button className="play-btn" onClick={() => setDraft(() => presets.bottom)}>
            Bottom box
          </button>
          <button className="play-btn" onClick={() => setDraft(() => presets.whole)}>
            Whole screen
          </button>
        </div>
        {draft.dialogue && isWide(draft.dialogue, def.size) && <p className="play-dim">{WIDE_NOTE}</p>}

        <TestRead regions={ready} rom={rom} emu={emu} readNow={readNow} />
        {!allReady && <p className="play-dim">Every region needs a dialogue box: draw one or delete the region.</p>}

        <div className="play-row play-end">
          <button className="play-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="play-btn play-btn-primary"
            disabled={!allReady}
            onClick={() => onSave(sets.map((s, i) => ({ name: nameOf(i), regions: s.regions as Regions })), cur)}
          >
            Save boxes
          </button>
        </div>
      </section>
    </dialog>
  );
}

/** Test read + (dev builds) Save test frame. Shown in this overlay and in Settings → Text boxes. */
export function TestRead({ regions, rom, emu, readNow }: { regions: Regions | null; rom: RomMeta; emu: EmuCore | null; readNow(r?: Regions): Promise<Line | null> }) {
  const [result, setResult] = useState<{ line: Line | null; url?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [truth, setTruth] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => () => void (result?.url && URL.revokeObjectURL(result.url)), [result]);

  async function test() {
    if (!regions) return;
    setBusy(true);
    try {
      const line = await readNow(regions);
      setResult({ line, url: line?.image && URL.createObjectURL(line.image) });
      if (line) setTruth(line.text);
    } finally {
      setBusy(false);
    }
  }

  async function saveFrame() {
    if (!emu || !regions || !platform.saveTestFrame) return;
    const { w, h } = consoleOf(rom).size;
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d')!.putImageData(emu.frame(), 0, 0);
    const png = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    try {
      await platform.saveTestFrame(baseName(rom.fileName).replace(/\.[^.]+$/, ''), png, truth, regions);
      setSaved('Test frame saved.');
    } catch (e) {
      setSaved(`Could not save the test frame: ${(e as Error).message}`);
    }
  }

  return (
    <div className="play-test">
      <button className="play-btn" disabled={!regions || !emu || busy} onClick={test}>
        {busy ? 'Reading…' : 'Test read'}
      </button>
      <div aria-live="polite">
        {result &&
          (result.line ? (
            <>
              {result.url && <img className="play-test-img" src={result.url} alt="The box as the reader sees it" />}
              <p lang="ja" className="play-test-text">
                {result.line.speaker && <b>{result.line.speaker}: </b>}
                {result.line.text}
              </p>
            </>
          ) : (
            <p>No Japanese text found in the box.</p>
          ))}
      </div>
      {platform.saveTestFrame && (
        <div className="play-group">
          <label className="play-field">
            Correct text for this frame (dev)
            <textarea lang="ja" rows={2} value={truth} onChange={(e) => setTruth(e.target.value)} />
          </label>
          <button className="play-btn" disabled={!regions || !emu || !truth.trim()} onClick={saveFrame}>
            Save test frame
          </button>
          {saved && <p role="status">{saved}</p>}
        </div>
      )}
    </div>
  );
}
