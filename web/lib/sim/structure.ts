/**
 * A house on fire. Flames start at one spot and work through the building part by part: cladding burns away,
 * windows blow out, burnt roofing drops in, and once enough of the roof has gone the rest caves in and the walls
 * follow. Loose parts are rigid boxes that tumble, pile up and keep burning. Water knocks the fire down, and a
 * house that is put out before its roof goes stays standing.
 */
import type { HousePlan } from '@/lib/render/house';
import { Mat, PLINTH, Role } from '@/lib/render/house';

export type HomeState = 'intact' | 'burning' | 'saved' | 'lost';
export type Break = 'glass' | 'cave' | 'wall' | 'thud' | 'smash';
/** Where a break happened and how big it was, 0–1. */
export type OnBreak = (kind: Break, x: number, y: number, z: number, size: number) => void;

const enum Mode { Standing, Toppling, Loose, Resting, Gone }

export const HOME = {
  /** How fast flames travel through the building, units a second, and how much faster they climb. */
  travel: 3.1,
  climb: 0.45,
  /** Seconds for a fire indoors to grow to its full size, and litres of water to knock it down again. */
  grow: 7,
  litres: 1500,
  /** Share of the roofing that has to burn before the rest goes with it. */
  caveIn: 0.36,
  /** Seconds after that until the last wall falls. */
  wallsDown: 13,
  /** Wildfire within this distance of the walls, and how many seconds of a big one sets the house alight. */
  exposure: 34,
  resist: 9,
  /** Seconds the first house has been burning when a round opens. */
  headStart: 2,
} as const;

/** Rubble map: how high fallen parts are piled, over the footprint and a strip around it. */
const NX = 20;
const NZ = 16;
const PAD = 16;
const MAX_PILE = 6;

const GRAVITY = 34;
const TICK = 0.1;
const SUBSTEP = 1 / 60;
/** Seconds of full fire to char each material right through; 0 does not burn. */
const BURN: Record<Mat, number> = {
  [Mat.Siding]: 11, [Mat.Brick]: 0, [Mat.Plaster]: 19, [Mat.Timber]: 26, [Mat.Shingle]: 13, [Mat.Tile]: 21, [Mat.Iron]: 21, [Mat.Trim]: 9,
  [Mat.Glass]: 7, [Mat.Door]: 11, [Mat.Concrete]: 0, [Mat.Picket]: 7, [Mat.Boards]: 24, [Mat.Shutter]: 8,
};
/** These get sooty but never burn away. */
const HARD = new Set([Mat.Brick, Mat.Concrete]);
const FLAMELESS = new Set([Mat.Brick, Mat.Concrete, Mat.Glass]);

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ramp = (a: number, b: number, v: number) => clamp((v - a) / (b - a), 0, 1);

export interface Site { x: number; z: number; w: number; d: number; yaw: number }
interface Topple { ids: number[]; ax: number; ay: number; az: number; dx: number; dz: number; angle: number; speed: number; reach: number }

export class Structure {
  readonly n: number;
  /** World position and rotation of every part. */
  readonly pos: Float32Array;
  readonly rot: Float32Array;
  readonly half: Float32Array;
  /** 0 fresh, 1 charred through, more: eaten away. */
  readonly char: Float32Array;
  readonly flame: Float32Array;
  readonly wet: Float32Array;
  readonly mode: Uint8Array;
  /** Flame tongues to draw, rebuilt every tick: x, y, z, height, strength, seed. */
  readonly tongues: Float32Array;
  tongueCount = 0;
  state: HomeState = 'intact';
  /** 0–1: how hard it is burning. */
  fire = 0;
  /** Bumped when parts moved, and when their burn state changed. */
  moved = 0;
  burnt = 0;
  /** Height of whatever still stands, for the view and the water. */
  top: number;
  /** Floor level. */
  readonly base: number;
  /** What someone on foot bumps into: the walls and the veranda. */
  readonly solid: Site;
  onBreak: OnBreak = () => {};

