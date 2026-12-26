'use client';
import { useEffect, useState } from 'react';
import { useGame } from '@/store/gameStore';
import { beacon, useTelemetry } from '@/store/telemetryStore';
import { FLEETS } from '@/lib/config/fleets';
import { BLITZ, BLITZ_MISSIONS, BLITZ_ORDER, comboOf, FULL_LOAD, goldSeconds, type BlitzRole, type BlitzRun } from '@/lib/engine/blitz';
import { FOOT, HOSE_CREW } from '@/lib/engine/firefighter';
import type { HomeState } from '@/lib/sim/structure';
import { useCompact, useTouch } from '@/lib/device';
import { Graphics, Pips, Radar, toggleSound } from '@/components/hud/TacticalHUD';
import { FullscreenButton, Sheet } from '@/components/hud/Sheet';
import { FootControls, TouchControls } from '@/components/hud/TouchControls';
import { clockText, MedalIcon, MEDALS } from './BlitzSelect';

const { startBlitz, pickBlitz, togglePause } = useGame.getState();
const openBlitz = () => useGame.getState().openBlitz();
/** What the two ways to play call things. */
const WORDS: Record<BlitzRole, { again: string; change: string; noun: string; out: string }> = {
  drone: { again: 'FLY AGAIN', change: 'CHANGE DRONE', noun: 'drone', out: 'Tank full' },
  firefighter: { again: 'GO AGAIN', change: 'CHANGE CREW', noun: 'firefighter', out: 'Full pressure' },
};
function nextMission() {
  const at = BLITZ_ORDER.indexOf(useGame.getState().blitzPick.missionId);
  pickBlitz({ missionId: BLITZ_ORDER[(at + 1) % BLITZ_ORDER.length] });
  startBlitz();
}

