'use client';
import { useEffect, useRef, useState } from 'react';
import { nextBurning, useGame, type VisionMode } from '@/store/gameStore';
import { beacon, radar, useTelemetry } from '@/store/telemetryStore';
import { FLEETS } from '@/lib/config/fleets';
import type { DroneUnit } from '@/lib/engine/DroneUnit';
import { finalScore, fmtUSD, totalSuppressionCost } from '@/lib/engine/economics';
import { TIERS, useQuality } from '@/lib/render/quality';
import { saveSound } from '@/lib/audio';
import { connectedPad } from '@/lib/gamepad';
import { useCompact, useTouch } from '@/lib/device';
import { Flag } from './Flag';
import { Toasts } from './Toasts';
import { FullscreenButton, Sheet } from './Sheet';
import { TouchControls } from './TouchControls';
import { MAP_ROUTE, MAP_ROUTE_LABEL } from '@/lib/config/tiles';

const MODES: { id: VisionMode; label: string }[] = [
  { id: 'standard', label: 'STD' },
  { id: 'ir', label: 'THERMAL' },
  { id: 'lidar', label: 'LIDAR' },
];
const RADAR = 172;

export function toggleSound() {
  const on = !useTelemetry.getState().sound;
  useTelemetry.getState().set({ sound: on });
  saveSound(on);
}

