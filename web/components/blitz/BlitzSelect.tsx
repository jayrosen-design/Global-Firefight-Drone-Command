'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { COUNTRY_CODES, FLEETS, fleetUiColor, type CountryCode } from '@/lib/config/fleets';
import { SCENARIO_BY_ID } from '@/lib/config/scenarios';
import { pressPhotoUrl } from '@/lib/config/campaignStories';
import { BLITZ_DRONES, BLITZ_MISSIONS, BLITZ_ORDER, loadBests, type BlitzBest, type Medal } from '@/lib/engine/blitz';
import { useGame } from '@/store/gameStore';
import { Flag } from '@/components/hud/Flag';

const Hangar = dynamic(() => import('./Hangar').then((m) => m.Hangar), { ssr: false });

const range = (value: (c: CountryCode) => number) => {
  const all = COUNTRY_CODES.map(value), lo = Math.min(...all), hi = Math.max(...all);
  // Even the lowest shows a third of a bar: every drone is a fair pick.
  return (c: CountryCode) => 0.34 + (0.66 * (value(c) - lo)) / (hi - lo);
};
const STATS: [string, (c: CountryCode) => number][] = [
  ['SPEED', range((c) => FLEETS[c].drone.tactical.maxSpeed)],
  ['TURNING', range((c) => FLEETS[c].drone.tactical.turnRate)],
  ['DROP POWER', range((c) => BLITZ_DRONES[c].power)],
  ['TANK', range((c) => BLITZ_DRONES[c].tank)],
];

export const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const MEDALS = ['NO MEDAL', 'BRONZE', 'SILVER', 'GOLD'] as const;
export const MedalIcon = ({ medal }: { medal: Medal }) => <span className={`medal medal--${medal}`} role="img" aria-label={MEDALS[medal]}>★</span>;

/** Pick a drone, pick a fire, fly. No briefing: Enter or FLY goes straight to the countdown. */
export function BlitzSelect() {
  const { country, missionId } = useGame((s) => s.blitzPick);
  const { pickBlitz, startBlitz, backToMenu } = useGame.getState();
  const [bests] = useState<Record<string, BlitzBest>>(loadBests);
  const missions = useRef<HTMLDivElement>(null);
  const drone = FLEETS[country].drone;

  const step = useCallback((d: number) => {
    const at = COUNTRY_CODES.indexOf(useGame.getState().blitzPick.country);
    useGame.getState().pickBlitz({ country: COUNTRY_CODES[(at + d + COUNTRY_CODES.length) % COUNTRY_CODES.length] });
  }, []);
  useEffect(() => {
    // Have the flight view ready by the time someone presses FLY.
    void import('@/components/tactical/TacticalScene');
    const onKey = (e: KeyboardEvent) => {
      const { pickBlitz: pick, startBlitz: fly, backToMenu: back, blitzPick } = useGame.getState();
      const mission = (d: number) => pick({ missionId: BLITZ_ORDER[(BLITZ_ORDER.indexOf(blitzPick.missionId) + d + BLITZ_ORDER.length) % BLITZ_ORDER.length] });
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowDown') mission(1);
      else if (e.key === 'ArrowUp') mission(-1);
      else if (/^[1-6]$/.test(e.key)) pick({ country: COUNTRY_CODES[Number(e.key) - 1] });
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) fly();
      else if (e.key === 'Escape') back();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);
  // Keep the picked mission in view: seven of them are wider than a phone.
  useEffect(() => {
    const row = missions.current, card = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && card) row.scrollTo({ left: card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' });
  }, [missionId]);

  return (
    <div className="bz pointer-events-auto" style={{ ['--accent' as string]: fleetUiColor(country) }}>
      <header className="bz__head">
        <div>
          <h1 className="bz__title">DRONE BLITZ</h1>
          <p className="bz__sub">One drone against the clock.</p>
        </div>
        <button className="btn" onClick={backToMenu}>CAMPAIGN</button>
      </header>

      <nav className="bz__flags" aria-label="Drones">
        {COUNTRY_CODES.map((c) => (
          <button key={c} className="bz__flag" style={{ ['--accent' as string]: fleetUiColor(c) }} aria-pressed={c === country} aria-label={`${FLEETS[c].country}: ${FLEETS[c].drone.model}`} onClick={() => pickBlitz({ country: c })}>
            <Flag code={c} h={20} />
            <span>{c}</span>
          </button>
        ))}
      </nav>

      <section className="bz__stage" aria-label={`${drone.model}, 3D model`}>
        <Hangar country={country} />
        <button className="bz__arrow bz__arrow--prev" onClick={() => step(-1)} aria-label="Previous drone">◀</button>
        <button className="bz__arrow bz__arrow--next" onClick={() => step(1)} aria-label="Next drone">▶</button>
      </section>

      <section className="bz__info" key={country} aria-live="polite">
        <div className="bz__country">{FLEETS[country].country}{drone.swarmSize > 1 && <b>SWARM OF {drone.swarmSize}</b>}</div>
        <h2 className="bz__model">{drone.model}</h2>
        <dl className="bz__stats">
          {STATS.map(([name, of]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd><i style={{ width: `${of(country) * 100}%` }} /></dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="bz__missions" ref={missions} role="group" aria-label="Missions">
        {BLITZ_ORDER.map((id) => (
          <button key={id} className="bz__mission" aria-pressed={id === missionId} onClick={() => pickBlitz({ missionId: id })}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pressPhotoUrl(id)} alt="" />
            <span className="bz__mission-name">{BLITZ_MISSIONS[id].name}</span>
            <span className="bz__mission-meta">{SCENARIO_BY_ID[id].fires.length} FIRES · {clockText(BLITZ_MISSIONS[id].seconds)}</span>
            {bests[id] && <span className="bz__mission-best"><MedalIcon medal={bests[id].medal} /> {bests[id].score.toLocaleString()}</span>}
          </button>
        ))}
      </div>

      <button className="bz__fly" onClick={startBlitz}>FLY <span aria-hidden>▶</span></button>
    </div>
  );
}
