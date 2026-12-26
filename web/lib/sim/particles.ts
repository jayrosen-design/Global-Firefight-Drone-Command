/**
 * One pool for every loose particle: suppressant, spray, steam, embers, dust.
 * Structure-of-arrays with swap removal, so the live particles are always a dense
 * prefix that uploads straight into instanced attributes.
 */
import type { FlightState } from './flight';

export const enum Kind {
  /** Suppressant body: ballistic, breaks up into slower and slower droplets. */
  Drop,
  /** Fine spray torn off the falling body or a splash. */
  Mist,
  /** Hot water vapour where suppressant meets fire. */
  Steam,
  /** Glowing firebrand riding the convection column. */
  Ember,
  /** Rotor downwash lifting dust off the land. */
  Dust,
  /** Water thrown up by the intake hose: small, heavy, falls straight back. */
  Spray,
}

/** Gameplay gravity: brisk enough that aiming feels immediate from 150 m. */
export const DROP_GRAVITY = 27;
const RELEASE_DOWN = 18;

/** Terminal velocity of the falling mass after `age` seconds: a tight slug at first, a rain curtain later. */
const terminal = (age: number, scatter: number) => 46 + 64 * Math.exp(-age * (0.35 + scatter * 0.7));

export class ParticlePool {
  count = 0;
  /** x, y, z, size */
  readonly pos: Float32Array;
  /** vx, vy, vz, normalised age */
  readonly vel: Float32Array;
  /** r, g, b, kind */
  readonly col: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array;
  /** Per-kind scalar: salvo id for drops, random phase otherwise. */
  readonly data: Float32Array;

  constructor(readonly capacity: number) {
    this.pos = new Float32Array(capacity * 4);
    this.vel = new Float32Array(capacity * 4);
    this.col = new Float32Array(capacity * 4);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.data = new Float32Array(capacity);
  }

  /** Returns false when full: effects thin out instead of stalling the frame. */
  spawn(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number, data: number): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++, o = i * 4;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z; this.pos[o + 3] = size;
    this.vel[o] = vx; this.vel[o + 1] = vy; this.vel[o + 2] = vz; this.vel[o + 3] = 0;
    this.col[o] = r; this.col[o + 1] = g; this.col[o + 2] = b; this.col[o + 3] = kind;
    this.age[i] = 0;
    this.life[i] = life;
    this.data[i] = data;
    return true;
  }

  private remove(i: number) {
    const j = --this.count;
    if (i === j) return;
    const a = i * 4, b = j * 4;
    for (let c = 0; c < 4; c++) {
      this.pos[a + c] = this.pos[b + c];
      this.vel[a + c] = this.vel[b + c];
      this.col[a + c] = this.col[b + c];
    }
    this.age[i] = this.age[j];
    this.life[i] = this.life[j];
    this.data[i] = this.data[j];
  }

  /** `ground` must be cheap (HeightField), and may answer with `y` itself for something solid in the way; `onLand` fires once per suppressant particle that reaches it. */
  update(dt: number, time: number, windX: number, windZ: number, ground: (x: number, z: number, y: number) => number, onLand: (x: number, y: number, z: number, salvo: number) => void) {
    const { pos, vel, col, age, life, data } = this;
    for (let i = this.count - 1; i >= 0; i--) {
      const o = i * 4;
      age[i] += dt;
      const q = age[i] / life[i];
      if (q >= 1) {
        this.remove(i);
        continue;
      }
      vel[o + 3] = q;
      const kind = col[o + 3];
      let vx = vel[o], vy = vel[o + 1], vz = vel[o + 2];
      const x = pos[o], y = pos[o + 1], z = pos[o + 2];
      if (kind === Kind.Drop) {
        const vt = terminal(age[i], life[i] % 1); // the fraction of `life` doubles as per-droplet scatter
        const rx = vx - windX, rz = vz - windZ;
        const k = (DROP_GRAVITY * Math.hypot(rx, vy, rz)) / (vt * vt);
        vx -= rx * k * dt;
        vy -= (DROP_GRAVITY + vy * k) * dt;
        vz -= rz * k * dt;
        pos[o + 3] += dt * 0.9;
      } else if (kind === Kind.Ember) {
        // Curling updraft: cheap analytic turbulence seeded by position and phase.
        const p = data[i] * 40;
        const lift = 15 * (1 - q) - 2.5;
        vx += ((windX * 1.15 + 9 * Math.sin(y * 0.055 + time * 1.7 + p)) - vx) * dt * 1.6;
        vz += ((windZ * 1.15 + 9 * Math.cos(y * 0.048 + time * 1.4 + p * 1.7)) - vz) * dt * 1.6;
        vy += (lift - vy) * dt * 1.4;
      } else if (kind === Kind.Steam) {
        vx += (windX - vx) * dt * 0.8;
        vz += (windZ - vz) * dt * 0.8;
        vy += (7 - vy) * dt * 0.7;
        pos[o + 3] += dt * 9 * (1 - q);
      } else if (kind === Kind.Mist) {
        const f = Math.min(1, dt * 1.7);
        vx += (windX - vx) * f;
        vz += (windZ - vz) * f;
        vy += (-5 - vy) * f;
        pos[o + 3] += dt * 6 * (1 - q);
      } else if (kind === Kind.Spray) {
        vx -= vx * dt * 0.6;
        vz -= vz * dt * 0.6;
        vy -= 22 * dt;
      } else {
        const f = Math.min(1, dt * 1.9);
        vx += (windX * 0.5 - vx) * f;
        vz += (windZ * 0.5 - vz) * f;
        vy += (0.8 - vy) * f;
        pos[o + 3] += dt * 8 * (1 - q);
      }
      const nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
      vel[o] = vx; vel[o + 1] = vy; vel[o + 2] = vz;
      pos[o] = nx; pos[o + 1] = ny; pos[o + 2] = nz;
      if (kind !== Kind.Drop) continue;
      const floor = ground(nx, nz, ny);
      if (ny <= floor) {
        onLand(nx, floor, nz, data[i]);
        this.remove(i);
      }
    }
  }
}

/** Velocity suppressant leaves the belly tank with. */
export function releaseVelocity(s: FlightState, down = RELEASE_DOWN): [number, number, number] {
  return [s.vx, s.vy * 0.5 - down, s.vz];
}

/** Where a drop released now will land, flown with the same physics as the real particles. */
export function predictImpact(s: FlightState, windX: number, windZ: number, ground: (x: number, z: number) => number, path?: Float32Array, down?: number): { x: number; y: number; z: number; t: number } {
  let [vx, vy, vz] = releaseVelocity(s, down);
  let { x, y, z } = s;
  const dt = 0.06;
  const n = path ? path.length / 3 : 0;
  let t = 0, k = 0;
  for (; t < 14; t += dt, k++) {
    if (path && k < n) path.set([x, y, z], k * 3);
    const vt = terminal(t, 0.5);
    const rx = vx - windX, rz = vz - windZ, d = (DROP_GRAVITY * Math.hypot(rx, vy, rz)) / (vt * vt);
    vx -= rx * d * dt;
    vy -= (DROP_GRAVITY + vy * d) * dt;
    vz -= rz * d * dt;
    x += vx * dt; y += vy * dt; z += vz * dt;
    if (y <= ground(x, z)) break;
  }
  y = ground(x, z);
  if (path) for (; k < n; k++) path.set([x, y, z], k * 3);
  return { x, y, z, t };
}
