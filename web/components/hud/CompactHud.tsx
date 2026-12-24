'use client';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGame, type LogEntry } from '@/store/gameStore';
import { FLEETS } from '@/lib/config/fleets';
import { finalScore, fmtUSD, totalSuppressionCost } from '@/lib/engine/economics';
import { forInput } from '@/lib/device';
import { Flag } from './Flag';
import { FleetGrid, fireStatus, sendToNearest } from './BottomBar';
import { LogEntries } from './MissionLog';
import { openHowTo } from './HowToPlay';
import { MissionProgress, nextStep, showFire, useGlobeKeys, useProgress } from './MissionPanel';
import { FullscreenButton, Sheet } from './Sheet';
import { clock } from './TopBar';

const SPEEDS = [60, 180, 480];

/** Globe HUD for phones: a status chip and a few round buttons over the map, everything else one tap away in a sheet. */
export function CompactHud({ split }: { split: boolean }) {
  useGlobeKeys();
  const [open, setOpen] = useState<'mission' | 'fleet' | 'log' | 'menu' | null>(null);
  const close = () => setOpen(null);
  const { scenario, fires, out, standing } = useProgress();
  const ledger = useGame((s) => s.ledger);
  const budget = useGame((s) => s.budgetUSD);
  const paused = useGame((s) => s.paused);
  const timeScale = useGame((s) => s.timeScale);
  const flyable = useGame((s) => s.drones.filter((d) => d.state !== 'returning').length);
  const showLive = useGame((s) => s.showLiveFeed);
  const { togglePause, setTimeScale, enterTactical, toggleLiveFeed, backToMenu, endMission } = useGame.getState();
  const score = finalScore(ledger);

  return (
    <div className="chud">
      <button className="chud__chip glass" onClick={() => setOpen('mission')}>
        {fires.length > 0 && <span>🔥 <b>{out}/{fires.length}</b> out</span>}
        {scenario && <span className={standing > 0.5 ? '' : 'is-bad'}>🏠 <b>{Math.round(standing * 100)}%</b></span>}
        {!scenario && <span className={score >= 0 ? '' : 'is-bad'}><b>{fmtUSD(score)}</b></span>}
        <i aria-hidden>▾</i>
      </button>
      <div className="chud__time">
        <button className="round glass" onClick={togglePause} aria-label={paused ? 'Resume' : 'Pause'}>{paused ? '▶' : '❚❚'}</button>
        <button className="round glass" onClick={() => setTimeScale(SPEEDS[(SPEEDS.indexOf(timeScale) + 1) % SPEEDS.length])} aria-label={`Time speed ${timeScale / 60}×`}>{timeScale / 60}×</button>
        <button className="round glass" onClick={() => setOpen('menu')} aria-label="Menu">☰</button>
      </div>
      {!split && <Tip />}

      <div className="chud__bottom">
        {!split && <UnitCard />}
        {!split && (
          <div className="chud__tools">
            <button className="round glass" onClick={() => setOpen('fleet')}>FLEET</button>
            <button className="round glass" onClick={() => setOpen('log')}>LOG</button>
          </div>
        )}
        {flyable > 0 && <button className="chud__fly" onClick={() => enterTactical()}>FLY DRONE<small>{flyable} airborne</small></button>}
      </div>

      {open === 'mission' && (
        <Sheet title={`MISSION CLOCK ${clock(useGame.getState().simTime)}`} onClose={close}>
          <MissionProgress />
          <div className="chud__money">
            <span>NET SCORE <b className={score >= 0 ? '' : 'is-bad'}>{fmtUSD(score)}</b></span>
            <span>BUDGET LEFT <b>{fmtUSD(budget - totalSuppressionCost(ledger))}</b></span>
          </div>
        </Sheet>
      )}
      {open === 'fleet' && (
        <Sheet title="DEPLOY A CARRIER" onClose={close}>
          <p className="chud__note">Pick a fleet, then a spot on the globe.</p>
          <FleetGrid className="grid-cols-2" onPick={close} />
        </Sheet>
      )}
      {open === 'log' && <Sheet title="COMMS LOG" onClose={close}><LogEntries /></Sheet>}
      {open === 'menu' && (
        <Sheet title="MENU" onClose={close}>
          <div className="sheet__actions">
            <button className="btn btn--primary" onClick={() => { close(); openHowTo(); }}>▶ HOW TO PLAY</button>
            <button className={`btn ${showLive ? 'btn--active' : ''}`} onClick={() => toggleLiveFeed()}>LIVE NASA HOTSPOTS {showLive ? 'ON' : 'OFF'}</button>
            <FullscreenButton />
            <button className="btn" onClick={backToMenu}>CAMPAIGN SELECT</button>
            <button className="btn btn--danger" onClick={endMission}>END MISSION</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** One line under the top row: news that needs an answer for a few seconds, otherwise what to do next until the player has the hang of it. */
function Tip() {
  const hint = useGame(useShallow(nextStep));
  const latest = useGame((s) => s.log[0]);
  const aiming = useGame((s) => !!s.placingCarrier || s.moveArmed);
  const learning = useGame((s) => s.ledger.sorties < 3);
  const [news, setNews] = useState<LogEntry | null>(null);
  const timer = useRef<number>();
  useEffect(() => {
    if (latest?.kind !== 'alert') return;
    setNews(latest);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNews(null), 5000);
  }, [latest]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (aiming) {
    const { cancelPlacing, setMoveArmed } = useGame.getState();
    return <div className="chud__tip glass">{hint.text}<button className="btn btn--xs" onClick={() => { cancelPlacing(); setMoveArmed(false); }}>CANCEL</button></div>;
  }
  if (news) return <div className="chud__tip chud__tip--news glass" role="status">{forInput(news.text)}</div>;
  if (!learning) return null;
  return <div className="chud__tip glass">{hint.text}{hint.fireId && <button className="btn btn--xs" onClick={() => showFire(hint.fireId!)}>SHOW</button>}</div>;
}

/** The selected fire, carrier or drone in three lines: what it is, how it is doing, what can be done about it. */
function UnitCard() {
  const selection = useGame((s) => s.selection);
  const moveArmed = useGame((s) => s.moveArmed);
  const carriers = useGame((s) => s.carriers);
  const fires = useGame((s) => s.fires);
  const drones = useGame((s) => s.drones);
  const { select, dispatchTo, deploySuppressant, openFeed, enterTactical, flyTo, setMoveArmed } = useGame.getState();
  if (!selection || moveArmed) return null;

  let title, sub, actions, done: number | undefined;
  if (selection.type === 'fire') {
    const f = fires.find((x) => x.id === selection.id);
    if (!f) return null;
    const here = drones.filter((d) => d.targetFireId === f.id && d.state !== 'returning'), onStation = here.filter((d) => d.state !== 'enroute');
    title = <>🔥 {f.label ?? 'ACTIVE FIRE'}</>;
    sub = f.extinguished ? 'OUT' : `${f.frp.toFixed(0)} MW · ${fireStatus(f)} · ${fmtUSD(f.propertyRemainingUSD)} at risk`;
    done = 1 - f.frp / f.initialFrp;
    actions = (
      <>
        {!f.extinguished && <button className="btn btn--primary" onClick={() => dispatchTo(f.id)}>SEND DRONES</button>}
        {!f.extinguished && onStation.length > 0 && <button className="btn" onClick={() => deploySuppressant(f.id)}>DROP</button>}
        <button className="btn" onClick={() => openFeed(f, { fireId: f.id })}>LIVE VIEW</button>
        {here.length > 0 && <button className="btn" onClick={() => enterTactical((onStation[0] ?? here[0]).id)}>FLY</button>}
      </>
    );
  } else if (selection.type === 'carrier') {
    const c = carriers.find((x) => x.id === selection.id);
    if (!c) return null;
    const f = FLEETS[c.country];
    title = <><Flag code={c.country} h={12} /> {f.carrier.model}</>;
    sub = `${c.dronesReady}/${f.carrier.droneCapacity} drones ready · ${f.drone.payloadLitres} L ${f.drone.suppressant}`;
    actions = (
      <>
        <button className="btn btn--primary" disabled={c.dronesReady <= 0 || !fires.some((x) => !x.extinguished)} onClick={() => sendToNearest(c)}>SEND TO NEAREST</button>
        <button className="btn" onClick={() => setMoveArmed(true)}>MOVE</button>
        <button className="btn" onClick={() => openFeed(c, { carrierId: c.id, focus: 'carrier', label: f.carrier.model })}>LIVE VIEW</button>
      </>
    );
  } else {
    const d = drones.find((x) => x.id === selection.id);
    if (!d) return null;
    const target = fires.find((x) => x.id === d.targetFireId);
    title = <><Flag code={d.country} h={12} /> {d.callSign} → {target?.label ?? 'fire'}</>;
    sub = `${d.state.toUpperCase()} · battery ${d.battery.toFixed(0)}% · tank ${Math.round((d.payloadLitres / d.payloadMax) * 100)}%`;
    actions = (
      <>
        <button className="btn btn--primary" onClick={() => enterTactical(d.id)}>FLY IT</button>
        {target && <button className="btn" onClick={() => flyTo(target.lat, target.lon, 1.05)}>SHOW FIRE</button>}
      </>
    );
  }
  return (
    <section className="chud__card glass" aria-label="Selected unit">
      <div className="chud__card-title">{title}</div>
      <button className="chud__card-x" onClick={() => select(null)} aria-label="Close">✕</button>
      <div className="chud__card-sub">{sub}</div>
      {done !== undefined && <div className="meter"><div className="meter__fill meter__fill--good" style={{ width: `${Math.max(0, Math.min(1, done)) * 100}%` }} /></div>}
      <div className="chud__card-actions">{actions}</div>
    </section>
  );
}
