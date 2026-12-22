'use client';
import { useSyncExternalStore } from 'react';
import { SCREENS } from './breakpoints';

const matches = (q: string) => typeof window !== 'undefined' && window.matchMedia(q).matches;
function useMedia(q: string) {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(q);
      m.addEventListener('change', notify);
      return () => m.removeEventListener('change', notify);
    },
    () => matches(q),
    () => false,
  );
}
export const isCompact = () => matches(SCREENS.compact);
export const isTouch = () => matches(SCREENS.touch);
export const useCompact = () => useMedia(SCREENS.compact);
export const useTouch = () => useMedia(SCREENS.touch);

const WORDS: [RegExp, string][] = [
  [/press 2 or 3 to speed up time/, 'tap 1× to speed up time'],
  [/TACTICAL DRONE VIEW|Tactical drone view/, 'FLY DRONE'],
  [/under Carrier Deployment/, 'under FLEET'],
  [/hold R\b/, 'hold LIFT'],
  [/\bClick/g, 'Tap'],
  [/\bclick/g, 'tap'],
];
/** The game's tips are written for a mouse and keyboard; on a touch screen they name what is there instead. */
export const forInput = (text: string) => (isTouch() ? WORDS.reduce((t, [from, to]) => t.replace(from, to), text) : text);
