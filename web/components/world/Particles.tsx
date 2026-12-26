'use client';
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial } from 'three';
import { WORLD_PARS } from '@/lib/render/glsl';
import { Kind } from '@/lib/sim/particles';
import { useGame } from '@/store/gameStore';
import { useWorld } from './World';

const VERT = /* glsl */ `
attribute vec4 iPos;   // xyz, size
attribute vec4 iVel;   // xyz, age 0..1
attribute vec4 iCol;   // rgb, kind
uniform vec4 uEye;     // w > 0: seen by someone on foot, a few metres away
varying vec2 vUv;
varying vec4 vCol;
varying float vAge;
varying vec3 vWp;
varying float vSeed;
void main() {
  vUv = position.xy * 2.0;
  vCol = iCol;
  vAge = iVel.w;
  vSeed = fract(dot(iCol.rgb, vec3(3.1, 7.7, 1.3)) + float(gl_InstanceID) * 0.618);
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  vec3 vel = mat3(viewMatrix) * iVel.xyz;
  // Falling suppressant and embers streak along their screen-space motion.
  float stretchy = step(iCol.w, 0.5) * 0.055 + step(2.5, iCol.w) * step(iCol.w, 3.5) * 0.022 + step(4.5, iCol.w) * 0.03;
  vec2 dir = length(vel.xy) > 0.01 ? normalize(vel.xy) : vec2(0.0, 1.0);
  float len = iPos.w + length(vel.xy) * stretchy;
  vec2 along = dir * position.y * 2.0 * len, side = vec2(dir.y, -dir.x) * position.x * 2.0 * iPos.w;
  if (stretchy == 0.0) { along = vec2(0.0, position.y * 2.0 * iPos.w); side = vec2(position.x * 2.0 * iPos.w, 0.0); }
  // Embers never shrink below a pixel or two, or the far front loses its sparkle.
  if (iCol.w > 2.5 && iCol.w < 3.5) { float s = max(1.0, -mv.z * 0.0011 / iPos.w); along *= s; side *= s; }
  // Close up, water is many thin threads and an ember is a dot.
  if (uEye.w > 0.0) {
    if (iCol.w < 0.5) side *= 0.5;
    else if (iCol.w > 2.5 && iCol.w < 3.5) { along *= 0.62; side *= 0.5; }
  }
  mv.xy += along + side;
  vWp = iPos.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
${WORLD_PARS}
uniform vec4 uEye;
varying vec2 vUv;
varying vec4 vCol;
varying float vAge;
varying vec3 vWp;
varying float vSeed;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0) discard;
  float soft = 1.0 - r2;
  float k = vCol.w;
  bool foot = uEye.w > 0.0;
  if (uVision > 1.5) discard;
  vec3 sunlit = uSunCol * 0.13 + uZenith * 0.45 + uHaze * 0.4;
  if (k > 2.5 && k < 3.5) {
    float cool = 1.0 - vAge;
    float tw = 0.6 + 0.4 * sin(uTime * 22.0 + vSeed * 60.0);
    vec3 c = mix(vec3(1.0, 0.10, 0.01), vec3(5.5, 1.9, 0.35), cool * cool) * tw * soft * (foot ? 0.9 : 2.2);
    gl_FragColor = vec4(uVision > 0.5 ? vec3(2.0) * soft * cool : c, 0.0);
    return;
  }
  float a; vec3 c = vCol.rgb;
  if (k < 0.5) {
    // Suppressant: opaque slug that shreds into rain; bright rim where the sun comes through.
    float rip = texture2D(uNoise, vec2(vUv.x * 0.22, vUv.y * 0.07) + vSeed * 9.0).b * 0.7 + texture2D(uNoise, vUv * 0.3 + vSeed * 4.0).r * 0.3;
    a = smoothstep(0.35, 0.85, soft * 0.8 + (rip - 0.4) * 1.5) * mix(0.9, 0.45, smoothstep(0.0, 0.16, vAge));
    c *= sunlit * (0.6 + 0.9 * vSeed) * (0.75 + 0.5 * rip);
    if (foot) {
      a = smoothstep(0.38, 0.95, soft * 0.6 + (rip - 0.4) * 2.0) * mix(0.6, 0.3, smoothstep(0.0, 0.2, vAge));
      c *= 0.7 + 1.3 * smoothstep(0.5, 0.72, rip) * vSeed;
    }
    if (uVision > 0.5) c = vec3(0.01);
  } else if (k > 4.5) {
    a = soft * 0.6 * (1.0 - vAge);
    c *= uVision > 0.5 ? vec3(0.01) : sunlit * (1.1 + 1.6 * vSeed);
  } else {
    float n = texture2D(uNoise, vUv * 0.13 + vSeed * 5.0 + vec2(0.0, -vAge * 0.12)).g * 0.6 + texture2D(uNoise, vUv * 0.3 + vSeed).r * 0.4;
    a = soft * soft * smoothstep(0.25, 0.8, n + soft * 0.4) * smoothstep(0.0, 0.12, vAge) * (1.0 - vAge);
    float strength = k > 3.5 ? 0.34 : k > 1.5 ? 0.6 : 0.24;
    // Wisps rather than cotton balls.
    if (foot) a = soft * smoothstep(0.52, 0.95, n + soft * 0.28) * smoothstep(0.0, 0.12, vAge) * (1.0 - vAge) * 1.15;
    a *= strength;
    c *= sunlit * (0.7 + 0.4 * vUv.y * 0.5 + 0.3);
    if (k > 1.5 && k < 2.5) c += vec3(1.0, 0.34, 0.08) * textureLod(uBurn, gridUv(vWp.xz), 2.0).r * 1.5;
    if (uVision > 0.5) c = vec3(k > 1.5 && k < 2.5 ? 0.5 : 0.03);
  }
  if (uVision < 0.5) c = applyAir(c, vWp);
  gl_FragColor = vec4(c * a, a);
}`;

