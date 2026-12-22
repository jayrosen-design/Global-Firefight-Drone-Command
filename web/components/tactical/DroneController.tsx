'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, Group, Mesh, type PerspectiveCamera, Vector3 } from 'three';
import { FLEETS } from '@/lib/config/fleets';
import { RIVER_HALF_WIDTH, riverDistance, WATER_LEVEL } from '@/lib/tactical/local';
import { stepFlight, type FlightState } from '@/lib/sim/flight';
import { Kind, predictImpact, releaseVelocity } from '@/lib/sim/particles';
import type { DroneUnit } from '@/lib/engine/DroneUnit';
import { BLITZ, FULL_LOAD } from '@/lib/engine/blitz';
import { sameSortie, useGame, type VisionMode } from '@/store/gameStore';
import { beacon, radar, useTelemetry } from '@/store/telemetryStore';
import { FlightAudio } from '@/lib/audio';
import { GamepadInput } from '@/lib/gamepad';
import { touchStick } from '@/lib/touchStick';
import { DroneModel } from '@/components/models/DroneModel';
import { CarrierModel } from '@/components/models/CarrierModel';
import { ModelKit, vehicleMaterial } from '@/lib/render/modelKit';
import type { PipelineFx } from '@/components/render/Pipeline';
import { useGroundRing } from '@/components/world/GroundRing';
import { useWorld, type World } from '@/components/world/World';
import { useTacticalTerrain } from './TacticalWorld';
import type { LocalFire, LocalStructure } from './useLocalPlacements';
import type { Civilian } from './Civilians';

const KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'shift', ' ', 'r', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const CAMERAS = ['chase', 'cinema', 'nose'] as const;
type CameraMode = (typeof CAMERAS)[number];
const NO_KEYS: ReadonlySet<string> = new Set();
/** Drone model units → metres. */
const DRONE_SCALE = 4;
const SCOOP_ALTITUDE = 17;
const DOWN = new Vector3(0, -1, 0);
/** Seconds of travel the intake hose drags behind the aircraft. */
const TRAIL = 0.08;
/** Fraction of the tank filled per second of scooping: one good pass across the river fills it. */
const SCOOP_RATE = 0.45;
const FOOTPRINT = 30;
const PATH_POINTS = 40;
/** Seconds of slow motion when a fire goes out. */
const HERO = 2.4;

/** Impact ring: idle cyan, warming to gold as the footprint covers more flame. */
const AIM = /* glsl */ `
varying vec2 vUv;
uniform float uAim, uTime, uReady;
uniform vec3 uTint;
void main() {
  vec3 c = mix(uTint, vec3(1.0, 0.78, 0.22), smoothstep(0.05, 0.35, uAim));
  float tick = smoothstep(0.02, 0.0, abs(fract(vUv.x * 8.0) - 0.5) - 0.42) * 0.38;
  float line = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  float sweep = 0.75 + 0.25 * sin(uTime * 6.0 - vUv.x * 12.566) * step(0.05, uAim);
  gl_FragColor = vec4(c, line * (0.62 + tick + uAim * 0.3) * sweep * uReady);
}`;

interface Emitter {
  salvo: number;
  left: number;
  total: number;
  /** 0 = lead, 1… = wingman. */
  from: number;
}

/**
 * The piloted sortie. WASD flies, Q/E climbs, Shift boosts, Space drops, R lifts out a
 * survivor, C changes camera, V changes sensor. Swarm fleets fly their whole sortie:
 * wingmen hold formation and release with the lead. In Drone Blitz the same aircraft flies
 * against the clock: the stick is live between GO and the whistle.
 */
