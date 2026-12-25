'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { COUNTRY_CODES, FLEETS, fleetUiColor, type CountryCode } from '@/lib/config/fleets';
import { SCENARIO_BY_ID } from '@/lib/config/scenarios';
import { pressPhotoUrl } from '@/lib/config/campaignStories';
import { portraitUrl } from '@/lib/config/teamArt';
import { bestKey, BLITZ_DRONES, BLITZ_MISSIONS, BLITZ_ORDER, blitzMission, loadBests, type BlitzBest, type BlitzRole, type Medal } from '@/lib/engine/blitz';
import { FIREFIGHTERS, HOSE_CREW } from '@/lib/engine/firefighter';
import { useGame } from '@/store/gameStore';
import { Flag } from '@/components/hud/Flag';

const Hangar = dynamic(() => import('./Hangar').then((m) => m.Hangar), { ssr: false });

const range = (value: (c: CountryCode) => number) => {
  const all = COUNTRY_CODES.map(value), lo = Math.min(...all), hi = Math.max(...all);
  // Even the lowest shows a third of a bar: every one is a fair pick.
  return (c: CountryCode) => 0.34 + (0.66 * (value(c) - lo)) / (hi - lo);
};
type Stat = [string, (c: CountryCode) => number];
const ROLES: Record<BlitzRole, { title: string; sub: string; noun: string; plural: string; go: string; stats: Stat[] }> = {
  drone: {
    title: 'DRONE BLITZ', sub: 'One drone against the clock.', noun: 'drone', plural: 'Drones', go: 'FLY',
    stats: [
      ['SPEED', range((c) => FLEETS[c].drone.tactical.maxSpeed)],
      ['TURNING', range((c) => FLEETS[c].drone.tactical.turnRate)],
      ['DROP POWER', range((c) => BLITZ_DRONES[c].power)],
      ['TANK', range((c) => BLITZ_DRONES[c].tank)],
    ],
  },
  firefighter: {
    title: 'FIREFIGHTER BLITZ', sub: 'One hose against the clock.', noun: 'firefighter', plural: 'Firefighters', go: 'GO',
    stats: [
      ['SPEED', range((c) => FIREFIGHTERS[c].speed)],
      ['WATER', range((c) => FIREFIGHTERS[c].flow)],
      ['REACH', range((c) => FIREFIGHTERS[c].range)],
      ['HEAT SUIT', range((c) => FIREFIGHTERS[c].suit)],
    ],
  },
};
const ROLE_NAMES: [BlitzRole, string][] = [['drone', 'DRONE'], ['firefighter', 'FIREFIGHTER']];
/** What a country brings in this role. */
const modelOf = (role: BlitzRole, c: CountryCode) => (role === 'drone' ? FLEETS[c].drone.model : FLEETS[c].crew[HOSE_CREW].name);

export const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const MEDALS = ['NO MEDAL', 'BRONZE', 'SILVER', 'GOLD'] as const;
export const MedalIcon = ({ medal }: { medal: Medal }) => <span className={`medal medal--${medal}`} role="img" aria-label={MEDALS[medal]}>★</span>;

/** Pick a drone or a firefighter, pick a fire, go. No briefing: Enter or the big button goes straight to the countdown. */
export function BlitzSelect() {
  const { role, country, missionId } = useGame((s) => s.blitzPick);
  const { pickBlitz, startBlitz, backToMenu } = useGame.getState();
  const [bests] = useState<Record<string, BlitzBest>>(loadBests);
  const missions = useRef<HTMLDivElement>(null);
  const { drone, crew } = FLEETS[country], r = ROLES[role], member = crew[HOSE_CREW], foot = role === 'firefighter';

  const step = useCallback((d: number) => {
    const at = COUNTRY_CODES.indexOf(useGame.getState().blitzPick.country);
    useGame.getState().pickBlitz({ country: COUNTRY_CODES[(at + d + COUNTRY_CODES.length) % COUNTRY_CODES.length] });
  }, []);
  useEffect(() => {
    // Have the 3D view ready by the time someone presses the button.
    void (role === 'drone' ? import('@/components/tactical/TacticalScene') : import('@/components/firefighter/FirefighterScene'));
  }, [role]);
  useEffect(() => {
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
          <h1 className="bz__title">{r.title}</h1>
          <p className="bz__sub">{r.sub}</p>
        </div>
        <div className="bz__roles" role="group" aria-label="Play as">
          {ROLE_NAMES.map(([id, name]) => <button key={id} aria-pressed={id === role} onClick={() => pickBlitz({ role: id })}>{name}</button>)}
        </div>
        <button className="btn" onClick={backToMenu}>CAMPAIGN</button>
      </header>

      <nav className="bz__flags" aria-label={r.plural}>
        {COUNTRY_CODES.map((c) => (
          <button key={c} className="bz__flag" style={{ ['--accent' as string]: fleetUiColor(c) }} aria-pressed={c === country} aria-label={`${FLEETS[c].country}: ${modelOf(role, c)}`} onClick={() => pickBlitz({ country: c })}>
            <Flag code={c} h={20} />
            <span>{c}</span>
          </button>
        ))}
      </nav>

      <section className="bz__stage" aria-label={`${modelOf(role, country)}, 3D model`}>
        <Hangar country={country} role={role} />
        <button className="bz__arrow bz__arrow--prev" onClick={() => step(-1)} aria-label={`Previous ${r.noun}`}>◀</button>
        <button className="bz__arrow bz__arrow--next" onClick={() => step(1)} aria-label={`Next ${r.noun}`}>▶</button>
      </section>

      <section className="bz__info" key={`${role}${country}`} aria-live="polite">
        {foot && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="bz__portrait" src={portraitUrl(country, HOSE_CREW)} alt="" />
        )}
        <div className="bz__country">{FLEETS[country].country}{!foot && drone.swarmSize > 1 && <b>SWARM OF {drone.swarmSize}</b>}</div>
        <h2 className="bz__model">{modelOf(role, country)}{foot && <small>“{member.callSign}” · {FLEETS[country].agency}</small>}</h2>
        <dl className="bz__stats">
          {r.stats.map(([name, of]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd><i style={{ width: `${of(country) * 100}%` }} /></dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="bz__missions" ref={missions} role="group" aria-label="Missions">
        {BLITZ_ORDER.map((id) => ({ id, ...blitzMission(role, SCENARIO_BY_ID[id]), best: bests[bestKey(role, id)] })).map(({ id, fires, seconds, best }) => (
          <button key={id} className="bz__mission" aria-pressed={id === missionId} onClick={() => pickBlitz({ missionId: id })}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pressPhotoUrl(id)} alt="" />
            <span className="bz__mission-name">{BLITZ_MISSIONS[id].name}</span>
            <span className="bz__mission-meta">{fires} FIRES · {clockText(seconds)}</span>
            {best && <span className="bz__mission-best"><MedalIcon medal={best.medal} /> {best.score.toLocaleString()}</span>}
          </button>
        ))}
      </div>

      <button className="bz__fly" onClick={startBlitz}>{r.go} <span aria-hidden>▶</span></button>
    </div>
  );
}
