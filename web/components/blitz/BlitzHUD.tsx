'use client';
import { useEffect, useState } from 'react';
import { useGame } from '@/store/gameStore';
import { beacon, useTelemetry } from '@/store/telemetryStore';
import { FLEETS } from '@/lib/config/fleets';
import { BLITZ, BLITZ_MISSIONS, BLITZ_ORDER, comboOf, FULL_LOAD, goldSeconds, type BlitzRun } from '@/lib/engine/blitz';
import { useCompact, useTouch } from '@/lib/device';
import { Graphics, Pips, Radar, toggleSound } from '@/components/hud/TacticalHUD';
import { FullscreenButton, Sheet } from '@/components/hud/Sheet';
import { TouchControls } from '@/components/hud/TouchControls';
import { clockText, MedalIcon, MEDALS } from './BlitzSelect';

const { startBlitz, openBlitz, pickBlitz, togglePause } = useGame.getState();
function nextMission() {
  const at = BLITZ_ORDER.indexOf(useGame.getState().blitzPick.missionId);
  pickBlitz({ missionId: BLITZ_ORDER[(at + 1) % BLITZ_ORDER.length] });
  startBlitz();
}

/** Clock, score, fires left and the tank: all a Blitz pilot needs to see. Re-renders on telemetry (15 Hz). */
export function BlitzHUD() {
  const run = useGame((s) => s.blitz)!;
  const paused = useGame((s) => s.paused);
  const t = useTelemetry();
  const touch = useTouch(), slim = useCompact() || touch;
  const { fires, drones, tacticalDroneId } = useGame.getState();
  const drone = drones.find((d) => d.id === tacticalDroneId)!;
  const { phase, clock } = run, over = phase === 'won' || phase === 'lost', left = fires.length - run.out;
  const empty = drone.payloadLitres < drone.dropLitres * FULL_LOAD, combo = comboOf(t.streak);

  useEffect(() => useTelemetry.getState().set({ streak: 0, lastDropAt: 0, aim: 0 }), [run.id]);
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
          {combo > 1 && <em key={t.streak}>COMBO ×{combo}</em>}
        </div>
        <div className="bzh__mid">
          <div className={`bzh__clock ${phase === 'live' && clock < 10 ? 'is-low' : ''}`} role="timer">{phase === 'live' && clock < 10 ? clock.toFixed(1) : clockText(Math.ceil(phase === 'ready' ? run.limit : clock))}{run.rescued > 0 && <em key={run.rescued}>+{BLITZ.survivorSeconds}</em>}</div>
          <div className="bzh__fires" role="img" aria-label={`${left} of ${fires.length} fires burning`}>
            {fires.map((f) => <Flame key={f.id} level={f.extinguished ? 0 : Math.min(1, f.frp / f.initialFrp)} />)}
          </div>
        </div>
        <button className="round pointer-events-auto" onClick={togglePause} disabled={phase !== 'live'} aria-label="Pause">❚❚</button>
      </header>

      <div ref={(el) => { beacon.el = el; }} className="fhud__beacon" aria-hidden><i /><span /></div>
      <section className="fhud__left"><Radar size={slim ? 92 : 172} /></section>
      <section className="bzh__tank" aria-label="Tank"><Pips drone={drone} /></section>

      {phase === 'live' && (
        <>
          {t.lastDropAt > 0 && <Drop key={t.lastDropAt} points={Math.round(t.lastDropKnockdownMW) * combo} quality={t.lastDropQuality} combo={combo} />}
          <div className="fhud__prompt" role="status">
            {empty ? <span className="thud__alert">TANK REFILLING{t.waterDistance < 700 && t.mapStatus !== 'ready' ? ' — SKIM THE RIVER TO FILL UP FASTER' : '…'}</span>
              : run.drops > 1 || run.limit - clock < 0.9 ? null
              : t.aim > 0.35 ? <span className="fhud__drop">{touch ? 'DROP NOW' : <><kbd>SPACE</kbd> TO DROP</>}</span>
              : <span>Put the ring on the flames, then {touch ? 'tap DROP' : <>press <kbd>SPACE</kbd></>}</span>}
          </div>
          <div className="bzh__go">GO!</div>
          {run.out > 0 && <div key={`o${run.out}`} className="toast">FIRE OUT · {left} LEFT<span className="toast__sub">Tank full</span></div>}
        </>
      )}
      {touch && !over && <TouchControls armed={!empty} onTarget={t.aim > 0.35} survivor={false} hint={run.drops < 2} />}

      <div className={`fhud__veil ${phase === 'ready' && clock === BLITZ.countdown ? 'is-on' : ''}`} aria-hidden />
      {phase === 'ready' && <Ready run={run} fires={fires.length} touch={touch} loading={t.mapStatus === 'loading'} />}
      {over && <Result run={run} fires={fires.length} />}

      {paused && phase === 'live' && (
        <Sheet title="PAUSED" onClose={togglePause}>
          <Graphics />
          <div className="sheet__actions">
            <button className="btn btn--primary" onClick={togglePause}>RESUME</button>
            <button className="btn" onClick={startBlitz}>RESTART</button>
            <button className="btn" onClick={openBlitz}>CHANGE DRONE</button>
            <button className="btn" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }))}>CHANGE CAMERA</button>
            <button className="btn" onClick={toggleSound} aria-pressed={t.sound}>SOUND {t.sound ? 'ON' : 'OFF'}</button>
            <FullscreenButton />
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** One fire: burns down as it is knocked back, grey once it is out. */
function Flame({ level }: { level: number }) {
  return (
    <svg viewBox="0 0 24 30" className={level ? '' : 'is-out'} style={{ ['--level' as string]: level }} aria-hidden>
      <path d="M12 1c2 5 8 8 8 16a8 9 0 0 1-16 1c0-4 2-5 3-8 1 1 2 2 2 4 2-3 4-7 3-13Z" />
    </svg>
  );
}