/** Draws the whole particle pool in one call; ember spawning lives here because it is purely visual. */
export function Particles() {
  const world = useWorld();
  const { mesh, attrs } = useMemo(() => {
    const plane = new PlaneGeometry(1, 1), g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.attributes.position = plane.attributes.position;
    const { pos, vel, col } = world.pool;
    const attrs = [pos, vel, col].map((a) => new InstancedBufferAttribute(a, 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute);
    g.setAttribute('iPos', attrs[0]);
    g.setAttribute('iVel', attrs[1]);
    g.setAttribute('iCol', attrs[2]);
    g.instanceCount = 0;
    const m = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: world.uniforms, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 70;
    return { mesh, attrs };
  }, [world]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose(); }, [mesh]);

  const carry = useMemo(() => ({ v: 0 }), []);
  useFrame((_, dtRaw) => {
    const { pool, sim, field, wind } = world, dt = Math.min(dtRaw, 0.05);
    if (!useGame.getState().paused) {
      // Leave a third of the pool free for drops, which matter more than sparks.
      const budget = pool.capacity * 0.62;
      const total = sim.fronts.reduce((a, f) => a + f.mass, 0);
      carry.v += Math.min(dt * total * 1.5, 60);
      const want = Math.min(Math.floor(carry.v), Math.max(0, budget - pool.count));
      carry.v -= Math.floor(carry.v);
      if (want > 0 && total > 0) {
        let left = want;
        const chance = (want / total) * 1.2;
        sim.forEachBurning((x, z, b) => {
          if (left <= 0 || Math.random() > chance * b) return;
          left--;
          const y = field.at(x, z);
          pool.spawn(Kind.Ember, x + (Math.random() - 0.5) * 12, y + 3 + Math.random() * 12, z + (Math.random() - 0.5) * 12, wind.x * 0.5 + (Math.random() - 0.5) * 8, 8 + Math.random() * 16, wind.y * 0.5 + (Math.random() - 0.5) * 8, 0.16 + Math.random() * 0.24, 2.4 + Math.random() * 4.2, 1, 0.5, 0.1, Math.random());
        });
      }
    }
    (mesh.geometry as InstancedBufferGeometry).instanceCount = pool.count;
    for (const a of attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, pool.count * 4);
      a.needsUpdate = true;
    }
  }, -1);
  return <primitive object={mesh} />;
}
