'use client';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, DataTexture, type IUniform, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, Scene, UnsignedByteType, Vector2, Vector3, Vector4 } from 'three';
import { useGame, type VisionMode } from '@/store/gameStore';
import { useTacticalTerrain } from '@/components/tactical/TacticalWorld';
import type { LocalFire, LocalStructure } from '@/components/tactical/useLocalPlacements';
import { HeightField } from '@/lib/sim/heightfield';
import { Kind, ParticlePool } from '@/lib/sim/particles';
import { WildfireSim, type FireSource, type StainKind } from '@/lib/sim/wildfire';
import { ARENA, forestDensity, riverDistance, RIVER_HALF_WIDTH, terrainHeight } from '@/lib/tactical/local';
import { AREA, FOOT, FOOT_GRID, footHeight, outside, UNIT, type FootSite } from '@/lib/engine/firefighter';
import { housePlan } from '@/lib/render/house';
import { HOME, Structure } from '@/lib/sim/structure';
import { atmosphereFor, type Atmosphere } from '@/lib/render/atmospheres';
import { noiseTexture2D } from '@/lib/render/noise';
import type { Quality } from '@/lib/render/quality';

export const VISION_CODE: Record<VisionMode, number> = { standard: 0, ir: 1, lidar: 2 };
export const MAX_FRONTS = 6;

const STAIN: Record<StainKind, string> = { water: '#5b6a70', foam: '#d9e2e4', retardant: '#b5232f' };

/** One suppressant release in flight; settles when its last droplet lands. */
export interface Salvo {
  litresEach: number;
  pending: number;
  landed: number;
  /** Landed litres weighted by how hot the ground under them was. */
  hot: number;
  x: number;
  z: number;
  kind: StainKind;
  /** A hose rather than a tank: it never settles, and its steam stays low enough to see over. */
  jet?: boolean;
  onSettled?: (s: Salvo) => void;
}

/** Everything the 3D world shares: simulation state, GPU uniforms, and helpers for physics. */
export interface World {
  uniforms: Record<string, IUniform>;
  atmosphere: Atmosphere;
  quality: Quality;
  sim: WildfireSim;
  field: HeightField;
  pool: ParticlePool;
  /** Smoke volumes, drawn by the pipeline at reduced resolution. */
  volumes: Scene;
  /** Instruments (aiming ring) drawn over the finished picture, so smoke never hides them. */
  overlay: Scene;
  seed: number;
  real: boolean;
  wind: Vector2;
  windDir: [number, number];
  /** The patch of ground a firefighter is working on foot; null from the air. */
  site: FootSite | null;
  /** The houses on it, which burn and fall down. */
  homes: Structure[];
  /** Tree trunks around it, to bump into. Filled in by the forest. */
  trunks: { x: number; z: number; r: number }[];
  /** Speed of time in this view: 1, or less while a fire going out plays in slow motion. */
  pace: number;
  /** Drops in the air, by id. */
  salvos: Map<number, Salvo>;
  releaseSalvo: (s: Omit<Salvo, 'pending' | 'landed' | 'hot' | 'x' | 'z'> & { count: number }) => number;
  /** Lands one droplet of a salvo, on the ground or on a house, and reports the salvo once its last one is down. Returns the burn it hit, 0–1. */
  land: (id: number, x: number, z: number, y?: number, home?: Structure) => number;
  /** 0…1 heat of the convection column above a point. */
  columnHeat: (x: number, z: number, agl: number) => number;
}

const WorldContext = createContext<World | null>(null);
export function useWorld(): World {
  const w = useContext(WorldContext);
  if (!w) throw new Error('useWorld outside <WorldProvider>');
  return w;
}

const MPH = 0.447;