export function DroneController({
  drone,
  fires,
  structures,
  civilians,
  setCivilians,
  vision,
  wash,
  fx,
}: {
  drone: DroneUnit;
  fires: LocalFire[];
  structures: LocalStructure[];
  civilians: Civilian[];
  setCivilians: (fn: (c: Civilian[]) => Civilian[]) => void;
  vision: VisionMode;
  /** x, z and strength of the rotor wash, read by the water shader. */
  wash: Vector3;
  fx: PipelineFx;
}) {
  const world = useWorld();
  const terrain = useTacticalTerrain();
  const { camera, size } = useThree();
  const fleet = FLEETS[drone.country];
  const wingIds = useGame((s) => s.drones.filter((d) => d.id !== drone.id && sameSortie(d, drone)).map((d) => d.id).join());
  const round = useGame((s) => s.blitz?.id);
  const wings = useMemo(() => (wingIds ? wingIds.split(',') : []), [wingIds]);

  const bodies = useRef<(Group | null)[]>([]);
  const keys = useRef<Set<string>>(new Set());
  const mode = useRef<CameraMode>('chase');
  const flight = useRef<FlightState | null>(null);
  const rig = useMemo(
    () => ({
      cam: new Vector3(), look: new Vector3(), fwd: new Vector3(), tmp: new Vector3(), started: false, trauma: 0, orbit: 0, side: 0,
      dropCooldown: 0, rescueHold: 0, wash: 0, nextHud: 0, beat: 0, phase: '', emitters: [] as Emitter[], wing: [] as Vector3[], dust: 0, hose: 0, spray: 0, ground: 0, waited: 0, hero: 0, out: null as Set<string> | null,
    }),
    // A new world means a new place, and a new Blitz round a new try: start the run-in again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world.seed, round],
  );

  /** Truck-side refill for real-world maps, where there is no simulated river to scoop from. */
  const pad = useMemo(() => {
    if (!terrain.real || round) return null; // a Blitz tank refills itself
    const f = fires[0];
    return { x: (f?.x ?? 0) - world.windDir[0] * 700 + 120, z: (f?.z ?? 0) - world.windDir[1] * 700 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrain.real, fires[0]?.x, fires[0]?.z, world, round]);

  const aimUniforms = useMemo(() => ({ uAim: { value: 0 }, uReady: { value: 1 }, uTime: world.uniforms.uTime, uTint: { value: new Color('#5ef2ff') } }), [world]);
  const ring = useGroundRing(AIM, aimUniforms, false);
  useEffect(() => {
    world.overlay.add(ring.mesh);
    return () => void world.overlay.remove(ring.mesh);
  }, [world, ring]);
  const path = useMemo(() => new Float32Array(PATH_POINTS * 3), []);
  /** One metre of intake hose, stretched down to the water. */
  const hose = useMemo(() => new Mesh(new ModelKit().rod([0, 0, 0], [0, -1, 0], 0.42, 0.3, { color: '#c9b458', rough: 0.55 }).build()), []);
  useEffect(() => () => hose.geometry.dispose(), [hose]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (KEYS.has(k)) {
        e.preventDefault();
        keys.current.add(k);
      }
      if (e.repeat) return;
      if (k === 'v') {
        const modes: VisionMode[] = ['standard', 'ir', 'lidar'];
        const cur = useGame.getState().visionMode;
        useGame.getState().setVisionMode(modes[(modes.indexOf(cur) + 1) % modes.length]);
      }
      if (k === 'c') mode.current = CAMERAS[(CAMERAS.indexOf(mode.current) + 1) % CAMERAS.length];
      if (k === 'escape' || k === 'tab') {
        e.preventDefault();
        const s = useGame.getState();
        if (!s.blitz) s.exitTactical();
        else if (s.blitz.phase === 'live') s.togglePause();
      }
    };
    const held = keys.current;
    const up = (e: KeyboardEvent) => held.delete(e.key.toLowerCase());
    // Losing focus mid-press would otherwise leave the throttle stuck open.
    const blur = () => held.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const pilot = useMemo(() => new GamepadInput(), []);
  const audio = useRef<FlightAudio | null>(null);
  useEffect(() => {
    const ctx = new AudioContext();
    void ctx.resume(); // the click or key that opened this view counts as the required gesture
    audio.current = new FlightAudio(ctx);
    // A phone that is locked or switches apps stops drawing, which would leave the rotors droning on.
    const quiet = () => void (document.hidden ? ctx.suspend() : ctx.resume());
    document.addEventListener('visibilitychange', quiet);
    // Safari only starts sound during a tap or key press, and this runs a moment after the one that opened the view.
    const wake = () => void (ctx.state !== 'running' && ctx.resume());
    window.addEventListener('pointerup', wake);
    window.addEventListener('keydown', wake);
    return () => {
      document.removeEventListener('visibilitychange', quiet);
      window.removeEventListener('pointerup', wake);
      window.removeEventListener('keydown', wake);
      audio.current = null;
      void ctx.close();
    };
  }, []);

  useEffect(() => {
    radar.paint = (ctx, size) => flight.current && paintRadar(ctx, size, world, flight.current, fires, structures, civilians, pad);
    return () => {
      radar.paint = null;
    };
  }, [world, fires, structures, civilians, pad]);

  useFrame(({ clock }, dtRaw) => {
    const st = useGame.getState();
    // On streamed maps, hold the sortie until there is ground to fly over (but never for more than a few seconds).
    const holding = world.real && rig.ground === 0 && rig.waited < 9;
    if (holding) rig.waited += dtRaw;
    // Slow motion eases out over its last moments, so control comes back without a jolt.
    if (!st.paused) rig.hero = Math.max(0, rig.hero - dtRaw);
    world.pace = 1 - 0.7 * Math.min(1, rig.hero / 0.7);
    const dt = st.paused || holding ? 0 : Math.min(dtRaw, 0.05) * world.pace, time = clock.elapsedTime;
    const live = st.drones.find((d) => d.id === drone.id);
    const { sim, field, pool, wind } = world;
    const { blitz } = st, flying = !blitz || blitz.phase === 'live', dropDown = blitz ? BLITZ.dropDown : undefined;
    const ground = (x: number, z: number) => (world.real ? field.at(x, z) : Math.max(field.at(x, z), WATER_LEVEL));

    // Run in on the biggest nearby front with the sun behind it: smoke and shafts of light ahead.
    if (!flight.current || !rig.started) {
      const f = sim.fronts[0] ?? { x: fires[0]?.x ?? 0, z: fires[0]?.z ?? 0, radius: 100 };
      const sun = world.atmosphere.sunDir, a = Math.atan2(-sun.x, -sun.z) + 0.55, d = f.radius + (blitz ? 340 : 560), up = blitz ? BLITZ.altitude : 118;
      const x = f.x + Math.sin(a) * d, z = f.z + Math.cos(a) * d, yaw = Math.atan2(f.x - x, f.z - z);
      // A streamed map gets its ground added below, once, when there is some: on a retry that is this very frame.
      const base = world.real ? 0 : ground(x, z);
      flight.current = { x, y: base + up, z, vx: Math.sin(yaw) * 42, vy: 0, vz: Math.cos(yaw) * 42, yaw, pitch: 0, roll: 0, yawRate: 0 };
      rig.wing = wings.map(() => new Vector3(x, base + up, z));
      rig.started = true;
      rig.cam.set(x - Math.sin(yaw) * 90, base + up + 47, z - Math.cos(yaw) * 90);
      rig.look.set(f.x, (world.real ? 0 : ground(f.x, f.z)) + 60, f.z);
    }
    const s = flight.current, k = flying ? keys.current : NO_KEYS, spec = fleet.drone.tactical;
    const topSpeed = spec.maxSpeed * (blitz ? BLITZ.speed : terrain.speedScale);

    // Fly
    pilot.poll();
    const groundY = world.real ? terrain.height(s.x, s.z) : ground(s.x, s.z);
    if (world.real && rig.ground === 0 && groundY !== 0) {
      s.y += groundY;
      rig.cam.y += groundY;
      rig.look.y += groundY;
      for (const w of rig.wing) w.y += groundY;
    }
    rig.ground = groundY;
    const load = live ? live.payloadLitres / live.payloadMax : 0;
    const heat = world.columnHeat(s.x, s.z, s.y - groundY);
    const held = (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0);
    const push = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 0.6 : 0);
    const stick = pilot.throttle || touchStick.throttle;
    // Before GO the drone runs in by itself; after the whistle it pulls up and hovers.
    const input = flying
      ? { throttle: push || (stick < 0 ? stick * 0.6 : stick), turn: held || pilot.turn || touchStick.turn, climb: (k.has('e') ? 1 : 0) - (k.has('q') ? 1 : 0) || pilot.climb, boost: k.has('shift') || touchStick.boost }
      : { throttle: blitz.phase === 'ready' ? 0.75 : 0, turn: 0, climb: 0, boost: false };
    if (dt > 0) stepFlight(s, input, { maxSpeed: topSpeed, turnRate: spec.turnRate, agility: blitz ? BLITZ.agility : 1 }, { groundY, windX: wind.x, windZ: wind.y, heat, load, time }, dt);
    const limit = world.real ? 20000 : 2900;
    s.x = Math.max(-limit, Math.min(limit, s.x));
    s.z = Math.max(-limit, Math.min(limit, s.z));
    if (s.y < groundY + 5) {
      s.y = groundY + 5;
      s.vy = Math.max(0, s.vy);
    }
    if (s.y > groundY + 650) s.vy = Math.min(s.vy, 0);
    const agl = s.y - groundY, speed = Math.hypot(s.vx, s.vz);
    rig.fwd.set(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    const right = rig.tmp.set(-rig.fwd.z, 0, rig.fwd.x); // screen-right of the nose

    const lead = bodies.current[0];
    if (lead) {
      lead.position.set(s.x, s.y, s.z);
      lead.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ');
    }
    // Wingmen hold a loose vee, each with its own lag so the formation breathes.
    wings.forEach((_, i) => {
      const side = (i % 2 ? -1 : 1) * Math.ceil((i + 1) / 2);
      const p = (rig.wing[i] ??= new Vector3(s.x, s.y, s.z)), g = bodies.current[i + 1];
      const wx = s.x + right.x * side * 26 - rig.fwd.x * 18 + Math.sin(time * 0.9 + i * 2) * 2, wz = s.z + right.z * side * 26 - rig.fwd.z * 18, wy = s.y + 5 + Math.sin(time * 1.3 + i) * 1.6;
      const f = 1 - Math.exp(-dt * (4.2 - i * 0.6));
      p.set(p.x + s.vx * dt, p.y + s.vy * dt, p.z + s.vz * dt);
      p.x += (wx - p.x) * f;
      p.z += (wz - p.z) * f;
      p.y = Math.max(ground(p.x, p.z) + 6, p.y + (wy - p.y) * f);
      if (g) {
        g.position.copy(p);
        g.rotation.set(s.pitch, s.yaw, s.roll * 0.9 + Math.sin(time * 1.1 + i * 3) * 0.05, 'YXZ');
      }
    });

    // Where would a drop land right now, and what is burning there?
    const hit = predictImpact(s, wind.x, wind.y, ground, path, dropDown);
    const window = (spec.dropRadius * 6 + 40) * (terrain.real ? 1.6 : 1);
    const inRing = sim.massNear(hit.x, hit.z, FOOTPRINT).mass, near = sim.massNear(hit.x, hit.z, window);
    const aim = Math.min(1, inRing / 6.5);
    aimUniforms.uAim.value += (aim - aimUniforms.uAim.value) * Math.min(1, dt * 12);
    // Near the ground the pilot is scooping or lifting someone out; the drop ring steps back.
    aimUniforms.uReady.value = live && live.payloadLitres > 0 ? Math.max(0, Math.min(1, (agl - 14) / 34)) : 0;
    aimUniforms.uTint.value.set(vision === 'ir' ? '#ffffff' : '#5ef2ff');
    const pulse = 1 + 0.05 * Math.sin(time * 7) * aim, camDist = camera.position.distanceTo(rig.tmp.set(hit.x, hit.y, hit.z));
    ring.drape(hit.x, hit.z, FOOTPRINT * pulse, FOOTPRINT * pulse + Math.max(1.3, camDist * 0.007), ground);

    // Release
    rig.dropCooldown -= dt;
    // A Blitz tank is always filling, so there it waits for a whole load instead of dribbling.
    if (k.has(' ') && rig.dropCooldown <= 0 && live && live.payloadLitres > (blitz ? live.dropLitres * FULL_LOAD : 0)) {
      rig.dropCooldown = 0.6;
      const kind = fleet.drone.suppressant;
      const sortie = [drone.id, ...wings].map((id, from) => ({ d: st.drones.find((q) => q.id === id), from })).filter(({ d }) => d && d.payloadLitres > 0);
      const count = Math.max(70, Math.round((world.quality.particles * 0.075) / Math.sqrt(sortie.length)));
      /** One press, one result: the whole sortie's knockdown, judged on the lead's aim. */
      const pull = { left: sortie.length, mw: 0, quality: 0, out: false };
      const debits = new Map<string, number>();
      for (const { d, from } of sortie) {
        const litres = Math.min(d!.payloadLitres, d!.dropLitres);
        debits.set(d!.id, litres);
        const salvo = world.releaseSalvo({
          count, litresEach: litres / count, kind,
          onSettled: (v) => {
            const target = sim.massNear(v.x, v.z, window), quality = target.id ? Math.min(1, (v.hot / v.landed) * 1.3) : 0;
            // The lead's aim keeps the streak going; every drop in it hits up to 40% harder.
            const was = useTelemetry.getState().streak, streak = from > 0 ? was : quality > 0.45 ? was + 1 : 0;
            if (target.id) pull.mw += useGame.getState().tacticalDrop(target.id, litres, (0.4 + 0.8 * quality) * (1 + 0.1 * Math.min(4, Math.max(0, streak - 1))));
            pull.out ||= !!useGame.getState().fires.find((f) => f.id === target.id)?.extinguished;
            fx.punch = Math.max(fx.punch, quality * 0.8);
            rig.trauma = Math.min(1, rig.trauma + quality * 0.35);
            if (from === 0) {
              pull.quality = quality;
              pilot.rumble(quality, 260);
              useTelemetry.getState().set({ streak });
            }
            if (--pull.left > 0) return;
            if (blitz) useGame.getState().scoreDrop(pull.mw, useTelemetry.getState().streak);
            useTelemetry.getState().set({ lastDropKnockdownMW: pull.mw, lastDropQuality: pull.quality, lastDropOut: pull.out, lastDropAt: performance.now() });
            audio.current?.hit(pull.out ? 1 : pull.quality);
          },
        });
        rig.emitters.push({ salvo, left: count, total: count, from });
      }
      // Debit at release so the gauge reacts to the button, not the splash.
      useGame.setState((g) => ({ drones: g.drones.map((d) => (debits.has(d.id) ? { ...d, payloadLitres: Math.max(0, d.payloadLitres - debits.get(d.id)!) } : d)) }));
      audio.current?.release();
      pilot.rumble(0.45, 140);
      s.vy += 5; // the frame jumps as the weight leaves
      rig.trauma = Math.min(1, rig.trauma + 0.22);
    }
    const tint = fleet.drone.suppressant === 'retardant' ? [0.72, 0.09, 0.08] : fleet.drone.suppressant === 'foam' ? [0.95, 0.97, 1] : [0.62, 0.78, 0.88];
    for (const e of rig.emitters) {
      const n = Math.min(e.left, Math.ceil((e.total / 0.42) * dt));
      const p = e.from === 0 ? rig.tmp.set(s.x, s.y - 4, s.z) : rig.tmp.copy(rig.wing[e.from - 1] ?? rig.cam).setY((rig.wing[e.from - 1]?.y ?? s.y) - 4);
      const v = releaseVelocity(s, dropDown);
      for (let i = 0; i < n; i++) {
        const back = Math.random() * dt, j = () => (Math.random() - 0.5) * 2;
        const ok = pool.spawn(Kind.Drop, p.x - s.vx * back + j() * 1.6, p.y + j(), p.z - s.vz * back + j() * 1.6, v[0] + j() * (2 + Math.random() * 6), v[1] + j() * 6, v[2] + j() * (2 + Math.random() * 6), 0.35 + Math.random() ** 2 * 1.3, 20 + Math.random() * 0.999, tint[0], tint[1], tint[2], e.salvo);
        // Pool full: land it unseen so the physics and the credit stay right.
        if (!ok) world.land(e.salvo, hit.x + j() * 18, hit.z + j() * 18);
        else if (i % 4 === 0) pool.spawn(Kind.Mist, p.x, p.y - 2, p.z, v[0] * 0.7 + j() * 7, v[1] * 0.5, v[2] * 0.7 + j() * 7, 2.2 + Math.random() * 3, 0.8 + Math.random() * 1.1, tint[0], tint[1], tint[2], Math.random());
      }
      e.left -= n;
    }
    rig.emitters = rig.emitters.filter((e) => e.left > 0);

    // Refill: skim the river, or hover at the truck on real maps.
    const overWater = !world.real && Math.abs(riverDistance(s.x, s.z, world.seed)) < RIVER_HALF_WIDTH + 12;
    const overPad = !!pad && Math.hypot(s.x - pad.x, s.z - pad.z) < 55;
    const scooping = (overWater ? agl < SCOOP_ALTITUDE : overPad && agl < 45) && load < 1;
    if (scooping) st.refillTactical(SCOOP_RATE * dt);

    // The intake hose trails back with speed, and throws up a wake where it bites.
    rig.hose += ((overWater && load < 1 && agl < SCOOP_ALTITUDE + 9 ? 1 : 0) - rig.hose) * Math.min(1, dt * 5);
    hose.visible = rig.hose > 0.04;
    if (hose.visible) {
      const down = rig.tmp.set(-s.vx * TRAIL, ground(s.x, s.z) - 0.6 - (s.y - 2.4), -s.vz * TRAIL);
      hose.material = vehicleMaterial(vision);
      hose.position.set(s.x, s.y - 2.4, s.z);
      hose.scale.set(1, down.length() * rig.hose, 1);
      hose.quaternion.setFromUnitVectors(DOWN, down.normalize());
    }
    if (scooping && overWater) rig.spray += dt * pool.capacity * (0.08 + 0.1 * Math.min(1, speed / 25));
    for (; rig.spray > 1; rig.spray--) {
      const wake = Math.min(1, speed / 14), a = Math.random() * 6.283, out = 3 + Math.random() * 8, side = Math.random() < 0.5 ? -1 : 1;
      // Hovering it boils up in a ring; at speed it fans out to both sides.
      const vx = Math.cos(a) * out * (1 - wake) + (-rig.fwd.z * side * out + s.vx * 0.5) * wake, vz = Math.sin(a) * out * (1 - wake) + (rig.fwd.x * side * out + s.vz * 0.5) * wake;
      const x = s.x - s.vx * TRAIL + (Math.random() - 0.5) * 2, z = s.z - s.vz * TRAIL + (Math.random() - 0.5) * 2, y = ground(s.x, s.z) + 0.3;
      pool.spawn(Kind.Spray, x, y, z, vx, 3 + Math.random() ** 2 * (11 + 5 * wake), vz, 0.05 + Math.random() ** 3 * 0.2, 0.5 + Math.random() * 0.8, 0.9, 0.95, 1, 0);
    }

    // Rotor wash: rings on water, dust on land.
    const washTo = Math.max(0, 1 - agl / 34);
    rig.wash += (washTo - rig.wash) * Math.min(1, dt * 4);
    wash.set(s.x, s.z, rig.wash);
    rig.dust += overWater ? 0 : dt * rig.wash * 26;
    for (; rig.dust > 1; rig.dust--) {
      const a = Math.random() * 6.283, r = 5 + Math.random() * 9, sp = 9 + Math.random() * 12;
      // At speed it is a wake: it peels off behind, not over the aircraft.
      const tail = Math.min(1, speed / 25) * (12 + Math.random() * 14);
      const x = s.x + Math.cos(a) * r - rig.fwd.x * tail, z = s.z + Math.sin(a) * r - rig.fwd.z * tail;
      pool.spawn(Kind.Dust, x, ground(x, z) + 1, z, Math.cos(a) * sp + s.vx * 0.3, 1.5, Math.sin(a) * sp + s.vz * 0.3, 1.2 + Math.random() * 2, 0.5 + Math.random() * 0.6, 0.5, 0.42, 0.33, Math.random());
    }

    // Survivors. A Blitz pilot has no time to hover: flying through the green smoke is the pick-up.
    let nearCiv = false;
    if (flying && agl < (blitz ? BLITZ.rescueHeight : 30)) {
      for (const c of civilians) {
        if (c.rescued || Math.hypot(c.x - s.x, c.z - s.z) >= 40) continue;
        nearCiv = !blitz;
        if (blitz || k.has('r')) {
          rig.rescueHold += dt;
          if (blitz || rig.rescueHold > 1.5) {
            rig.rescueHold = 0;
            c.rescued = true; // at once: the next frame may come before the state does
            setCivilians((cs) => cs.map((x) => (x.id === c.id ? { ...x, rescued: true } : x)));
            st.rescueCivilian();
            audio.current?.rescued();
          }
        }
        break;
      }
    }
    if (!nearCiv || !k.has('r')) rig.rescueHold = 0;

    // A fire just went out: slow down, circle it, and let the ground steam.
    const out = new Set(st.fires.filter((f) => f.extinguished).map((f) => f.id));
    for (const id of out) {
      if (!rig.out || rig.out.has(id)) continue;
      audio.current?.fireOut();
      const f = sim.fronts.find((q) => q.id === id);
      if (!f || Math.hypot(f.x - s.x, f.z - s.z) > f.radius + 900) continue;
      // Slow motion would only cost a Blitz pilot time, so there it waits for the last fire.
      if (!blitz || out.size === st.fires.length) rig.hero = HERO;
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * 6.283, r = f.radius * Math.sqrt(Math.random()), x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
        pool.spawn(Kind.Steam, x, ground(x, z) + 3, z, wind.x * 0.4, 9 + Math.random() * 12, wind.y * 0.4, 12 + Math.random() * 14, 4 + Math.random() * 4, 0.86, 0.85, 0.83, Math.random());
      }
    }
    rig.out = out;

    updateCamera(camera as PerspectiveCamera, rig, s, { mode: rig.hero > 0.35 || blitz?.phase === 'won' || blitz?.phase === 'lost' ? 'cinema' : mode.current, speed: speed / topSpeed, heat, time, dt: Math.min(dtRaw, 0.05), ground, back: terrain.real ? 60 : blitz ? 52 : 44, front: sim.fronts.find((f) => f.id === near.id), impact: hit });
    fx.scan.set(s.x, s.y, s.z);
    if (beacon.el) placeBeacon(beacon.el, camera as PerspectiveCamera, size, s, sim.fronts, ground, rig.tmp, rig.hero > 0 || !flying);

    if (blitz) {
      // Three pips and GO, a pip for each of the last ten seconds, and the whistle.
      const { phase, clock: left } = blitz, beat = phase === 'ready' ? Math.ceil((left / BLITZ.countdown) * 3) : phase === 'live' && left < 10 ? Math.ceil(left) : 0;
      if (beat && beat !== rig.beat) audio.current?.cue('pip');
      else if (phase !== rig.phase && phase === 'live') audio.current?.cue('go');
      else if (phase !== rig.phase && phase === 'lost') audio.current?.cue('over');
      Object.assign(rig, { beat, phase });
    }

    // HUD at 15 Hz: smooth to read, and React stays out of the frame loop.
    if (time < rig.nextHud) return;
    rig.nextHud = time + 1 / 15;
    const water = nearestRefill(world, s, pad);
    let loud = 0;
    for (const f of sim.fronts) loud = Math.max(loud, Math.min(1, f.mass / 90) / (1 + (Math.max(0, Math.hypot(f.x - s.x, f.z - s.z, agl) - f.radius) / 170) ** 2));
    audio.current?.update({ speed: Math.min(1, speed / spec.maxSpeed), load, climb: s.vy / 20, fire: loud, scooping }, !st.paused && useTelemetry.getState().sound);
    useTelemetry.getState().set({
      altitude: agl,
      airspeed: speed * 3.6,
      heading: ((Math.atan2(rig.fwd.x, -rig.fwd.z) * 180) / Math.PI + 360) % 360,
      targetFireId: near.id ?? nearestFire(fires, s.x, s.z),
      targetDistance: Math.min(...sim.fronts.filter((f) => f.mass > 1).map((f) => Math.max(0, Math.hypot(f.x - s.x, f.z - s.z) - f.radius))),
      reticleLocked: near.mass > 1.5,
      aim,
      scooping,
      overWater: overWater || overPad,
      waterBearing: water.bearing,
      waterDistance: water.distance,
      nearCivilian: nearCiv,
      ...(world.real ? { mapStatus: holding ? 'loading' as const : 'ready' as const } : null),
      civiliansRemaining: civilians.filter((c) => !c.rescued).length,
      x: s.x,
      z: s.z,
    });
  });

  return (
    <>
      <group ref={(g) => { bodies.current[0] = g; }}>
        <group scale={DRONE_SCALE}>
          <DroneModel country={drone.country} vision={vision} />
        </group>
      </group>
      {wings.map((id, i) => (
        <group key={id} ref={(g) => { bodies.current[i + 1] = g; }}>
          <group scale={DRONE_SCALE}>
            <DroneModel country={drone.country} vision={vision} />
          </group>
        </group>
      ))}
      <primitive object={hose} />
      {pad && <ResupplyPad x={pad.x} z={pad.z} country={drone.country} vision={vision} />}
    </>
  );
}

