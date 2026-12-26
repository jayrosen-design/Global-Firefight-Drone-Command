/**
 * Wildfire spread on a ground grid (cellular automaton, Rothermel-flavoured):
 * burning cells consume fuel and heat their neighbours, faster downwind and
 * uphill, slower through wet or retardant-coated ground. The result is a real
 * fire front with a burned interior, not a point with flames on it.
 *
 * The game store stays authoritative for how big a fire is (FRP). Each fire's
 * front is steered toward the burning mass its FRP implies, so drops made
 * elsewhere (RTS drones) and growth over time show up here, and drops made here
 * put out the exact cells they land on.
 *
 * With `free` set there is no steering: the grid itself is the fire. Cells keep burning and spreading at
 * that rate until water reaches them, which is what a hose on foot needs.
 */
export interface FireSource {
  id: string;
  x: number;
  z: number;
  frp: number;
  /** Extinguished in the game store. */
  out: boolean;
  /** Drones are holding it, or it is contained by retardant: creeps instead of running. */
  held: boolean;
}

export interface FireFront {
  id: string;
  /** Burning-mass centroid (falls back to the source position when nothing burns). */
  x: number;
  z: number;
  /** RMS distance of the burning cells from the centroid, metres. */
  radius: number;
  /** Sum of burn intensity over the front's cells. */
  mass: number;
}

export type StainKind = 'water' | 'foam' | 'retardant';

const STEP = 0.1;
/** Seconds of fuel in a fully stocked cell at nominal burn. */
const FUEL_SECONDS = 24;
const SPREAD_RATE = 0.075;
const DOUSED_FADE = Math.exp(-STEP / 0.9);
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];