function createWorld(opts: { seed: number; real: boolean; realHeight: (x: number, z: number) => number; scenarioId?: string; quality: Quality; windDeg: number; windMph: number; stain: StainKind; structures: LocalStructure[]; grid: number; site: FootSite | null }): World {
  const { seed, real, quality, site } = opts;
  const atmosphere = atmosphereFor(opts.scenarioId);
  const a = ((opts.windDeg + 180) * Math.PI) / 180; // direction the wind blows toward
  const windDir: [number, number] = [Math.sin(a), -Math.cos(a)];
  const field = real ? new HeightField(3100, 97, opts.realHeight) : new HeightField(ARENA + 300, 513, site ? footHeight(site) : (x, z) => terrainHeight(x, z, seed)).fill();
  const grid = site ? FOOT_GRID : { n: opts.grid, cell: opts.grid >= 512 ? 12 : 14 };
  const pads = opts.structures;
  const fuel = (x: number, z: number) => {
    for (const p of pads) if (Math.hypot(x - p.x, z - p.z) < 78) return 0; // defensible space around protected sites
    if (real) return 0.75;
    if (site) return Math.hypot(x, z) > AREA || site.houses.some((h) => outside(h, x, z, 4)) ? 0 : 0.6 + 0.4 * forestDensity(x, z, seed);
    if (Math.abs(riverDistance(x, z, seed)) < RIVER_HALF_WIDTH + 34) return 0;
    return 0.42 + 0.58 * forestDensity(x, z, seed);
  };
  const sim = new WildfireSim({ ...grid, height: (x, z) => field.at(x, z), fuel, windDir, windMph: opts.windMph, seed, free: site?.spread });
  const burn = new DataTexture(sim.tex, sim.n, sim.n, RGBAFormat, UnsignedByteType);
  burn.magFilter = LinearFilter;
  burn.minFilter = LinearMipmapLinearFilter;
  burn.generateMipmaps = true;
  burn.needsUpdate = true;
  const wind = new Vector2(windDir[0], windDir[1]).multiplyScalar(opts.windMph * MPH);
  const uniforms: Record<string, IUniform> = {
    uTime: { value: 0 },
    uVision: { value: 0 },
    uSunDir: { value: atmosphere.sunDir },
    uSunCol: { value: atmosphere.sunColor },
    uZenith: { value: atmosphere.zenith },
    uHorizon: { value: atmosphere.horizon },
    uHaze: { value: atmosphere.haze },
    uFog: { value: new Vector3(0.000145 * atmosphere.hazeDensity, 0.0011, 0) },
    uBurn: { value: burn },
    uNoise: { value: noiseTexture2D() },
    uGrid: { value: new Vector3(sim.half, 1 / (sim.half * 2), 1) },
    uStain: { value: new Color(STAIN[opts.stain]) },
    uFronts: { value: Array.from({ length: MAX_FRONTS }, () => new Vector4()) },
    uWind: { value: wind },
    uEye: { value: new Vector4() },
  };
  const homes = site ? site.houses.map((h, i) => new Structure(h, housePlan(opts.scenarioId!, h.w / UNIT, h.d / UNIT, seed + i * 31), UNIT, (x, z) => field.at(x, z), seed + i, Math.round(quality.flames * 0.085))) : [];
  if (site) kindle(homes, site);
  const salvos = new Map<number, Salvo>();
  let salvoSeq = 0;
  return {
    uniforms,
    atmosphere,
    quality,
    sim,
    field,
    pool: new ParticlePool(quality.particles),
    volumes: new Scene(),
    overlay: new Scene(),
    seed,
    real,
    wind,
    windDir,
    site,
    homes,
    trunks: [],
    pace: 1,
    salvos,
    releaseSalvo: ({ count, ...s }) => {
      salvos.set(++salvoSeq, { ...s, pending: count, landed: 0, hot: 0, x: 0, z: 0 });
      return salvoSeq;
    },
    land: (id, x, z, y, home) => {
      const s = salvos.get(id);
      if (!s) return 0;
      const hit = home ? home.douse(x, y!, z, s.litresEach) : sim.deposit(x, z, s.litresEach, s.kind);
      s.landed++;
      s.pending--;
      s.x += x;
      s.z += z;
      s.hot += hit;
      if (s.pending <= 0) {
        salvos.delete(id);
        s.x /= s.landed;
        s.z /= s.landed;
        s.onSettled?.(s);
      }
      return hit;
    },
    columnHeat: (x, z, agl) => {
      if (agl > 420) return 0;
      // The column leans with the wind; look upwind for the flames feeding the air here.
      const lean = agl * 0.35;
      const m = sim.massNear(x - windDir[0] * lean, z - windDir[1] * lean, 45).mass;
      return Math.min(1, m / 14) * Math.max(0, 1 - agl / 420);
    },
  };
}

