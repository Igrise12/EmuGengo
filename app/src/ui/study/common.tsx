// Small pieces shared by the study screens.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { isTyping } from '../shared.tsx';

/**
 * Whether a study screen should act on this key: not while typing, not with modifiers, and not when
 * it comes from a dialog outside `root` (e.g. the Settings dialog open over the panel).
 */
export function studyKey(e: KeyboardEvent, root: HTMLElement | null) {
  const t = e.target as Element;
  return !isTyping(e) && !e.ctrlKey && !e.metaKey && !e.altKey && (!t.closest?.('dialog') || !!root?.contains(t));
}

/** Calls `onPress(buttonIndex)` once per press on the first connected gamepad, unless a dialog is open. */
export function usePad(onPress: (button: number) => void) {
  const cb = useRef(onPress);
  cb.current = onPress;
  useEffect(() => {
    let prev: boolean[] = [];
    let raf = 0;
    const tick = () => {
      const pad = navigator.getGamepads().find((p) => p);
      const now = pad ? pad.buttons.map((b) => b.pressed || b.value > 0.5) : [];
      if (document.hasFocus() && !document.querySelector('dialog[open]')) now.forEach((down, i) => down && !prev[i] && cb.current(i));
      prev = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
}

export function BlobImg({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img className="study-shot" src={url} alt={alt} /> : null;
}

/**
 * Modal dialog: the browser traps focus, Esc closes it, focus returns to the opener. Its content sits
 * in a `method="dialog"` form, so every button that is not `type="button"` also closes it.
 */
export function Dialog({ title, onClose, children }: { title: ReactNode; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="study-dialog" aria-labelledby={id} onClose={onClose}>
      <h2 id={id}>{title}</h2>
      <form method="dialog">{children}</form>
    </dialog>
  );
}
