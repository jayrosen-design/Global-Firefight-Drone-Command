'use client';
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial } from 'three';
import { WORLD_PARS } from '@/lib/render/glsl';
import { useGame } from '@/store/gameStore';
import { intensity } from '@/lib/engine/fire';
import type { LocalFire } from '@/components/tactical/useLocalPlacements';
import { useWorld } from './World';

const VERT = /* glsl */ `
attribute vec4 iPos;    // xyz base, w height
attribute vec2 iFlame;  // seed, burn
uniform float uTime;
uniform vec2 uWind;
varying vec2 vUv;
varying vec2 vF;
varying vec3 vWp;
void main() {
  vUv = vec2(uv.x * 2.0 - 1.0, uv.y);
  vF = iFlame;
  vec3 toCam = cameraPosition - iPos.xyz;
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
  float breathe = 0.82 + 0.18 * sin(uTime * (3.0 + iFlame.x * 4.0) + iFlame.x * 40.0);
  float h = iPos.w * breathe, w = iPos.w * (0.5 + 0.22 * iFlame.x);
  vec3 p = iPos.xyz + right * vUv.x * w;
  p.y += uv.y * h - 1.0;
  p.xz += uWind * uv.y * uv.y * h * 0.030;   // lean with the wind
  p += normalize(toCam) * 2.0;                // clear the ground and trunk it burns on
  vWp = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = /* glsl */ `