function Drop({ points, quality, combo }: { points: number; quality: number; combo: number }) {
  if (points <= 0) return <div className="hit hit--miss">MISSED</div>;
  return <div className={`hit ${quality > 0.8 ? 'hit--best' : ''}`}><b>+{points.toLocaleString()}</b><span>{quality > 0.8 ? 'DIRECT HIT' : quality > 0.45 ? 'SOLID HIT' : 'EDGE OF THE FIRE'}</span>{combo > 1 && <em>COMBO ×{combo}</em>}</div>;
}

function Ready({ run, fires, touch, loading }: { run: BlitzRun; fires: number; touch: boolean; loading: boolean }) {
  return (
    <div className="bzh__ready">
      <span>{loading ? 'Loading the map…' : BLITZ_MISSIONS[run.missionId].name}</span>
      <strong>PUT OUT ALL {fires} FIRES</strong>
      <b key={Math.ceil((run.clock / BLITZ.countdown) * 3)}>{loading ? '…' : Math.ceil((run.clock / BLITZ.countdown) * 3)}</b>
      <small>{touch ? 'Left thumb steers, push far for boost. Right thumb drops.' : <><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly · <kbd>SHIFT</kbd> boost · <kbd>Q</kbd><kbd>E</kbd> down / up · <kbd>SPACE</kbd> drop</>}</small>
      <small>Fly through green smoke to save a survivor: +{BLITZ.survivorSeconds} seconds</small>
    </div>
  );
}

/** Focus the card, not a button: someone still hammering SPACE to drop must not skip their own result. */
const focusOnce = (el: HTMLElement | null) => el?.focus();

/** Slides in once the last moment has played out. Enter flies the same round again. */
function Result({ run, fires }: { run: BlitzRun; fires: number }) {
  const won = run.phase === 'won', used = run.limit - run.clock + run.rescued * BLITZ.survivorSeconds;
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

  const gold = goldSeconds(run.missionId);
  return (
    <div className="bzr pointer-events-auto" role="dialog" aria-label="Result" tabIndex={-1} ref={focusOnce}>
      <div className="bzr__card glass">
        <div className={`bzr__title ${won ? '' : 'is-lost'}`}>{won ? 'ALL FIRES OUT' : 'TIME UP'}</div>
        <div className="bzr__where">{BLITZ_MISSIONS[run.missionId].name} · {FLEETS[run.country].drone.model}</div>
        <div className="bzr__score">
          {won && <MedalIcon medal={run.medal} />}
          <b>{run.score.toLocaleString()}</b>
          {run.record && <em>NEW BEST</em>}
        </div>
        <p className="bzr__goal">
          {!won ? `${fires - run.out} fire${fires - run.out === 1 ? '' : 's'} left. ${fires - run.out < 3 ? 'So close — go' : 'Go'} again!`
            : run.medal === 3 ? 'Gold. Can another drone do it faster?'
            : `${MEDALS[run.medal]}. Finish in ${clockText(gold)} for gold.`}
        </p>
        <dl className="bzr__stats">
          <div><dt>FIRES OUT</dt><dd>{run.out}/{fires}</dd></div>
          <div><dt>TIME</dt><dd>{clockText(used)}</dd></div>
          <div><dt>ON TARGET</dt><dd>{run.drops ? Math.round((run.hits / run.drops) * 100) : 0}%</dd></div>
          <div><dt>BEST COMBO</dt><dd>×{run.bestCombo}</dd></div>
        </dl>
        <div className="bzr__actions">
          <button className="bz__fly" onClick={startBlitz}>{won ? 'FLY AGAIN' : 'TRY AGAIN'} <kbd>R</kbd></button>
          <button className="btn" onClick={nextMission}>NEXT MISSION <kbd>N</kbd></button>
          <button className="btn" onClick={openBlitz}>CHANGE DRONE <kbd>ESC</kbd></button>
        </div>
      </div>
    </div>
  );
}
