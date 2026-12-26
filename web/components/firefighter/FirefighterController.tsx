'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, type Group, type Mesh, type PerspectiveCamera, type PointLight, Vector3 } from 'three';
import type { CountryCode } from '@/lib/config/fleets';
import { BLITZ } from '@/lib/engine/blitz';
import { aimJet, AREA, ENGINE, FIREFIGHTERS, FOOT, type FootSite, outside, UNIT } from '@/lib/engine/firefighter';
import { GamepadInput } from '@/lib/gamepad';
import { HOSE_END, KITS, NOZZLE_TIP } from '@/lib/render/firefighter';
import { Kind } from '@/lib/sim/particles';
import { Rope } from '@/lib/sim/rope';
import { HOME } from '@/lib/sim/structure';
import { touchStick } from '@/lib/touchStick';
import { useViewAudio } from '@/lib/useViewAudio';
import { useGame, type VisionMode } from '@/store/gameStore';
import { beacon, radar, useTelemetry } from '@/store/telemetryStore';
import { CarrierModel } from '@/components/models/CarrierModel';
import { FirefighterModel, restPose } from '@/components/models/FirefighterModel';
import type { PipelineFx } from '@/components/render/Pipeline';
import type { Civilian } from '@/components/tactical/Civilians';
import { AIM, paintRadar, placeBeacon } from '@/components/tactical/DroneController';
import type { LocalFire } from '@/components/tactical/useLocalPlacements';
import { useGroundRing } from '@/components/world/GroundRing';
import { crash } from '@/components/world/Homes';
import { useWorld, type World } from '@/components/world/World';
import { Hose } from './Hose';

