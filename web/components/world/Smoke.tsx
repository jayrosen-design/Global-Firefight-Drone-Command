'use client';
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, BoxGeometry, Color, CustomBlending, type IUniform, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector2, Vector3 } from 'three';
import { noiseTexture3D } from '@/lib/render/noise';
import { WORLD_PARS } from '@/lib/render/glsl';
import { BAYER } from '@/lib/render/pipelineShaders';
import { useGame } from '@/store/gameStore';
import { intensity } from '@/lib/engine/fire';
import type { LocalFire } from '@/components/tactical/useLocalPlacements';
import { useWorld } from './World';

/** Uniforms the pipeline fills in before drawing the volumes. */
export const volumeUniforms = () => ({ uDepth: { value: null } as IUniform, uRes: { value: new Vector2(1, 1) }, uNearFar: { value: new Vector2(1, 1) } });

const VERT = /* glsl */ `
varying vec3 vWp;
void main() {
  vWp = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0);
}`;

/**
 * A bent, widening convection column raymarched through tiled 3D noise. Sunlit
 * from outside, fire-lit from below, and thin at the base where the flames are.
 */
const FRAG = /* glsl */ `
precision highp sampler3D;
${WORLD_PARS}
uniform sampler3D uNoise3;
uniform sampler2D uDepth;
uniform vec2 uRes;
uniform vec2 uNearFar;
uniform vec3 uBase;      // foot of the column
uniform vec4 uShape;     // base radius, height, drift at the top (x, z)
uniform vec2 uPower;     // density, fire strength
uniform float uSeed;
uniform vec3 uSoot;
uniform vec3 uLo;        // bounding box
uniform vec3 uHi;
varying vec3 vWp;
${BAYER}

float shell(vec3 p, out float h, out float rr) {
  h = (p.y - uBase.y) / uShape.y;
  if (h < -0.02 || h > 1.0) { rr = 9.0; return 0.0; }
  float hh = max(h, 0.0);
  vec2 c = uBase.xz + uShape.zw * (hh * hh * 0.75 + hh * 0.25)
         + vec2(sin(hh * 7.0 + uSeed * 9.0 - uTime * 0.07), cos(hh * 6.0 + uSeed * 5.0 - uTime * 0.06)) * uShape.x * hh * 0.5;
  float r = uShape.x * (0.95 + 2.3 * pow(hh, 0.85));
  rr = length(p.xz - c) / r;
  float column = smoothstep(1.0, 0.4, rr);
  // At the ground smoke comes off the flaming ring; by a tenth of the way up it has closed into one column.
  float feed = exp(-pow((rr - 0.78) / 0.24, 2.0)) * 0.85;
  return mix(feed, column, smoothstep(0.0, 0.13, h)) * smoothstep(-0.02, 0.03, h) * smoothstep(1.0, 0.6, h);
}
float coarse(vec3 p, out float h, out float rr, out vec3 q) {
  float e = shell(p, h, rr);
  if (e < 0.004) return 0.0;
  float a = h * 2.6 + uSeed * 6.28 + uTime * 0.012;
  vec2 s = mat2(cos(a), sin(a), -sin(a), cos(a)) * (p.xz - uBase.xz - uShape.zw * h);
  q = vec3(s.x, p.y * 0.66 - uTime * (17.0 - 8.0 * h), s.y) / (uShape.x * 2.9) + uSeed;
  float n = texture(uNoise3, q).r;
  return clamp((n - (1.0 - e) * 0.72 - 0.08) * 3.0, 0.0, 1.0);
}
void main() {
  if (uVision > 1.5) discard;          // lidar sees straight through
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWp - ro);
  // Slab test against the column's bounding box (the proxy mesh draws its far side).
  vec3 inv = 1.0 / rd, a = (uLo - ro) * inv, b = (uHi - ro) * inv;
  vec3 mn = min(a, b), mx = max(a, b);
  float t0 = max(max(mn.x, mn.y), max(mn.z, 0.0)), t1 = min(min(mx.x, mx.y), mx.z);
  // Stop at solid geometry.
  vec2 uv = gl_FragCoord.xy * uRes;
  float z = texture2D(uDepth, uv).r * 2.0 - 1.0;
  float vz = 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
  vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  t1 = min(t1, vz / max(dot(rd, fwd), 0.05));
  if (t1 <= t0) discard;

  float jitter = bayer4(gl_FragCoord.xy);
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * jitter;
  float trans = 1.0;
  vec3 sum = vec3(0.0);
  float sig = uPower.x * (uVision > 0.5 ? 0.10 : 1.0);   // thermal looks through most of it
  float mu = dot(rd, uSunDir);
  float phase = 0.6 + 0.8 * pow(max(mu, 0.0), 8.0) + 0.3 * max(mu, 0.0);
  vec3 sunlight = mix(vec3(dot(uSunCol, vec3(0.3, 0.5, 0.2))), uSunCol, 0.45);   // soot greys the light it scatters
  vec3 skyAmb = (uZenith * 0.7 + uHaze * 0.3) * 0.75;
  float reach = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t, q;
    float h, rr;
    float d = coarse(p, h, rr, q);
    if (d > 0.01) {
      float e = texture(uNoise3, q * 4.1 + vec3(0.0, uTime * 0.03, 0.0)).g;
      d = clamp(d - e * 0.5 * (1.1 - d), 0.0, 1.0);
      d *= mix(0.16, 1.0, smoothstep(30.0, 420.0, t));   // flying inside it, the pilot can still see the ground
      if (d > 0.004) {
        // Two taps toward the sun: enough for bright rims and dark hearts.
        float sh, sr; vec3 sq;
        float s = coarse(p + uSunDir * uShape.x * 0.45, sh, sr, sq) + coarse(p + uSunDir * uShape.x * 1.25, sh, sr, sq) * 1.6;
        float sun = exp(-s * 1.55) * (1.0 - exp(-d * 5.0) * 0.45);
        float under = exp(-max(p.y - uBase.y, 0.0) / 44.0) * exp(-rr * rr * 0.5);
        float flick = 0.84 + 0.16 * sin(uTime * 7.0 + q.x * 9.0) * sin(uTime * 4.3 + q.z * 11.0);
        vec3 soot = mix(uSoot * 0.45, uSoot, smoothstep(0.04, 0.55, h));
        vec3 light = sunlight * sun * phase * 0.6 + skyAmb * (0.5 + 0.6 * h);
        vec3 c = soot * light + vec3(1.0, 0.24, 0.035) * under * uPower.y * flick * (0.2 + 1.6 * (1.0 - e)) * 1.8;
        float ext = d * sig * dt * mix(1.25, 0.55, h);
        float at = exp(-ext);
        sum += c * (1.0 - at) * trans;
        reach += t * (1.0 - at) * trans;
        trans *= at;
        if (trans < 0.015) break;
      }
    }
    t += dt;
  }
  float alpha = 1.0 - trans;
  if (alpha < 0.003) discard;
  if (uVision > 0.5) { gl_FragColor = vec4(vec3(0.05) * alpha, alpha); return; }
  sum = applyAir(sum / alpha, ro + rd * (reach / alpha)) * alpha;
  gl_FragColor = vec4(sum, alpha);
}`;

