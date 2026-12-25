'use client';
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { Rope } from '@/lib/sim/rope';

const SIDES = 6;
const RADIUS = 0.27;

/** Draws a rope as a smooth tube, rebuilt each frame from its points. */
export function Hose({ rope, color }: { rope: Rope; color: string }) {
  const { mesh, pos, nor, rings } = useMemo(() => {
    const rings = (rope.at.length - 1) * 2 + 1, g = new BufferGeometry(), idx: number[] = [];
    const pos = new BufferAttribute(new Float32Array(rings * SIDES * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    const nor = new BufferAttribute(new Float32Array(rings * SIDES * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    for (let i = 0; i < rings - 1; i++)
      for (let k = 0; k < SIDES; k++) {
        const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES);
        idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
      }
    g.setAttribute('position', pos);
    g.setAttribute('normal', nor);
    g.setIndex(idx);
    const mesh = new Mesh(g, new MeshStandardMaterial({ color, roughness: 0.85 }));
    mesh.frustumCulled = false;
    return { mesh, pos, nor, rings };
  }, [rope, color]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose(); }, [mesh]);

  const v = useMemo(() => ({ p: new Vector3(), next: new Vector3(), dir: new Vector3(), side: new Vector3(), up: new Vector3() }), []);
  useFrame(() => {
    const { at } = rope, p = pos.array as Float32Array, n = nor.array as Float32Array;
    // Halfway between two points, a Catmull-Rom curve is 9/16 of the near ones less 1/16 of the far ones.
    const point = (ring: number, out: Vector3) => {
      const i = ring >> 1;
      if (ring % 2 === 0) return out.copy(at[i]);
      const a = at[Math.max(0, i - 1)], b = at[i], c = at[i + 1], d = at[Math.min(at.length - 1, i + 2)];
      return out.set((b.x + c.x) * 0.5625 - (a.x + d.x) * 0.0625, (b.y + c.y) * 0.5625 - (a.y + d.y) * 0.0625, (b.z + c.z) * 0.5625 - (a.z + d.z) * 0.0625);
    };
    for (let i = 0; i < rings; i++) {
      point(i, v.p);
      if (i < rings - 1) v.dir.copy(point(i + 1, v.next)).sub(v.p);
      v.side.set(v.dir.z, 0, -v.dir.x).normalize();
      v.up.copy(v.dir).normalize().cross(v.side);
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), o = (i * SIDES + k) * 3;
        for (const [j, axis] of [[0, 'x'], [1, 'y'], [2, 'z']] as const) {
          n[o + j] = v.side[axis] * c + v.up[axis] * s;
          p[o + j] = v.p[axis] + n[o + j] * RADIUS;
        }
      }
    }
    pos.needsUpdate = nor.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}