const KEYS = new Set(['w', 'a', 's', 'd', 'shift', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const NO_KEYS: ReadonlySet<string> = new Set();
/** Over the right shoulder: behind, beside and above the feet. */
const VIEW = { back: 25, side: 5.5, up: 15 };
/** Particles a second in the jet; each carries its share of the litres. */
const JET_RATE = 125;
/** Without a mouse the nozzle finds the nearest flames inside this half-angle of straight ahead. */
const ASSIST = 0.62;
const RADAR_RANGE = 230;
/** A wall that lands this close knocks them over. */
const WALL_REACH = 15;
/** Seconds of slow motion when the last fire goes out. */
const HERO = 2.6;
const TRUCK_SCALE = 9;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

const SHADOW = /* glsl */ `
varying vec2 vUv;
void main() { float d = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.0, 0.0, 0.0, 0.55 * smoothstep(1.0, 0.15, d)); }`;
const SHADOW_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

/**
 * The firefighter on foot. WASD or a stick runs, Shift sprints, the mouse or an assisted aim points the
 * nozzle, holding the button (or Space) sprays. Water is real particles that wet the cells of the fire grid
 * they land on, the line loses pressure while it runs, and standing among flames cooks the suit.
 */
export function FirefighterController({ site, country, fires, civilians, setCivilians, vision, fx }: {
  site: FootSite;
  country: CountryCode;
  fires: LocalFire[];
  civilians: Civilian[];
  setCivilians: (fn: (c: Civilian[]) => Civilian[]) => void;
  vision: VisionMode;
  fx: PipelineFx;
}) {
  const world = useWorld();
  const { camera, size, gl } = useThree();
  const stats = FIREFIGHTERS[country];
  const body = useRef<Group>(null), arms = useRef<Group>(null), blob = useRef<Mesh>(null), glow = useRef<PointLight>(null), flood = useRef<PointLight>(null);
  const pose = useRef(restPose());
  const keys = useRef(new Set<string>());
  const mouse = useRef({ x: 0, y: 0, over: false, held: false, movedAt: -1e9, leads: false });
  const audio = useViewAudio();
  const pilot = useMemo(() => new GamepadInput(), []);

  const ground = useMemo(() => (x: number, z: number) => world.field.at(x, z), [world]);
  const outlet = useMemo(() => {
    const { x, z, yaw } = site.engine;
    return new Vector3(x - Math.sin(yaw) * ENGINE.d * 0.46, ground(x, z) + 4.5, z - Math.cos(yaw) * ENGINE.d * 0.46);
  }, [site, ground]);
  const rig = useMemo(() => {
    const { x, z, yaw } = site.start;
    return {
      x, z, vx: 0, vz: 0, yaw, face: yaw, turn: 0, cam: new Vector3(), look: new Vector3(), started: false, trauma: 0, orbit: 0,
      aim: new Vector3(x + Math.sin(yaw) * 60, 0, z + Math.cos(yaw) * 60), muzzle: new Vector3(), hand: new Vector3(), v: new Vector3(), v2: new Vector3(),
      pressure: 1, spent: false, heat: 0, stagger: 0, jet: 0, salvo: 0, landed: 0, hot: 0, steps: 0, breath: 0, hero: 0, onFlame: 0,
      base: {} as Record<string, number>, out: null as Set<string> | null, nextReport: 0, nextHud: 0, beat: 0, phase: '', lift: 1.5, homes: '',
    };
  }, [site]);
  const rope = useMemo(() => {
    const r = new Rope(AREA * 2 + 60, 64, ground, 0.4), { x, z } = site.start;
    r.lay(outlet, new Vector3(x, ground(x, z) + 4, z));
    return r;
  }, [site, ground, outlet]);

  /** Water is lit by the sky; at night the engine's scene light has to do it. */
  const shine = useMemo(() => {
    const { sunColor: s, zenith: n, haze: h } = world.atmosphere, light = (s.r + s.g + s.b) * 0.043 + (n.r + n.g + n.b) * 0.15 + (h.r + h.g + h.b) * 0.133;
    return Math.max(1, Math.min(6, 0.62 / light));
  }, [world]);

  const aimUniforms = useMemo(() => ({ uAim: { value: 0 }, uReady: { value: 0 }, uTime: world.uniforms.uTime, uTint: { value: new Color('#5ef2ff') } }), [world]);
  const ring = useGroundRing(AIM, aimUniforms, false);
  useEffect(() => {
    world.overlay.add(ring.mesh);
    return () => void world.overlay.remove(ring.mesh);
  }, [world, ring]);
  useEffect(() => () => void ((world.uniforms.uEye.value as { w: number }).w = 0), [world]);

  useEffect(() => {
    const held = keys.current, m = mouse.current, el = gl.domElement;
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (KEYS.has(k)) {
        e.preventDefault();
        held.add(k);
        // Someone who sprays from the keyboard and leaves the mouse alone gets the assisted aim.
        if (k === 'arrowleft' || k === 'arrowright' || (k === ' ' && !e.repeat && performance.now() - m.movedAt > 2500)) m.leads = false;
      }
      if (!e.repeat && (k === 'escape' || k === 'tab')) {
        e.preventDefault();
        if (useGame.getState().blitz?.phase === 'live') useGame.getState().togglePause();
      }
    };
    const up = (e: KeyboardEvent) => held.delete(e.key.toLowerCase());
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = el.getBoundingClientRect();
      Object.assign(m, { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2, over: true, movedAt: performance.now(), leads: true });
    };
    const press = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      move(e);
      m.held = true;
    };
    const lift = () => void (m.held = false);
    const leave = () => void (m.over = false);
    // Losing focus mid-press would otherwise leave the water running.
    const blur = () => {
      held.clear();
      lift();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    window.addEventListener('pointerup', lift);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      window.removeEventListener('pointerup', lift);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', press);
      el.removeEventListener('pointerleave', leave);
    };
  }, [gl]);

  useEffect(() => {
    radar.paint = (ctx, px) => paintRadar(ctx, px, world, rig, fires, site.houses, civilians, site.engine, RADAR_RANGE);
    return () => {
      radar.paint = null;
    };
  }, [world, rig, fires, site, civilians]);

  // Houses coming down are heard, felt and, underneath one, suffered.
  useEffect(() => {
    for (const h of world.homes) h.onBreak = (kind, x, y, z, size) => {
      crash(world, kind, x, y, z, size);
      const d = Math.hypot(x - rig.x, z - rig.z), near = 1 / (1 + (d / 70) ** 2);
      if (kind === 'glass') return audio.current?.glass(near);
      audio.current?.collapse(kind === 'smash' ? 0.1 : size, near);
      if (kind === 'smash' || kind === 'wall') return;
      rig.trauma = Math.max(rig.trauma, Math.min(1, near * (0.45 + size * 0.75)));
      pilot.rumble(near * size, 260);
      if (kind === 'thud' && d < WALL_REACH) Object.assign(rig, { stagger: 1, vx: ((rig.x - x) / (d || 1)) * 60, vz: ((rig.z - z) / (d || 1)) * 60 });
    };
    return () => {
      for (const h of world.homes) h.onBreak = () => {};
    };
  }, [world, rig, audio, pilot]);

  useFrame(({ clock }, dtRaw) => {
    const st = useGame.getState(), { blitz } = st, { sim, pool, wind } = world, time = clock.elapsedTime;
    if (!blitz) return;
    const live = blitz.phase === 'live', over = blitz.phase === 'won' || blitz.phase === 'lost', m = mouse.current, p = pose.current, k = live ? keys.current : NO_KEYS;
    if (!st.paused) rig.hero = Math.max(0, rig.hero - dtRaw);
    world.pace = 1 - 0.7 * Math.min(1, rig.hero / 0.7);
    const real = st.paused ? 0 : Math.min(dtRaw, 0.05), dt = real * world.pace;

    // Move. With a mouse the sideways keys step sideways; without one they mostly turn.
    pilot.poll();
    if (pilot.look || pilot.turn || pilot.throttle || touchStick.throttle || touchStick.turn || touchStick.look) m.leads = false;
    const side = live ? (k.has('a') ? 1 : 0) - (k.has('d') ? 1 : 0) || pilot.turn || touchStick.turn : 0;
    const ahead = live ? (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) || pilot.throttle || touchStick.throttle : 0;
    const edge = m.leads && m.over && live ? -Math.sign(m.x) * (Math.max(0, Math.abs(m.x) - 0.3) / 0.7) ** 1.4 * 2.6 : 0;
    const swing = (k.has('arrowleft') ? 1 : 0) - (k.has('arrowright') ? 1 : 0) || (live ? pilot.look : 0);
    const turn = swing * 2.4 + edge + side * (m.leads ? 0.45 : pilot.look ? 0 : 1.75);
    rig.turn += (turn - rig.turn) * ease(12, dt);
    rig.yaw += rig.turn * dt + (live ? touchStick.look : 0);
    touchStick.look = 0;
    const sin = Math.sin(rig.yaw), cos = Math.cos(rig.yaw), across = side * (m.leads || pilot.look ? 1 : 0.5), len = Math.hypot(ahead, across) || 1, push = Math.min(1, len);

    rig.stagger = Math.max(0, rig.stagger - dt / FOOT.stagger);
    const wants = live && rig.stagger === 0 && (k.has(' ') || m.held);
    if (rig.pressure <= 0 && !rig.spent) {
      rig.spent = true;
      audio.current?.spent();
    } else if (rig.pressure >= FOOT.restart) rig.spent = false;
    const spray = wants && !rig.spent;
    rig.pressure = Math.max(0, Math.min(1, rig.pressure + (spray ? -dt / FOOT.drain : dt / FOOT.recover)));
    const sprint = !spray && (k.has('shift') || touchStick.boost);
    const pace = (sprint ? FOOT.sprint : FOOT.run) * stats.speed * (spray ? FOOT.sprayPace : 1) * push * (rig.stagger > 0 ? 0 : 1);
    const tx = ((sin * ahead + cos * across) / len) * pace, tz = ((cos * ahead - sin * across) / len) * pace, grip = ease(rig.stagger > 0 ? 2.5 : 11, dt);
    rig.vx += (tx - rig.vx) * grip;
    rig.vz += (tz - rig.vz) * grip;
    let x = rig.x + rig.vx * dt, z = rig.z + rig.vz * dt;
    for (const h of world.homes) {
      if (h.distance(x, z) > 60) continue;
      h.bump(x, z, rig.vx, rig.vz);
      [x, z] = outside(h.solid, x, z, 2.6) ?? [x, z];
    }
    [x, z] = outside({ ...site.engine, ...ENGINE }, x, z, 2.6) ?? [x, z];
    for (const t of world.trunks) {
      const d = Math.hypot(x - t.x, z - t.z), r = t.r + 1.8;
      if (d < r && d > 0) [x, z] = [t.x + ((x - t.x) / d) * r, t.z + ((z - t.z) / d) * r];
    }
    const reach = Math.hypot(x, z), limit = AREA + 12;
    if (reach > limit) [x, z] = [(x / reach) * limit, (z / reach) * limit];
    if (dt > 0) [rig.vx, rig.vz] = [(x - rig.x) / dt, (z - rig.z) / dt];
    rig.x = x;
    rig.z = z;
    const y = ground(x, z), speed = Math.hypot(rig.vx, rig.vz);

    // Aim: under the cursor, or at the nearest flames ahead.
    const range = FOOT.range * stats.range, want = rig.v;
    const seen = m.leads && live ? underCursor(camera as PerspectiveCamera, m, world, want) : assisted(world, rig, range, want);
    const dx = want.x - x, dz = want.z - z, far = Math.hypot(dx, dz) || 1, keep = Math.min(Math.max(far, 9), range) / far;
    // Up a wall, as long as the water gets that far.
    const lift = keep < 1 ? 1.5 : Math.max(1.5, want.y - ground(want.x, want.z)), follow = ease(m.leads ? 26 : seen ? 7 : 4, dt);
    want.set(x + dx * keep, 0, z + dz * keep);
    if (rig.started) rig.aim.lerp(want, follow);
    else rig.aim.copy(want);
    rig.lift += (lift - rig.lift) * follow;
    rig.aim.y = ground(rig.aim.x, rig.aim.z) + rig.lift;
    const target = rig.lift > 3 ? world.homes.find((h) => h.distance(rig.aim.x, rig.aim.z) < 3) : undefined;

    // Water.
    if (arms.current) {
      arms.current.updateWorldMatrix(true, false);
      rig.muzzle.set(...NOZZLE_TIP).applyMatrix4(arms.current.matrixWorld);
      rig.hand.set(...HOSE_END).applyMatrix4(arms.current.matrixWorld);
    } else rig.muzzle.set(x, y + 5, z);
    const [jx, jy, jz] = aimJet(rig.aim.x - rig.muzzle.x, rig.aim.y - rig.muzzle.y, rig.aim.z - rig.muzzle.z, wind.x, wind.y), jet = Math.hypot(jx, jy, jz);
    if (!world.salvos.has(rig.salvo)) {
      rig.salvo = world.releaseSalvo({ count: Infinity, litresEach: (FOOT.flow * stats.flow) / JET_RATE, kind: stats.foam ? 'foam' : 'water', jet: true });
      rig.landed = rig.hot = 0;
    }
    if (spray) {
      // The last of the line comes out weaker.
      rig.jet += dt * JET_RATE * Math.min(1, 0.45 + rig.pressure * 2.2);
      for (; rig.jet > 1; rig.jet--) {
        const back = Math.random() * dt, j = () => (Math.random() + Math.random() - 1) * jet * 0.03, tint = stats.foam ? 0.97 * shine : 0.8 * shine;
        if (!pool.spawn(Kind.Drop, rig.muzzle.x + jx * back, rig.muzzle.y + jy * back, rig.muzzle.z + jz * back, jx + j() + rig.vx * 0.3, jy + j(), jz + j() + rig.vz * 0.3, 0.3 + Math.random() * 0.35, 8 + Math.random() * 0.999, tint * 0.92, tint, tint * 1.08, rig.salvo)) world.land(rig.salvo, rig.aim.x + j(), rig.aim.z + j(), rig.aim.y, target);
        if (Math.random() < 0.3) pool.spawn(Kind.Mist, rig.muzzle.x + jx * 0.02, rig.muzzle.y + jy * 0.02, rig.muzzle.z + jz * 0.02, jx * 0.55 + j() * 2, jy * 0.55 + j(), jz * 0.55 + j() * 2, 0.7 + Math.random(), 0.5 + Math.random() * 0.5, tint * 0.92, tint, tint * 1.08, Math.random());
      }
      rig.trauma = Math.max(rig.trauma, 0.16);
    }

    // Heat, from flames within arm's length and a bit.
    let near = sim.massNear(x, z, FOOT.heatRadius).mass;
    for (const h of world.homes) near += h.fire * 7 * Math.max(0, 1 - h.distance(x, z) / FOOT.heatRadius);
    const scorch = live ? Math.min(1.4, Math.max(0, near - 1.2) / FOOT.heatMass) : 0;
    rig.heat = scorch > 0 && rig.stagger === 0 ? rig.heat + (scorch * dt) / (FOOT.heatSeconds * stats.suit) : Math.max(0, rig.heat - dt / FOOT.coolSeconds);
    if (rig.heat >= 1) {
      Object.assign(rig, { heat: 0.35, stagger: 1, trauma: 1, vx: -Math.sin(rig.face) * 62, vz: -Math.cos(rig.face) * 62 });
      fx.punch = 0.8;
      st.overheat();
      audio.current?.overheat();
      pilot.rumble(1, 400);
      useTelemetry.getState().set({ burntAt: performance.now() });
    }

    // Survivors: getting to them is all it takes.
    for (const c of civilians) {
      if (!live || c.rescued || Math.hypot(c.x - x, c.z - z) > FOOT.rescueReach) continue;
      c.rescued = true; // at once: the next frame may come before the state does
      setCivilians((cs) => cs.map((q) => (q.id === c.id ? { ...q, rescued: true } : q)));
      st.rescueCivilian();
      audio.current?.rescued();
    }

    // The fire grid is the truth here: tell the store what is left of each fire and where the water went.
    if (blitz.phase === 'ready') for (const f of sim.fronts) rig.base[f.id] = f.mass;
    if (live && time >= rig.nextReport) {
      rig.nextReport = time + 0.1;
      const s = world.salvos.get(rig.salvo)!, n = s.landed - rig.landed, onFlame = Math.min(n, (s.hot - rig.hot) * 1.3), left: Record<string, number> = {};
      Object.assign(rig, { landed: s.landed, hot: s.hot });
      for (const f of sim.fronts) left[f.id] = f.mass / (rig.base[f.id] ||= Math.max(1, f.mass));
      rig.onFlame += ((n ? onFlame / n : 0) - rig.onFlame) * 0.5;
      st.hose(left, n * s.litresEach, onFlame * s.litresEach);
    }
    const homes = world.homes.map((h) => h.state), now = homes.join();
    if (now !== rig.homes) {
      if (live && homes.some((h, i) => h === 'saved' && blitz.homes[i] === 'burning')) {
        audio.current?.rescued();
        pilot.rumble(0.5, 200);
        Object.assign(rig, { pressure: 1, spent: false });
      }
      rig.homes = now;
      st.setHomes(homes);
    }
    // The job is done: the crew behind takes care of what is still burning.
    if (blitz.phase === 'won') for (const h of world.homes) if (h.fire > 0) h.douse(h.site.x, h.base, h.site.z, (HOME.litres * dt) / 1.2);
    const out = new Set(st.fires.filter((f) => f.extinguished).map((f) => f.id));
    for (const id of out) {
      if (!rig.out || rig.out.has(id)) continue;
      audio.current?.fireOut();
      pilot.rumble(0.7, 220);
      Object.assign(rig, { pressure: 1, spent: false });
      if (out.size === st.fires.length) rig.hero = HERO;
      const f = sim.fronts.find((q) => q.id === id)!;
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * 6.283, r = f.radius * Math.sqrt(Math.random()), px = f.x + Math.cos(a) * r, pz = f.z + Math.sin(a) * r;
        pool.spawn(Kind.Steam, px, ground(px, pz) + 1, pz, wind.x * 0.3, 7 + Math.random() * 9, wind.y * 0.3, 4 + Math.random() * 6, 2.5 + Math.random() * 2.5, 0.86, 0.85, 0.83, Math.random());
      }
    }
    rig.out = out;

    // Body: turned to the target while spraying, otherwise to where it runs.
    const heading = spray || rig.stagger > 0 ? Math.atan2(rig.aim.x - x, rig.aim.z - z) : speed > 5 ? Math.atan2(rig.vx, rig.vz) : rig.yaw;
    rig.face += wrap(heading - rig.face) * ease(spray ? 16 : 10, dt);
    const drift = speed > 3 ? wrap(Math.atan2(rig.vx, rig.vz) - rig.face) : 0, backwards = Math.abs(drift) > 1.75;
    p.stride += speed * 0.27 * dt * (backwards ? -1 : 1);
    p.effort += (Math.min(1, speed / (FOOT.run * 1.15)) - p.effort) * ease(9, dt);
    p.legs += (Math.max(-1.1, Math.min(1.1, backwards ? wrap(drift + Math.PI) : drift)) - p.legs) * ease(9, dt);
    p.pitch += ((spray ? Math.asin(jy / jet) : -0.25) - p.pitch) * ease(12, dt);
    p.lean += ((spray ? 0.14 : 0) - p.lean) * ease(8, dt);
    p.stagger = rig.stagger;
    if (body.current) {
      body.current.position.set(x, y, z);
      body.current.rotation.y = rig.face;
    }
    if (blob.current) blob.current.position.set(x, y + 0.45, z);
    rope.pull(outlet, rig.hand.lengthSq() ? rig.hand : rig.v2.set(x, y + 3, z));
    if (glow.current) {
      const f = nearestFront(world, x, z), d = f ? Math.max(1, Math.hypot(f.x - x, f.z - z) - f.radius * 0.6) : 1;
      if (f) glow.current.position.set(x + ((f.x - x) / (d + f.radius)) * 16, y + 9, z + ((f.z - z) / (d + f.radius)) * 16);
      glow.current.intensity = f ? (260 * Math.min(1, f.mass / 14) * (0.8 + 0.2 * Math.sin(time * 17) * Math.sin(time * 7.3))) / (1 + (d / 45) ** 2) : 0;
    }

    flood.current?.position.set(x - Math.sin(rig.yaw + 0.7) * 13, y + 17, z - Math.cos(rig.yaw + 0.7) * 13);

    // Aim ring.
    const lit = Math.max(sim.massNear(rig.aim.x, rig.aim.z, 11).mass, (target?.fire ?? 0) * 3);
    aimUniforms.uAim.value += (Math.min(1, lit / 1.6) - aimUniforms.uAim.value) * ease(12, real);
    aimUniforms.uReady.value = live ? 0.9 : 0;
    ring.drape(rig.aim.x, rig.aim.z, 6.5, 6.5 + Math.max(0.5, camera.position.distanceTo(rig.aim) * 0.008), target ? () => rig.aim.y : ground, 0.8);

    // Steps and breathing.
    const step = Math.floor(p.stride / Math.PI);
    if (step !== rig.steps && speed > 9) audio.current?.footstep();
    rig.steps = step;
    const effort = Math.min(1, rig.heat + (sprint ? 0.5 : p.effort * 0.25)), was = Math.floor(rig.breath);
    rig.breath += dt * (0.7 + effort * 1.7);
    if (Math.floor(rig.breath) !== was) audio.current?.breath(Math.floor(rig.breath) % 2 === 1, effort);

    view(camera as PerspectiveCamera, rig, { y, dt: real, time, world, site, ground, swoop: blitz.phase === 'ready' ? blitz.clock / BLITZ.countdown : 0, cinema: over || rig.hero > 0.35, cursor: m.leads && live && m.over ? m.x : 0, sprint: speed / FOOT.sprint });
    (world.uniforms.uEye.value as { set: (...v: number[]) => void }).set(x, y + 5, z, 9);
    fx.scan.set(x, y + 5, z);
    if (beacon.el) placeBeacon(beacon.el, camera as PerspectiveCamera, size, rig, sim.fronts, ground, rig.v, !live, 140, UNIT);

    // Three pips and GO, a pip for each of the last ten seconds, and the whistle.
    const { phase, clock: seconds } = blitz, beat = phase === 'ready' ? Math.ceil((seconds / BLITZ.countdown) * 3) : live && seconds < 10 ? Math.ceil(seconds) : 0;
    if (beat && beat !== rig.beat) audio.current?.cue('pip');
    else if (phase !== rig.phase && live) audio.current?.cue('go');
    else if (phase !== rig.phase && phase === 'lost') audio.current?.cue('over');
    Object.assign(rig, { beat, phase });

    if (time < rig.nextHud) return;
    rig.nextHud = time + 1 / 15;
    let loud = 0;
    for (const f of sim.fronts) loud = Math.max(loud, Math.min(1, f.mass / 24) / (1 + (Math.max(0, Math.hypot(f.x - x, f.z - z) - f.radius) / 60) ** 2));
    for (const h of world.homes) loud = Math.max(loud, h.fire / (1 + (Math.max(0, h.distance(x, z)) / 60) ** 2));
    audio.current?.update({ speed: 0, load: 0, climb: 0, fire: loud, scooping: spray, onFoot: true }, !st.paused && useTelemetry.getState().sound);
    useTelemetry.getState().set({
      heading: ((Math.atan2(sin, -cos) * 180) / Math.PI + 360) % 360,
      airspeed: speed, aim: aimUniforms.uAim.value, scooping: spray, pressure: rig.pressure, spent: rig.spent, heat: rig.heat, lastDropQuality: rig.onFlame,
      civiliansRemaining: civilians.filter((c) => !c.rescued).length, x, z,
    });
  });

  return (
    <>
      <group ref={body}><group scale={UNIT}><FirefighterModel country={country} pose={pose} vision={vision} arms={arms} /></group></group>
      <mesh ref={blob} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[8.5, 8.5]} />
        <shaderMaterial vertexShader={SHADOW_VERT} fragmentShader={SHADOW} transparent depthWrite={false} />
      </mesh>
      <pointLight ref={glow} color="#ff8a3c" distance={120} decay={1.3} intensity={0} />
      {/* The scene light of the fire engine: without it a firefighter against the flames is only an outline. */}
      <pointLight ref={flood} color="#ffe2c2" distance={70} decay={1.2} intensity={110} />
      <Hose rope={rope} color={KITS[country].hose} />
      <Engine site={site} country={country} vision={vision} y={ground(site.engine.x, site.engine.z)} />
    </>
  );
}