const box = new BoxGeometry(1, 1, 1);

/** One raymarched column per fire, following its burning front as it moves. Drawn by the pipeline, not the main pass. */
export function Smoke({ fires, volume }: { fires: LocalFire[]; volume: ReturnType<typeof volumeUniforms> }) {
  const world = useWorld();
  const steps = world.quality.smokeSteps;
  const plumes = useMemo(
    () =>
      fires.map((lf, i) => {
        const h = Math.abs(Math.sin(lf.x * 12.9 + lf.z * 78.2 + i)) % 1;
        const uniforms = {
          ...world.uniforms, ...volume,
          uNoise3: { value: noiseTexture3D() },
          uBase: { value: new Vector3(lf.x, lf.y, lf.z) },
          uShape: { value: [80, 700, 0, 0] },
          uPower: { value: new Vector2(0, 0) },
          uSeed: { value: h },
          uSoot: { value: new Color('#66676b') },
          uLo: { value: new Vector3() },
          uHi: { value: new Vector3() },
        };
        const mesh = new Mesh(box, new ShaderMaterial({
          vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: { STEPS: steps }, transparent: true, depthWrite: false, depthTest: false, side: BackSide,
          blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
        }));
        mesh.frustumCulled = true;
        return { lf, mesh, uniforms, fill: 0, radius: 60, x: lf.x, z: lf.z };
      }),
    [fires, world, volume, steps],
  );
  useEffect(() => {
    for (const p of plumes) world.volumes.add(p.mesh);
    return () => {
      for (const p of plumes) {
        world.volumes.remove(p.mesh);
        p.mesh.material.dispose();
      }
    };
  }, [plumes, world]);

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1), live = useGame.getState().fires;
    for (const p of plumes) {
      const f = live.find((q) => q.id === p.lf.fire.id);
      const front = world.sim.fronts.find((q) => q.id === p.lf.fire.id);
      const it = f && !f.extinguished ? 0.35 + intensity(f) * 0.75 : 0;
      // Builds in seconds, lingers and thins after the fire is out.
      if (p.fill === 0 && it > 0) p.fill = it;
      p.fill += (it - p.fill) * dt * (it > p.fill ? 0.8 : 0.14);
      p.mesh.visible = p.fill > 0.015;
      if (!p.mesh.visible) continue;
      const tx = front && front.mass > 1 ? front.x : p.x, tz = front && front.mass > 1 ? front.z : p.z;
      p.x += (tx - p.x) * Math.min(1, dt * 0.6);
      p.z += (tz - p.z) * Math.min(1, dt * 0.6);
      p.radius += ((front && front.mass > 1 ? front.radius : 90) - p.radius) * Math.min(1, dt * 0.5);
      const near = !!world.site, r = Math.max(near ? 26 : 48, p.radius * 1.02), h = (760 + 1150 * Math.min(1.1, p.fill)) * (near ? 0.55 : 1);
      const y = world.field.at(p.x, p.z);
      const drift = h * (near ? 0.028 : 0.05), dx = world.wind.x * drift, dz = world.wind.y * drift;
      const u = p.uniforms;
      u.uBase.value.set(p.x, y - 6, p.z);
      u.uShape.value = [r, h, dx, dz];
      u.uPower.value.set(0.034 * Math.min(1, p.fill * 1.25), Math.min(1.2, p.fill * 1.15));
      // From the ground the upwind side of the column is in plain sight, so its box has to clear it.
      const top = r * 3.3, foot = near ? r * 2 : r;
      u.uLo.value.set(Math.min(p.x - foot, p.x + dx - top), y - 30, Math.min(p.z - foot, p.z + dz - top));
      u.uHi.value.set(Math.max(p.x + foot, p.x + dx + top), y + h, Math.max(p.z + foot, p.z + dz + top));
      p.mesh.position.copy(u.uLo.value).add(u.uHi.value).multiplyScalar(0.5);
      p.mesh.scale.copy(u.uHi.value).sub(u.uLo.value);
      p.mesh.updateMatrixWorld();
    }
  }, -1);
  return null;
}
