'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { create } from 'zustand';
import { useGame } from '@/store/gameStore';
import { isTouch } from '@/lib/device';

const KEY = 'gf-howto';
/** One cut per way of playing, filmed by scripts/trailer/howto.mjs. */
const CUTS = {
  desktop: { width: 1600, height: 1010 },
  phone: { width: 780, height: 1572 },
  sideways: { width: 1266, height: 648 },
};
/** What the video says, for players who can't watch it. */
const STEPS = {
  mouse: [
    'The goal: put out every fire. You lose if under 25% of property is left, or the money runs out.',
    'Click a fire. Drones launch and drop on it by themselves.',
    'Click it again until it goes out, then the next one. Keys 1, 2 and 3 speed up time.',
    'Or fly a drone yourself: press TACTICAL DRONE VIEW.',
    'Steer with W A S D. Put the ring on the flames, then press SPACE.',
    'Tank empty? Follow the REFILL arrow, then hold Q to go low and fill up.',
  ],
  touch: [
    'The goal: put out every fire. You lose if under 25% of property is left, or the money runs out.',
    'Tap a fire. Drones launch and drop on it by themselves.',
    'Tap it again until it goes out, then the next one. Tap 1× to speed up time.',
    'Or fly a drone yourself: tap FLY once a drone is on its way.',
    'Steer with your left thumb. Put the ring on the flames, then tap DROP.',
    'Tank empty? Follow the REFILL arrow, then hold ▼ to go low and fill up.',
  ],
};

const useHowTo = create(() => ({ open: false }));
export const openHowTo = () => useHowTo.setState({ open: true });

const seen = () => {
  try {
    return localStorage.getItem(KEY) === 'seen';
  } catch {
    return false;
  }
};
const close = () => {
  try {
    localStorage.setItem(KEY, 'seen');
  } catch {
    // Private window: it comes up again next visit.
  }
  useHowTo.setState({ open: false });
};

/** The how-to-play video. Comes up by itself over a player's first mission, after that from any HOW TO PLAY button. */
export function HowToPlay() {
  const open = useHowTo((s) => s.open);
  const mode = useGame((s) => s.mode);
  useEffect(() => {
    if (mode === 'rts' && !seen()) openHowTo();
  }, [mode]);
  return open ? <Player /> : null;
}

function Player() {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [cut] = useState<keyof typeof CUTS>(() => (!isTouch() ? 'desktop' : window.innerHeight > window.innerWidth ? 'phone' : 'sideways'));
  const [watched, setWatched] = useState(false);
  const { width, height } = CUTS[cut];

  useEffect(() => {
    dialog.current!.showModal();
    button.current!.focus();
    const { mode, paused, togglePause } = useGame.getState();
    if (mode !== 'rts' || paused) return;
    togglePause();
    return togglePause;
  }, []);

  return (
    <dialog ref={dialog} className={`howto howto--${cut}`} aria-labelledby="howto-title" onClose={close} onKeyDown={(e) => e.stopPropagation() /* the game's hotkeys listen on window */}>
      <div className="howto__body" tabIndex={-1}>
        <video
          className="howto__video"
          style={{ '--ratio': width / height } as CSSProperties}
          width={width}
          height={height}
          poster={`/media/howto-${cut}.jpg`}
          autoPlay={!window.matchMedia('(prefers-reduced-motion: reduce)').matches}
          muted
          playsInline
          controls
          aria-describedby="howto-steps"
          onEnded={() => setWatched(true)}
        >
          <source src={`/media/howto-${cut}.webm`} type="video/webm" />
          <source src={`/media/howto-${cut}.mp4`} type="video/mp4" />
        </video>
        <ol id="howto-steps" className="sr-only">{STEPS[cut === 'desktop' ? 'mouse' : 'touch'].map((s) => <li key={s}>{s}</li>)}</ol>
        <footer className="howto__foot">
          <h1 id="howto-title">HOW TO PLAY</h1>
          <button ref={button} className="howto__go" onClick={() => dialog.current!.close()}>{watched ? 'GOT IT ▶' : 'SKIP'}</button>
        </footer>
      </div>
    </dialog>
  );
}
