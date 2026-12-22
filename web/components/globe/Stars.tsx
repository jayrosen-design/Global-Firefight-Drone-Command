'use client';
import { useMemo } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry } from 'three';

export function Stars({ count = 4000 }: { count?: number }) {
  const geometry = useMemo(() => {
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 40 + Math.random() * 20;
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = r * s * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(th);
    }
    for (let i = 0; i < count; i++) {
      // Few bright, many faint; warm to blue-white.
      const m = 0.12 + Math.random() ** 7 * 3.2, warm = Math.random();
      col.set([m * (0.75 + warm * 0.3), m * (0.85 + warm * 0.05), m * (1.1 - warm * 0.35)], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    return g;
  }, [count]);
  return (
    <points geometry={geometry} raycast={() => null}>
      <pointsMaterial size={0.07} vertexColors transparent sizeAttenuation blending={AdditiveBlending} depthWrite={false} />
    </points>
  );
}
