'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, Object3D, Vector3 } from 'three';
import { ARENA, forestDensity } from '@/lib/tactical/local';
import { patchWorldMaterial } from '@/lib/render/glsl';
import { treeGeometry } from '@/lib/render/trees';
import type { TreeKind } from '@/lib/render/atmospheres';
import type { LocalStructure } from '@/components/tactical/useLocalPlacements';
import { useWorld } from './World';

const CHUNK = 750;
const HEIGHT: Record<TreeKind, [number, number]> = { conifer: [11, 15], broadleaf: [9, 8], palm: [11, 9] };

const VERTEX_PARS = /* glsl */ `
attribute vec2 aPart;
uniform vec2 uWind;
varying vec2 vPart;
varying vec4 vBurnS;
varying float vHash;
varying float vTall;`;
// The tree reads the fire map at its own trunk: foliage burns away, leaving a black pole.
const VERTEX = /* glsl */ `
vPart = aPart;
{
  vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vBurnS = burnState(root.xz);
  vHash = fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453);
  vTall = position.y;
  float gone = smoothstep(0.45, 0.95, vBurnS.g) * aPart.x;
  transformed.xz *= 1.0 - gone * 0.78;
  transformed.y -= gone * 0.05;
  float bend = position.y * position.y;
  float gust = sin(uTime * (1.3 + vHash) + root.x * 0.012 + root.z * 0.009) * 0.5 + sin(uTime * 3.1 + vHash * 20.0) * 0.18;
  transformed.xz += uWind * 0.0026 * bend * (0.55 + gust) * (1.0 - gone * 0.8);
}`;
const FRAGMENT_PARS = /* glsl */ `
uniform vec3 uCanopy;
uniform vec3 uCanopyB;
varying vec2 vPart;
varying vec4 vBurnS;
varying float vHash;
varying float vTall;`;
const ALBEDO = /* glsl */ `
vec3 leaf = mix(uCanopy, uCanopyB, vHash * 0.7 + vTall * 0.2) * (0.75 + 0.6 * fract(vHash * 7.3));
diffuseColor.rgb = mix(vec3(0.075, 0.052, 0.036), leaf, vPart.x) * vPart.y * 1.75;
float charred = smoothstep(0.3, 0.75, vBurnS.g);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), charred * 0.96);
diffuseColor.rgb = mix(diffuseColor.rgb, uStain * 0.9, smoothstep(0.3, 0.7, vBurnS.a) * smoothstep(0.1, 0.8, vTall) * 0.85);
float lick = texture2D(uNoise, vec2(vWp.x + vWp.z, vWp.y * 0.7 - uTime * 9.0) * 0.045).r;
emit = vec3(1.0, 0.30, 0.05) * smoothstep(0.42, 0.75, lick) * vBurnS.r * 7.0 * (1.0 - smoothstep(0.2, 0.8, vBurnS.b));
emit += vec3(1.0, 0.18, 0.02) * charred * smoothstep(0.7, 0.9, lick) * 0.6 * smoothstep(0.5, 0.0, vTall);
heat = mix(0.10, 0.05, vPart.x) + vBurnS.r * 2.5 + charred * 0.12;`;

/**
 * Tens of thousands of instanced trees in chunks: each chunk frustum-culls on its
 * own and swaps between a full mesh and a few-triangle stand-in by distance.
 */
export function Forest({ clearings }: { clearings: LocalStructure[] }) {
  const world = useWorld();
  const { seed, atmosphere: a, quality, field } = world;
  const group = useRef<Group>(null);

  const material = useMemo(
    () =>
      patchWorldMaterial(new MeshLambertMaterial({ side: DoubleSide }), world.uniforms, {
        key: 'gf-tree',
        burnKeep: '0.0',
        uniforms: { uCanopy: { value: a.canopy }, uCanopyB: { value: a.canopy.clone().lerp(a.grassA, 0.55) } },
        vertexPars: VERTEX_PARS,
        vertex: VERTEX,
        fragmentPars: FRAGMENT_PARS,
        albedo: ALBEDO,
      }),
    [world, a],
  );

  const chunks = useMemo(() => {
    let rnd = seed * 9301 + 49297;
    const r = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    if (rnd <= 0) rnd = 1;
    const kinds = a.trees;
    const buckets = new Map<string, { kind: TreeKind; m: number[] }>();
    const o = new Object3D();
    let placed = 0;
    for (let tries = 0; placed < quality.trees && tries < quality.trees * 5; tries++) {
      // Bias toward the middle of the arena, where the player spends their time.
      const spread = r() < 0.6 ? 0.55 : 1;
      const x = (r() * 2 - 1) * ARENA * spread, z = (r() * 2 - 1) * ARENA * spread;
      const d = forestDensity(x, z, seed);
      if (r() > d * 0.96 + 0.035 || d === 0) continue;
      if (clearings.some((c) => Math.hypot(c.x - x, c.z - z) < 72)) continue;
      const y = field.at(x, z);
      const slope = Math.hypot(field.at(x + 6, z) - y, field.at(x, z + 6) - y) / 6;
      if (slope > 0.85) continue;
      const kind = kinds[Math.floor(r() * kinds.length)];
      const h = HEIGHT[kind][0] + r() * HEIGHT[kind][1], w = h * (0.85 + r() * 0.4);
      o.position.set(x, y - 0.7, z);
      o.rotation.set((r() - 0.5) * 0.08, r() * Math.PI * 2, (r() - 0.5) * 0.08);
      o.scale.set(w, h, w);
      o.updateMatrix();
      const key = `${kind}:${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { kind, m: [] }));
      for (const v of o.matrix.elements) b.m.push(v);
      placed++;
    }
    const geo = new Map(kinds.map((k) => [k, { near: treeGeometry(k, true), far: treeGeometry(k, false) }]));
    return [...buckets.values()].map(({ kind, m }) => {
      const n = m.length / 16, matrices = new InstancedBufferAttribute(new Float32Array(m), 16);
      const make = (g: 'near' | 'far') => {
        const mesh = new InstancedMesh(geo.get(kind)![g], material, n);
        mesh.instanceMatrix = matrices;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        return mesh;
      };
      const near = make('near'), far = make('far');
      return { near, far, centre: near.boundingSphere!.center.clone(), radius: near.boundingSphere!.radius };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, a, quality.trees, field, material, clearings.map((c) => c.id).join()]);

  useEffect(
    () => () => {
      for (const c of chunks) {
        c.near.geometry.dispose();
        c.far.geometry.dispose();
        c.near.dispose();
        c.far.dispose();
      }
      material.dispose();
    },
    [chunks, material],
  );

  const cam = useMemo(() => new Vector3(), []);
  useFrame(({ camera }) => {
    camera.getWorldPosition(cam);
    for (const c of chunks) {
      const d = Math.max(0, cam.distanceTo(c.centre) - c.radius);
      c.near.visible = d < quality.treeNear;
      c.far.visible = !c.near.visible;
    }
  });

  return (
    <group ref={group}>
      {chunks.map((c, i) => (
        <group key={i}>
          <primitive object={c.near} />
          <primitive object={c.far} />
        </group>
      ))}
    </group>
  );
}