  private readonly restPos: Float32Array;
  private readonly restRot: Float32Array;
  private readonly vel: Float32Array;
  private readonly spin: Float32Array;
  private readonly still: Float32Array;
  private readonly release: Float32Array;
  private readonly local: Float32Array;
  private readonly cos: number;
  private readonly sin: number;
  private topples: Topple[] = [];
  private readonly rubble = new Float32Array(NX * NZ);
  private origin = [0, 0, 0];
  private clock = 0;
  private acc = 0;
  private dry = 0;
  private exposed = 0;
  private caved = 0;
  private wallQueue: { set: number; at: number }[] = [];
  private rnd: number;

  constructor(readonly site: Site, readonly plan: HousePlan, readonly unit: number, private readonly ground: (x: number, z: number) => number, private readonly seed: number, maxTongues: number) {
    const { parts } = plan, n = (this.n = parts.length), c = (this.cos = Math.cos(site.yaw)), s = (this.sin = Math.sin(site.yaw));
    this.pos = new Float32Array(n * 3);
    this.rot = new Float32Array(n * 4);
    this.half = new Float32Array(n * 3);
    this.local = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.spin = new Float32Array(n * 3);
    this.char = new Float32Array(n);
    this.flame = new Float32Array(n);
    this.wet = new Float32Array(n);
    this.still = new Float32Array(n);
    this.release = new Float32Array(n);
    this.mode = new Uint8Array(n);
    this.tongues = new Float32Array(maxTongues * 6);
    this.base = ground(site.x, site.z) + PLINTH * unit;
    this.top = this.base + (plan.eaves + plan.ridge) * unit;
    const qy = Math.sin(site.yaw / 2), qw = Math.cos(site.yaw / 2);
    parts.forEach((p, i) => {
      const x = p.at.x * unit, z = p.at.z * unit, wx = site.x + c * x + s * z, wz = site.z - s * x + c * z;
      this.pos.set([wx, (p.role === Role.Yard ? ground(wx, wz) : this.base) + p.at.y * unit, wz], i * 3);
      const { x: a, y: b, z: d, w } = p.turn;
      this.rot.set([qw * a + qy * d, qw * b + qy * w, qw * d - qy * a, qw * w - qy * b], i * 4);
      this.half.set([(p.size[0] * unit) / 2, (p.size[1] * unit + Math.max(...p.rise) * unit) / 2, (p.size[2] * unit) / 2], i * 3);
      this.local.set([x, p.at.y * unit, z], i * 3);
    });
    const deep = plan.porch * unit;
    this.solid = { x: site.x + (s * deep) / 2, z: site.z + (c * deep) / 2, w: site.w, d: site.d + deep, yaw: site.yaw };
    this.restPos = this.pos.slice();
    this.restRot = this.rot.slice();
    this.rnd = seed;
  }

  /** As built, ready for another round. */
  reset() {
    this.pos.set(this.restPos);
    this.rot.set(this.restRot);
    for (const a of [this.vel, this.spin, this.char, this.flame, this.wet, this.still, this.release, this.mode, this.rubble]) a.fill(0);
    Object.assign(this, { state: 'intact', fire: 0, clock: 0, acc: 0, dry: 0, exposed: 0, caved: 0, tongueCount: 0, topples: [], wallQueue: [], rnd: this.seed, top: this.base + (this.plan.eaves + this.plan.ridge) * this.unit });
    this.moved++;
    this.burnt++;
  }

  private random() {
    this.rnd = (this.rnd * 1103515245 + 12345) & 0x7fffffff;
    return this.rnd / 0x7fffffff;
  }
  private toLocal(x: number, z: number): [number, number] {
    const dx = x - this.site.x, dz = z - this.site.z;
    return [this.cos * dx - this.sin * dz, this.sin * dx + this.cos * dz];
  }
  private toWorld(u: number, v: number): [number, number] {
    return [this.site.x + this.cos * u + this.sin * v, this.site.z - this.sin * u + this.cos * v];
  }

  /** Distance from the walls; negative inside. */
  distance(x: number, z: number): number {
    const [u, v] = this.toLocal(x, z), a = Math.abs(u) - this.site.w / 2, b = Math.abs(v) - this.site.d / 2;
    return Math.max(a, b) <= 0 ? Math.max(a, b) : Math.hypot(Math.max(a, 0), Math.max(b, 0));
  }

