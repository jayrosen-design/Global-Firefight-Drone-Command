'use client';
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Quaternion, Sphere, Vector3, Matrix4 } from 'three';
import { houseMaterial, houseShadow } from '@/lib/render/houseShader';
import { Role } from '@/lib/render/house';
import { Kind } from '@/lib/sim/particles';
import type { Break, Structure } from '@/lib/sim/structure';
import { useGame } from '@/store/gameStore';
import { useWorld, type World } from './World';

const box = new BoxGeometry(1, 1, 1);
const m4 = new Matrix4(), v3 = new Vector3(), q4 = new Quaternion(), ONE = new Vector3(1, 1, 1), NONE = new Vector3(0, 0, 0);
/** Seconds between shadow map redraws while a house is coming down. */
const SHADOW_EVERY = 0.7;

function build(home: Structure, material: ReturnType<typeof houseMaterial>, shadow: ReturnType<typeof houseShadow>) {
  const { parts } = home.plan, n = parts.length, k = home.unit, tint = new Color();
  const size = new Float32Array(n * 4), colour = new Float32Array(n * 4), info = new Float32Array(n * 4);
  parts.forEach((p, i) => {
    tint.set(p.tint);
    size.set([p.size[0] * k, p.size[1] * k, p.size[2] * k, p.rise[1] * k], i * 4);
    colour.set([tint.r, tint.g, tint.b, p.rise[0] * k], i * 4);
    info.set([p.mat, p.u, p.v, (i * 0.61803) % 1], i * 4);
  });
  const g = box.clone(), state = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  g.setAttribute('aSize', new InstancedBufferAttribute(size, 4));
  g.setAttribute('aTint', new InstancedBufferAttribute(colour, 4));
  g.setAttribute('aInfo', new InstancedBufferAttribute(info, 4));
  g.setAttribute('aState', state);
  const mesh = new InstancedMesh(g, material, n);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.customDepthMaterial = shadow;
  mesh.castShadow = mesh.receiveShadow = true;
  // Falling parts travel; one generous ball saves working it out again.
  mesh.boundingSphere = new Sphere(new Vector3(home.site.x, home.base + 20, home.site.z), 110);
  return { home, mesh, state, moved: -1, burnt: -1 };
}

