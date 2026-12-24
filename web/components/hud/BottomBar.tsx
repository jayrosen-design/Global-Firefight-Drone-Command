'use client';
import { useGame } from '@/store/gameStore';
import { FLEETS, COUNTRY_CODES, fleetUiColor } from '@/lib/config/fleets';
import { fmtUSD } from '@/lib/engine/economics';
import type { CarrierVehicle } from '@/lib/engine/CarrierVehicle';
import { intensity, type Fire } from '@/lib/engine/fire';
import { haversineKm } from '@/lib/geo/wgs84';
import { Flag } from './Flag';

export function BottomBar({ compact = false }: { compact?: boolean }) {
  const selection = useGame((s) => s.selection);
  const carriers = useGame((s) => s.carriers);
  const fires = useGame((s) => s.fires);
  const drones = useGame((s) => s.drones);
  const placing = useGame((s) => s.placingCarrier);
  const moveArmed = useGame((s) => s.moveArmed);
  const showLive = useGame((s) => s.showLiveFeed);
  const timeScale = useGame((s) => s.timeScale);
  const st = useGame.getState;

  const carrier = selection?.type === 'carrier' ? carriers.find((c) => c.id === selection.id) : undefined;
  const fire = selection?.type === 'fire' ? fires.find((f) => f.id === selection.id) : undefined;
  const drone = selection?.type === 'drone' ? drones.find((d) => d.id === selection.id) : undefined;
  const airborne = drones.length > 0;

  return (
    <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end gap-2 p-3 [&>*]:pointer-events-auto">
      {/* Selected unit (beside live feeds, only once something is selected: the globe needs the room) */}
      <div className={`glass px-4 py-3 ${compact ? `w-[340px] shrink-0 ${carrier || fire || drone ? '' : 'hidden'}` : 'min-w-[340px] max-w-[460px]'}`}>
        {carrier && (() => {
          const f = FLEETS[carrier.country];
          return (
            <div>
              <div className="panel__title"><Flag code={carrier.country} /> {f.carrier.model}</div>
              <div className="panel__sub">{f.carrier.description} · {carrier.label.split(' — ')[1] ?? ''}</div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                <Kv
                  k="DRONES READY"
                  v={`${carrier.dronesReady}/${f.carrier.droneCapacity}${carrier.rearmQueue.length ? ` · +1 in ${Math.ceil(Math.min(...carrier.rearmQueue) / timeScale)}s` : ''}`}
                />
                <Kv k="AIRFRAME" v={f.drone.model} />
                <Kv k="PAYLOAD" v={`${f.drone.payloadLitres} L ${f.drone.suppressant}`} />
                <Kv k="SORTIE" v={f.drone.swarmSize > 1 ? `SWARM ×${f.drone.swarmSize}` : 'SINGLE'} />
                <Kv k="DEPLOY COST" v={fmtUSD(f.costs.deploymentUSD)} />
                <Kv k="POSITION" v={`${carrier.lat.toFixed(2)}°, ${carrier.lon.toFixed(2)}°`} />
              </div>
              <div className={`mt-2 flex-wrap gap-1 ${compact ? 'hidden' : 'flex short:hidden'}`}>
                {f.drone.abilities.map((a) => (
                  <span key={a.id} className="chip" title={a.description}>{a.name}</span>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <button className={`btn ${moveArmed ? 'btn--active' : ''}`} onClick={() => st().setMoveArmed(!moveArmed)}>{moveArmed ? 'CLICK GLOBE TO MOVE…' : 'MOVE'}</button>
                <button
                  className="btn btn--primary"
                  disabled={carrier.dronesReady <= 0 || !fires.some((x) => !x.extinguished)}
                  title="Or click any fire on the globe — this carrier launches while it is selected"
                  onClick={() => sendToNearest(carrier)}
                >
                  SEND TO NEAREST FIRE
                </button>
              </div>
            </div>
          );
        })()}
        {fire && (
          <div>
            <div className="panel__title">🔥 {fire.label ?? 'ACTIVE FIRE'}</div>
            <div className="panel__sub">{fire.lat.toFixed(3)}°, {fire.lon.toFixed(3)}° · {fire.source === 'scenario' ? 'CAMPAIGN TARGET' : 'LIVE FIRMS HOTSPOT'}</div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
              <Kv k="FRP" v={`${fire.frp.toFixed(0)} MW`} />
              <Kv k="INTENSITY" v={`${Math.round(intensity(fire) * 100)}%`} />
              <Kv k="STATUS" v={fireStatus(fire)} />
              <Kv k="PROPERTY AT RISK" v={fmtUSD(fire.propertyRemainingUSD)} />
              <Kv k="PEOPLE AT RISK" v={Math.round(fire.populationRemaining).toLocaleString()} />
              <Kv k="ON STATION" v={String(drones.filter((d) => d.targetFireId === fire.id && d.state !== 'enroute').length)} />
            </div>
            {!fire.extinguished && (
              <div className="meter mt-2" title="Knock-down: how close this fire is to going out">
                <div className="meter__fill meter__fill--good" style={{ width: `${Math.max(0, Math.min(1, 1 - fire.frp / fire.initialFrp)) * 100}%` }} />
              </div>
            )}
            <div className="mt-3 flex gap-2">
              <button className="btn btn--primary" disabled={fire.extinguished} onClick={() => st().dispatchTo(fire.id)} title="Launch from the nearest carrier with drones ready (or click the fire again)">
                SEND DRONES
              </button>
              <button className="btn" disabled={fire.extinguished} onClick={() => st().deploySuppressant(fire.id)}>DROP NOW</button>
              <button className="btn" onClick={() => st().flyTo(fire.lat, fire.lon, 1.05)}>FOCUS</button>
            </div>
          </div>
        )}
        {drone && (() => {
          const f = FLEETS[drone.country];
          const target = fires.find((x) => x.id === drone.targetFireId);
          return (
            <div>
              <div className="panel__title"><Flag code={drone.country} /> {drone.callSign} · {f.drone.model}</div>
              <div className="panel__sub">{drone.state.toUpperCase()} → {target?.label ?? 'target'}</div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                <Kv k="PROGRESS" v={`${Math.round(drone.t * 100)}%`} />
                <Kv k="BATTERY" v={`${drone.battery.toFixed(0)}%`} />
                <Kv k="SUPPRESSANT" v={`${Math.round((drone.payloadLitres / drone.payloadMax) * 100)}%`} />
                <Kv k="RANGE" v={`${drone.distanceKm.toFixed(0)} km`} />
                <Kv k="DROPS" v={String(drone.drops)} />
                <Kv k="FLIGHT TIME" v={`${(drone.flightTimeSec / 60).toFixed(0)} min`} />
              </div>
              <div className="mt-3 flex gap-2">
                <button className="btn btn--primary" onClick={() => st().enterTactical(drone.id)}>TACTICAL DRONE VIEW</button>
                <button className="btn" onClick={() => target && st().flyTo(target.lat, target.lon, 1.05)}>FOCUS TARGET</button>
              </div>
            </div>
          );
        })()}
        {!carrier && !fire && !drone && (
          <div>
            <div className="panel__title">NO UNIT SELECTED</div>
            <div className="panel__sub">
              {placing ? `Click the globe to deploy the ${FLEETS[placing].carrier.model}.` : 'Click any burning fire to send drones from the nearest carrier.'}
            </div>
          </div>
        )}
      </div>

      {/* Fleet / carrier deployment */}
      <div className="glass flex-1 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="panel__title">CARRIER DEPLOYMENT</div>
          <div className="flex gap-1">
            <button className={`btn btn--xs ${showLive ? 'btn--active' : ''}`} onClick={() => st().toggleLiveFeed()}>FIRMS LAYER</button>
            <button className="btn btn--xs" onClick={() => st().backToMenu()}>MENU</button>
          </div>
        </div>
        <FleetGrid compact={compact} className={compact ? 'grid-cols-6' : 'grid-cols-3 xl:grid-cols-6'} />
      </div>

      {/* Camera toggle */}
      <div className="glass flex flex-col gap-2 px-4 py-3">
        <button className="btn btn--primary btn--tall" disabled={!airborne} onClick={() => st().enterTactical()} title={airborne ? 'Take manual control of an airborne drone' : 'Dispatch a drone first'}>
          TACTICAL<br />DRONE VIEW
        </button>
        <div className="stat__sub text-center">{drones.length} airborne</div>
      </div>
    </footer>
  );
}

/** One button per nation: pick one, then the globe, to deploy its carrier. */
export function FleetGrid({ compact = false, className, onPick }: { compact?: boolean; className: string; onPick?: () => void }) {
  const carriers = useGame((s) => s.carriers);
  const placing = useGame((s) => s.placingCarrier);
  const { beginPlacingCarrier, cancelPlacing } = useGame.getState();
  return (
    <div className={`mt-2 grid gap-1 ${className}`}>
      {COUNTRY_CODES.map((c) => {
        const f = FLEETS[c];
        const owned = carriers.filter((x) => x.country === c);
        return (
          <button
            key={c}
            className={`fleet ${placing === c ? 'fleet--active' : ''}`}
            style={{ borderColor: fleetUiColor(c) }}
            onClick={() => {
              if (placing === c) cancelPlacing();
              else beginPlacingCarrier(c);
              onPick?.();
            }}
            title={`${f.carrier.model} — click, then click the globe to deploy`}
          >
            <div className="fleet__flag"><Flag code={c} h={16} /></div>
            {compact ? <div className="fleet__meta">{c} · {owned.length}</div> : <><div className="fleet__name">{f.drone.model}</div><div className="fleet__meta">{f.agency} · {owned.length} deployed</div></>}
          </button>
        );
      })}
    </div>
  );
}

export function sendToNearest(carrier: CarrierVehicle) {
  const { fires, dispatch } = useGame.getState();
  const near = fires.filter((x) => !x.extinguished).sort((a, b) => haversineKm(a, carrier) - haversineKm(b, carrier))[0];
  if (near) dispatch(carrier.id, near.id);
}

export function fireStatus(f: Fire) {
  return f.extinguished ? 'OUT' : f.contained ? 'CONTAINED' : f.holdSec > 0 ? 'HELD BY DRONES' : 'SPREADING';
}

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div className="stat__label">{k}</div>
      <div className="font-mono text-[13px] text-white/90">{v}</div>
    </div>
  );
}