  /** The nearest spot on the walls to someone at (x, z), halfway up. */
  wall(x: number, z: number): [number, number, number] {
    const [u, v] = this.toLocal(x, z), { w, d } = this.site, [a, b] = this.toWorld(clamp(u, -w * 0.46, w * 0.46), clamp(v, -d / 2, d / 2));
    return [a, this.base + this.plan.eaves * this.unit * 0.55, b];
  }

  /** Do the walls stand between two points on the ground? A heap of rubble does not count. */
  blocks(x0: number, z0: number, x1: number, z1: number): boolean {
    if (this.top < this.base + this.unit * 1.5) return false;
    const a = this.toLocal(x0, z0), b = this.toLocal(x1, z1), half = [this.site.w / 2, this.site.d / 2];
    let from = 0, to = 1;
    for (let k = 0; k < 2; k++) {
      const step = b[k] - a[k] || 1e-6, p = (-half[k] - a[k]) / step, q = (half[k] - a[k]) / step;
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
    }
    return from < to;
  }

  /** Is this point in the building: under the roof while there is one, in the rubble after that? */
  holds(x: number, y: number, z: number): boolean {
    if (y > this.top || y < this.base - 6) return false;
    const [u, v] = this.toLocal(x, z);
    if (Math.abs(u) > this.site.w / 2 + 0.4 || Math.abs(v) > this.site.d / 2 + 0.4) return false;
    return this.caved > 0 || y < this.base + (this.plan.eaves + this.plan.ridge * (1 - Math.abs(v) / (this.site.d / 2))) * this.unit;
  }

  /** Sets it alight at the wall nearest to (x, z). `head` seconds of burning have already happened. */
  ignite(x: number, z: number, head = 0) {
    if (this.state !== 'intact') return;
    const [u, v] = this.toLocal(x, z), { w, d } = this.site;
    this.origin = [clamp(u, -w * 0.42, w * 0.42), 3, clamp(v, -d * 0.45, d * 0.45)];
    this.state = 'burning';
    this.fire = 0.12;
    for (let t = 0; t < head; t += TICK) this.tick();
  }

  /** Water on the building. Returns how much fire it met, 0–1. */
  douse(x: number, y: number, z: number, litres: number): number {
    const hot = this.fire;
    this.fire = Math.max(0, hot - litres / HOME.litres);
    this.dry = 0;
    // Wets whatever is close to where it landed; a handful of parts a drop is enough to cover a wall.
    for (let k = 0; k < 14; k++) {
      const i = Math.floor(Math.random() * this.n), o = i * 3;
      if (Math.hypot(this.pos[o] - x, this.pos[o + 1] - y, this.pos[o + 2] - z) < 15) this.wet[i] = Math.min(1, this.wet[i] + 0.25);
    }
    return hot;
  }

  /** Breaks fences and bins that someone runs into. */
  bump(x: number, z: number, vx: number, vz: number) {
    if (vx * vx + vz * vz < 200) return;
    this.plan.parts.forEach((p, i) => {
      if (p.role !== Role.Yard || p.mat === Mat.Concrete || this.mode[i] !== Mode.Standing) return;
      const o = i * 3;
      if (Math.abs(this.pos[o] - x) > 9 || Math.abs(this.pos[o + 2] - z) > 9) return;
      const [qx, qy, qz, qw] = this.rot.subarray(i * 4, i * 4 + 4), ax = 1 - 2 * (qy * qy + qz * qz), az = 2 * (qx * qz - qw * qy);
      const dx = x - this.pos[o], dz = z - this.pos[o + 2], along = clamp(dx * ax + dz * az, -this.half[o], this.half[o]);
      if (Math.hypot(dx - ax * along, dz - az * along) > 2.6 + this.half[o + 2]) return;
      this.loosen(i, vx * 0.9, 9 + Math.random() * 7, vz * 0.9, 7);
      this.onBreak('smash', this.pos[o], this.pos[o + 1], this.pos[o + 2], 0.3);
    });
  }

