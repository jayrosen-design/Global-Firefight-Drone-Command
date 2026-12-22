'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, Mesh, ShaderMaterial } from 'three';
import { WORLD_PARS } from '@/lib/render/glsl';
import { useWorld, type World } from './World';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;
const FRAG = /* glsl */ `
${WORLD_PARS}
uniform float uDeck;
uniform vec2 uWind;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  if (uVision > 0.5) { gl_FragColor = vec4(vec3(uVision < 1.5 ? 0.02 + 0.03 * exp(-max(d.y, 0.0) * 6.0) : 0.0), 1.0); return; }
  vec3 col = skyColor(d);
  float s = max(dot(d, uSunDir), 0.0);
  // Sun disc, dulled by smoke near the horizon.
  col += uSunCol * smoothstep(0.99985, 0.99995, s) * 14.0 * smoothstep(-0.02, 0.12, d.y);
  col += uSunCol * pow(s, 900.0) * 1.6;
  if (d.y > 0.012) {
    // High smoke deck: two drifting layers on a plane, silver-lined toward the sun, under-lit by the fires.
    vec2 p = cameraPosition.xz + d.xz / d.y * 1500.0;
    vec2 q = p * 0.00011 + uWind * uTime * 0.00002;
    float a = texture2D(uNoise, q).a * 0.62 + texture2D(uNoise, q * 3.1 + 0.37).r * 0.28 + texture2D(uNoise, q * 9.3).b * 0.1;
    float cover = smoothstep(1.0 - uDeck * 0.72, 1.12 - uDeck * 0.35, a + 0.12);
    float thick = smoothstep(0.4, 0.95, a);
    float fade = smoothstep(0.012, 0.16, d.y);
    vec3 dark = mix(uHaze * 0.34, uZenith * 0.55, 0.4);
    vec3 lit = uHorizon * 0.85 + uSunCol * (0.10 + 0.30 * pow(s, 6.0));
    vec3 c = mix(lit, dark, thick * 0.85);
    for (int i = 0; i < 6; i++) {
      vec2 v = p - uFronts[i].xz;
      c += vec3(1.0, 0.27, 0.05) * uFronts[i].w * exp(-dot(v, v) / 3.2e6) * 0.42 * thick;
    }
    col = mix(col, c, cover * fade * 0.92);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export const createSkyMaterial = (world: World) =>
  new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...world.uniforms, uDeck: { value: world.atmosphere.deck } }, side: BackSide, depthWrite: false });

export function Sky() {
  const world = useWorld();
  const ref = useRef<Mesh>(null);
  const material = useMemo(() => createSkyMaterial(world), [world]);
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));
  // Drawn at the far plane after the other opaque geometry, so hidden sky costs nothing.
  return (
    <mesh ref={ref} material={material} frustumCulled={false} renderOrder={50}>
      <sphereGeometry args={[1, 48, 24]} />
    </mesh>
  );
}