function ResupplyPad({ x, z, country, vision }: { x: number; z: number; country: DroneUnit['country']; vision: VisionMode }) {
  const world = useWorld();
  const g = useRef<Group>(null);
  useFrame(() => g.current?.position.set(x, world.field.at(x, z), z));
  return (
    <group ref={g} scale={9}>
      <CarrierModel country={country} vision={vision} selected />
    </group>
  );
}

const nearestFire = (fires: LocalFire[], x: number, z: number) => [...fires].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]?.fire.id ?? null;

/** Closest place to refill, as a bearing from the nose (deg, + right) and a distance. */
function nearestRefill(world: World, s: FlightState, pad: { x: number; z: number } | null) {
  let tx = s.x, tz = s.z;
  if (pad) {
    tx = pad.x;
    tz = pad.z;
  } else {
    // Walk down the river's distance field; its gradient is the way to the channel.
    for (let i = 0; i < 3; i++) {
      const d = riverDistance(tx, tz, world.seed), gx = (riverDistance(tx + 5, tz, world.seed) - d) / 5, gz = (riverDistance(tx, tz + 5, world.seed) - d) / 5, l = Math.hypot(gx, gz) || 1;
      tx -= (gx / l) * d;
      tz -= (gz / l) * d;
    }
  }
  const a = Math.atan2(tx - s.x, tz - s.z) - s.yaw;
  return { bearing: (-Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI, distance: Math.hypot(tx - s.x, tz - s.z) };
}

interface CameraRig { cam: Vector3; look: Vector3; fwd: Vector3; tmp: Vector3; trauma: number; orbit: number; side: number }

function updateCamera(camera: PerspectiveCamera, rig: CameraRig, s: FlightState, o: { mode: CameraMode; speed: number; heat: number; time: number; dt: number; ground: (x: number, z: number) => number; back: number; front?: { x: number; z: number }; impact: { x: number; y: number; z: number } }) {
  const { fwd } = rig, { back } = o;
  let stiff = 5.2, fov = 63 + Math.min(1.8, o.speed) * 7;
  if (o.mode !== 'cinema') {
    rig.side = s.yaw + Math.PI;
    rig.orbit = 0;
  }
  if (o.mode === 'chase') {
    // Swings wide in turns and drops back under boost, so speed reads.
    const swing = -s.yawRate * 7;
    // Drops in behind the drone near the ground, which keeps the water or a survivor in view and makes low flying feel fast.
    const high = Math.max(0, Math.min(1, (s.y - o.ground(s.x, s.z) - 15) / 45));
    rig.tmp.set(s.x - fwd.x * back * (1 + o.speed * 0.1) - fwd.z * swing, s.y + back * (0.17 + 0.19 * high), s.z - fwd.z * back * (1 + o.speed * 0.1) + fwd.x * swing);
  } else if (o.mode === 'cinema') {
    // Sways around the drone on the side away from the fire, so the front always fills the background.
    rig.orbit += o.dt * 0.3;
    const dx = o.front ? s.x - o.front.x : 0, dz = o.front ? s.z - o.front.z : 0;
    if (Math.hypot(dx, dz) > 120) {
      const turn = Math.atan2(dx, dz) - rig.side;
      rig.side += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-1.2 * o.dt));
    }
    const a = rig.side + Math.sin(rig.orbit) * 0.75;
    rig.tmp.set(s.x + Math.sin(a) * back * 0.95, s.y + back * (0.2 + 0.12 * Math.sin(rig.orbit * 0.7)), s.z + Math.cos(a) * back * 0.95);
    fov = 44;
    stiff = 3;
  } else {
    rig.tmp.set(s.x + fwd.x * 8, s.y - 3, s.z + fwd.z * 8);
    fov = 74;
    stiff = 40;
  }
  // Held upright a phone sees a third of the width; open the lens so the front still fits.
  if (camera.aspect < 0.72) fov = Math.min(84, (Math.atan((Math.tan((fov * Math.PI) / 360) * 0.72) / camera.aspect) * 360) / Math.PI);
  // Move with the drone, then ease the offset: no rubber-banding at speed, at any frame rate.
  rig.cam.x += s.vx * o.dt;
  rig.cam.y += s.vy * o.dt;
  rig.cam.z += s.vz * o.dt;
  rig.cam.lerp(rig.tmp, 1 - Math.exp(-stiff * o.dt));
  rig.cam.y = Math.max(rig.cam.y, o.ground(rig.cam.x, rig.cam.z) + 4);

  if (o.mode === 'cinema') rig.tmp.set(s.x + (o.front ? (o.front.x - s.x) * 0.06 : 0), s.y, s.z + (o.front ? (o.front.z - s.z) * 0.06 : 0));
  else {
    // Tip the camera so the impact ring rides in the lower third, but never lose the horizon.
    const down = Math.atan2(rig.cam.y - o.impact.y, Math.max(20, Math.hypot(o.impact.x - rig.cam.x, o.impact.z - rig.cam.z)));
    const pitch = Math.max(0.1, Math.min(o.mode === 'nose' ? 0.7 : 0.5, down - (camera.fov * Math.PI) / 360 * 0.42));
    rig.tmp.set(rig.cam.x + fwd.x * 140, rig.cam.y - Math.tan(pitch) * 140, rig.cam.z + fwd.z * 140);
  }
  rig.look.x += s.vx * o.dt;
  rig.look.y += s.vy * o.dt;
  rig.look.z += s.vz * o.dt;
  rig.look.lerp(rig.tmp, 1 - Math.exp(-5 * o.dt));

  rig.trauma = Math.max(0, rig.trauma - o.dt * 1.5);
  const shake = Math.min(1, rig.trauma * rig.trauma + o.heat * 0.22) * 2.4, t = o.time * 21;
  camera.position.set(rig.cam.x + Math.sin(t * 1.1) * shake, rig.cam.y + Math.sin(t * 1.37 + 2) * shake, rig.cam.z + Math.sin(t * 0.93 + 4) * shake);
  camera.lookAt(rig.look);
  camera.rotateZ(-s.roll * (o.mode === 'nose' ? 0.8 : 0.16) + Math.sin(t * 0.8) * shake * 0.006);
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * (1 - Math.exp(-3 * o.dt));
    camera.updateProjectionMatrix();
  }
}