  private loosen(i: number, vx: number, vy: number, vz: number, tumble: number) {
    if (this.mode[i] === Mode.Gone || this.mode[i] === Mode.Loose) return;
    this.mode[i] = Mode.Loose;
    this.still[i] = 0;
    this.vel.set([vx, vy, vz], i * 3);
    this.spin.set([(this.random() - 0.5) * tumble, (this.random() - 0.5) * tumble * 0.6, (this.random() - 0.5) * tumble], i * 3);
  }

  /** `near`: how much wildfire burns close to the walls, and where it is closest. */
  update(dt: number, near: { mass: number; x: number; z: number }) {
    if (this.state === 'intact') {
      this.exposed = Math.max(0, this.exposed + (near.mass > 1.5 ? Math.min(1.4, near.mass / 16) : -0.15) * dt);
      if (this.exposed > HOME.resist) this.ignite(near.x, near.z);
    }
    this.acc = Math.min(this.acc + dt, TICK * 3);
    if (this.state !== 'intact') while (this.acc >= TICK) {
      this.acc -= TICK;
      this.tick();
    }
    this.fall(dt);
  }

  /** A tenth of a second of fire. */
  private tick() {
    const { parts } = this.plan, { char, flame, wet, mode, local, origin } = this;
    this.clock += TICK;
    this.dry += TICK;
    let fuel = 0, stock = 0, roof = 0, roofGone = 0;
    const front = this.clock * HOME.travel * (1 + this.clock * 0.02);
    for (let i = 0; i < this.n; i++) {
      const { mat, role } = parts[i], seconds = BURN[mat], o = i * 3;
      if (role === Role.Yard || mode[i] === Mode.Gone) continue;
      const d = Math.hypot(local[o] - origin[0], (local[o + 1] - origin[1]) * HOME.climb, local[o + 2] - origin[2]);
      const lit = ramp(0, 9, front - d);
      if (wet[i] > 0) wet[i] = Math.max(0, wet[i] - TICK * 0.05);
      if (lit > 0 && this.fire > 0) char[i] = Math.min(HARD.has(mat) ? 0.8 : 1.5, char[i] + (TICK * lit * this.fire * (1 - wet[i] * 0.8)) / (seconds || 22));
      const goal = FLAMELESS.has(mat) || role === Role.Base ? 0 : this.fire * lit * ramp(0.02, 0.14, char[i]) * (1 - 0.86 * ramp(0.85, 1.4, char[i])) * (1 - wet[i] * 0.7);
      flame[i] += (goal - flame[i]) * (goal > flame[i] ? 0.12 : 0.22);
      if (seconds && mat !== Mat.Glass && role !== Role.Base) {
        stock++;
        fuel += 1 - ramp(0.8, 1.35, char[i]);
      }
      if (role === Role.Roof) {
        roof++;
        if (mode[i] !== Mode.Standing || char[i] > 0.8) roofGone++;
      }
      if (mode[i] === Mode.Standing) this.weaken(i, mat, role);
    }
    // Grows while there is something left to burn, dies back to embers when there is not.
    const left = fuel / stock, goal = left > 0.3 ? 1 : left * 2.6;
    if (this.fire > 0 && this.dry > 0.7) this.fire += (goal > this.fire ? 1 / HOME.grow : -0.05) * TICK;
    this.fire = clamp(this.fire, 0, 1);
    if (this.fire < 0.03) {
      this.fire = 0;
      if (this.state === 'burning') this.state = 'saved';
    }
    if (!this.caved && this.state === 'burning' && roofGone / roof > HOME.caveIn) this.caveIn();
    for (let k = this.wallQueue.length - 1; k >= 0; k--) {
      // Put out in time, what still stands keeps standing.
      if (this.fire === 0) this.wallQueue.length = 0;
      else if (this.clock >= this.wallQueue[k].at) this.topple(this.wallQueue.splice(k, 1)[0].set);
    }
    if (this.caved && this.clock > this.caved + HOME.wallsDown * 0.6) this.top = this.base + this.unit * 0.7;
    this.light();
    this.burnt++;
  }

