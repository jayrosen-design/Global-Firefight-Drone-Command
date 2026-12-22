'use client';
import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import { haversineKm, type LatLon } from '@/lib/geo/wgs84';
import type { Fire } from '@/lib/engine/fire';
import type { Scenario } from '@/lib/config/scenarios';
import { useTacticalTerrain } from './TacticalWorld';

export interface LocalFire {
  fire: Fire;
  x: number;
  y: number;
  z: number;
}

export interface LocalStructure {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  valueUSD: number;
}

/**
 * Projects nearby fires and the scenario's protected structures into the local
 * arena around `origin`, re-settling them onto the terrain periodically while
 * streamed tiles refine. Shared by the tactical drone view and live feed windows.
 */
export function useLocalPlacements(origin: LatLon, scenario: Scenario | null, allFires: Fire[]) {
  const terrain = useTacticalTerrain();
  const rangeKm = terrain.real ? 25 : 30;

  const nearby = useMemo(
    () => allFires.filter((f) => f.local || haversineKm(origin, { lat: f.lat, lon: f.lon }) < rangeKm).sort((a, b) => haversineKm(origin, a) - haversineKm(origin, b)),
    // Only recompute when the set of fires changes, not on every FRP tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [origin, rangeKm, allFires.length, allFires.map((f) => f.extinguished).join()],
  );

  const locate = (p: LatLon & { local?: Fire['local'] }) => {
    const v = p.local ? new Vector3(p.local[0], terrain.height(...p.local), p.local[1]) : terrain.project(p);
    const [x, z] = terrain.settle(v.x, v.z);
    return { x, y: x === v.x && z === v.z ? v.y : terrain.height(x, z), z };
  };
  const place = () => nearby.map<LocalFire>((f) => ({ fire: f, ...locate(f) }));
  const placeStructures = () =>
    (scenario?.objectives ?? [])
      .filter((o) => o.protect && haversineKm(origin, o.protect) < rangeKm)
      .map<LocalStructure>((o) => ({ id: o.id, label: o.protect!.label, valueUSD: o.protect!.valueUSD, ...locate(o.protect!) }));
  const [fires, setFires] = useState<LocalFire[]>(place);
  const [structures, setStructures] = useState<LocalStructure[]>(placeStructures);
  const nextSettle = useRef(0);

  useFrame(({ clock }) => {
    if (clock.elapsedTime < nextSettle.current) return;
    nextSettle.current = clock.elapsedTime + (terrain.real ? 1.5 : 30);
    const next = place();
    if (next.length !== fires.length || next.some((n, i) => Math.abs(n.y - fires[i].y) > 0.5 || n.fire.id !== fires[i].fire.id)) setFires(next);
    if (scenario) {
      const s = placeStructures();
      if (s.length !== structures.length || s.some((n, i) => Math.abs(n.y - structures[i].y) > 0.5)) setStructures(s);
    }
  });

  return { fires, structures, rangeKm };
}
