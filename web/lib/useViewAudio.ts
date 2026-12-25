'use client';
import { useEffect, useRef } from 'react';
import { FlightAudio } from './audio';

/** The sound engine for a 3D view, for as long as that view is open. */
export function useViewAudio() {
  const audio = useRef<FlightAudio | null>(null);
  useEffect(() => {
    const ctx = new AudioContext();
    void ctx.resume(); // the click or key that opened this view counts as the required gesture
    audio.current = new FlightAudio(ctx);
    // A phone that is locked or switches apps stops drawing, which would leave the rotors droning on.
    const quiet = () => void (document.hidden ? ctx.suspend() : ctx.resume());
    document.addEventListener('visibilitychange', quiet);
    // Safari only starts sound during a tap or key press, and this runs a moment after the one that opened the view.
    const wake = () => void (ctx.state !== 'running' && ctx.resume());
    window.addEventListener('pointerup', wake);
    window.addEventListener('keydown', wake);
    return () => {
      document.removeEventListener('visibilitychange', quiet);
      window.removeEventListener('pointerup', wake);
      window.removeEventListener('keydown', wake);
      audio.current = null;
      void ctx.close();
    };
  }, []);
  return audio;
}