  /** One part that has burnt far enough lets go. */
  private weaken(i: number, mat: Mat, role: Role) {
    const c = this.char[i], o = i * 3;
    if (mat === Mat.Glass) {
      if (c < 0.42) return;
      this.mode[i] = Mode.Gone;
      this.moved++;
      return this.onBreak('glass', this.pos[o], this.pos[o + 1], this.pos[o + 2], 0.4);
    }
    if (role === Role.Roof) {
      // The covering sags between the rafters, then drops through.
      const sag = this.unit * 0.55 * ramp(0.3, 0.95, c) ** 2;
      if (sag > 0) {
        this.pos[o + 1] = this.restPos[o + 1] - sag;
        this.moved++;
      }
      if (c > 0.9 + 0.35 * hash(i)) this.loosen(i, 0, -2, 0, 1.6);
    } else if ((mat === Mat.Trim || mat === Mat.Shutter || mat === Mat.Door || role === Role.Porch) && c > 0.95 + 0.3 * hash(i)) {
      const [qx, qy, qz, qw] = this.rot.subarray(i * 4, i * 4 + 4), out = 3 + 4 * hash(i + 9);
      this.loosen(i, 2 * (qx * qz + qw * qy) * out, 0, (1 - 2 * (qx * qx + qy * qy)) * out, 1.5);
    }
  }

  /** The roof goes, rippling away from where the fire began, and the walls lose what held them together. */
  private caveIn() {
    const { parts } = this.plan, { local, origin, unit } = this;
    this.state = 'lost';
    this.caved = this.clock;
    this.top = this.base + this.plan.eaves * unit * 0.6;
    const sets = new Set<number>();
    let highest = -Infinity;
    parts.forEach((p, i) => (highest = p.role === Role.Chimney ? Math.max(highest, this.pos[i * 3 + 1]) : highest));
    parts.forEach((p, i) => {
      const o = i * 3, away = Math.hypot(local[o] - origin[0], local[o + 2] - origin[2]) / 75;
      if (p.role === Role.Roof || p.role === Role.Frame || p.role === Role.Porch) this.release[i] = this.clock + away + this.random() * 0.4 + (p.role === Role.Porch ? 1.5 + this.random() * 2 : p.role === Role.Frame ? 0.12 : 0);
      else if (p.role === Role.Chimney && this.pos[o + 1] > highest - unit * 1.1) this.release[i] = this.clock + 1.1 + this.random() * 0.5;
      if (p.set >= 0) sets.add(p.set);
    });
    for (const set of sets) {
      // Some of the walls never fall: a burnt-out house is not a flat one.
      const stays = this.random() < 0.2, side = set >> 3;
      if (!stays) this.wallQueue.push({ set, at: this.clock + 1.6 + side * 1.1 + this.random() * (HOME.wallsDown - 6) + (this.random() < 0.3 ? 3 : 0) });
    }
    this.onBreak('cave', this.site.x, this.base + this.plan.eaves * unit * 0.7, this.site.z, 1);
  }

  /** A stretch of wall hinges over at the floor, in one piece until it hits the ground. */
  private topple(set: number) {
    const { parts } = this.plan, all = parts.flatMap((p, i) => (p.set === set && this.mode[i] === Mode.Standing ? [i] : []));
    if (!all.length) return;
    // Broken off a little above the floor in places, so a jagged stub stays behind.
    const stub = this.random() < 0.55 ? this.unit * (0.6 + this.random() * 1.1) : 0;
    const ids = all.filter((i) => this.local[i * 3 + 1] > stub);
    if (!ids.length) return;
    const [qx, qy, qz, qw] = this.restRot.subarray(ids[0] * 4, ids[0] * 4 + 4), nx = 2 * (qx * qz + qw * qy), nz = 1 - 2 * (qx * qx + qy * qy), l = Math.hypot(nx, nz) || 1;
    const outward = this.random() < 0.55 ? 1 : -1, [px, , pz] = this.restPos.subarray(ids[0] * 3, ids[0] * 3 + 3);
    let reach = 0;
    for (const i of ids) {
      this.mode[i] = Mode.Toppling;
      reach = Math.max(reach, this.local[i * 3 + 1] + this.half[i * 3 + 1] - stub);
    }
    // No fire hanging in the air where a window used to be.
    parts.forEach((p, i) => p.set === set && this.mode[i] === Mode.Gone && (this.char[i] = 0));
    this.topples.push({ ids, ax: px, ay: this.base + stub, az: pz, dx: (nx / l) * outward, dz: (nz / l) * outward, angle: 0, speed: 0.22, reach });
    this.onBreak('wall', px, this.base + 4, pz, 0.35);
  }

