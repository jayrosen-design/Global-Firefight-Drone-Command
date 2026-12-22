'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Panel that pulls up from the bottom of a phone, or in from the side when it is held sideways. Closes on ✕, Esc or a tap outside. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.stopPropagation()} // the game's hotkeys listen on window
    >
      <div className="sheet__body">
        <header className="sheet__head">
          <span className="panel__title">{title}</span>
          <button className="round" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Hides the browser's own bars where it allows that (iPhones don't). */
export function FullscreenButton() {
  const [on, setOn] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const update = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  if (!document.fullscreenEnabled) return null;
  return (
    <button className="btn" onClick={() => void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
      {on ? 'EXIT FULL SCREEN' : 'FULL SCREEN'}
    </button>
  );
}