/** Clock, score, fires left and the water: all a Blitz player needs to see. Re-renders on telemetry (15 Hz). */
export function BlitzHUD() {
  const run = useGame((s) => s.blitz)!;
  const paused = useGame((s) => s.paused);
  const t = useTelemetry();
  const touch = useTouch(), slim = useCompact() || touch;
  const { fires, drones, tacticalDroneId } = useGame.getState();
  const foot = run.role === 'firefighter', words = WORDS[run.role];
  const drone = drones.find((d) => d.id === tacticalDroneId);
  const { phase, clock } = run, over = phase === 'won' || phase === 'lost', left = fires.length - run.out;
  const empty = drone ? drone.payloadLitres < drone.dropLitres * FULL_LOAD : t.spent, chain = foot ? run.chain : t.streak, combo = comboOf(chain);

  useEffect(() => useTelemetry.getState().set({ streak: 0, lastDropAt: 0, aim: 0, pressure: 1, spent: false, heat: 0, burntAt: 0 }), [run.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), live = useGame.getState().blitz?.phase === 'live';
      if (k === 'm') toggleSound();
      if (k === 'p' && live) togglePause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`thud ${slim ? 'thud--slim' : ''} bzh pointer-events-none absolute inset-0 z-30`}>
      <header className="bzh__top">
        <div className="bzh__score" aria-label="Score">
          <b>{run.score.toLocaleString()}</b>
          {combo > 1 && <em key={chain}>COMBO ×{combo}</em>}
        </div>
        <div className="bzh__mid">
          <div className={`bzh__clock ${phase === 'live' && clock < 10 ? 'is-low' : ''}`} role="timer">{phase === 'live' && clock < 10 ? clock.toFixed(1) : clockText(Math.ceil(phase === 'ready' ? run.limit : clock))}{run.rescued > 0 && <em key={run.rescued}>+{BLITZ.survivorSeconds}</em>}</div>
          <div className="bzh__fires" role="img" aria-label={`${left} of ${fires.length} fires burning`}>
            {fires.map((f) => <Flame key={f.id} level={f.extinguished ? 0 : Math.min(1, f.frp / f.initialFrp)} />)}
          </div>
          {foot && phase !== 'ready' && <div className="bzh__homes" role="img" aria-label={`${standing(run)} of ${run.homes.length} houses standing`}>{run.homes.map((h, i) => <Home key={i} state={h} />)}</div>}
        </div>
        <button className="round pointer-events-auto" onClick={togglePause} disabled={phase !== 'live'} aria-label="Pause">❚❚</button>
      </header>

      <div ref={(el) => { beacon.el = el; }} className="fhud__beacon" aria-hidden><i /><span /></div>
      <section className="fhud__left"><Radar size={slim ? 92 : 172} /></section>
      {drone ? <section className="bzh__tank" aria-label="Tank"><Pips drone={drone} /></section> : <Gauges pressure={t.pressure} spent={t.spent} heat={t.heat} />}
      {foot && <div className="bzh__heat" style={{ opacity: Math.min(1, t.heat * 1.15) }} aria-hidden />}

      {phase === 'live' && (
        <>
          {t.burntAt > 0 && <div key={t.burntAt} className="hit hit--burn" role="alert"><b>−{FOOT.overheatPenalty} SECONDS</b><span>TOO CLOSE TO THE FLAMES</span></div>}
          {t.lastDropAt > 0 && <Drop key={t.lastDropAt} points={Math.round(t.lastDropKnockdownMW) * combo} quality={t.lastDropQuality} combo={combo} />}
          <div className="fhud__prompt" role="status">
            {foot ? <FootPrompt spent={t.spent} heat={t.heat} fresh={run.hits < 60 && run.limit - clock > 0.9} touch={touch} />
              : empty ? <span className="thud__alert">TANK REFILLING{t.waterDistance < 700 && t.mapStatus !== 'ready' ? ' — SKIM THE RIVER TO FILL UP FASTER' : '…'}</span>
              : run.drops > 1 || run.limit - clock < 0.9 ? null
              : t.aim > 0.35 ? <span className="fhud__drop">{touch ? 'DROP NOW' : <><kbd>SPACE</kbd> TO DROP</>}</span>
              : <span>Put the ring on the flames, then {touch ? 'tap DROP' : <>press <kbd>SPACE</kbd></>}</span>}
          </div>
          <div className="bzh__go">GO!</div>
          {run.out > 0 && <div key={`o${run.out}`} className="toast">FIRE OUT · {left} LEFT<span className="toast__sub">{words.out}</span></div>}
          {count(run, 'saved') > 0 && <div key={`s${count(run, 'saved')}`} className="toast toast--home">HOUSE SAVED · +{BLITZ.points.home.toLocaleString()}<span className="toast__sub">{words.out}</span></div>}
          {count(run, 'lost') > 0 && <div key={`l${count(run, 'lost')}`} className="toast toast--home toast--lost">HOUSE LOST</div>}
        </>
      )}
      {touch && !over && foot && <FootControls armed={!empty} onTarget={t.aim > 0.35} hint={run.drops < 600} />}
      {touch && !over && !foot && <TouchControls armed={!empty} onTarget={t.aim > 0.35} survivor={false} hint={run.drops < 2} />}

      <div className={`fhud__veil ${phase === 'ready' && clock === BLITZ.countdown ? 'is-on' : ''}`} aria-hidden />
      {phase === 'ready' && <Ready run={run} fires={fires.length} touch={touch} loading={t.mapStatus === 'loading'} />}
      {over && <Result run={run} fires={fires.length} />}

      {paused && phase === 'live' && (
        <Sheet title="PAUSED" onClose={togglePause}>
          <Graphics />
          <div className="sheet__actions">
            <button className="btn btn--primary" onClick={togglePause}>RESUME</button>
            <button className="btn" onClick={startBlitz}>RESTART</button>
            <button className="btn" onClick={openBlitz}>{words.change}</button>
            {!foot && <button className="btn" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }))}>CHANGE CAMERA</button>}
            <button className="btn" onClick={toggleSound} aria-pressed={t.sound}>SOUND {t.sound ? 'ON' : 'OFF'}</button>
            <FullscreenButton />
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Water in the line, and how much more heat the suit can take. */
function Gauges({ pressure, spent, heat }: { pressure: number; spent: boolean; heat: number }) {
  return (
    <section className="bzh__tank bzh__gauges" aria-label="Hose and suit">
      <div className={spent ? 'is-spent' : ''}><span>WATER</span><i><em style={{ width: `${pressure * 100}%` }} /></i></div>
      <div className={`is-heat ${heat > 0.6 ? 'is-hot' : ''}`}><span>HEAT</span><i><em style={{ width: `${heat * 100}%` }} /></i></div>
    </section>
  );
}

