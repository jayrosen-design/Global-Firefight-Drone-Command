'use client';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Group, PCFSoftShadowMap, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useGame, type LiveFeed, type VisionMode } from '@/store/gameStore';
import { FLEETS } from '@/lib/config/fleets';
import { altitudeAt, apexForDistance } from '@/lib/geo/trajectory';
import { greatCirclePoint, haversineKm } from '@/lib/geo/wgs84';
import type { DroneUnit } from '@/lib/engine/DroneUnit';
import type { CarrierVehicle } from '@/lib/engine/CarrierVehicle';
import { DroneModel } from '@/components/models/DroneModel';
import { CarrierModel } from '@/components/models/CarrierModel';
import { TacticalWorld, useTacticalTerrain } from '@/components/tactical/TacticalWorld';
import { useLocalPlacements, type LocalFire } from '@/components/tactical/useLocalPlacements';
import { Environment } from '@/components/world/Environment';
import { volumeUniforms } from '@/components/world/Smoke';
import { useWorld, WorldProvider } from '@/components/world/World';
import { Pipeline, type PipelineFx } from '@/components/render/Pipeline';
import { FEED_QUALITY } from '@/lib/render/quality';
import { Kind, predictImpact } from '@/lib/sim/particles';

const ORBIT_RADIUS_M = 260;
const ORBIT_HEIGHT_M = 160;
const CARRIER_SCALE = 9; // CarrierModel units → metres
const ROOF_Y = 1.62 * CARRIER_SCALE;
/** Distance over which a launching drone climbs from the carrier roof onto its sortie arc. */
const LAUNCH_CLIMB_KM = 1.2;

/** World positions of drones rendered in this feed, for the drone chase camera. */
const DronePositions = createContext<Map<string, Vector3>>(new Map());

function carrierPos(terrain: ReturnType<typeof useTacticalTerrain>, c: CarrierVehicle) {
  return terrain.project(c);
}

/** One drone as seen from the feed: launch climb off the carrier, great-circle transit, orbit on station. */
function FeedDrone({ drone, fires, rangeKm, vision }: { drone: DroneUnit; fires: LocalFire[]; rangeKm: number; vision: VisionMode }) {
  const terrain = useTacticalTerrain();
  const positions = useContext(DronePositions);
  const g = useRef<Group>(null);
  const body = useRef<Group>(null);
  const prev = useRef(new Vector3());
  useEffect(() => () => void positions.delete(drone.id), [positions, drone.id]);
  useFrame(({ clock, camera }) => {
    const st = useGame.getState();
    const live = st.drones.find((d) => d.id === drone.id);
    const node = g.current;
    if (!live || !node) return;
    const remainingKm = (1 - live.t) * live.distanceKm;
    const travelledKm = live.t * live.distanceKm;
    const nearCarrier = travelledKm < rangeKm;
    node.visible = remainingKm < rangeKm || nearCarrier;
    if (!node.visible) return positions.delete(drone.id);
    const target = fires.find((f) => f.fire.id === live.targetFireId);
    let p: Vector3;
    if ((live.state === 'onstation' || live.state === 'suppressing') && target) {
      const a = clock.elapsedTime * 0.45 + (live.swarmIndex / Math.max(1, live.swarmSize)) * Math.PI * 2;
      p = new Vector3(target.x + Math.cos(a) * ORBIT_RADIUS_M, target.y + ORBIT_HEIGHT_M + live.swarmIndex * 18, target.z + Math.sin(a) * ORBIT_RADIUS_M);
    } else {
      const ll = greatCirclePoint(live.origin, live.destination, live.t);
      const altM = Math.min(1500, altitudeAt(live.t, apexForDistance(live.distanceKm)) * 1000) + ORBIT_HEIGHT_M;
      p = terrain.project(ll, altM);
      const carrier = st.carriers.find((c) => c.id === live.carrierId);
      if (carrier && live.state === 'enroute' && travelledKm < LAUNCH_CLIMB_KM) {
        // Lift-off: rise vertically off the roof, then pitch onto the sortie arc.
        const deck = carrierPos(terrain, carrier).add(new Vector3((live.swarmIndex - 1) * 9, ROOF_Y + 2, -4));
        const k = travelledKm / LAUNCH_CLIMB_KM;
        // Phase 1 (k<0.6): vertical lift to ~45 m with a slight fan-out; phase 2: transition onto the sortie arc.
        const hover = deck.clone().add(new Vector3((live.swarmIndex - 1) * 10, 8 + 38 * Math.min(1, k / 0.6), 6));
        p = k < 0.6 ? deck.lerp(hover, k / 0.6) : hover.lerp(p, (k - 0.6) / 0.4);
      }
    }
    node.position.lerp(p, prev.current.lengthSq() === 0 ? 1 : 0.25);
    const dir = node.position.clone().sub(prev.current);
    if (dir.lengthSq() > 0.01) node.rotation.y = Math.atan2(dir.x, dir.z);
    prev.current.copy(node.position);
    positions.set(drone.id, node.position);
    // Perceptual sizing: true scale up close, enlarged when far so it stays readable.
    if (body.current) body.current.scale.setScalar(Math.min(9, Math.max(3.6, camera.position.distanceTo(node.position) * 0.012)));
  });
  return (
    <group ref={g}>
      <group ref={body} scale={9}>
        <DroneModel country={drone.country} vision={vision} />
      </group>
      {vision !== 'lidar' && <pointLight color={vision === 'ir' ? '#ffffff' : FLEETS[drone.country].drone.livery.accent} intensity={400} distance={160} />}
    </group>
  );
}