function Engine({ site, country, vision, y }: { site: FootSite; country: CountryCode; vision: VisionMode; y: number }) {
  const g = useRef<Group>(null);
  useEffect(() => g.current?.traverse((o) => void (o.castShadow = true)), []);
  return (
    <group ref={g} position={[site.engine.x, y, site.engine.z]} rotation={[0, site.engine.yaw, 0]} scale={TRUCK_SCALE}>
      <CarrierModel country={country} vision={vision} ring={false} />
    </group>
  );
}

function nearestFront(world: World, x: number, z: number) {
  let best: { x: number; z: number; radius: number; mass: number } | null = null, dist = Infinity;
  for (const f of [...world.sim.fronts, ...world.homes.map((h) => ({ x: h.site.x, z: h.site.z, radius: h.site.d / 2, mass: h.fire * 16 }))]) {
    const d = Math.hypot(f.x - x, f.z - z) - f.radius;
    if (f.mass > 1 && d < dist) [best, dist] = [f, d];
  }
  return best;
}

/** What the cursor points at: the ground, a house, or the flames standing in front of it. True when it is fire. */
function underCursor(camera: PerspectiveCamera, m: { x: number; y: number }, world: World, out: Vector3): boolean {
  const { field, sim, homes } = world, from = camera.position;
  const dir = out.set(m.x, m.y, 0.5).unproject(camera).sub(from).normalize(), dx = dir.x, dy = dir.y, dz = dir.z;
  for (let t = 14; t < 260; t += 3) {
    const x = from.x + dx * t, y = from.y + dy * t, z = from.z + dz * t, h = y - field.at(x, z), burn = h < 14 ? sim.burnAt(x, z) : 0, home = homes.find((b) => b.holds(x, y, z));
    if (home) {
      out.set(x, y, z);
      return home.fire > 0;
    }
    if (h > 0 && (burn < 0.12 || h > 4 + burn * 14)) continue;
    out.set(x, field.at(x, z), z);
    return burn >= 0.12;
  }
  out.set(from.x + dx * 260, 0, from.z + dz * 260); // out of reach, so its height does not matter
  return false;
}

