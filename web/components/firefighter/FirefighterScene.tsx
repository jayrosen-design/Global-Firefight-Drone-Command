'use client';
import { useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { PCFSoftShadowMap, Vector3 } from 'three';
import { useGame } from '@/store/gameStore';
import { footSite, UNIT, type FootSite } from '@/lib/engine/firefighter';
import { FLEETS, type CountryCode } from '@/lib/config/fleets';
import { SCENARIO_BY_ID } from '@/lib/config/scenarios';
import { QUALITY, useQuality } from '@/lib/render/quality';
import { Environment } from '@/components/world/Environment';
import { volumeUniforms } from '@/components/world/Smoke';
import { WorldProvider } from '@/components/world/World';
import { Pipeline, type PipelineFx } from '@/components/render/Pipeline';
import { Civilians, type Civilian } from '@/components/tactical/Civilians';
import { Simulation } from '@/components/tactical/TacticalScene';
import { TacticalWorld } from '@/components/tactical/TacticalWorld';
import { useLocalPlacements, type LocalStructure } from '@/components/tactical/useLocalPlacements';
import { FirefighterController } from './FirefighterController';

const NO_STRUCTURES: LocalStructure[] = [];
const outKey = (s: ReturnType<typeof useGame.getState>) => s.fires.map((f) => `${f.id}${f.extinguished ? 'x' : ''}`).join();

function FootContent({ site, missionId, country, round }: { site: FootSite; missionId: string; country: CountryCode; round: number }) {
  const vision = useGame((s) => s.visionMode);
  const key = useGame(outKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allFires = useMemo(() => useGame.getState().fires, [key]);
  const { fires } = useLocalPlacements(SCENARIO_BY_ID[missionId].center, null, allFires);
  const tier = useQuality((s) => s.tier);
  const volume = useMemo(volumeUniforms, []);
  const fx = useMemo<PipelineFx>(() => ({ punch: 0, scan: new Vector3() }), []);
  return (
    <WorldProvider seed={site.seed} scenarioId={missionId} quality={QUALITY[tier]} fires={fires} structures={NO_STRUCTURES} vision={vision} stain={FLEETS[country].drone.suppressant === 'foam' ? 'foam' : 'water'} site={site}>
      <Environment fires={fires} structures={NO_STRUCTURES} vision={vision} volume={volume} />
      <Round key={round} site={site} country={country} fx={fx} fires={fires} />
      <Pipeline volume={volume} fx={fx} />
    </WorldProvider>
  );
}

/** One try: a new round starts everything that moves from scratch, in the world that is already there. */
function Round({ site, country, fx, fires }: { site: FootSite; country: CountryCode; fx: PipelineFx; fires: Parameters<typeof FirefighterController>[0]['fires'] }) {
  const vision = useGame((s) => s.visionMode);
  const [civilians, setCivilians] = useState<Civilian[]>(() => site.survivors.map(([x, z], id) => ({ id, x, z, rescued: false })));
  return (
    <>
      <Civilians civilians={civilians} vision={vision} scale={UNIT * 0.95} />
      <FirefighterController site={site} country={country} fires={fires} civilians={civilians} setCivilians={setCivilians} vision={vision} fx={fx} />
    </>
  );
}

/** Firefighter Blitz: one small patch of ground, seen over the shoulder of the firefighter working it. */
export function FirefighterScene() {
  const missionId = useGame((s) => s.blitz!.missionId);
  const country = useGame((s) => s.blitz!.country);
  const round = useGame((s) => s.blitz!.id);
  const scenario = SCENARIO_BY_ID[missionId];
  const site = useMemo(() => footSite(scenario), [scenario]);
  return (
    <Canvas className="absolute inset-0 cursor-crosshair" camera={{ position: [0, 300, 900], fov: 60, near: 1, far: 24000 }} gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }} dpr={[0.75, 2]} shadows={{ type: PCFSoftShadowMap }} flat>
      <TacticalWorld key={missionId} origin={scenario.center} seed={site.seed} real={false}>
        <FootContent site={site} missionId={missionId} country={country} round={round} />
      </TacticalWorld>
      <Simulation round={round} />
    </Canvas>
  );
}