/** Every round opens with one house already alight: of the two inside the area, the one closest to a fire. */
function kindle(homes: Structure[], { fires }: FootSite) {
  const [first] = homes.slice(0, 2).flatMap((home) => fires.map(([x, z]) => ({ home, x, z, d: home.distance(x, z) }))).sort((a, b) => a.d - b.d);
  first.home.ignite(first.x, first.z, HOME.headStart);
}

/** How much wildfire each house is up against, and a scorched, glowing footprint in the fire map under one that burns. */
function threaten({ sim, homes }: World, near: { mass: number; x: number; z: number; d: number }[]) {
  homes.forEach((h, i) => {
    Object.assign(near[i], { mass: 0, d: Infinity });
    if (h.state !== 'intact') sim.scorch(h.site, h.fire, h.fire > 0.3 || h.state === 'lost' ? 1 : 0.4);
  });
  sim.forEachBurning((x, z, burn) => homes.forEach((h, i) => {
    const d = h.state === 'intact' ? h.distance(x, z) : Infinity, n = near[i];
    if (d > HOME.exposure) return;
    n.mass += burn;
    if (d < n.d) Object.assign(n, { x, z, d });
  }));
}

/** Runs the shared simulation: fire spread, particles, wind and the uniforms every shader reads. */
function WorldRuntime({ world, fires, vision, live }: { world: World; fires: LocalFire[]; vision: VisionMode; live: boolean }) {
  const sources = useMemo<FireSource[]>(() => [], []);
  const near = useMemo(() => world.homes.map(() => ({ mass: 0, x: 0, z: 0, d: 0 })), [world]);
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1) * world.pace;
    const { uniforms: u, sim, field, pool, salvos, wind, windDir, real } = world;
    const st = useGame.getState();
    const running = live && !st.paused;
    u.uTime.value = clock.elapsedTime;
    u.uVision.value = VISION_CODE[vision];
    if (real) {
      field.refresh(clock.elapsedTime < 20 ? 60 : 12);
      u.uFog.value.z = field.at(0, 0);
    }

    // Fire front, steered by the game's live FRP for each fire.
    sources.length = 0;
    for (const lf of fires) {
      const f = st.fires.find((x) => x.id === lf.fire.id);
      if (f) sources.push({ id: f.id, x: lf.x, z: lf.z, frp: f.frp, out: f.extinguished, held: f.contained || f.holdSec > 0 });
    }
    const before = sim.version;
    if (running || before === 0) sim.update(dt, sources, windDir);
    if (sim.version !== before) threaten(world, near);
    if (running) world.homes.forEach((h, i) => h.update(dt, near[i]));
    if (sim.version !== before) (u.uBurn.value as DataTexture).needsUpdate = true;

    const fronts = u.uFronts.value as Vector4[];
    for (let i = 0; i < MAX_FRONTS; i++) {
      const f = sim.fronts[i];
      if (f && f.mass > 1) fronts[i].set(f.x, field.at(f.x, f.z) + 40, f.z, Math.min(1.4, f.mass / 110));
      else fronts[i].w *= 0.97;
    }

    if (!running) return;
    const struck = (x: number, y: number, z: number) => world.homes.find((h) => h.holds(x, y, z));
    pool.update(dt, clock.elapsedTime, wind.x, wind.y, (x, z, y) => (world.homes.length && struck(x, y, z) ? y : field.at(x, z)), (x, y, z, id) => {
      const s = salvos.get(id);
      if (!s) return;
      // A jet bursts where it hits and soaks everything around.
      const home = s.jet ? struck(x, y, z) : undefined;
      const a = Math.random() * 6.283, r = s.jet && !home ? FOOT.splash * Math.sqrt(Math.random()) : 0, hit = world.land(id, x + Math.cos(a) * r, z + Math.sin(a) * r, y, home);
      if (s.jet) {
        if (hit > 0.12 && Math.random() < 0.12) pool.spawn(Kind.Steam, x, y + 2, z, (Math.random() - 0.5) * 6, 8 + Math.random() * 8, (Math.random() - 0.5) * 6, 1.6 + Math.random() * 2.4, 0.8 + Math.random() * 1.1, 0.82, 0.8, 0.78, Math.random());
        else if (Math.random() < 0.3) pool.spawn(Kind.Spray, x, y + 0.4, z, (Math.random() - 0.5) * 16, 5 + Math.random() * 9, (Math.random() - 0.5) * 16, 0.1 + Math.random() * 0.22, 0.4 + Math.random() * 0.4, 0.9, 0.95, 1, 0);
        return;
      }
      const tint = s.kind === 'retardant' ? [0.75, 0.16, 0.14] : [0.78, 0.84, 0.88];
      if (hit > 0.12 && s.landed % 2 === 0) pool.spawn(Kind.Steam, x, y + 3, z, (Math.random() - 0.5) * 8, 9 + Math.random() * 9, (Math.random() - 0.5) * 8, 7 + Math.random() * 7, 2.6 + Math.random() * 2.4, 0.82, 0.8, 0.78, Math.random());
      else if (s.landed % 3 === 0) pool.spawn(Kind.Mist, x, y + 2, z, (Math.random() - 0.5) * 16, 7 + Math.random() * 10, (Math.random() - 0.5) * 16, 4 + Math.random() * 4, 0.7 + Math.random() * 0.7, tint[0], tint[1], tint[2], Math.random());
    });
  }, -2);
  return null;
}

