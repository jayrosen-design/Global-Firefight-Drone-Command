'use client';
import { useEffect, useMemo } from 'react';
import { BufferAttribute, DataTexture, DoubleSide, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, NearestFilter, RGFormat } from 'three';
import { outside } from '@/lib/engine/firefighter';
import { patchWorldMaterial } from '@/lib/render/glsl';
import { useWorld, type World } from './World';

/** Two carpets that follow the firefighter: dense around the boots, sparser and taller-seeming out to the treeline. */
const NEAR = 120;
const FAR = 380;
const BLADES = 7;
const N = 128;
const HALF = 384;

const VERTEX_PARS = /* glsl */ `
attribute vec4 aRoot;    // place in the carpet 0–1, size, random
attribute vec2 aBlade;   // how far up the blade, which blade
uniform vec4 uEye;
uniform vec2 uWind;
uniform sampler2D uLay;  // ground height, how much grows there
uniform vec3 uGrassA, uGrassB, uSoil;
varying vec3 vLeaf;
varying float vUp;
varying vec4 vBurnS;
vec2 lay(vec2 xz) {
  vec2 p = clamp((xz + ${HALF.toFixed(1)}) / ${((HALF * 2) / N).toFixed(1)} - 0.5, vec2(0.0), vec2(${(N - 1.01).toFixed(2)}));
  ivec2 i = ivec2(p); vec2 f = p - vec2(i);
  return mix(mix(texelFetch(uLay, i, 0).rg, texelFetch(uLay, i + ivec2(1, 0), 0).rg, f.x), mix(texelFetch(uLay, i + ivec2(0, 1), 0).rg, texelFetch(uLay, i + ivec2(1, 1), 0).rg, f.x), f.y);
}`;
const VERTEX = /* glsl */ `
{
  float wide = step(0.5, aRoot.w), S = mix(${NEAR.toFixed(1)}, ${FAR.toFixed(1)}, wide), seed = fract(aRoot.w * 2.0);
  vec2 at = (aRoot.xy + floor(uEye.xz / S - aRoot.xy + 0.5)) * S;
  float d = length(at - uEye.xz) / (S * 0.5);
  vec2 l = lay(at);
  vBurnS = burnState(at);
  float mid = textureLod(uNoise, at * 0.0125, 0.0).r, broad = textureLod(uNoise, at * 0.0013, 0.0).a, patchy = textureLod(uNoise, at * 0.021, 0.0).r;
  // Grows in drifts, thins towards the edge of its carpet, burns away with the ground.
  float grow = l.y * smoothstep(0.30, 0.55, patchy + seed * 0.28) * smoothstep(1.0, 0.72, d) * (1.0 - 0.94 * smoothstep(0.15, 0.5, vBurnS.g));
  if (wide > 0.5) grow *= smoothstep(0.26, 0.36, d);
  float h = aRoot.z * (0.55 + 0.75 * patchy) * mix(1.0, 1.35, wide) * grow;
  float up = aBlade.x, turn = aBlade.y * 2.4 + seed * 6.2832, bend = (0.25 + 0.55 * fract(aBlade.y * 0.37 + seed)) * up * up;
  vec2 dir = vec2(cos(turn), sin(turn));
  float gust = textureLod(uNoise, at * 0.004 - uWind * uTime * 0.006, 0.0).r;
  vec2 sway = uWind * (0.006 + 0.045 * gust * gust) * up * up + dir * bend + 0.06 * up * vec2(sin(uTime * 2.7 + seed * 30.0), cos(uTime * 2.3 + seed * 20.0));
  // Boots push it aside.
  vec2 off = at - uEye.xz; float close = 1.0 - smoothstep(2.0, 6.5, length(off));
  sway += normalize(off + 0.01) * close * up * 0.9;
  float w = position.x * mix(1.0, 2.1, wide) * (0.7 + 0.3 * aRoot.z);
  transformed = vec3(at.x + dir.x * 0.55 * (0.3 + fract(aBlade.y * 0.71)) + sway.x * h - dir.y * w, l.x - 0.35 + h * up * (1.0 - 0.35 * dot(sway, sway)) * (1.0 - 0.55 * close), at.y + dir.y * 0.55 * (0.3 + fract(aBlade.y * 0.71)) + sway.y * h + dir.x * w);
  if (h < 0.12) transformed = vec3(at.x, l.x - 4.0, at.y);
  vUp = up;
  vLeaf = mix(uGrassA, uGrassB, smoothstep(0.34, 0.66, broad * 0.55 + mid * 0.45));
  vLeaf = mix(vLeaf, uGrassB * vec3(1.25, 1.12, 0.8), step(0.72, fract(seed * 7.0 + aBlade.y * 0.31)) * 0.7) * (0.8 + 0.45 * fract(seed * 13.0 + aBlade.y * 0.17));
}`;
const ALBEDO = /* glsl */ `
diffuseColor.rgb = vLeaf * (0.42 + 1.25 * vUp) * 1.25;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.015, 0.013, 0.011), smoothstep(0.08, 0.4, vBurnS.g) * 0.95);
diffuseColor.rgb *= 1.0 - 0.4 * smoothstep(0.05, 0.7, vBurnS.b);
emit = vec3(3.2, 0.75, 0.07) * smoothstep(0.1, 0.5, vBurnS.r) * vUp;
nrm = vec3(0.0, 1.0, 0.0);
heat = 0.08 + vBurnS.r * 2.0;`;