  /** Height of whatever something can come to rest on. */
  private floor(x: number, z: number): number {
    const [u, v] = this.toLocal(x, z), { w, d } = this.site, g = this.ground(x, z);
    const inside = Math.abs(u) < w / 2 && Math.abs(v) < d / 2;
    const fx = clamp((u / (w + PAD * 2) + 0.5) * NX - 0.5, 0, NX - 1.001), fz = clamp((v / (d + PAD * 2) + 0.5) * NZ - 0.5, 0, NZ - 1.001), a = Math.floor(fx), b = Math.floor(fz), s = fx - a, t = fz - b, o = b * NX + a, r = this.rubble;
    return (inside ? Math.max(g, this.base) : g) + (r[o] * (1 - s) + r[o + 1] * s) * (1 - t) + (r[o + NX] * (1 - s) + r[o + NX + 1] * s) * t;
  }
  private pile(x: number, z: number, h: number) {
    const [u, v] = this.toLocal(x, z), { w, d } = this.site, a = Math.floor((u / (w + PAD * 2) + 0.5) * NX), b = Math.floor((v / (d + PAD * 2) + 0.5) * NZ);
    if (a < 0 || b < 0 || a >= NX || b >= NZ) return;
    this.rubble[b * NX + a] = Math.min(MAX_PILE, this.rubble[b * NX + a] + h);
  }

  /** Everything that is in the air or on its way over. */
  private fall(dt: number) {
    const { mode, release } = this;
    if (dt <= 0) return;
    let busy = false;
    if (this.caved && this.clock - this.caved < 8) for (let i = 0; i < this.n; i++) {
      if (!release[i] || this.clock < release[i] || mode[i] !== Mode.Standing) continue;
      const o = i * 3, [u, v] = this.toLocal(this.pos[o], this.pos[o + 2]), [ix, iz] = this.toWorld(u * 0.9, v * 0.8);
      this.loosen(i, (ix - this.pos[o]) * 0.8 + (this.random() - 0.5) * 3, -4 - this.random() * 5, (iz - this.pos[o + 2]) * 0.8 + (this.random() - 0.5) * 3, 1.8);
    }
    for (let k = this.topples.length - 1; k >= 0; k--) {
      const t = this.topples[k];
      busy = true;
      t.speed += ((GRAVITY * 1.4) / t.reach) * Math.sin(t.angle + 0.06) * dt;
      t.angle += t.speed * dt;
      const down = t.angle > 1.36;
      // Rotation about the foot of the wall, tipping towards (dx, dz).
      const wx = t.dz, wz = -t.dx, s = Math.sin(t.angle), c = Math.cos(t.angle), hs = Math.sin(t.angle / 2), hc = Math.cos(t.angle / 2), qx = wx * hs, qz = wz * hs;
      for (const i of t.ids) {
        const o = i * 3, q = i * 4, rx = this.restPos[o] - t.ax, ry = this.restPos[o + 1] - t.ay, rz = this.restPos[o + 2] - t.az, dot = rx * wx + rz * wz;
        // Rodrigues, with the axis level.
        const x = rx * c + -wz * ry * s + wx * dot * (1 - c), y = ry * c + (wz * rx - wx * rz) * s, z = rz * c + wx * ry * s + wz * dot * (1 - c);
        this.pos.set([t.ax + x, t.ay + y, t.az + z], o);
        const [a, b, d, w] = this.restRot.subarray(q, q + 4);
        this.rot.set([hc * a + qx * w - qz * b, hc * b + qz * a - qx * d, hc * d + qz * w + qx * b, hc * w - qx * a - qz * d], q);
        if (!down) continue;
        this.loosen(i, -wz * y * t.speed * 0.5, (wz * x - wx * z) * t.speed * 0.5, wx * y * t.speed * 0.5, 1.2);
      }
      if (down) {
        this.topples.splice(k, 1);
        this.onBreak('thud', t.ax + t.dx * t.reach * 0.6, t.ay, t.az + t.dz * t.reach * 0.6, clamp(t.ids.length / 24, 0.3, 1));
      }
    }
    const steps = Math.ceil(dt / SUBSTEP), h = dt / steps;
    for (let i = 0; i < this.n; i++) if (mode[i] === Mode.Loose) {
      busy = true;
      for (let k = 0; k < steps && mode[i] === Mode.Loose; k++) this.tumble(i, h);
    }
    if (busy) this.moved++;
  }