function FootPrompt({ spent, heat, fresh, touch }: { spent: boolean; heat: number; fresh: boolean; touch: boolean }) {
  if (heat > 0.6) return <span className="thud__alert">TOO HOT — BACK AWAY FROM THE FLAMES</span>;
  if (spent) return <span className="thud__alert">OUT OF PRESSURE — LET GO TO BUILD IT UP</span>;
  if (!fresh) return null;
  return <span>{touch ? 'Get close, then hold SPRAY' : <>Get close, point at the flames and hold the mouse button or <kbd>SPACE</kbd></>}</span>;
}

/** One fire: burns down as it is knocked back, grey once it is out. */
function Flame({ level }: { level: number }) {
  return (
    <svg viewBox="0 0 24 30" className={level ? '' : 'is-out'} style={{ ['--level' as string]: level }} aria-hidden>
      <path d="M12 1c2 5 8 8 8 16a8 9 0 0 1-16 1c0-4 2-5 3-8 1 1 2 2 2 4 2-3 4-7 3-13Z" />
    </svg>
  );
}

const count = (run: BlitzRun, state: HomeState) => run.homes.filter((h) => h === state).length;
const standing = (run: BlitzRun) => run.homes.length - count(run, 'lost');
/** One house: white and whole, orange while it burns, green once saved, a stump when it is gone. */
function Home({ state }: { state: HomeState }) {
  return (
    <svg viewBox="0 0 26 22" className={`is-${state}`} aria-hidden>
      <path d={state === 'lost' ? 'M4 21v-7l3 2 2-4 3 5 4-2 2 3 4-1v4Z' : 'M13 1 1 11h3v10h7v-6h4v6h7V11h3Z'} />
    </svg>
  );
}

function Drop({ points, quality, combo }: { points: number; quality: number; combo: number }) {
  if (points <= 0) return <div className="hit hit--miss">MISSED</div>;
  return <div className={`hit ${quality > 0.8 ? 'hit--best' : ''}`}><b>+{points.toLocaleString()}</b><span>{quality > 0.8 ? 'DIRECT HIT' : quality > 0.45 ? 'SOLID HIT' : 'EDGE OF THE FIRE'}</span>{combo > 1 && <em>COMBO ×{combo}</em>}</div>;
}

function Ready({ run, fires, touch, loading }: { run: BlitzRun; fires: number; touch: boolean; loading: boolean }) {
  const foot = run.role === 'firefighter';
  return (
    <div className="bzh__ready">
      <span>{loading ? 'Loading the map…' : BLITZ_MISSIONS[run.missionId].name}</span>
      <strong>PUT OUT ALL {fires} FIRES</strong>
      <b key={Math.ceil((run.clock / BLITZ.countdown) * 3)}>{loading ? '…' : Math.ceil((run.clock / BLITZ.countdown) * 3)}</b>
      {foot && <small>{touch ? 'Left thumb runs. Hold SPRAY with your right, slide it to turn.' : <><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> run · <kbd>SHIFT</kbd> sprint · mouse aims · hold the button or <kbd>SPACE</kbd> to spray</>}</small>}
      {!foot && <small>{touch ? 'Left thumb steers, push far for boost. Right thumb drops.' : <><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly · <kbd>SHIFT</kbd> boost · <kbd>Q</kbd><kbd>E</kbd> down / up · <kbd>SPACE</kbd> drop</>}</small>}
      {foot && <small>{touch ? 'Save the burning house' : 'Put out a burning house before it falls'}: +{BLITZ.points.home.toLocaleString()}</small>}
      <small>{!foot ? 'Fly through green smoke to save a survivor' : touch ? 'Green smoke, survivor' : 'Run to the green smoke to save a survivor'}: +{BLITZ.survivorSeconds} seconds</small>
    </div>
  );
}

