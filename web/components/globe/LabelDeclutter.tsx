'use client';
import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * Globe labels never sit on top of each other or half under a HUD panel. Each carries a `data-rank`; where
 * two collide the higher one shows and the other tucks away until it has room, or its fire is hovered or selected.
 */
export function LabelDeclutter() {
  // drei's <Html> mounts beside whatever R3F listens on for events.
  const root = useThree((s) => (s.events.connected as HTMLElement | undefined) ?? s.gl.domElement.parentElement);
  const next = useRef(0);
  useFrame(({ clock }) => {
    if (!root || clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + 0.2;
    const labels = [...root.querySelectorAll<HTMLElement>('.hud-label[data-rank]')]
      .filter((el) => el.parentElement?.style.opacity !== '0')
      .map((el) => ({ el, rank: Number(el.dataset.rank), box: el.getBoundingClientRect() }))
      .filter((l) => l.box.width > 0)
      .sort((a, b) => b.rank - a.rank);
    const kept = [...document.querySelectorAll('main .glass')].map((el) => el.getBoundingClientRect());
    for (const { el, box } of labels) {
      // A hidden label needs a little clear space before it comes back, so none of them flicker.
      const gap = el.dataset.tucked ? 6 : 0;
      const clash = kept.some((k) => box.left - gap < k.right && box.right + gap > k.left && box.top - gap < k.bottom && box.bottom + gap > k.top);
      if (clash) el.dataset.tucked = '1';
      else {
        delete el.dataset.tucked;
        kept.push(box);
      }
    }
  });
  return null;
}
