'use client';
import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { PCFSoftShadowMap, Vector3 } from 'three';
import { useGame } from '@/store/gameStore';
import { useTelemetry } from '@/store/telemetryStore';
import { BLITZ } from '@/lib/engine/blitz';
import { siteSeed } from '@/lib/tactical/local';
import { FLEETS } from '@/lib/config/fleets';
import type { LatLon } from '@/lib/geo/wgs84';
import { QUALITY, useQuality } from '@/lib/render/quality';
import { Environment } from '@/components/world/Environment';
import { volumeUniforms } from '@/components/world/Smoke';
import { WorldProvider } from '@/components/world/World';
import { Pipeline, type PipelineFx } from '@/components/render/Pipeline';
import { Civilians, type Civilian } from './Civilians';
import { DroneController } from './DroneController';
import { TacticalWorld, useTacticalTerrain } from './TacticalWorld';
import { useLocalPlacements } from './useLocalPlacements';

export function Simulation({ round }: { round?: number }) {
  const tick = useGame((s) => s.tick);
  useFrame((_, dt) => {
    const { blitz } = useGame.getState();
    // A Blitz countdown waits for its own scene, and on streamed maps for the ground to arrive.
    if (blitz?.phase === 'ready' && (blitz.id !== round || useTelemetry.getState().mapStatus === 'loading')) return;
    tick(dt);
  }, -3);
  return null;
}

/** Stable key for "which fires exist and which are out": components re-render on that, not on every FRP tick. */
const fireKey = (s: ReturnType<typeof useGame.getState>) => s.fires.map((f) => `${f.id}${f.extinguished ? 'x' : ''}`).join();

/**
 * Everything that needs the terrain provider: fires, structures and civilians
 * are projected from their real coordinates and re-settled onto the streamed
 * surface as tiles load in.
 */
function TacticalContent({ origin, seed, droneId }: { origin: LatLon; seed: number; droneId: string }) {
  const terrain = useTacticalTerrain();
  const scenario = useGame((s) => s.scenario);
  const vision = useGame((s) => s.visionMode);
  const round = useGame((s) => s.blitz?.id);
  const key = useGame(fireKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allFires = useMemo(() => useGame.getState().fires, [key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const drone = useMemo(() => useGame.getState().drones.find((d) => d.id === droneId), [droneId]);
  const tier = useQuality((s) => s.tier);
  const { fires, structures } = useLocalPlacements(origin, scenario, allFires);
  const volume = useMemo(volumeUniforms, []);
  const wash = useMemo(() => new Vector3(), []);
  const fx = useMemo<PipelineFx>(() => ({ punch: 0, scan: new Vector3() }), []);

  const [civilians, setCivilians] = useState<Civilian[]>([]);
  useEffect(() => {
    const n = round ? BLITZ.survivors : scenario?.objectives.find((o) => o.civilians)?.civilians ?? 4;
    const first = fires[0];
    const cx = first?.x ?? 0, cz = first?.z ?? 0;
    let rnd = seed + 1;
    const r = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
    setCivilians(
      Array.from({ length: n }, (_, i) => {
        // Outside the burned area, close enough to be in trouble.
        const a = r() * Math.PI * 2, d = 290 + r() * 260;
        const [x, z] = terrain.settle(cx + Math.cos(a) * d, cz + Math.sin(a) * d);
        return { id: i, x, z, rescued: false };
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario?.id, seed, round]);

  if (!drone) return null;
  return (
    <WorldProvider seed={seed} scenarioId={scenario?.id} quality={QUALITY[tier]} fires={fires} structures={structures} vision={vision} stain={FLEETS[drone.country].drone.suppressant}>
      <Environment fires={fires} structures={structures} vision={vision} volume={volume} wash={wash} />
      <Civilians civilians={civilians} vision={vision} />
      <DroneController drone={drone} fires={fires} structures={structures} civilians={civilians} setCivilians={setCivilians} vision={vision} wash={wash} fx={fx} />
      <Pipeline volume={volume} fx={fx} />
    </WorldProvider>
  );
}

/**
 * Third-person tactical view centred on the controlled drone's target fire,
 * rendered over the real-world 3D tiles of that location (God Eye map stack).
 */
export function TacticalScene() {
  const droneId = useGame((s) => s.tacticalDroneId);
  const origin = useGame((s) => s.drones.find((d) => d.id === s.tacticalDroneId)?.destination);
  const seed = useMemo(() => (origin ? siteSeed(origin) : 0), [origin]);
  const round = useGame((s) => s.blitz?.id);

  if (!origin || !droneId) return null;
  return (
    <Canvas className="absolute inset-0" camera={{ position: [0, 300, 900], fov: 60, near: 1.5, far: 24000 }} gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }} dpr={[0.75, 2]} shadows={{ type: PCFSoftShadowMap }} flat>
      {/* Keyed by place: repositioning to another fire starts a fresh scene. */}
      <TacticalWorld key={`${origin.lat},${origin.lon}`} origin={origin} seed={seed}>
        <TacticalContent origin={origin} seed={seed} droneId={droneId} />
      </TacticalWorld>
      <Simulation round={round} />
    </Canvas>
  );
}
