'use client';
import { useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial, RGFormat, UnsignedByteType } from 'three';
import { footHeight } from '@/lib/engine/firefighter';
import { forestDensity, terrainHeight, WATER_LEVEL } from '@/lib/tactical/local';
import { patchWorldMaterial } from '@/lib/render/glsl';
import { useWorld } from './World';

/** Half-width of the finely tessellated arena; beyond it the mesh stretches out to the mountains. */
const INNER = 3300;
const OUTER = 15000;

/** On foot the fine part is the working area, its vertices on the height field's own samples, so boots meet the ground. */
const FOOT_CELLS = 40;

/**
 * One continuous mesh from the drone's feet to the horizon: even spacing across
 * the arena, then geometrically growing cells, so there are no seams or LOD pops.
 */
function buildTerrain(height: (x: number, z: number) => number, segments: number, footStep: number): BufferGeometry {
  const n = segments + 1, innerShare = footStep ? (FOOT_CELLS * 2) / segments : 0.76, inner = footStep ? FOOT_CELLS * footStep : INNER;
  const axis = Float32Array.from({ length: n }, (_, i) => {
    const t = (i / segments) * 2 - 1, a = Math.abs(t), s = Math.sign(t);
    if (a <= innerShare) return s * (a / innerShare) * inner;
    const u = (a - innerShare) / (1 - innerShare);
    return s * inner * Math.pow(OUTER / inner, u);
  });
  const pos = new Float32Array(n * n * 3);
  for (let j = 0, o = 0; j < n; j++)
    for (let i = 0; i < n; i++, o += 3) {
      pos[o] = axis[i];
      pos[o + 1] = height(axis[i], axis[j]);
      pos[o + 2] = axis[j];
    }
  const idx = new Uint32Array(segments * segments * 6);
  for (let j = 0, o = 0; j < segments; j++)
    for (let i = 0; i < segments; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.set((i + j) & 1 ? [a, c, b, b, c, d] : [a, c, d, a, d, b], o);
      o += 6;
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

/** Canopy density map, so far-off ground reads as forest long after individual trees stop drawing. */
function landTexture(seed: number): DataTexture {
  const N = 256, half = INNER, d = new Uint8Array(N * N * 2);
  for (let j = 0, o = 0; j < N; j++)
    for (let i = 0; i < N; i++, o += 2) {
      const x = ((i + 0.5) / N) * 2 * half - half, z = ((j + 0.5) / N) * 2 * half - half;
      d[o] = forestDensity(x, z, seed) * 255;
      d[o + 1] = 0;
    }
  const t = new DataTexture(d, N, N, RGFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const ALBEDO = /* glsl */ `
vec2 p = vWp.xz;
float broad = texture2D(uNoise, p * 0.0013).a, mid = texture2D(uNoise, p * 0.0125).r;
float fine = texture2D(uNoise, p * 0.085).b, grit = texture2D(uNoise, p * 0.31).b;
float dist = length(vWp - cameraPosition);
float near = 1.0 - smoothstep(250.0, 1500.0, dist);
vec3 gn = normalize(vGn);
float slope = 1.0 - gn.y;
vec3 g = mix(uGrassA, uGrassB, smoothstep(0.34, 0.66, broad * 0.55 + mid * 0.45));
g = mix(g, mix(uSoil, g, 0.45), smoothstep(0.6, 0.8, mid * 0.6 + fine * 0.45) * 0.7);
g *= 0.68 + 0.64 * mix(0.5, fine * 0.6 + grit * 0.4, 0.35 + 0.65 * near);
// Forest floor and, further out, the canopy itself.
vec2 luv = (p + ${INNER.toFixed(1)}) / ${(INNER * 2).toFixed(1)};
float inArena = step(0.0, luv.x) * step(luv.x, 1.0) * step(0.0, luv.y) * step(luv.y, 1.0);
float woods = mix(smoothstep(0.42, 0.6, mid * 0.5 + broad * 0.5), texture2D(uLand, luv).r, inArena);
float crowns = texture2D(uNoise, p * 0.034).g;
vec3 canopy = uCanopy * (0.45 + 1.15 * crowns);
g = mix(g, canopy, woods * mix(0.92, 0.55, near));
// Rock on steep faces, with strata.
float strata = texture2D(uNoise, vec2(vWp.y * 0.011 + mid * 0.25, p.x * 0.0012)).b;
vec3 rock = uRock * (0.5 + 0.75 * strata) * (0.75 + 0.5 * fine);
g = mix(g, rock, smoothstep(0.17, 0.36, slope + (mid - 0.5) * 0.16));
// Silt and gravel along the water line.
float bank = smoothstep(9.0, 1.5, vWp.y - (${WATER_LEVEL.toFixed(1)}) + (mid - 0.5) * 5.0);
g = mix(g, mix(uSoil, uRock, 0.7) * (0.5 + 0.45 * fine), bank);
diffuseColor.rgb = g * 1.35;
heat = 0.07 + 0.10 * fine * near + 0.05 * (1.0 - woods);
// Bump: finite differences of the same noise, faded with distance so it never shimmers.
{
  float e = 0.012;
  vec2 uvA = p * 0.034, uvB = p * 0.12;
  // Canopy relief takes over from real trees with distance; up close only small ground texture remains.
  float hA = 5.0 * woods * (1.0 - 0.9 * near), hB = 0.32 * near;
  float h0 = texture2D(uNoise, uvA).g * hA + texture2D(uNoise, uvB).r * hB;
  float hx = texture2D(uNoise, uvA + vec2(e, 0.0)).g * hA + texture2D(uNoise, uvB + vec2(e * 3.53, 0.0)).r * hB;
  float hz = texture2D(uNoise, uvA + vec2(0.0, e)).g * hA + texture2D(uNoise, uvB + vec2(0.0, e * 3.53)).r * hB;
  float w = e / 0.034;
  nrm = normalize(gn - vec3(hx - h0, 0.0, hz - h0) / w * (1.0 - smoothstep(2600.0, 6000.0, dist)));
}`;

export function Ground() {
  const world = useWorld();
  const { seed, atmosphere: a, quality, site, field } = world;
  const geometry = useMemo(() => buildTerrain(site ? footHeight(site) : (x, z) => terrainHeight(x, z, seed), quality.terrainSegments, site ? field.step : 0), [seed, site, field, quality.terrainSegments]);
  const land = useMemo(() => landTexture(seed), [seed]);
  const material = useMemo(
    () =>
      patchWorldMaterial(new MeshLambertMaterial(), world.uniforms, {
        key: 'gf-ground',
        uniforms: { uLand: { value: land }, uGrassA: { value: a.grassA }, uGrassB: { value: a.grassB }, uSoil: { value: a.soil }, uRock: { value: a.rock }, uCanopy: { value: a.canopy } },
        vertexPars: 'varying vec3 vGn;',
        vertex: 'vGn = normal;',
        fragmentPars: 'varying vec3 vGn; uniform sampler2D uLand; uniform vec3 uGrassA, uGrassB, uSoil, uRock, uCanopy;',
        albedo: ALBEDO,
      }),
    [world, land, a],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => { land.dispose(); material.dispose(); }, [land, material]);
  return <mesh geometry={geometry} material={material} receiveShadow castShadow />;
}