/** Ground height and how much grass it carries: none under houses and the engine, little on bare slopes. */
function layTexture({ field, site }: World): DataTexture {
  const d = new Float32Array(N * N * 2), cell = (HALF * 2) / N;
  for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o += 2) {
    const x = (i + 0.5) * cell - HALF, z = (j + 0.5) * cell - HALF, y = field.at(x, z), steep = Math.hypot(field.at(x + 6, z) - y, field.at(x, z + 6) - y) / 6;
    d[o] = y;
    d[o + 1] = site!.houses.some((h) => outside(h, x, z, 3)) || Math.hypot(x - site!.engine.x, z - site!.engine.z) < 17 ? 0 : Math.max(0, 1 - steep * 1.4);
  }
  const t = new DataTexture(d, N, N, RGFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** A tuft is a handful of blades, five corners each. */
function tuftGeometry(count: number): InstancedBufferGeometry {
  const pos: number[] = [], blade: number[] = [], idx: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const o = b * 5;
    for (const [x, up] of [[-1, 0], [1, 0], [-0.72, 0.55], [0.72, 0.55], [0, 1]]) {
      pos.push(x * 0.085, 0, 0);
      blade.push(up * (0.62 + 0.38 * ((b * 0.618) % 1)), b);
    }
    idx.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4);
  }
  const g = new InstancedBufferGeometry(), root = new Float32Array(count * 4);
  let rnd = 4711;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) root.set([r(), r(), 1.5 + r() * 1.9, (i < count * 0.55 ? 0 : 0.5) + r() * 0.4999], i * 4);
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(pos, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aBlade', new BufferAttribute(new Float32Array(blade), 2));
  g.setAttribute('aRoot', new InstancedBufferAttribute(root, 4));
  g.setIndex(idx);
  g.instanceCount = count;
  return g;
}

/** Grass around the boots. */
export function Grass() {
  const world = useWorld(), { atmosphere: a, quality } = world;
  const { mesh, lay } = useMemo(() => {
    const lay = layTexture(world);
    const material = patchWorldMaterial(new MeshLambertMaterial({ side: DoubleSide }), world.uniforms, {
      key: 'gf-grass', burnKeep: '0.0', vertexPars: VERTEX_PARS, vertex: VERTEX, albedo: ALBEDO,
      uniforms: { uLay: { value: lay }, uGrassA: { value: a.grassA }, uGrassB: { value: a.grassB }, uSoil: { value: a.soil } },
      fragmentPars: 'varying vec3 vLeaf; varying float vUp; varying vec4 vBurnS;',
    });
    const mesh = new Mesh(tuftGeometry(quality.grass), material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return { mesh, lay };
  }, [world, a, quality.grass]);
  useEffect(() => () => {
    mesh.geometry.dispose();
    mesh.material.dispose();
    lay.dispose();
  }, [mesh, lay]);
  return <primitive object={mesh} />;
}