/** A carrier with its ready drones parked on the roof drone bay. */
function FeedCarrier({ carrier, vision }: { carrier: CarrierVehicle; vision: VisionMode }) {
  const terrain = useTacticalTerrain();
  const ready = useGame((s) => s.carriers.find((c) => c.id === carrier.id)?.dronesReady ?? 0);
  const v = carrierPos(terrain, carrier);
  const shown = Math.min(ready, 4);
  return (
    <group position={v}>
      <group scale={CARRIER_SCALE}>
        <CarrierModel country={carrier.country} vision={vision} selected />
      </group>
      {Array.from({ length: shown }, (_, i) => (
        <group key={i} position={[(i % 2 ? 1 : -1) * 3.6, ROOF_Y + 2.2, -4 - Math.floor(i / 2) * 8]} scale={3.2}>
          <DroneModel country={carrier.country} vision={vision} spin={false} />
        </group>
      ))}
      {vision !== 'lidar' && <pointLight position={[0, 30, 0]} color={vision === 'ir' ? '#ffffff' : FLEETS[carrier.country].carrier.livery.accent} intensity={2500} distance={140} />}
    </group>
  );
}

/** Every drop a drone in this feed makes (detected from its drop counter), thrown from the drone onto the nearest flames. */
function DropEffects({ drones }: { drones: DroneUnit[] }) {
  const world = useWorld();
  const positions = useContext(DronePositions);
  const seen = useRef(new Map<string, number>());
  useFrame(() => {
    const { sim, field, pool, wind } = world;
    for (const d of drones) {
      const live = useGame.getState().drones.find((x) => x.id === d.id), from = positions.get(d.id);
      if (!live) continue;
      const before = seen.current.get(d.id);
      seen.current.set(d.id, live.drops);
      if (before === undefined || live.drops <= before || !from) continue;
      let tx = from.x, tz = from.z, best = Infinity;
      sim.forEachBurning((x, z) => {
        const q = Math.hypot(x - from.x, z - from.z) * (0.7 + Math.random() * 0.6);
        if (q < best) [best, tx, tz] = [q, x, z];
      });
      const flight = { x: from.x, y: from.y, z: from.z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, yawRate: 0 };
      const { t } = predictImpact(flight, wind.x, wind.y, (x, z) => field.at(x, z));
      const vx = ((tx - from.x) / t) * 1.25, vz = ((tz - from.z) / t) * 1.25;
      const kind = FLEETS[live.country].drone.suppressant, tint = kind === 'retardant' ? [0.86, 0.13, 0.12] : [0.93, 0.96, 1];
      const count = 60, id = world.releaseSalvo({ count, kind, litresEach: live.payloadMax / 3 / count });
      const j = () => (Math.random() - 0.5) * 2;
      for (let i = 0; i < count; i++) pool.spawn(Kind.Drop, from.x + j() * 3, from.y - 4 + j() * 3, from.z + j() * 3, vx + j() * 7, -16 + j() * 8, vz + j() * 7, 1.2 + Math.random() * 1.6, 20 + Math.random() * 0.999, tint[0], tint[1], tint[2], id);
    }
  });
  return null;
}