/** Flight HUD. Re-renders on telemetry (15 Hz), never on the simulation tick. */
export function TacticalHUD() {
  const droneId = useGame((s) => s.tacticalDroneId);
  const vision = useGame((s) => s.visionMode);
  const paused = useGame((s) => s.paused);
  const t = useTelemetry();
  const { fires, drones, ledger, budgetUSD, scenario, setVisionMode, exitTactical, endMission, togglePause } = useGame.getState();
  const [help, setHelp] = useState(true);
  const [hop, setHop] = useState<string | null>(null);
  const compact = useCompact(), touch = useTouch();
  /** Thumbs need the lower corners, so the readouts move into a strip along the top and the rest into a menu. */
  const slim = compact || touch;
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    // Controls show on the way in, then get out of the picture; H brings them back.
    const hide = window.setTimeout(() => setHelp(false), 14000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'h') setHelp((v) => !v);
      if (e.key.toLowerCase() === 'p') useGame.getState().togglePause();
      if (e.key.toLowerCase() === 'm') toggleSound();
      if (e.key.toLowerCase() === 'n' && !e.repeat) goToNext(setHop);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(hide);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const drone = drones.find((d) => d.id === droneId);
  if (!drone) return null;
  const fleet = FLEETS[drone.country];
  const target = fires.find((f) => f.id === t.targetFireId);
  const done = fires.find((f) => f.id === drone.targetFireId)?.extinguished, next = done ? nextBurning(useGame.getState(), drone) : null;
  const pct = Math.round((drone.payloadLitres / drone.payloadMax) * 100);
  const empty = drone.payloadLitres <= 0.5;
  const score = finalScore(ledger), left = budgetUSD - totalSuppressionCost(ledger);
  const cls = vision === 'ir' ? 'thud thud--ir' : vision === 'lidar' ? 'thud thud--lidar' : 'thud';
  const refill = MAP_ROUTE.kind.startsWith('google') && t.mapStatus === 'ready' ? 'hover over your carrier' : 'skim the river';

  const missionLine = `${scenario ? `${scenario.title} · ${scenario.year}` : 'FREE PLAY'} · ${t.civiliansRemaining} survivor${t.civiliansRemaining === 1 ? '' : 's'} to find`;
  const openMenu = () => {
    if (!paused) togglePause();
    setMenu(true);
  };
  const closeMenu = () => {
    setMenu(false);
    if (useGame.getState().paused) togglePause();
  };

  return (
    <div className={`${cls} ${slim ? 'thud--slim' : ''} pointer-events-none absolute inset-0 z-30`}>
      <div className="thud__tint" />

      <header className="fhud__top">
        {!slim && (
          <div className="fhud__unit">
            <Flag code={drone.country} h={13} /> <b>{drone.callSign}</b>
            <span>{fleet.drone.model}{drone.swarmSize > 1 ? ` · sortie of ${drone.swarmSize}` : ''}</span>
          </div>
        )}
        {target && (
          <div className="fhud__boss" aria-label="Target fire">
            <div className="fhud__boss-row">
              <b>{target.label ?? 'ACTIVE FIRE'}</b>
              <span>{target.extinguished ? 'OUT' : `${target.frp.toFixed(0)} MW${target.contained ? ' · CONTAINED' : target.holdSec > 0 ? ' · HELD' : ' · SPREADING'}`}</span>
            </div>
            <div className="fhud__bar"><i style={{ width: `${Math.min(100, (target.frp / target.initialFrp) * 100)}%` }} /></div>
          </div>
        )}
        {slim ? (
          <div className="fhud__buttons pointer-events-auto">
            <button className="round" onClick={() => setVisionMode(MODES[(MODES.findIndex((m) => m.id === vision) + 1) % MODES.length].id)} aria-label="Change sensor">{vision === 'ir' ? 'IR' : MODES.find((m) => m.id === vision)!.label}</button>
            <button className="round" onClick={openMenu} aria-label="Pause and menu">❚❚</button>
          </div>
        ) : <div className="fhud__money">
          <span>SCORE <b className={score >= 0 ? 'is-good' : 'is-bad'}>{fmtUSD(score)}</b></span>
          <span>BUDGET <b>{fmtUSD(left)}</b></span>
          <span>{fires.filter((f) => f.extinguished).length}/{fires.length} OUT</span>
        </div>}
      </header>

      {t.lastDropAt > 0 && <HitReadout key={t.lastDropAt} mw={t.lastDropKnockdownMW} quality={t.lastDropQuality} out={t.lastDropOut} streak={t.streak} />}

      <div ref={(el) => { beacon.el = el; }} className="fhud__beacon" aria-hidden><i /><span /></div>

      <div className="fhud__prompt" role="status">
        {t.nearCivilian ? <span className="thud__alert">SURVIVOR BELOW — HOLD {touch ? 'LIFT' : <><kbd>R</kbd> TO EXTRACT</>}</span>
          : next ? <button className="fhud__next" onClick={() => goToNext(setHop)}>{!touch && <><kbd>N</kbd> </>}NEXT FIRE{next.fire.label ? ` — ${next.fire.label}` : ''} · {next.km.toFixed(0)} km{next.battery <= 0 ? ' · OUT OF RANGE' : ''}</button>
          : done ? <span className="fhud__drop">EVERY FIRE IS OUT</span>
          : t.scooping ? <span>FILLING TANK <b>{pct}%</b></span>
          : drone.battery < 5 ? <span className="thud__alert">BATTERY {Math.ceil(drone.battery)}% — FLIES ITSELF HOME AT ZERO</span>
          : empty && t.overWater ? <span className="thud__alert">OVER WATER — HOLD {touch ? '▼' : <kbd>Q</kbd>} TO GO LOWER</span>
          : empty ? <span className="thud__alert"><i className="fhud__arrow" style={{ transform: `rotate(${t.waterBearing}deg)` }}>▲</i> TANK EMPTY — {refill.toUpperCase()} · {fmtDist(t.waterDistance)}</span>
          : t.aim > 0.35 ? <span className="fhud__drop">ON TARGET — {touch ? 'DROP NOW' : <><kbd>SPACE</kbd> TO DROP</>}</span>
          : ledger.drops === 0 ? <span>Put the ring on the flames, then {touch ? 'tap DROP' : <>press <kbd>SPACE</kbd></>}</span>
          : null}
      </div>

      <section className="fhud__left">
        <Radar size={slim ? 92 : RADAR} />
        <div className="fhud__refill"><i className="fhud__arrow" style={{ transform: `rotate(${t.waterBearing}deg)` }}>▲</i> REFILL {fmtDist(t.waterDistance)}</div>
      </section>

      <section className="fhud__gauges">
        <Read k="ALT" v={t.altitude.toFixed(0)} u="m" warn={t.altitude < 12 && !t.scooping} />
        <Read k="SPEED" v={t.airspeed.toFixed(0)} u="km/h" />
        {!slim && <Read k="HDG" v={t.heading.toFixed(0).padStart(3, '0')} u="°" />}
        <div className="fhud__tank">
          <div className="fhud__k">{fleet.drone.suppressant.toUpperCase()} <span>{Math.round(drone.payloadLitres)} L</span></div>
          <Pips drone={drone} />
        </div>
        <Read k="BATTERY" v={drone.battery.toFixed(0)} u="%" warn={drone.battery < 20} />
      </section>

      {touch && <TouchControls armed={!empty} onTarget={t.aim > 0.35} survivor={t.nearCivilian} hint={help} />}

      {!slim && <section className="fhud__right pointer-events-auto">
        <Sensors />
        <Graphics />
        <div className="fhud__seg">
          <button onClick={togglePause}>{paused ? 'RESUME' : 'PAUSE'}</button>
          <button onClick={toggleSound} aria-pressed={t.sound}>SOUND {t.sound ? 'ON' : 'OFF'}</button>
          <button onClick={exitTactical}>GLOBE · ESC</button>
          <button className="is-warn" onClick={endMission}>END</button>
        </div>
      </section>}
      {menu && (
        <Sheet title="PAUSED" onClose={closeMenu}>
          <p className="chud__note">{missionLine}</p>
          <div className="chud__money">
            <span>NET SCORE <b className={score >= 0 ? '' : 'is-bad'}>{fmtUSD(score)}</b></span>
            <span>BUDGET LEFT <b>{fmtUSD(left)}</b></span>
          </div>
          <Sensors />
          <Graphics />
          <div className="sheet__actions">
            <button className="btn btn--primary" onClick={closeMenu}>RESUME</button>
            <button className="btn" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }))}>CHANGE CAMERA</button>
            <button className="btn" onClick={toggleSound} aria-pressed={t.sound}>SOUND {t.sound ? 'ON' : 'OFF'}</button>
            <FullscreenButton />
            <button className="btn" onClick={() => { closeMenu(); exitTactical(); }}>BACK TO GLOBE</button>
            <button className="btn btn--danger" onClick={endMission}>END MISSION</button>
          </div>
        </Sheet>
      )}

      {help && !slim && (
        <aside className="fhud__help glass">
          <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly</div>
          <div><kbd>Q</kbd><kbd>E</kbd> down / up</div>
          <div><kbd>SHIFT</kbd> boost</div>
          <div><kbd>SPACE</kbd> drop</div>
          <div><kbd>R</kbd> lift a survivor out</div>
          <div><kbd>N</kbd> next fire</div>
          <div><kbd>V</kbd> sensor · <kbd>C</kbd> camera</div>
          <div><kbd>P</kbd> pause · <kbd>M</kbd> sound</div>
          {connectedPad() && <div>Controller: <kbd>LS</kbd> fly · <kbd>RS</kbd> up / down · <kbd>A</kbd> drop · <kbd>X</kbd> lift out</div>}
          <div><kbd>H</kbd> hide this</div>
        </aside>
      )}
      <Toasts />
      {paused && !menu && <div className="fhud__paused">PAUSED</div>}
      <div className={`fhud__veil ${hop || t.mapStatus === 'loading' ? 'is-on' : ''}`} aria-hidden />
      {hop && <div className="fhud__hop">EN ROUTE<b>{hop}</b></div>}
      {t.mapStatus === 'loading' && <div className="thud__mapstatus">◌ STREAMING {MAP_ROUTE_LABEL[MAP_ROUTE.kind]}…</div>}
      {t.mapStatus === 'failed' && <div className="thud__mapstatus thud__mapstatus--warn">⚠ MAP UNAVAILABLE — PROCEDURAL TERRAIN</div>}
      {!slim && <div className="fhud__mission">{missionLine}</div>}
    </div>
  );
}

