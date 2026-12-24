'use client';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { useGame } from '@/store/gameStore';
import { useTelemetry } from '@/store/telemetryStore';
import { TopBar } from './hud/TopBar';
import { BottomBar } from './hud/BottomBar';
import { MissionLog } from './hud/MissionLog';
import { MissionPanel } from './hud/MissionPanel';
import { Toasts } from './hud/Toasts';
import { CountrySelect } from './hud/CountrySelect';
import { Debrief } from './hud/Debrief';
import { TacticalHUD } from './hud/TacticalHUD';
import { CompactHud } from './hud/CompactHud';
import { HowToPlay } from './hud/HowToPlay';
import { useCompact } from '@/lib/device';
import { FeedPanel } from './feeds/FeedPanel';
import { BlitzHUD } from './blitz/BlitzHUD';
import { BlitzSelect } from './blitz/BlitzSelect';

const GlobeScene = dynamic(() => import('./globe/Scene').then((m) => m.GlobeScene), { ssr: false });
const TacticalScene = dynamic(() => import('./tactical/TacticalScene').then((m) => m.TacticalScene), { ssr: false });

/** The whole game. `blitz` opens it on Drone Blitz's select screen instead of the campaign's. */
export function CommandCenter({ blitz = false }: { blitz?: boolean }) {
  const mode = useGame((s) => s.mode);
  const loadFeed = useGame((s) => s.loadFeed);
  const feedCount = useGame((s) => s.feeds.length);
  const inBlitz = useGame((s) => !!s.blitz);
  const [ready, setReady] = useState(!blitz);
  const compact = useCompact();
  const split = (mode === 'rts' || mode === 'debrief') && feedCount > 0;
  useEffect(() => {
    loadFeed();
    // Debug/automation hook: window.__game exposes the store in the browser console.
    (window as unknown as { __game?: typeof useGame; __telemetry?: typeof useTelemetry }).__game = useGame;
    (window as unknown as { __telemetry?: typeof useTelemetry }).__telemetry = useTelemetry;
  }, [loadFeed]);

  useEffect(() => {
    const s = useGame.getState();
    if (blitz) s.openBlitz();
    else if (s.mode === 'blitz' || s.blitz) s.backToMenu(); // came here from /blitz by way of the landing page
    setReady(true);
  }, [blitz]);

  if (!ready) return <main className="game fixed inset-0 bg-[#020509]" />;
  return (
    <main className="game fixed inset-0 overflow-hidden bg-[#020509] text-white">
      {mode === 'blitz' ? (
        <BlitzSelect />
      ) : mode === 'tactical' ? (
        <TacticalScene />
      ) : (
        /* Globe area: the always-live game view. Shrinks to the left when live feeds are open. */
        <div className={`globe-area ${split ? 'globe-area--split' : ''}`}>
          <GlobeScene />
          {compact && mode === 'rts' && (
            <>
              <CompactHud split={split} />
              <Toasts />
            </>
          )}
          {!compact && (mode === 'rts' || mode === 'debrief') && (
            <>
              <MissionPanel />
              <MissionLog />
              <Toasts />
              <BottomBar compact={split} />
            </>
          )}
        </div>
      )}
      {(mode === 'rts' || mode === 'debrief') && (
        <>
          {!compact && <TopBar />}
          <FeedPanel compact={compact} />
        </>
      )}
      {mode === 'tactical' && (inBlitz ? <BlitzHUD /> : <TacticalHUD />)}
      {mode === 'menu' && <CountrySelect />}
      {mode === 'debrief' && <Debrief />}
      <HowToPlay />
    </main>
  );
}
