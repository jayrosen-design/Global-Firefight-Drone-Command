import { Vector3 } from 'three';

/**
 * A hose lying on the ground between a fixed end and a moving one. Points only move when a neighbour pulls
 * them taut, so slack stays where it was dropped and the line drags along behind whoever carries it.
 */
export class Rope {
  readonly at: Vector3[];
  private readonly span: number;

  constructor(readonly length: number, points: number, private readonly ground: (x: number, z: number) => number, private readonly lift: number) {
    this.at = Array.from({ length: points }, () => new Vector3());
    this.span = length / (points - 1);
  }

  /** Flaked out in folds beside the line from `a` to `b`, the way a crew lays it ready to run. */
  lay(a: Vector3, b: Vector3) {
    const n = this.at.length - 1, dx = b.x - a.x, dz = b.z - a.z, direct = Math.hypot(dx, dz) || 1, folds = 6;
    const width = Math.sqrt(Math.max(0, (this.length / (folds * 2)) ** 2 - (direct / (folds * 2)) ** 2)) * 0.9;
    for (let i = 0; i <= n; i++) {
      const t = i / n, wave = Math.asin(Math.sin(t * folds * Math.PI * 2)) / (Math.PI / 2);
      this.at[i].set(a.x + dx * t - (dz / direct) * wave * width * 0.5, 0, a.z + dz * t + (dx / direct) * wave * width * 0.5);
    }
    this.pull(a, b);
  }

  /** `a` is made fast; `b` is in hand. */
  pull(a: Vector3, b: Vector3) {
    const { at } = this, n = at.length - 1;
    for (let pass = 0; pass < 2; pass++) {
      at[n].copy(b);
      for (let i = n - 1; i > 0; i--) this.follow(at[i], at[i + 1]);
      at[0].copy(a);
      for (let i = 1; i < n; i++) this.follow(at[i], at[i - 1]);
    }
    for (let i = 1; i < n; i++) at[i].y = this.ground(at[i].x, at[i].z) + this.lift;
    // It hangs from the hand over the last couple of spans rather than dropping straight down.
    at[n - 1].y += (b.y - at[n - 1].y) * 0.2;
    at[n].copy(b);
    at[0].copy(a);
  }

  private follow(p: Vector3, leader: Vector3) {
    const dx = p.x - leader.x, dz = p.z - leader.z, d = Math.hypot(dx, dz);
    if (d <= this.span) return;
    p.x = leader.x + (dx / d) * this.span;
    p.z = leader.z + (dz / d) * this.span;
  }
}