/** Points at the nearest burning front when none is in view: pinned over it from afar, or to the edge of the screen on the side to turn to. */
function placeBeacon(el: HTMLDivElement, camera: PerspectiveCamera, size: { width: number; height: number }, s: FlightState, fronts: World['sim']['fronts'], ground: (x: number, z: number) => number, v: Vector3, hide: boolean) {
  let best: (typeof fronts)[number] | null = null, dist = Infinity;
  for (const f of fronts) {
    const d = Math.hypot(f.x - s.x, f.z - s.z) - f.radius;
    if (f.mass <= 1) continue;
    if (d < dist) [best, dist] = [f, d];
    // A fire already close and on screen needs no pointing out.
    v.set(f.x, ground(f.x, f.z) + 30, f.z).applyMatrix4(camera.matrixWorldInverse);
    if (d < 500 && v.z < 0 && Math.abs(v.applyMatrix4(camera.projectionMatrix).x) < 0.85) hide = true;
  }
  if (!best || hide) return void (el.style.opacity = '0');
  v.set(best.x, ground(best.x, best.z) + 90, best.z).applyMatrix4(camera.matrixWorldInverse);
  const behind = v.z > 0;
  v.applyMatrix4(camera.projectionMatrix);
  let x = behind ? -v.x : v.x, y = behind ? -1 : v.y;
  const off = behind || Math.abs(x) > 0.9 || Math.abs(y) > 0.74;
  el.style.opacity = '1';
  if (off) [x, y] = behind ? [Math.sign(x || 1) * 0.9, 0] : [Math.max(-0.9, Math.min(0.9, x)), Math.max(-0.4, Math.min(0.74, y))];
  el.style.transform = `translate(${((x + 1) / 2) * size.width}px, ${((1 - y) / 2) * size.height}px)`;
  el.dataset.side = !off || Math.abs(x) < 0.9 ? '' : x > 0 ? 'right' : 'left';
  const label = dist > 999 ? `${(dist / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(dist / 10) * 10)} m`;
  if (el.lastElementChild!.textContent !== label) el.lastElementChild!.textContent = label;
}

