'use client';
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Intersection, Raycaster, Vector3 } from 'three';
import type { TilesRenderer as TilesRendererImpl } from '3d-tiles-renderer/three';
import { WorldTiles, type TilesStatus } from '@/components/tiles/WorldTiles';
import { useTelemetry } from '@/store/telemetryStore';
import { HAS_TACTICAL_TILES } from '@/lib/config/tiles';
import { latLonToEcef, type LatLon } from '@/lib/geo/wgs84';
import { terrainHeight, toLand, toLocal } from '@/lib/tactical/local';

export interface TacticalTerrain {
  /** Streamed tile set, when real. */
  tiles: TilesRendererImpl | null;
  /** True when real-world tiles are the terrain source (vs procedural fallback). */
  real: boolean;
  /** Root tileset loaded and reoriented; projections are trustworthy. */
  ready: boolean;
  /** Ground height in metres at local (x, z). */
  height: (x: number, z: number) => number;
  /** Project a geodetic point into local metres (x east, y up, z south). */
  project: (p: LatLon, heightM?: number) => Vector3;
  /** Where something placed at (x, z) can actually stand: procedural rivers push it onto the bank. */
  settle: (x: number, z: number) => [number, number];
  /** Drone speed multiplier (real distances need faster airframes). */
  speedScale: number;
}

const noopTerrain: TacticalTerrain = {
  tiles: null,
  real: false,
  ready: true,
  height: () => 0,
  project: () => new Vector3(),
  settle: (x, z) => [x, z],
  speedScale: 1,
};

export const TacticalTerrainContext = createContext<TacticalTerrain>(noopTerrain);
export const useTacticalTerrain = () => useContext(TacticalTerrainContext);

const raycaster = new Raycaster();
raycaster.firstHitOnly = true;
const DOWN = new Vector3(0, -1, 0);
const rayOrigin = new Vector3();
const ecef = new Vector3();

/**
 * Provides the tactical terrain source. With a map route configured this
 * streams the same real-world tiles as the globe, reoriented so `origin` is
 * at (0,0,0) with +Y up; otherwise it falls back to the procedural heightmap.
 */
export function TacticalWorld({
  origin,
  seed,
  errorTarget,
  reportStatus = true,
  real = true,
  children,
}: {
  origin: LatLon;
  seed: number;
  /** Tile LOD error target; feed windows use a coarser value. */
  errorTarget?: number;
  /** Publish map status to the tactical HUD (off for feed windows). */
  reportStatus?: boolean;
  /** Off: always the game's own terrain, even with a map route. Photogrammetry falls apart at eye level. */
  real?: boolean;
  children: React.ReactNode;
}) {
  const [tiles, setTiles] = useState<TilesRendererImpl | null>(null);
  const mapped = HAS_TACTICAL_TILES && real;
  const [status, setStatus] = useState<TilesStatus>(mapped ? 'loading' : 'failed');
  const cache = useRef(new Map<string, number>());
  const useReal = mapped && status !== 'failed';
  const ready = !useReal || status === 'ready';

  // Before the next frame, so a Blitz countdown never starts on the last place's map.
  useLayoutEffect(() => {
    if (status === 'ready' && tiles) tiles.group.updateMatrixWorld(true);
    // Loaded is not yet flyable: DroneController reports 'ready' once there is ground under the drone.
    if (reportStatus) useTelemetry.getState().set({ mapStatus: mapped ? (status === 'failed' ? status : 'loading') : 'off' });
  }, [status, tiles, reportStatus, mapped]);

  const terrain = useMemo<TacticalTerrain>(() => {
    if (!useReal) {
      return {
        tiles: null,
        real: false,
        ready: true,
        speedScale: 1,
        height: (x, z) => terrainHeight(x, z, seed),
        settle: (x, z) => toLand(x, z, seed),
        project: (p, h = 0) => {
          const [x, z] = toLocal(origin, p);
          return new Vector3(x, terrainHeight(x, z, seed) + h, z);
        },
      };
    }
    const height = (x: number, z: number) => {
      const key = `${Math.round(x / 8)}:${Math.round(z / 8)}`;
      if (!tiles || !tiles.root) return cache.current.get(key) ?? 0;
      rayOrigin.set(x, 9000, z);
      raycaster.set(rayOrigin, DOWN);
      raycaster.near = 0;
      raycaster.far = 20000;
      const hits: Intersection[] = [];
      raycaster.intersectObject(tiles.group, true, hits);
      if (hits.length) {
        cache.current.set(key, hits[0].point.y);
        return hits[0].point.y;
      }
      return cache.current.get(key) ?? 0;
    };
    return {
      tiles,
      real: true,
      ready,
      speedScale: 2.2,
      height,
      settle: (x, z) => [x, z],
      project: (p, h = 0) => {
        if (tiles && tiles.root) {
          latLonToEcef(p.lat, p.lon, 0, ecef);
          tiles.group.updateMatrixWorld();
          const v = ecef.clone().applyMatrix4(tiles.group.matrixWorld);
          // Snap to the streamed surface (ellipsoid height ≠ terrain height), then lift.
          const ground = height(v.x, v.z);
          v.y = (Number.isFinite(ground) ? ground : v.y) + h;
          return v;
        }
        const [x, z] = toLocal(origin, p, 1, 60_000);
        return new Vector3(x, h, z);
      },
    };
  }, [tiles, ready, useReal, origin, seed]);

  return (
    <TacticalTerrainContext.Provider value={terrain}>
      {useReal && <WorldTiles mode="tactical" origin={origin} onTiles={setTiles} onStatus={setStatus} errorTarget={errorTarget ?? 8} />}
      {children}
    </TacticalTerrainContext.Provider>
  );
}