/** Burning cells a fire of this radiative power sustains. */
export const targetMass = (frp: number) => (frp <= 0 ? 0 : Math.min(230, 22 + frp * 0.095));

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class WildfireSim {
  readonly n: number;
  readonly cell: number;
  readonly half: number;
  readonly burn: Float32Array;
  readonly fuel: Float32Array;
  readonly char: Float32Array;
  readonly wet: Float32Array;
  readonly stain: Float32Array;
  /** RGBA8 mirror for the GPU: burn, char, wet, stain. */
  readonly tex: Uint8Array<ArrayBuffer>;
  /** Bumped every simulation step, so renderers know when to re-upload. */
  version = 0;
  fronts: FireFront[] = [];

  /** Fuel before anything burned, for `reset`. */
  private readonly stock: Float32Array;
  /** How fast flames die once their fire is out, per second. */
  fade = 0.55;
  /** Unsteered spread rate, or 0 when the game store decides how big each fire is. */
  private readonly free: number;
  private readonly heat: Float32Array;
  /** How hard a cell burned before the water that just hit it; fades in about a second. */
  private readonly doused: Float32Array;
  private readonly owner: Uint8Array;
  private readonly height: Float32Array;
  private readonly queued: Uint8Array;
  private active: number[] = [];
  private readonly windWeight = new Float32Array(8);
  private seeded: string[] = [];
  private acc = 0;
  private rnd: number;

  constructor(opts: { n: number; cell: number; height: (x: number, z: number) => number; fuel: (x: number, z: number) => number; windDir: [number, number]; windMph: number; seed?: number; free?: number }) {
    const { n, cell } = opts;
    this.n = n;
    this.cell = cell;
    this.half = (n * cell) / 2;
    this.free = opts.free ?? 0;
    const size = n * n;
    this.burn = new Float32Array(size);
    this.fuel = new Float32Array(size);
    this.char = new Float32Array(size);
    this.wet = new Float32Array(size);
    this.stain = new Float32Array(size);
    this.heat = new Float32Array(size);
    this.doused = new Float32Array(size);
    this.height = new Float32Array(size);
    this.owner = new Uint8Array(size);
    this.queued = new Uint8Array(size);
    this.tex = new Uint8Array(size * 4);
    this.rnd = (opts.seed ?? 1) * 7919 + 17;
    for (let j = 0, i = 0; j < n; j++) {
      for (let k = 0; k < n; k++, i++) {
        const x = this.cx(k), z = this.cx(j);
        // Patchy fuel makes the front ragged; the outer two cells are a firebreak so nothing burns off the grid.
        this.fuel[i] = k < 2 || j < 2 || k > n - 3 || j > n - 3 ? 0 : opts.fuel(x, z) * (0.72 + 0.56 * this.random());
        this.height[i] = opts.height(x, z);
      }
    }
    this.stock = this.fuel.slice();
    const wind = clamp(opts.windMph / 45, 0.1, 1.5);
    for (let d = 0; d < 8; d++) {
      const len = Math.hypot(DX[d], DZ[d]);
      const along = (DX[d] * opts.windDir[0] + DZ[d] * opts.windDir[1]) / len;
      this.windWeight[d] = Math.exp(1.25 * along * wind) / len;
    }
  }

  /** Unburned again, ready for new fires: far cheaper than building a new grid. */
  reset() {
    this.fuel.set(this.stock);
    for (const a of [this.burn, this.char, this.wet, this.stain, this.heat, this.doused, this.owner, this.queued, this.tex]) a.fill(0);
    this.active = [];
    this.seeded = [];
    this.fronts = [];
    this.version++;
  }

  private random() {
    this.rnd = (this.rnd * 1103515245 + 12345) & 0x7fffffff;
    return this.rnd / 0x7fffffff;
  }
  private cx(k: number) {
    return (k + 0.5) * this.cell - this.half;
  }
  /** Cell index at a world position, or -1 off the grid. */
  index(x: number, z: number) {
    const k = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    return k < 0 || j < 0 || k >= this.n || j >= this.n ? -1 : j * this.n + k;
  }
  private wake(i: number) {
    if (this.queued[i]) return;
    this.queued[i] = 1;
    this.active.push(i);
  }

  /** Lay down an established fire: charred interior, burning perimeter stretched downwind. */
  private ignite(src: FireSource, k: number, windDir: [number, number]) {
    const { cell, n } = this;
    const r0 = Math.max(cell * 2.2, (targetMass(src.frp) * cell) / (2 * Math.PI * 1.35));
    const wobble = [this.random() * 6.28, this.random() * 6.28, this.random() * 6.28];
    const span = Math.ceil((r0 * 1.9) / cell);
    const ck = Math.floor((src.x + this.half) / cell), cj = Math.floor((src.z + this.half) / cell);
    let lit = 0;
    for (let j = Math.max(2, cj - span); j <= Math.min(n - 3, cj + span); j++) {
      for (let c = Math.max(2, ck - span); c <= Math.min(n - 3, ck + span); c++) {
        const i = j * n + c;
        const dx = this.cx(c) - src.x, dz = this.cx(j) - src.z;
        const d = Math.hypot(dx, dz) + 1e-3, a = Math.atan2(dz, dx);
        const down = (dx * windDir[0] + dz * windDir[1]) / d;
        const r = r0 * (1 + 0.34 * down) * (1 + 0.2 * Math.sin(a * 2 + wobble[0]) + 0.15 * Math.sin(a * 5 + wobble[1]) + 0.1 * Math.sin(a * 11 + wobble[2]));
        // The head runs thick and hot; the tail backs against the wind in broken fingers.
        const head = 0.5 + 0.5 * down, thick = cell * (0.5 + 1.5 * head);
        if (d > r + thick * 0.5 || this.fuel[i] < 0.05) continue;
        this.owner[i] = k + 1;
        const lively = 0.42 + 0.9 * head + 0.35 * Math.sin(a * 7 + wobble[1]) * Math.sin(a * 17 + wobble[0]);
        if (d > r - thick && this.random() < lively) {
          this.burn[i] = (0.35 + 0.65 * head) * (0.6 + 0.4 * this.random());
          this.char[i] = 0.35;
          this.fuel[i] *= 0.45 + 0.5 * this.random();
          lit++;
        } else {
          this.char[i] = 0.7 + 0.3 * this.random();
          this.fuel[i] = 0.02;
          if (this.random() < 0.05) this.burn[i] = 0.25; // smouldering pockets inside the burn
        }
        this.wake(i);
        this.pack(i);
      }
    }
    return lit;
  }

  private pack(i: number) {
    const o = i * 4;
    this.tex[o] = Math.min(255, this.burn[i] * 255);
    this.tex[o + 1] = Math.min(255, this.char[i] * 255);
    this.tex[o + 2] = Math.min(255, this.wet[i] * 200);
    this.tex[o + 3] = Math.min(255, this.stain[i] * 230);
  }

  /** Advance by real seconds. New fires in `sources` are ignited; ones off the grid are ignored. */
  update(dt: number, sources: FireSource[], windDir: [number, number]) {
    for (const s of sources) {
      if (this.seeded.includes(s.id) || s.out || this.index(s.x, s.z) < 0) continue;
      this.seeded.push(s.id);
      this.fronts.push({ id: s.id, x: s.x, z: s.z, radius: 40, mass: 0 });
      this.ignite(s, this.seeded.length - 1, windDir);
    }
    this.acc = Math.min(this.acc + dt, STEP * 3);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(sources);
    }
  }

  private step(sources: FireSource[]) {
    const { n, burn, fuel, heat, doused, wet, stain, char, height, owner, windWeight, cell } = this;
    const nf = this.seeded.length;
    const spread = new Float32Array(nf), consume = new Float32Array(nf), vigor = new Float32Array(nf);
    for (let k = 0; k < nf; k++) {
      const src = sources.find((s) => s.id === this.seeded[k]);
      const target = src && !src.out ? targetMass(src.frp) : 0;
      if (this.free) {
        spread[k] = target && this.free;
        consume[k] = target ? 0.15 : 10;
        vigor[k] = target ? 1 : 0;
        continue;
      }
      const ratio = target > 0 ? this.fronts[k].mass / target : 99;
      spread[k] = target === 0 ? 0 : clamp(1.55 - ratio, 0, 1.25) * (src!.held ? 0.45 : 1);
      consume[k] = target === 0 ? 10 : ratio > 1 ? ratio * ratio : Math.max(0.2, ratio);
      vigor[k] = target === 0 ? 0 : clamp(1.45 - 0.4 * ratio, 0.25, 1);
      if (target > 0 && ratio < 0.3) this.rekindle(k, src!);
    }
    const sumX = new Float64Array(nf), sumZ = new Float64Array(nf), sumR = new Float64Array(nf), mass = new Float64Array(nf);
    const cells = this.active;
    this.active = [];
    for (const i of cells) this.queued[i] = 0;
    for (const i of cells) {
      let b = burn[i];
      if (b > 0) {
        const k = owner[i] - 1;
        const goal = fuel[i] > 0.03 ? Math.min(1, 0.3 + fuel[i] * 0.9) * vigor[k] * (1 - Math.min(1, wet[i])) : 0;
        b += (goal - b) * STEP * (goal > b ? 1.3 : vigor[k] && !this.free ? 0.55 : this.fade);
        fuel[i] = Math.max(0, fuel[i] - (b * STEP * consume[k]) / FUEL_SECONDS);
        char[i] = Math.min(1, char[i] + b * STEP * 0.22);
        wet[i] = Math.max(0, wet[i] - b * STEP * 0.15);
        if (b < 0.025 && goal < 0.03) b = 0;
        burn[i] = b;
        const x = this.cx(i % n), z = this.cx((i / n) | 0);
        mass[k] += b;
        sumX[k] += x * b;
        sumZ[k] += z * b;
        sumR[k] += (x * x + z * z) * b;
        const rate = spread[k] * b * STEP * SPREAD_RATE;
        if (rate > 0) {
          for (let d = 0; d < 8; d++) {
            const j = i + DX[d] + DZ[d] * n;
            if (burn[j] > 0 || fuel[j] < 0.08) continue;
            const slope = clamp(1 + ((height[j] - height[i]) / cell) * 2, 0.45, 2.4);
            const damp = (1 - Math.min(1, wet[j] * 1.5)) * (1 - Math.min(1, stain[j] * 1.4));
            heat[j] += rate * windWeight[d] * slope * damp * Math.min(1, fuel[j] * 1.5);
            if (heat[j] >= 0.7 + fuel[j] * 0.5) {
              heat[j] = 0;
              burn[j] = 0.06;
              owner[j] = owner[i];
            }
            this.wake(j);
          }
        }
      }
      if (doused[i] > 0) doused[i] = doused[i] < 0.02 ? 0 : doused[i] * DOUSED_FADE;
      if (wet[i] > 0) wet[i] = Math.max(0, wet[i] - STEP * 0.012);
      if (heat[i] > 0) heat[i] = Math.max(0, heat[i] - STEP * 0.006);
      this.pack(i);
      if (b > 0 || heat[i] > 0 || wet[i] > 0) this.wake(i);
    }
    for (let k = 0; k < nf; k++) {
      const f = this.fronts[k];
      f.mass = mass[k];
      if (mass[k] < 0.5) continue;
      f.x = sumX[k] / mass[k];
      f.z = sumZ[k] / mass[k];
      f.radius = Math.sqrt(Math.max(cell * cell, sumR[k] / mass[k] - f.x * f.x - f.z * f.z));
    }
    this.version++;
  }

  /** A fire the store still counts as burning must not vanish: flare up again on the nearest unburned ground. */
  private rekindle(k: number, src: FireSource) {
    const f = this.fronts[k];
    const reach = Math.max(f.radius * 1.5, 90);
    for (let t = 0; t < 14; t++) {
      const a = this.random() * Math.PI * 2, r = reach * (0.3 + this.random() * 1.1);
      const i = this.index((f.mass > 0.5 ? f.x : src.x) + Math.cos(a) * r, (f.mass > 0.5 ? f.z : src.z) + Math.sin(a) * r);
      if (i < 0 || fuel01(this.fuel[i]) === 0 || this.burn[i] > 0 || this.wet[i] > 0.3 || this.stain[i] > 0.3) continue;
      this.burn[i] = 0.15;
      this.owner[i] = k + 1;
      this.wake(i);
    }
  }

  /**
   * Suppressant landing at a point: knocks down the cells it hits, wets them, and
   * (foam/retardant) leaves a coating that blocks spread. Returns the burn
   * intensity it landed on (0 = bare ground, 1 = heart of the front). Flames put
   * out a moment ago still count, so a load is not marked down for its own effect.
   */
  deposit(x: number, z: number, litres: number, kind: StainKind): number {
    const { n, cell } = this;
    const fx = (x + this.half) / cell - 0.5, fz = (z + this.half) / cell - 0.5;
    const k0 = Math.round(fx), j0 = Math.round(fz);
    let hit = 0;
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      for (let k = k0 - 1; k <= k0 + 1; k++) {
        if (k < 1 || j < 1 || k >= n - 1 || j >= n - 1) continue;
        const i = j * n + k;
        const w = Math.exp(-((k - fx) ** 2 + (j - fz) ** 2) * 0.9) * 0.36;
        const l = litres * w;
        this.doused[i] = Math.max(this.doused[i], this.burn[i]);
        hit = Math.max(hit, this.doused[i]);
        this.burn[i] *= Math.exp(-l * 0.16);
        this.wet[i] = Math.min(1.3, this.wet[i] + l * (kind === 'retardant' ? 0.05 : 0.09));
        if (kind !== 'water') this.stain[i] = Math.min(1, this.stain[i] + l * 0.085);
        this.heat[i] = 0;
        this.wake(i);
        this.pack(i);
      }
    }
    return hit;
  }

  /** Paints a burning building onto the GPU map only, so the ground around it lights up and stays black; the grid itself never burns there. */
  scorch(b: { x: number; z: number; w: number; d: number; yaw: number }, burn: number, char: number) {
    const { n, cell, tex } = this, span = Math.ceil(Math.hypot(b.w, b.d) / 2 / cell), c = Math.cos(b.yaw), s = Math.sin(b.yaw), k0 = Math.floor((b.x + this.half) / cell), j0 = Math.floor((b.z + this.half) / cell);
    for (let j = Math.max(0, j0 - span); j <= Math.min(n - 1, j0 + span); j++) {
      for (let k = Math.max(0, k0 - span); k <= Math.min(n - 1, k0 + span); k++) {
        const dx = this.cx(k) - b.x, dz = this.cx(j) - b.z, i = j * n + k;
        if (this.stock[i] > 0 || Math.abs(c * dx - s * dz) > b.w / 2 || Math.abs(s * dx + c * dz) > b.d / 2) continue;
        tex[i * 4] = burn * 210;
        tex[i * 4 + 1] = Math.max(tex[i * 4 + 1], char * 255);
      }
    }
  }

  /** Bilinear burn intensity. */
  burnAt(x: number, z: number): number {
    const { n, cell, burn } = this;
    const fx = clamp((x + this.half) / cell - 0.5, 0, n - 1.001), fz = clamp((z + this.half) / cell - 0.5, 0, n - 1.001);
    const k = Math.floor(fx), j = Math.floor(fz), u = fx - k, v = fz - j, o = j * n + k;
    return (burn[o] * (1 - u) + burn[o + 1] * u) * (1 - v) + (burn[o + n] * (1 - u) + burn[o + n + 1] * u) * v;
  }

  /** Burning mass within `r` metres, and which fire owns most of it. */
  massNear(x: number, z: number, r: number): { mass: number; id: string | null } {
    const { n, cell } = this;
    const span = Math.ceil(r / cell), k0 = Math.floor((x + this.half) / cell), j0 = Math.floor((z + this.half) / cell);
    let mass = 0, best = 0, id: string | null = null;
    const per = new Float32Array(this.seeded.length);
    for (let j = Math.max(0, j0 - span); j <= Math.min(n - 1, j0 + span); j++) {
      for (let k = Math.max(0, k0 - span); k <= Math.min(n - 1, k0 + span); k++) {
        const i = j * n + k, b = this.burn[i];
        if (b <= 0 || Math.hypot(this.cx(k) - x, this.cx(j) - z) > r) continue;
        mass += b;
        const o = this.owner[i] - 1;
        per[o] += b;
        if (per[o] > best) {
          best = per[o];
          id = this.seeded[o];
        }
      }
    }
    return { mass, id };
  }

  /** Visit every burning cell (world position + intensity). */
  forEachBurning(fn: (x: number, z: number, burn: number, cell: number) => void) {
    for (const i of this.active) if (this.burn[i] > 0.04) fn(this.cx(i % this.n), this.cx((i / this.n) | 0), this.burn[i], i);
  }
}

const fuel01 = (f: number) => (f > 0.12 ? f : 0);
