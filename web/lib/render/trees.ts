/** Procedural tree meshes. Attribute `aPart`: x = foliage (0 trunk, 1 leaf), y = ambient occlusion. Unit height, base at y = 0. */
import { BufferAttribute, BufferGeometry } from 'three';
import type { TreeKind } from './atmospheres';

class Builder {
  p: number[] = [];
  n: number[] = [];
  a: number[] = [];
  private tri(v: number[][], nrm: number[][], part: number, ao: number[]) {
    for (let i = 0; i < 3; i++) {
      this.p.push(...v[i]);
      this.n.push(...nrm[i]);
      this.a.push(part, ao[i]);
    }
  }
  quad(a: number[], b: number[], c: number[], d: number[], na: number[], nb: number[], nc: number[], nd: number[], part: number, ao: [number, number]) {
    this.tri([a, b, c], [na, nb, nc], part, [ao[0], ao[0], ao[1]]);
    this.tri([a, c, d], [na, nc, nd], part, [ao[0], ao[1], ao[1]]);
  }
  /** Tapered tube (r1 = 0 closes to a point). */
  tube(y0: number, r0: number, y1: number, r1: number, sides: number, part: number, ao: [number, number], jag = 0, twist = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2 + twist, a1 = ((i + 1) / sides) * Math.PI * 2 + twist;
      const drop = (k: number) => (jag ? jag * ((k * 7919) % 5) * 0.25 : 0);
      const p = (a: number, r: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
      const up = part ? 0.55 : 0.05;
      const nn = (a: number) => { const l = Math.hypot(1, up); return [Math.cos(a) / l, up / l, Math.sin(a) / l]; };
      const b0 = p(a0, r0 * (1 + drop(i) * 0.6), y0 - drop(i)), b1 = p(a1, r0 * (1 + drop((i + 1) % sides) * 0.6), y0 - drop((i + 1) % sides));
      if (r1 <= 0) this.tri([b0, [0, y1, 0], b1], [nn(a0), nn((a0 + a1) / 2), nn(a1)], part, [ao[0], ao[1], ao[0]]);
      else this.quad(b0, p(a0, r1, y1), p(a1, r1, y1), b1, nn(a0), nn(a0), nn(a1), nn(a1), part, [ao[0], ao[1]]);
    }
  }
  /** Lumpy crown: a squashed low-poly ball with outward normals. */
  blob(cx: number, cy: number, cz: number, r: number, squash: number, rings: number, sides: number, seed: number) {
    const pt = (i: number, j: number) => {
      const th = (i / rings) * Math.PI, ph = (j / sides) * Math.PI * 2 + (i % 2) * 0.3;
      const w = 1 + 0.2 * Math.sin(ph * 3 + seed * 2.1 + i) + 0.12 * Math.sin(ph * 5 + seed);
      const s = Math.sin(th) * r * w;
      return [cx + Math.cos(ph) * s, cy + Math.cos(th) * r * squash, cz + Math.sin(ph) * s];
    };
    const nm = (v: number[]) => { const d = [v[0] - cx, (v[1] - cy) / squash, v[2] - cz], l = Math.hypot(...d) || 1; return d.map((q) => q / l); };
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < sides; j++) {
        const a = pt(i, j), b = pt(i, j + 1), c = pt(i + 1, j + 1), d = pt(i + 1, j);
        const ao = (v: number[]) => 0.45 + 0.55 * Math.min(1, Math.max(0, (v[1] - (cy - r * squash)) / (2 * r * squash)));
        this.quad(d, a, b, c, nm(d), nm(a), nm(b), nm(c), 1, [ao(d), ao(a)]);
      }
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('aPart', new BufferAttribute(new Float32Array(this.a), 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** A knee-high tuft of dry grass, for when the camera is on the ground. Burns like foliage. */
export function brushGeometry(): BufferGeometry {
  const b = new Builder();
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = 0.05 + 0.3 * ((i * 0.37) % 1), lean = 0.12 + 0.34 * ((i * 0.61) % 1), h = 0.6 + 0.4 * ((i * 0.83) % 1), w = 0.075;
    const c = Math.cos(a), s = Math.sin(a), at = (out: number, y: number, side: number) => [c * out - s * side, y, s * out + c * side];
    const up = [c * 0.3, 0.95, s * 0.3];
    b.quad(at(r, -0.1, -w), at(r, -0.1, w), at(r + lean * 0.45, h * 0.62, w * 0.75), at(r + lean * 0.45, h * 0.62, -w * 0.75), up, up, up, up, 1, [0.7, 1.7]);
    b.quad(at(r + lean * 0.45, h * 0.62, -w * 0.75), at(r + lean * 0.45, h * 0.62, w * 0.75), at(r + lean, h, w * 0.1), at(r + lean, h, -w * 0.1), up, up, up, up, 1, [1.7, 2.3]);
  }
  return b.build();
}

/** `near` is the full mesh, `far` a handful of triangles with the same silhouette. */
export function treeGeometry(kind: TreeKind, near: boolean): BufferGeometry {
  const b = new Builder();
  if (kind === 'conifer') {
    if (near) {
      b.tube(0, 0.024, 0.5, 0.012, 4, 0, [0.5, 0.8]);
      const layers = 5;
      for (let i = 0; i < layers; i++) {
        const t = i / layers, y = 0.13 + t * 0.7;
        b.tube(y, 0.235 * (1 - t * 0.78), y + 0.31 - t * 0.12, 0, 7, 1, [0.42 + t * 0.35, 0.95], 0.035, i * 1.3);
      }
    } else {
      b.tube(0.08, 0.215, 1, 0, 5, 1, [0.4, 0.95]);
    }
  } else if (kind === 'broadleaf') {
    if (near) {
      b.tube(0, 0.03, 0.5, 0.016, 5, 0, [0.5, 0.8]);
      b.blob(0, 0.68, 0, 0.27, 0.92, 4, 7, 1);
      b.blob(0.19, 0.56, 0.07, 0.19, 0.85, 3, 6, 2);
      b.blob(-0.15, 0.55, -0.14, 0.2, 0.85, 3, 6, 3);
    } else {
      b.tube(0, 0.03, 0.4, 0.03, 3, 0, [0.5, 0.7]);
      b.blob(0.01, 0.64, -0.01, 0.31, 0.95, 2, 5, 1);
    }
  } else {
    b.tube(0, 0.026, 0.86, 0.015, near ? 5 : 3, 0, [0.6, 0.9]);
    const fronds = near ? 11 : 6;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + (i % 3) * 0.2, c = Math.cos(a), s = Math.sin(a), w = near ? 0.045 : 0.07;
      const at = (r: number, y: number, side: number) => [c * r - s * side, y, s * r + c * side];
      const up = [c * 0.35, 0.93, s * 0.35];
      b.quad(at(0.02, 0.87, -w * 0.4), at(0.02, 0.87, w * 0.4), at(0.19, 0.95, w), at(0.19, 0.95, -w), up, up, up, up, 1, [0.6, 1]);
      b.quad(at(0.19, 0.95, -w), at(0.19, 0.95, w), at(0.38, 0.8, w * 0.25), at(0.38, 0.8, -w * 0.25), up, up, up, up, 1, [1, 0.8]);
    }
  }
  return b.build();
}