const RADAR_RANGE = 1000;

/** Nose-up picture of the fire grid around the drone: burn scar, flame front, wet and coated ground, water, people. */
function paintRadar(ctx: CanvasRenderingContext2D, size: number, world: World, s: FlightState, fires: LocalFire[], structures: LocalStructure[], civilians: Civilian[], pad: { x: number; z: number } | null) {
  const { sim, seed, real } = world, N = 72, px = size / N, tex = sim.tex;
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw), half = size / 2, k = half / RADAR_RANGE;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, half - 1, 0, 7);
  ctx.clip();
  ctx.fillStyle = 'rgba(8,16,20,0.72)';
  ctx.fillRect(0, 0, size, size);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = ((i + 0.5) / N - 0.5) * 2 * RADAR_RANGE, f = (0.5 - (j + 0.5) / N) * 2 * RADAR_RANGE;
      const x = s.x + sin * f - cos * r, z = s.z + cos * f + sin * r, c = sim.index(x, z);
      let col = '';
      if (c >= 0) {
        const o = c * 4;
        if (tex[o] > 40) col = tex[o] > 130 ? '#ffd27a' : '#ff6a1f';
        else if (tex[o + 3] > 70) col = '#d8485a';
        else if (tex[o + 2] > 60) col = '#3f9fd0';
        else if (tex[o + 1] > 90) col = '#3a1d14';
      }
      if (!col && !real && Math.abs(riverDistance(x, z, seed)) < RIVER_HALF_WIDTH) col = '#1f6f9c';
      if (col) {
        ctx.fillStyle = col;
        ctx.fillRect(i * px, j * px, px + 0.6, px + 0.6);
      }
    }
  const plot = (x: number, z: number): [number, number] => {
    const dx = x - s.x, dz = z - s.z, f = dx * sin + dz * cos, r = -dx * cos + dz * sin;
    const l = Math.hypot(f, r), c = l > RADAR_RANGE * 0.93 ? (RADAR_RANGE * 0.93) / l : 1;
    return [half + r * k * c, half - f * k * c];
  };
  const dot = (x: number, z: number, colour: string, w: number, square = false) => {
    const [a, b] = plot(x, z);
    ctx.fillStyle = colour;
    ctx.beginPath();
    if (square) ctx.rect(a - w, b - w, w * 2, w * 2);
    else ctx.arc(a, b, w, 0, 7);
    ctx.fill();
  };
  for (const f of world.sim.fronts) if (f.mass > 1 && fires.some((q) => q.fire.id === f.id) && Math.hypot(f.x - s.x, f.z - s.z) > RADAR_RANGE) dot(f.x, f.z, '#ff6a1f', 3.5);
  for (const b of structures) dot(b.x, b.z, '#ffd54f', 3.2, true);
  for (const c of civilians) if (!c.rescued) dot(c.x, c.z, '#7dffb3', 2.6);
  if (pad) dot(pad.x, pad.z, '#5ef2ff', 4, true);
  ctx.strokeStyle = 'rgba(94,242,255,0.28)';
  for (const q of [0.33, 0.66]) {
    ctx.beginPath();
    ctx.arc(half, half, half * q, 0, 7);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(half, half - 7);
  ctx.lineTo(half + 5, half + 6);
  ctx.lineTo(half, half + 3);
  ctx.lineTo(half - 5, half + 6);
  ctx.fill();
  ctx.restore();
}
