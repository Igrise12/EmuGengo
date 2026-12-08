// A console with separate screens (NDS): each one as its own picture, placed and sized per game (design §2.3).
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ConsoleDef, ScreenPos, Size } from '../../contracts.ts';
import { placeScreen } from './logic.ts';

interface Props {
  def: ConsoleDef;
  /** The core's canvas: the whole frame. It stays in the page, unseen; the pictures here are copies of its parts. */
  canvas: HTMLCanvasElement;
  /** The game's saved layout; missing = start from the frame as it is drawn now. */
  layout: ScreenPos[] | undefined;
  arranging: boolean;
  /** `undefined`: back to the frame as the core draws it. */
  onChange(layout: ScreenPos[] | undefined): void;
  onDone(): void;
}

/** One arrow key press moves or resizes by this share of the game area. */
const STEP = 0.01;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };

export function Screens({ def, canvas, layout, arranging, onChange, onDone }: Props) {
  const screens = def.screens!;
  const root = useRef<HTMLDivElement>(null);
  const views = useRef<(HTMLCanvasElement | null)[]>([]);
  const done = useRef<HTMLButtonElement>(null);
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  const [pos, setPos] = useState(layout);
  const drag = useRef<{ i: number; size: boolean; x: number; y: number; from: ScreenPos } | null>(null);

  useEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(([entry]) => setStage({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    // No layout yet: each screen starts where the whole frame shows it, so nothing jumps.
    if (!pos) {
      const [c, r] = [canvas.getBoundingClientRect(), el.getBoundingClientRect()];
      setPos(
        screens.map((s) => ({
          x: (c.left - r.left + (s.x / def.size.w) * c.width) / r.width,
          y: (c.top - r.top + (s.y / def.size.h) * c.height) / r.height,
          w: ((s.w / def.size.w) * c.width) / r.width,
        })),
      );
    }
    // The core keeps its last frame (preserveDrawingBuffer), so the copy also works while the game is paused.
    let frame = requestAnimationFrame(function draw() {
      const [kx, ky] = [canvas.width / def.size.w, canvas.height / def.size.h];
      screens.forEach((s, i) => views.current[i]?.getContext('2d')?.drawImage(canvas, s.x * kx, s.y * ky, s.w * kx, s.h * ky, 0, 0, s.w, s.h));
      frame = requestAnimationFrame(draw);
    });
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // After the menu has closed and given the focus back to its button.
  useEffect(() => {
    if (arranging) done.current?.focus();
  }, [arranging]);

  /** The touch screen: a pointer on a picture goes to the core as a mouse event at the same point of the frame. */
  const touch = (i: number) => (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    const [v, c, s] = [e.currentTarget.getBoundingClientRect(), canvas.getBoundingClientRect(), screens[i]];
    // RetroArch reads the position in the canvas's own CSS pixels, from its corner (emu/retro.ts).
    const x = ((s.x + ((e.clientX - v.left) / v.width) * s.w) / def.size.w) * canvas.clientWidth;
    const y = ((s.y + ((e.clientY - v.top) / v.height) * s.h) / def.size.h) * canvas.clientHeight;
    canvas.dispatchEvent(new MouseEvent(e.type.replace('pointer', 'mouse'), { clientX: c.left + x, clientY: c.top + y, button: e.button, buttons: e.buttons }));
  };

  /** The layout with one screen changed, kept inside the game area. */
  const withScreen = (i: number, next: ScreenPos) => {
    const r = placeScreen(next, stage, screens[i]);
    return pos!.map((p, j) => (j === i ? { x: r.x / stage.w, y: r.y / stage.h, w: r.w / stage.w } : p));
  };

  const down = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { i, size: !!(e.target as Element).closest('.play-arrange-handle'), x: e.clientX, y: e.clientY, from: pos![i] };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [(e.clientX - d.x) / stage.w, (e.clientY - d.y) / stage.h];
    setPos(withScreen(d.i, d.size ? { ...d.from, w: d.from.w + dx } : { ...d.from, x: d.from.x + dx, y: d.from.y + dy }));
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    onChange(pos);
  };

  const key = (i: number) => (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onDone();
    const arrow = ARROWS[e.key];
    if (!arrow) return;
    e.preventDefault();
    const [dx, dy] = arrow;
    const p = pos![i];
    const next = withScreen(i, e.shiftKey ? { ...p, w: p.w + dx + dy } : { ...p, x: p.x + dx, y: p.y + dy });
    setPos(next);
    onChange(next);
  };

  const rects = pos && stage.w ? pos.map((p, i) => placeScreen(p, stage, screens[i])) : [];
  const css = (i: number) => ({ left: rects[i].x, top: rects[i].y, width: rects[i].w, height: rects[i].h });

  return (
    <div className="play-screens" ref={root}>
      {rects.map((_, i) => (
        <canvas
          key={i}
          ref={(el) => void (views.current[i] = el)}
          className="play-view"
          width={screens[i].w}
          height={screens[i].h}
          style={css(i)}
          role="img"
          aria-label={screens[i].name}
          onPointerDown={touch(i)}
          onPointerMove={touch(i)}
          onPointerUp={touch(i)}
        />
      ))}
      {arranging &&
        rects.map((_, i) => (
          <div
            key={i}
            className="play-arrange"
            style={css(i)}
            tabIndex={0}
            role="group"
            aria-label={`${screens[i].name}. Arrow keys move it, Shift and an arrow key resize it.`}
            onPointerDown={down(i)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={key(i)}
          >
            <span>{screens[i].name}</span>
            <span className="play-arrange-handle" aria-hidden="true" />
          </div>
        ))}
      {arranging && (
        <div className="play-arrange-bar">
          <span>Drag a screen to move it, drag its corner to resize it.</span>
          <button className="play-btn" onClick={() => (onChange(undefined), onDone())}>
            Stacked (default)
          </button>
          <button className="play-btn play-btn-primary" ref={done} onClick={onDone}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