/** The flames to deal with first: close by, and close to straight ahead. Falls back to open ground in front. */
function assisted(world: World, s: { x: number; z: number; yaw: number; aim: Vector3 }, range: number, out: Vector3): boolean {
  let best = Infinity;
  world.sim.forEachBurning((x, z, burn) => {
    if (burn < 0.12) return;
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    if (d > range + 6) return;
    const off = Math.abs(wrap(Math.atan2(dx, dz) - s.yaw));
    if (off > ASSIST && d > 26) return;
    // Stays on a spot until it is out, rather than hopping between two just as good.
    const cost = d * (1 + off * 1.6) - burn * 14 + Math.min(24, Math.hypot(x - s.aim.x, z - s.aim.z)) * 0.5;
    // Water does not go through walls.
    if (cost < best && !world.homes.some((h) => h.blocks(s.x, s.z, x, z))) {
      best = cost;
      out.set(x, world.field.at(x, z), z);
    }
  });
  // A house that can still be saved counts as one big fire.
  for (const h of world.homes) {
    if (h.state !== 'burning') continue;
    const [x, y, z] = h.wall(s.x, s.z), dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), off = Math.abs(wrap(Math.atan2(dx, dz) - s.yaw));
    if (d > range || off > ASSIST) continue;
    const cost = d * (1 + off * 1.6) - 14 + Math.min(24, Math.hypot(x - s.aim.x, z - s.aim.z)) * 0.5;
    if (cost < best) {
      best = cost;
      out.set(x, y, z);
    }
  }
  if (best === Infinity) out.set(s.x + Math.sin(s.yaw) * 62, world.field.at(s.x + Math.sin(s.yaw) * 62, s.z + Math.cos(s.yaw) * 62), s.z + Math.cos(s.yaw) * 62);
  return best < Infinity;
}