/** Camera behaviour per feed focus. Area/carrier use orbit controls; drone focus is a chase cam over the fire. */
function FeedCamera({ feed, fires, carriers, drones, groundY }: { feed: LiveFeed; fires: LocalFire[]; carriers: CarrierVehicle[]; drones: DroneUnit[]; groundY: number }) {
  const terrain = useTacticalTerrain();
  const positions = useContext(DronePositions);
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const lookAt = useMemo(() => new Vector3(), []);
  const want = useMemo(() => new Vector3(), []);
  const aim = useMemo(() => new Vector3(), []);

  const carrier = feed.focus === 'carrier' ? carriers.find((c) => c.id === feed.carrierId) ?? carriers[0] : undefined;
  const chaseId = feed.focus === 'drone' ? (drones.find((d) => d.id === feed.droneId) ?? drones.find((d) => d.state === 'onstation' || d.state === 'suppressing') ?? drones[0])?.id : undefined;

  // Re-frame when the focus changes.
  useEffect(() => {
    if (carrier) {
      const c = carrierPos(terrain, carrier);
      controls.current?.target.set(c.x, c.y + 22, c.z);
      camera.position.set(c.x + 62, c.y + 40, c.z + 78);
    } else if (feed.focus === 'area') {
      controls.current?.target.set(0, groundY + 40, 0);
      camera.position.set(420, groundY + 340, 620);
    }
    controls.current?.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.focus, carrier?.id]);

  useFrame(() => {
    if (feed.focus !== 'drone' || !chaseId) return;
    const pos = positions.get(chaseId);
    if (!pos) return;
    const live = useGame.getState().drones.find((d) => d.id === chaseId);
    const fire = fires.find((f) => f.fire.id === live?.targetFireId);
    if (fire) lookAt.set(fire.x, fire.y + 10, fire.z);
    else lookAt.copy(pos).add(new Vector3(0, -80, 0));
    // Wingman framing: off the drone's flank, slightly above, looking down past it into the fire.
    const away = pos.clone().sub(lookAt).setY(0).normalize();
    const side = new Vector3(0, 1, 0).cross(away).normalize();
    want.copy(pos).addScaledVector(away, 34).addScaledVector(side, 26).add(new Vector3(0, 12, 0));
    // Rigid mount (no easing) so the drone stays framed at any frame rate.
    camera.position.copy(want);
    aim.copy(pos).lerp(lookAt, 0.3);
    camera.lookAt(aim);
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={feed.focus !== 'drone'}
      target={[0, groundY + 40, 0]}
      autoRotate={feed.focus !== 'drone'}
      autoRotateSpeed={feed.focus === 'carrier' ? 0.8 : 0.35}
      enableDamping
      minDistance={feed.focus === 'carrier' ? 25 : 120}
      maxDistance={terrain.real ? 9000 : 2600}
      maxPolarAngle={Math.PI * 0.47}
    />
  );
}

const fireKey = (s: ReturnType<typeof useGame.getState>) => s.fires.map((f) => `${f.id}${f.extinguished ? 'x' : ''}`).join();
const droneKey = (s: ReturnType<typeof useGame.getState>) => s.drones.map((d) => d.id + d.state).join();
const carrierKey = (s: ReturnType<typeof useGame.getState>) => s.carriers.map((c) => `${c.id}${c.dronesReady}${c.lat.toFixed(3)}${c.lon.toFixed(3)}`).join();

function FeedContent({ feed }: { feed: LiveFeed }) {
  const terrain = useTacticalTerrain();
  const scenario = useGame((s) => s.scenario);
  // Units move every frame inside their own components; the list itself only changes when one launches, lands or burns out.
  const fk = useGame(fireKey), dk = useGame(droneKey), ck = useGame(carrierKey);
  /* eslint-disable react-hooks/exhaustive-deps */
  const allFires = useMemo(() => useGame.getState().fires, [fk]);
  const drones = useMemo(() => useGame.getState().drones, [dk]);
  const carriers = useMemo(() => useGame.getState().carriers, [ck]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const origin = useMemo(() => ({ lat: feed.lat, lon: feed.lon }), [feed.lat, feed.lon]);
  const seed = useSeed(feed);
  const { fires, structures, rangeKm } = useLocalPlacements(origin, scenario, allFires);
  const volume = useMemo(volumeUniforms, []);
  const fx = useMemo<PipelineFx>(() => ({ punch: 0, scan: new Vector3() }), []);
  const vision = feed.vision;

  const fireIds = useMemo(() => new Set(fires.map((f) => f.fire.id)), [fires]);
  const localCarriers = carriers.filter((c) => haversineKm(c, origin) < rangeKm);
  const localCarrierIds = new Set(localCarriers.map((c) => c.id));
  // Drones working fires here, plus drones launching from carriers here.
  const localDrones = drones.filter((d) => fireIds.has(d.targetFireId) || localCarrierIds.has(d.carrierId));

  const groundY = terrain.height(0, 0);
  const positions = useMemo(() => new Map<string, Vector3>(), []);
  return (
    <WorldProvider seed={seed} scenarioId={scenario?.id} quality={FEED_QUALITY} fires={fires} structures={structures} vision={vision} stain={localDrones[0] ? FLEETS[localDrones[0].country].drone.suppressant : 'water'} grid={320}>
      <DronePositions.Provider value={positions}>
        <Environment fires={fires} structures={structures} vision={vision} volume={volume} />
        {localCarriers.map((c) => (
          <FeedCarrier key={c.id} carrier={c} vision={vision} />
        ))}
        {localDrones.map((d) => (
          <FeedDrone key={d.id} drone={d} fires={fires} rangeKm={rangeKm} vision={vision} />
        ))}
        <DropEffects drones={localDrones} />
        <FeedCamera feed={feed} fires={fires} carriers={localCarriers} drones={localDrones} groundY={groundY} />
      </DronePositions.Provider>
      <Pipeline volume={volume} fx={fx} govern={false} />
    </WorldProvider>
  );
}

const useSeed = (p: { lat: number; lon: number }) => useMemo(() => Math.abs(Math.round(p.lat * 13 + p.lon * 7)) % 1000, [p.lat, p.lon]);

/** Spectator windows run at 30 fps: smooth enough to watch, and it leaves the frame budget to the globe. */
function HalfRate() {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    let raf = 0, last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 30) return;
      last = t;
      advance(t / 1000);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [advance]);
  return null;
}

/**
 * Live 3D feed of one point on the globe. Read-only spectator view of the
 * running simulation (the globe drives the clock); drag to orbit, scroll to zoom.
 */
export function FeedView({ feed }: { feed: LiveFeed }) {
  const origin = useMemo(() => ({ lat: feed.lat, lon: feed.lon }), [feed.lat, feed.lon]);
  const seed = useSeed(feed);
  return (
    <Canvas frameloop="never" camera={{ position: [420, 340, 620], fov: 50, near: 1.5, far: 24000 }} dpr={1} gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }} shadows={{ type: PCFSoftShadowMap }} flat>
      <HalfRate />
      <TacticalWorld origin={origin} seed={seed} errorTarget={20} reportStatus={false}>
        <FeedContent feed={feed} />
      </TacticalWorld>
    </Canvas>
  );
}