function place({ home, mesh }: ReturnType<typeof build>) {
  const { pos, rot, mode, n } = home;
  for (let i = 0; i < n; i++) {
    v3.fromArray(pos, i * 3);
    q4.fromArray(rot, i * 4);
    mesh.setMatrixAt(i, m4.compose(v3, q4, mode[i] === 4 ? NONE : ONE));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/** The houses around the firefighter: standing, burning, and on their way down. */
export function Homes() {
  const world = useWorld(), gl = useThree((s) => s.gl);
  const { material, shadow, houses } = useMemo(() => {
    const material = houseMaterial(world.uniforms, world.homes[0].unit), shadow = houseShadow();
    return { material, shadow, houses: world.homes.map((h) => build(h, material, shadow)) };
  }, [world]);
  useEffect(() => () => {
    for (const h of houses) {
      h.mesh.geometry.dispose();
      h.mesh.dispose();
    }
    material.dispose();
    shadow.dispose();
  }, [houses, material, shadow]);

  const shade = useMemo(() => ({ next: 0, stale: false }), []);
  useFrame(({ clock }, dt) => {
    const live = !useGame.getState().paused, time = clock.elapsedTime;
    for (const h of houses) {
      const { home } = h;
      if (h.moved !== home.moved) {
        if (h.moved >= 0) shade.stale = true;
        h.moved = home.moved;
        place(h);
      }
      if (h.burnt !== home.burnt) {
        h.burnt = home.burnt;
        const a = h.state.array as Float32Array, { char, flame, wet, fire } = home;
        for (let i = 0; i < home.n; i++) {
          a[i * 4] = char[i];
          a[i * 4 + 1] = flame[i];
          a[i * 4 + 2] = wet[i];
          a[i * 4 + 3] = home.plan.parts[i].role === Role.Yard ? 0 : fire * Math.min(1, char[i] * 5);
        }
        h.state.needsUpdate = true;
      }
      if (live && home.fire > 0.05) smoulder(world, home, Math.min(dt, 0.05) * world.pace);
    }
    if (shade.stale && time > shade.next) {
      shade.stale = false;
      shade.next = time + SHADOW_EVERY;
      gl.shadowMap.needsUpdate = true;
    }
  }, -1);
  return <>{houses.map((h, i) => <primitive key={i} object={h.mesh} />)}</>;
}

/** Black smoke and sparks off everything that burns. */
function smoulder({ pool, wind }: World, home: Structure, dt: number) {
  const { tongues: t, tongueCount: n, fire } = home;
  if (!n) return;
  for (let want = dt * 26 * fire; want > 0; want--) {
    if (want < 1 && Math.random() > want) break;
    const k = Math.floor(Math.random() * n) * 6, s = 0.05 + Math.random() * 0.05;
    pool.spawn(Kind.Steam, t[k], t[k + 1] + t[k + 3] * 0.8, t[k + 2], wind.x * 0.3 + (Math.random() - 0.5) * 5, 14 + Math.random() * 10, wind.y * 0.3 + (Math.random() - 0.5) * 5, 3 + Math.random() * 4, 2.2 + Math.random() * 1.8, s, s * 0.94, s * 0.9, Math.random());
  }
  for (let want = dt * 60 * fire; want > 0; want--) {
    if (want < 1 && Math.random() > want) break;
    const k = Math.floor(Math.random() * n) * 6;
    pool.spawn(Kind.Ember, t[k] + (Math.random() - 0.5) * 6, t[k + 1] + Math.random() * t[k + 3], t[k + 2] + (Math.random() - 0.5) * 6, wind.x * 0.5 + (Math.random() - 0.5) * 10, 10 + Math.random() * 18, wind.y * 0.5 + (Math.random() - 0.5) * 10, 0.14 + Math.random() * 0.22, 1.8 + Math.random() * 3, 1, 0.5, 0.1, Math.random());
  }
}

/** Dust, sparks and splinters where something breaks. */
export function crash({ pool, wind }: World, kind: Break, x: number, y: number, z: number, size: number) {
  const r = (k: number) => (Math.random() - 0.5) * 2 * k;
  if (kind === 'glass') {
    for (let i = 0; i < 9; i++) pool.spawn(Kind.Spray, x + r(2), y + r(2), z + r(2), r(16), 2 + Math.random() * 10, r(16), 0.1 + Math.random() * 0.14, 0.5 + Math.random() * 0.4, 0.75, 0.8, 0.8, 0);
    return;
  }
  const wide = kind === 'cave' ? 22 : 3 + size * 10;
  // A fence only leaves a wisp: whoever ran through it still has to see where they are going.
  for (let i = 0; i < (kind === 'smash' ? 2 : 8 + size * 30); i++) {
    const s = 0.16 + Math.random() * 0.1;
    pool.spawn(Kind.Steam, x + r(wide), y + Math.random() * 3, z + r(wide), r(16) + wind.x * 0.2, 2 + Math.random() * (kind === 'cave' ? 16 : 6), r(16) + wind.y * 0.2, 3 + Math.random() * (4 + size * 5), 1.6 + Math.random() * 2.2, s * 1.1, s, s * 0.88, Math.random());
  }
  if (kind !== 'smash') for (let i = 0; i < size * 90; i++) pool.spawn(Kind.Ember, x + r(wide), y + Math.random() * 6, z + r(wide), r(20) + wind.x * 0.4, 14 + Math.random() * 34, r(20) + wind.y * 0.4, 0.16 + Math.random() * 0.26, 1.4 + Math.random() * 3, 1, 0.5, 0.1, Math.random());
}
