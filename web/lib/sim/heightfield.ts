/**
 * Cached ground heights with bilinear lookup. Physics (particles, drones, impact
 * prediction) asks for thousands of heights per frame; evaluating terrain noise or
 * raycasting 3D tiles that often would sink the frame rate.
 */
export class HeightField {
  readonly data: Float32Array;
  readonly step: number;
  private cursor = 0;
  private grounded = false;

  constructor(
    readonly half: number,
    readonly n: number,
    private readonly source: (x: number, z: number) => number,
  ) {
    this.step = (half * 2) / (n - 1);
    this.data = new Float32Array(n * n);
  }

  /** Evaluate every sample now (cheap analytic sources). */
  fill() {
    const { n, step, half, data, source } = this;
    for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) data[i] = source(k * step - half, j * step - half);
    return this;
  }

  /** Refresh `count` samples, continuing where the last call stopped (streamed tiles refine over time). */
  refresh(count: number) {
    const { n, step, half, data, source } = this;
    // A coprime stride scatters samples so coverage is even long before the pass completes.
    const total = n * n, stride = 7919;
    for (let c = 0; c < count; c++) {
      this.cursor = (this.cursor + stride) % total;
      const i = this.cursor;
      const y = source((i % n) * step - half, Math.floor(i / n) * step - half);
      if (y === 0) continue; // no tile there yet
      // The first real height stands in for the whole map until each sample gets its own.
      if (!this.grounded) data.fill(y);
      this.grounded = true;
      data[i] = y;
    }
  }

  at(x: number, z: number): number {
    const { n, step, half, data } = this;
    const fx = Math.min(n - 1.001, Math.max(0, (x + half) / step)), fz = Math.min(n - 1.001, Math.max(0, (z + half) / step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, o = j * n + i;
    return (data[o] * (1 - u) + data[o + 1] * u) * (1 - v) + (data[o + n] * (1 - u) + data[o + n + 1] * u) * v;
  }
}