/** Cut to black, move the sortie, and lift the veil once the new scene has drawn. */
function goToNext(setHop: (label: string | null) => void) {
  const s = useGame.getState(), lead = s.drones.find((d) => d.id === s.tacticalDroneId), next = lead && nextBurning(s, lead);
  if (!next) return;
  if (next.battery <= 0) return s.nextFire(); // logs why it can't
  setHop(next.fire.label ?? 'Next fire');
  window.setTimeout(() => {
    useGame.getState().nextFire();
    useTelemetry.getState().set({ streak: 0, lastDropAt: 0 });
  }, 60);
  window.setTimeout(() => setHop(null), 1500);
}

const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

function Read({ k, v, u, warn }: { k: string; v: string; u: string; warn?: boolean }) {
  return (
    <div className={`fhud__read ${warn ? 'is-warn' : ''}`}>
      <div className="fhud__k">{k}</div>
      <div className="fhud__v">{v}<small>{u}</small></div>
    </div>
  );
}

/** The tank, one block per drop. */
export function Pips({ drone: d }: { drone: DroneUnit }) {
  return (
    <div className="fhud__pips">
      {Array.from({ length: Math.max(1, Math.ceil(d.payloadMax / d.dropLitres - 0.01)) }, (_, i) => <i key={i}><em style={{ width: `${Math.max(0, Math.min(1, d.payloadLitres / d.dropLitres - i)) * 100}%` }} /></i>)}
    </div>
  );
}

