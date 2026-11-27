// A native modal <dialog>: the browser makes the rest of the page inert (focus trap) and Esc cancels it.
import { useEffect, useId, useRef, type ReactNode } from 'react';

export function Modal({ title, onClose, className = '', children }: { title: string; onClose(): void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`play-dialog ${className}`}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="play-dialog-head">
        <h2 id={id}>{title}</h2>
        <button className="play-btn play-icon" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </header>
      {children}
    </dialog>
  );
}