/**
 * Owns the world state for one 3D view. `grid` is the fire grid resolution;
 * feed windows use a smaller one.
 */
export function WorldProvider({ seed, scenarioId, quality, fires, structures, vision, stain, grid = 512, live = true, site = null, children }: { seed: number; scenarioId?: string; quality: Quality; fires: LocalFire[]; structures: LocalStructure[]; vision: VisionMode; stain: StainKind; grid?: number; live?: boolean; site?: FootSite | null; children: React.ReactNode }) {
  const terrain = useTacticalTerrain();
  const windDeg = useGame((s) => s.windDirectionDeg);
  const windMph = useGame((s) => s.windMph);
  const round = useGame((s) => s.blitz?.id);
  // Rebuilt only when the place, the terrain source or the graphics tier changes; structures settle onto the ground separately.
  const siteKey = structures.map((s) => s.id).join();
  const world = useMemo(
    () => createWorld({ seed, real: terrain.real, realHeight: terrain.height, scenarioId, quality, windDeg, windMph, stain, structures, grid, site }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed, terrain, scenarioId, quality, windDeg, windMph, stain, siteKey, grid, site],
  );
  useEffect(() => {
    // Automation hook alongside window.__game: lets scripts read the fire front.
    (window as unknown as { __world?: World }).__world = world;
    return () => (world.uniforms.uBurn.value as DataTexture).dispose();
  }, [world]);
  // Another Blitz round over the same place: put the forest back instead of building the world again.
  useLayoutEffect(() => {
    if (!world.sim.version) return;
    world.sim.reset();
    for (const h of world.homes) h.reset();
    if (site) kindle(world.homes, site);
    world.salvos.clear();
  }, [world, site, round]);
  // On the clock, a fire that is out should look out: nothing left to waste a drop on.
  world.sim.fade = round ? 2.5 : 0.55;
  return (
    <WorldContext.Provider value={world}>
      <WorldRuntime world={world} fires={fires} vision={vision} live={live} />
      {children}
    </WorldContext.Provider>
  );
}