  /** One rigid box against the ground: gravity, a push and some friction at each corner that touches. */
  private tumble(i: number, h: number) {
    const { pos, rot, vel, spin, half } = this, o = i * 3, q = i * 4, hx = half[o], hy = half[o + 1], hz = half[o + 2];
    vel[o + 1] -= GRAVITY * h;
    pos[o] += vel[o] * h;
    pos[o + 1] += vel[o + 1] * h;
    pos[o + 2] += vel[o + 2] * h;
    let [x, y, z, w] = rot.subarray(q, q + 4);
    const sx = spin[o] * h * 0.5, sy = spin[o + 1] * h * 0.5, sz = spin[o + 2] * h * 0.5;
    [x, y, z, w] = [x + sx * w + sy * z - sz * y, y + sy * w + sz * x - sx * z, z + sz * w + sx * y - sy * x, w - sx * x - sy * y - sz * z];
    const l = 1 / Math.hypot(x, y, z, w);
    rot[q] = x *= l;
    rot[q + 1] = y *= l;
    rot[q + 2] = z *= l;
    rot[q + 3] = w *= l;
    const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - z * w), m02 = 2 * (x * z + y * w), m10 = 2 * (x * y + z * w), m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - x * w), m20 = 2 * (x * z - y * w), m21 = 2 * (y * z + x * w), m22 = 1 - 2 * (x * x + y * y);
    const ix = 3 / (hy * hy + hz * hz), iy = 3 / (hx * hx + hz * hz), iz = 3 / (hx * hx + hy * hy);
    let deep = 0, touching = 0;
    // Quick reject: nothing of it can reach the ground yet.
    const lowest = pos[o + 1] - Math.abs(m10) * hx - Math.abs(m11) * hy - Math.abs(m12) * hz;
    if (lowest > this.ground(pos[o], pos[o + 2]) + MAX_PILE + PLINTH * this.unit + 2) return;
    const level = this.floor(pos[o], pos[o + 2]), big = hx + hy + hz > 5;
    for (let c = 0; c < 8; c++) {
      const a = c & 1 ? hx : -hx, b = c & 2 ? hy : -hy, d = c & 4 ? hz : -hz;
      const rx = m00 * a + m01 * b + m02 * d, ry = m10 * a + m11 * b + m12 * d, rz = m20 * a + m21 * b + m22 * d;
      const under = (big ? this.floor(pos[o] + rx, pos[o + 2] + rz) : level) - (pos[o + 1] + ry);
      if (under <= 0) continue;
      touching++;
      deep = Math.max(deep, under);
      const vx = vel[o] + spin[o + 1] * rz - spin[o + 2] * ry, vy = vel[o + 1] + spin[o + 2] * rx - spin[o] * rz, vz = vel[o + 2] + spin[o] * ry - spin[o + 1] * rx;
      if (vy >= 0) continue;
      const slide = Math.hypot(vx, vz), push = (ax: number, ay: number, az: number, want: number, most: number) => {
        // Impulse along (ax, ay, az) at the corner, through the box's own inertia.
        const tx = ry * az - rz * ay, ty = rz * ax - rx * az, tz = rx * ay - ry * ax;
        const lx = (m00 * tx + m10 * ty + m20 * tz) * ix, ly = (m01 * tx + m11 * ty + m21 * tz) * iy, lz = (m02 * tx + m12 * ty + m22 * tz) * iz;
        const wx = m00 * lx + m01 * ly + m02 * lz, wy = m10 * lx + m11 * ly + m12 * lz, wz = m20 * lx + m21 * ly + m22 * lz;
        const j = Math.min(most, want / (1 + tx * wx + ty * wy + tz * wz));
        vel[o] += ax * j;
        vel[o + 1] += ay * j;
        vel[o + 2] += az * j;
        spin[o] += wx * j;
        spin[o + 1] += wy * j;
        spin[o + 2] += wz * j;
        return j;
      };
      const j = push(0, 1, 0, -vy * 1.18, Infinity);
      if (slide > 0.01) push(-vx / slide, 0, -vz / slide, slide, j * 0.6);
    }
    if (!touching) return;
    pos[o + 1] += Math.min(deep, 1.5) * 0.5;
    const k = Math.exp(-h * (touching > 2 ? 5 : 1.2));
    for (let a = 0; a < 3; a++) spin[o + a] *= k;
    vel[o] *= k;
    vel[o + 2] *= k;
    const energy = vel[o] ** 2 + vel[o + 1] ** 2 + vel[o + 2] ** 2 + (spin[o] ** 2 + spin[o + 1] ** 2 + spin[o + 2] ** 2) * 2;
    // Slow parts settle at once; one that keeps rocking on its edge is let off after a while.
    this.still[i] += energy < 9 ? h : h * 0.12;
    if (this.still[i] < 0.3) return;
    this.mode[i] = Mode.Resting;
    // What lies flat gives the next one something to land on.
    const tall = Math.abs(m10) * hx + Math.abs(m11) * hy + Math.abs(m12) * hz, run = Math.hypot(m00, m20) * hx;
    for (let s = -1; s <= 1; s++) this.pile(pos[o] + m00 * hx * 0.6 * s, pos[o + 2] + m20 * hx * 0.6 * s, Math.min(1.1, tall * 1.1) * (run > 4 || s === 0 ? 0.8 : 0));
  }

  /** Picks the parts whose flames are drawn this tick: out of the windows, off the roof and along the wall tops. */
  private light() {
    const { parts } = this.plan, { unit, tongues, pos, rot, flame, mode } = this, room = tongues.length / 6;
    let n = 0;
    if (this.fire > 0) for (let k = 0; k < this.n && n < room; k++) {
      // The same scattered order every time, so running out of room thins the flames evenly.
      const i = (k * 397 + 11) % this.n, { mat, role, size } = parts[i], o = i * 3, h1 = hash(i), h2 = hash(i + 41);
      const window = mat === Mat.Glass && mode[i] === Mode.Gone;
      const f = window ? this.fire * ramp(0.42, 0.6, this.char[i] + 0.12) : flame[i];
      if (f < 0.12 || role === Role.Base || (!window && (mat === Mat.Trim || size[0] * size[1] < 0.35) && h1 < 0.75) || (role === Role.Wall && !window && h1 < 0.45)) continue;
      const loose = mode[i] >= Mode.Loose && !window;
      const [qx, qy, qz, qw] = rot.subarray(i * 4, i * 4 + 4), nx = 2 * (qx * qz + qw * qy), nz = 1 - 2 * (qx * qx + qy * qy), out = role === Role.Wall && !loose ? (window ? 0.5 : 0.35) * unit : 0;
      const tall = (window ? 2.6 + 1.6 * h2 : loose ? 1 + 1.7 * h2 : role === Role.Roof ? 1.8 + 2.8 * h2 * h2 : 1.1 + 1.7 * h2) * unit * (0.45 + 0.6 * f);
      tongues.set([pos[o] + nx * out + (h1 - 0.5) * 2, pos[o + 1] - (window ? 0.35 : 0.1) * unit, pos[o + 2] + nz * out + (h2 - 0.5) * 2, tall, Math.min(1, f * 1.15), h1], n * 6);
      n++;
    }
    this.tongueCount = n;
  }
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return s - Math.floor(s);
};