function HitReadout({ mw, quality, out, streak }: { mw: number; quality: number; out: boolean; streak: number }) {
  if (mw <= 0) return <div className="hit hit--miss">MISSED THE FIRE</div>;
  const word = out ? 'THAT PUT IT OUT' : quality > 0.8 ? 'DIRECT HIT' : quality > 0.45 ? 'SOLID HIT' : 'EDGE OF THE FIRE';
  return <div className={`hit ${out || quality > 0.8 ? 'hit--best' : ''}`}><b>−{mw.toFixed(0)} MW</b><span>{word}</span>{streak > 1 && <em>×{streak} STREAK</em>}</div>;
}

/** Nose-up map painted straight from the fire simulation, 8 times a second. */
export function Radar({ size }: { size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const id = window.setInterval(() => {
      const c = ref.current?.getContext('2d');
      if (c) radar.paint?.(c, RADAR * 2);
    }, 125);
    return () => window.clearInterval(id);
  }, []);
  return <canvas ref={ref} className="fhud__radar" width={RADAR * 2} height={RADAR * 2} style={{ width: size, height: size }} aria-label="Radar: fire front, river, survivors" />;
}

function Sensors() {
  const vision = useGame((s) => s.visionMode);
  const { setVisionMode } = useGame.getState();
  return (
    <div className="fhud__seg" role="group" aria-label="Sensor">
      {MODES.map((m) => <button key={m.id} className={vision === m.id ? 'is-on' : ''} onClick={() => setVisionMode(m.id)}>{m.label}</button>)}
    </div>
  );
}

export function Graphics() {
  const { mode, tier, setMode } = useQuality();
  return (
    <div className="fhud__seg" role="group" aria-label="Graphics quality">
      <button className={mode === 'auto' ? 'is-on' : ''} onClick={() => setMode('auto')} title={`Adapts to your device (now ${tier})`}>AUTO</button>
      {TIERS.map((q) => <button key={q} className={mode === q ? 'is-on' : ''} onClick={() => setMode(q)}>{q === 'medium' ? 'MED' : q.toUpperCase()}</button>)}
    </div>
  );
}