interface Rig { x: number; z: number; vx: number; vz: number; yaw: number; cam: Vector3; look: Vector3; v: Vector3; started: boolean; trauma: number; orbit: number; heat: number }

/** Over the shoulder; swoops down into place during the countdown, circles once the round is over, and never goes through a wall. */
function view(camera: PerspectiveCamera, rig: Rig, o: { y: number; dt: number; time: number; world: World; site: FootSite; ground: (x: number, z: number) => number; swoop: number; cinema: boolean; cursor: number; sprint: number }) {
  const { x, z, v } = rig, { y, dt, ground } = o, narrow = Math.min(1, camera.aspect), e = o.swoop * o.swoop * (3 - 2 * o.swoop);
  let back = VIEW.back + e * 95, up = VIEW.up + e * 52, side = VIEW.side * narrow * (1 - e), a = rig.yaw, fov = 60 + o.sprint * 7;
  if (o.cinema) {
    rig.orbit += dt * 0.35;
    a += Math.sin(rig.orbit) * 1.9;
    [back, up, side, fov] = [27, 8, 0, 46];
  } else rig.orbit = 0;
  const sin = Math.sin(a), cos = Math.cos(a), head = y + 7.5;
  // Pull in until nothing solid stands between the lens and the firefighter.
  let reach = 1;
  const boxes = [...o.world.homes.map((h) => ({ ...h.solid, top: h.top })), { ...o.site.engine, ...ENGINE, top: ground(o.site.engine.x, o.site.engine.z) + ENGINE.h * 1.3 }];
  for (let t = 0.2; t <= 1; t += 0.1) {
    const px = x + (-sin * back - cos * side) * t, pz = z + (-cos * back + sin * side) * t, py = head + (y + up - head) * t;
    if (boxes.some((b) => py < b.top && outside(b, px, pz, 1.5))) {
      reach = Math.max(0.15, t - 0.15);
      break;
    }
  }
  v.set(x + (-sin * back - cos * side) * reach, head + (y + up - head) * reach + (1 - reach) * 3, z + (-cos * back + sin * side) * reach);
  rig.cam.x += rig.vx * dt;
  rig.cam.z += rig.vz * dt;
  if (rig.started) rig.cam.lerp(v, ease(o.cinema ? 2.6 : 11, dt));
  else rig.cam.copy(v);
  rig.cam.y = Math.max(rig.cam.y, ground(rig.cam.x, rig.cam.z) + 2.5);
  if (o.cinema) v.set(x, y + 6, z);
  else v.set(x + sin * 60 - cos * (side + o.cursor * 10), ground(x + sin * 60, z + cos * 60) * 0.5 + y * 0.5 + 4 - e * 8, z + cos * 60 + sin * (side + o.cursor * 10));
  rig.look.x += rig.vx * dt;
  rig.look.z += rig.vz * dt;
  if (rig.started) rig.look.lerp(v, ease(o.cinema ? 3 : 12, dt));
  else rig.look.copy(v);
  rig.started = true;

  rig.trauma = Math.max(0, rig.trauma - dt * 1.6);
  const shake = Math.min(1, rig.trauma ** 2 + rig.heat * 0.03) * 1.3, t = o.time * 23;
  camera.position.set(rig.cam.x + Math.sin(t * 1.1) * shake, rig.cam.y + Math.sin(t * 1.37 + 2) * shake, rig.cam.z + Math.sin(t * 0.93 + 4) * shake);
  camera.lookAt(rig.look);
  // Held upright a phone sees a third of the width; open the lens so the fire still fits.
  if (camera.aspect < 0.72) fov = Math.min(80, (Math.atan((Math.tan((fov * Math.PI) / 360) * 0.72) / camera.aspect) * 360) / Math.PI);
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * ease(4, dt);
    camera.updateProjectionMatrix();
  }
}
