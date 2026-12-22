'use client';
import { useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, ShaderMaterial, type IUniform } from 'three';

const SEG = 72;

/** A flat ribbon ring whose vertices are draped over the terrain. `drape` re-lays it; cheap enough to call every frame. */
export function useGroundRing(fragmentShader: string, uniforms: Record<string, IUniform>, depthTest = true) {
  const ring = useMemo(() => {
    const g = new BufferGeometry();
    const pos = new BufferAttribute(new Float32Array((SEG + 1) * 2 * 3), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
    const uv = new Float32Array((SEG + 1) * 2 * 2), idx: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      uv.set([i / SEG, 0, i / SEG, 1], i * 4);
      if (i < SEG) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', pos);
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader, uniforms, transparent: true, depthWrite: false, depthTest, side: 2,
    });
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 80;
    const drape = (x: number, z: number, inner: number, outer: number, ground: (x: number, z: number) => number, lift = 2.5) => {
      const a = pos.array as Float32Array;
      for (let i = 0; i <= SEG; i++) {
        const t = (i / SEG) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        for (let k = 0; k < 2; k++) {
          const r = k ? outer : inner, px = x + c * r, pz = z + s * r, o = (i * 2 + k) * 3;
          a[o] = px;
          a[o + 1] = ground(px, pz) + lift;
          a[o + 2] = pz;
        }
      }
      pos.needsUpdate = true;
    };
    return { mesh, drape };
    // Shader source is constant per caller; uniforms are stable references.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => { ring.mesh.geometry.dispose(); ring.mesh.material.dispose(); }, [ring]);
  return ring;
}