${WORLD_PARS}
uniform vec4 uEye;
varying vec2 vUv;
varying vec2 vF;
varying vec3 vWp;
void main() {
  float t = uTime * (0.85 + vF.x * 0.4);
  vec2 uv = vUv;
  float n1 = texture2D(uNoise, vec2(uv.x * 0.21 + vF.x * 7.0, uv.y * 0.30 - t * 0.62 + vF.x)).r;
  float n2 = texture2D(uNoise, vec2(uv.x * 0.47 + vF.x * 3.0 + n1 * 0.2, uv.y * 0.62 - t * 1.25)).g;
  uv.x += (n1 - 0.5) * 1.9 * uv.y;
  float width = mix(0.86, 0.10, pow(uv.y, 0.7));
  float body = 1.0 - abs(uv.x) / width;
  float f = body * 1.05 + (n2 - 0.42) * 1.9 * (0.35 + uv.y) - uv.y * uv.y * 0.75;
  float a = smoothstep(0.02, 0.42, f) * smoothstep(0.0, 0.07, uv.y) * (1.0 - smoothstep(0.86, 1.0, uv.y)) * smoothstep(1.0, 0.8, abs(vUv.x));
  a *= smoothstep(0.03, 0.3, vF.y);
  if (a < 0.004) discard;
  float temp = clamp(f * 0.72 - uv.y * 0.5 + 0.06, 0.0, 1.0);
  // Soot red → orange → yellow-white, in linear HDR so bloom and tone mapping do the rest.
  vec3 c = mix(vec3(0.55, 0.030, 0.003), vec3(2.0, 0.34, 0.022), smoothstep(0.04, 0.38, temp));
  c = mix(c, vec3(4.6, 1.55, 0.20), smoothstep(0.36, 0.74, temp));
  c = mix(c, vec3(6.0, 3.6, 1.1), smoothstep(0.80, 1.0, temp));
  // Seen from the ground there are ten in a row behind each other: redder, thinner, so they do not add up to white.
  if (uEye.w > 0.0) { c *= vec3(0.50, 0.36, 0.26); a *= 0.55 + 0.4 * temp; }
  if (uVision > 1.5) { gl_FragColor = vec4(a * 0.5, 0.0, 0.0, a * 0.5); return; }
  if (uVision > 0.5) { gl_FragColor = vec4(vec3(mix(0.7, 6.5, temp * temp)) * a, a * 0.75); return; }   // hottest at the root, so each tongue still reads
  vec3 v = vWp - cameraPosition;
  float haze = exp(-length(v) * uFog.x * 0.55);
  gl_FragColor = vec4(c * a * haze, a * mix(0.6, 0.92, temp));   // hot flame hides what is behind it, so sheets of fire keep their shape
}`;

/** Deterministic per-cell jitter, so a cell's flames stay put while it burns. */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Flames stand on the cells that are actually burning. Rebuilt from the grid each
 * simulation step (10 Hz); motion between steps is all in the shader.
 */
export function Flames({ fires }: { fires: LocalFire[] }) {
  const world = useWorld();
  const cap = world.quality.flames;
  const { mesh, pos, dat } = useMemo(() => {
    const plane = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.attributes.position = plane.attributes.position;
    g.attributes.uv = plane.attributes.uv;
    const pos = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    const dat = new InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('iPos', pos);
    g.setAttribute('iFlame', dat);
    g.instanceCount = 0;
    const m = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: world.uniforms, transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    });
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 60;
    return { mesh, pos, dat };
  }, [world, cap]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose(); }, [mesh]);

  const last = useMemo(() => ({ v: -1 }), []);
  useFrame(() => {
    const { sim, field } = world;
    if (sim.version === last.v) return;
    last.v = sim.version;
    const p = pos.array as Float32Array, d = dat.array as Float32Array;
    let n = 0;
    // Houses first: a tongue at every window and rafter that burns.
    for (const { tongues: t, tongueCount } of world.homes) for (let k = 0; k < tongueCount && n < cap; k++, n++) {
      p.set(t.subarray(k * 6, k * 6 + 4), n * 4);
      d[n * 2] = t[k * 6 + 5]; d[n * 2 + 1] = t[k * 6 + 4];
    }
    // Fewer flames per cell when a big front would overflow the budget.
    let cells = 0;
    sim.forEachBurning(() => cells++);
    const per = Math.max(1, Math.min(3, Math.floor((cap - n) / Math.max(1, cells))));
    sim.forEachBurning((x, z, b, cell) => {
      for (let k = 0; k < per && n < cap; k++) {
        const h1 = hash(cell * 3 + k * 17), h2 = hash(cell * 5 + k * 31 + 7), h3 = hash(cell * 11 + k * 13 + 3);
        const fx = x + (h1 - 0.5) * sim.cell * 1.25, fz = z + (h2 - 0.5) * sim.cell * 1.25;
        // Mostly waist-to-treetop flame; now and then a whole tree torches.
        const tall = (4 + 13 * h3 + 26 * h3 ** 7) * (0.3 + 0.85 * b);
        p[n * 4] = fx; p[n * 4 + 1] = field.at(fx, fz); p[n * 4 + 2] = fz; p[n * 4 + 3] = tall;
        d[n * 2] = h1; d[n * 2 + 1] = b;
        n++;
      }
    });
    // Fires beyond the grid (real-scale maps reach 25 km) still show as a burning cluster.
    const live = useGame.getState().fires;
    for (const lf of fires) {
      if (sim.index(lf.x, lf.z) >= 0) continue;
      const f = live.find((q) => q.id === lf.fire.id);
      if (!f || f.extinguished) continue;
      const it = intensity(f), r = 60 + it * 200;
      for (let k = 0; k < 40 && n < cap; k++) {
        const a = hash(k * 3 + lf.x) * 6.283, q = 0.5 + 0.5 * hash(k * 7 + lf.z);
        p[n * 4] = lf.x + Math.cos(a) * r * q; p[n * 4 + 1] = lf.y; p[n * 4 + 2] = lf.z + Math.sin(a) * r * q; p[n * 4 + 3] = 14 + it * 34 * hash(k);
        d[n * 2] = hash(k * 13); d[n * 2 + 1] = 0.8;
        n++;
      }
    }
    (mesh.geometry as InstancedBufferGeometry).instanceCount = n;
    pos.clearUpdateRanges(); dat.clearUpdateRanges();
    pos.addUpdateRange(0, n * 4); dat.addUpdateRange(0, n * 2);
    pos.needsUpdate = dat.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}
