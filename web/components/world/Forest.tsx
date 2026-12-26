'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { type BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, Object3D, Vector3 } from 'three';
import { ARENA, forestDensity } from '@/lib/tactical/local';
import { patchWorldMaterial } from '@/lib/render/glsl';
import { AREA } from '@/lib/engine/firefighter';
import { treeGeometry } from '@/lib/render/trees';
import type { TreeKind } from '@/lib/render/atmospheres';
import type { LocalStructure } from '@/components/tactical/useLocalPlacements';
import { useWorld } from './World';

const CHUNK = 750;
/** On foot: trees at the firefighter's scale, most of them within sight, a few left standing in the working area. */
const FOOT_TREES = { taller: 2.3, inside: 1.5, spread: 0.32, thin: 0.03, chunk: 320 };
const KINDS: TreeKind[] = ['conifer', 'broadleaf', 'palm'];
const HEIGHT: Record<TreeKind, [number, number]> = { conifer: [11, 15], broadleaf: [9, 8], palm: [11, 9] };

const VERTEX_PARS = /* glsl */ `
attribute vec2 aPart;
uniform vec2 uWind;
varying vec2 vPart;
varying vec4 vBurnS;
varying float vHash;
varying float vTall;
varying vec3 vObj;`;
// The tree reads the fire map at its own trunk: foliage burns away, leaving a black pole.
const VERTEX = /* glsl */ `
vPart = aPart;
vObj = position;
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
uniform float uKind;       // fir, broadleaf, palm
uniform vec4 uEye;       // on foot: who the camera follows, and how wide a view of them to keep clear
varying vec2 vPart;
varying vec4 vBurnS;
varying float vHash;
varying float vTall;
varying vec3 vObj;`;
const ALBEDO = /* glsl */ `
if (uEye.w > 0.0) {
  vec3 ray = uEye.xyz - cameraPosition, to = vWp - cameraPosition;
  float along = clamp(dot(to, ray) / dot(ray, ray), 0.0, 1.0), off = length(to - ray * along) / uEye.w;
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  // Clear the line to them, and anything so near the lens that it would hide half the view.
  if (along < 0.93 && (off < 0.6 + 0.4 * grain || length(to) < 22.0 + 8.0 * grain)) discard;
}
// At eye level a crown is leaves, not a solid: branches with gaps between them, clumps of light and shade.
float clump = 1.0;
if (uEye.w > 0.0 && vPart.x > 0.5 && uKind < 1.5) {
  float away = length(vWp - cameraPosition), keep = smoothstep(800.0, 300.0, away), lod = max(0.0, log2(away * 0.012));
  vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix) * (gl_FrontFacing ? 1.0 : -1.0), fine;
  if (uKind < 0.5) {
    // A fir: each tier fans out into drooping branches, needles running down them.
    float turn = atan(vObj.z, vObj.x) / 6.28318, tier = clamp((vObj.y - 0.13) / 0.7, 0.0, 1.0), down = clamp((0.95 - vPart.y) / (0.53 - 0.35 * tier), 0.0, 1.0);
    fine = textureLod(uNoise, vec2(turn + vHash, down * 0.16 + tier * 0.7), lod).rgb;
    float needles = textureLod(uNoise, vec2(turn * 4.0 + vHash, down * 0.5 + tier * 2.3), lod + 2.0).b;
    float gap = abs(fract(turn * 13.0 + vHash * 9.0 + tier * 3.0) - 0.5) * 2.0;
    if (down > mix(1.01, 1.02 - 0.5 * gap * gap - 0.9 * max(0.0, 0.6 - fine.b) - 1.6 * max(0.0, 0.56 - needles), keep)) discard;
    clump = (0.4 + 0.8 * smoothstep(0.3, 0.72, fine.b) + 0.7 * smoothstep(0.4, 0.7, needles)) * mix(0.45, 1.25, down);
  } else {
    vec3 plane = abs(wn);
    vec2 q = plane.y > max(plane.x, plane.z) ? vWp.xz : plane.x > plane.z ? vWp.zy : vWp.xy;
    fine = textureLod(uNoise, q * 0.055 + vHash, lod + 0.5).rgb;
    float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if (fine.b * 0.6 + fine.g * 0.4 < (0.40 + 0.34 * rim * rim) * keep) discard;
    clump = 0.3 + 1.5 * smoothstep(0.35, 0.72, fine.b * 0.55 + fine.g * 0.45);
  }
  nrm = normalize(wn + (fine - 0.5) * keep);
}
vec3 leaf = clump * mix(uCanopy, uCanopyB, vHash * 0.7 + vTall * 0.2) * (0.75 + 0.6 * fract(vHash * 7.3));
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
  const { seed, atmosphere: a, quality, field, site } = world;
  const group = useRef<Group>(null);

  const materials = useMemo(
    () =>
      KINDS.map((_, kind) =>
        patchWorldMaterial(new MeshLambertMaterial({ side: DoubleSide }), world.uniforms, {
          key: 'gf-tree',
          burnKeep: '0.0',
          uniforms: { uCanopy: { value: a.canopy }, uCanopyB: { value: a.canopy.clone().lerp(a.grassA, 0.55) }, uKind: { value: kind } },
          vertexPars: VERTEX_PARS,
          vertex: VERTEX,
          fragmentPars: FRAGMENT_PARS,
          albedo: ALBEDO,
        }),
      ),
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
    world.trunks.length = 0;
    const near = site && [site.start, site.engine, ...site.survivors.map(([x, z]) => ({ x, z }))];
    const chunk = site ? FOOT_TREES.chunk : CHUNK;
    for (let tries = 0; placed < quality.trees && tries < quality.trees * 5; tries++) {
      // Bias toward the middle of the arena, where the player spends their time.
      const spread = site ? (r() < 0.75 ? FOOT_TREES.spread : 1) : r() < 0.6 ? 0.55 : 1;
      const x = (r() * 2 - 1) * ARENA * spread, z = (r() * 2 - 1) * ARENA * spread;
      const d = forestDensity(x, z, seed);
      if (r() > d * 0.96 + 0.035 || d === 0) continue;
      if (clearings.some((c) => Math.hypot(c.x - x, c.z - z) < 72)) continue;
      const middle = Math.hypot(x, z);
      if (site && ((middle < AREA + 40 && r() > FOOT_TREES.thin) || near!.some((c) => Math.hypot(c.x - x, c.z - z) < 46) || site.houses.some((c) => Math.hypot(c.x - x, c.z - z) < 48))) continue;
      const y = field.at(x, z);
      const slope = Math.hypot(field.at(x + 6, z) - y, field.at(x, z + 6) - y) / 6;
      if (slope > 0.85) continue;
      const kind = kinds[Math.floor(r() * kinds.length)];
      const h = (HEIGHT[kind][0] + r() * HEIGHT[kind][1]) * (!site ? 1 : middle < AREA + 40 ? FOOT_TREES.inside : FOOT_TREES.taller), w = h * (0.85 + r() * 0.4);
      if (site && middle < AREA + 60) world.trunks.push({ x, z, r: w * 0.03 });
      o.position.set(x, y - 0.7, z);
      o.rotation.set((r() - 0.5) * 0.08, r() * Math.PI * 2, (r() - 0.5) * 0.08);
      o.scale.set(w, h, w);
      o.updateMatrix();
      const key = `${kind}:${Math.floor(x / chunk)}:${Math.floor(z / chunk)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { kind, m: [] }));
      for (const v of o.matrix.elements) b.m.push(v);
      placed++;
    }
    const geo = new Map<TreeKind, { near: BufferGeometry; far: BufferGeometry }>(kinds.map((k) => [k, { near: treeGeometry(k, true), far: treeGeometry(k, false) }]));
    return [...buckets.values()].map(({ kind, m }) => {
      const n = m.length / 16, matrices = new InstancedBufferAttribute(new Float32Array(m), 16);
      const make = (g: 'near' | 'far') => {
        const mesh = new InstancedMesh(geo.get(kind)![g], materials[KINDS.indexOf(kind)], n);
        mesh.instanceMatrix = matrices;
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.computeBoundingSphere();
        return mesh;
      };
      const near = make('near'), far = make('far');
      return { near, far, centre: near.boundingSphere!.center.clone(), radius: near.boundingSphere!.radius };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, a, quality.trees, field, site, materials, clearings.map((c) => c.id).join()]);

  useEffect(
    () => () => {
      for (const c of chunks) {
        c.near.geometry.dispose();
        c.far.geometry.dispose();
        c.near.dispose();
        c.far.dispose();
      }
      for (const m of materials) m.dispose();
    },
    [chunks, materials],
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