/** Focus the card, not a button: someone still holding SPACE must not skip their own result. */
const focusOnce = (el: HTMLElement | null) => el?.focus();

/** Slides in once the last moment has played out. Enter plays the same round again. */
function Result({ run, fires }: { run: BlitzRun; fires: number }) {
  const won = run.phase === 'won', used = useGame.getState().simTime / BLITZ.timeScale, words = WORDS[run.role];
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), won ? 1700 : 900);
    return () => window.clearTimeout(id);
  }, [won]);
  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') openBlitz();
      else if (k === 'n') nextMission();
      else if (k === 'r' || (k === 'enter' && !(e.target instanceof HTMLButtonElement))) startBlitz();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready]);
  if (!ready) return <div className={`bzh__end ${won ? '' : 'is-lost'}`}>{won ? 'ALL FIRES OUT!' : 'TIME UP'}</div>;

  const gold = goldSeconds(run.limit);
  return (
    <div className="bzr pointer-events-auto" role="dialog" aria-label="Result" tabIndex={-1} ref={focusOnce}>
      <div className="bzr__card glass">
        <div className={`bzr__title ${won ? '' : 'is-lost'}`}>{won ? 'ALL FIRES OUT' : 'TIME UP'}</div>
        <div className="bzr__where">{BLITZ_MISSIONS[run.missionId].name} · {run.role === 'drone' ? FLEETS[run.country].drone.model : FLEETS[run.country].crew[HOSE_CREW].name}</div>
        <div className="bzr__score">
          {won && <MedalIcon medal={run.medal} />}
          <b>{run.score.toLocaleString()}</b>
          {run.record && <em>NEW BEST</em>}
        </div>
        <p className="bzr__goal">
          {!won ? `${fires - run.out} fire${fires - run.out === 1 ? '' : 's'} left. ${fires - run.out < 3 ? 'So close — go' : 'Go'} again!`
            : run.medal === 3 ? `Gold. Can another ${words.noun} do it faster?`
            : `${MEDALS[run.medal]}. Finish in ${clockText(gold)} for gold.`}
        </p>
        <dl className={`bzr__stats ${run.homes.length ? 'bzr__stats--foot' : ''}`}>
          <div><dt>FIRES OUT</dt><dd>{run.out}/{fires}</dd></div>
          <div><dt>TIME</dt><dd>{clockText(used)}</dd></div>
          <div><dt>ON TARGET</dt><dd>{run.drops ? Math.round((run.hits / run.drops) * 100) : 0}%</dd></div>
          <div><dt>BEST COMBO</dt><dd>×{run.bestCombo}</dd></div>
          {run.homes.length > 0 && <div><dt>HOUSES</dt><dd>{standing(run)}/{run.homes.length}</dd></div>}
        </dl>
        <div className="bzr__actions">
          <button className="bz__fly" onClick={startBlitz}>{won ? words.again : 'TRY AGAIN'} <kbd>R</kbd></button>
          <button className="btn" onClick={nextMission}>NEXT MISSION <kbd>N</kbd></button>
          <button className="btn" onClick={openBlitz}>{words.change} <kbd>ESC</kbd></button>
        </div>
      </div>
    </div>
  );
}
