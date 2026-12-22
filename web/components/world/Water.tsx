'use client';
import { useMemo } from 'react';
import { ShaderMaterial, Vector3 } from 'three';
import { WATER_LEVEL } from '@/lib/tactical/local';
import { WORLD_PARS } from '@/lib/render/glsl';
import { useWorld } from './World';

const VERT = /* glsl */ `
varying vec3 vWp;
void main() {
  vWp = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0);
}`;
const FRAG = /* glsl */ `
${WORLD_PARS}
uniform vec3 uWater;
uniform vec3 uWash;   // drone x, z and downwash strength
uniform vec2 uWind;
varying vec3 vWp;
void main() {
  vec3 v = vWp - cameraPosition;
  float dist = length(v);
  vec3 I = v / dist;
  if (uVision > 0.5) { gl_FragColor = vec4(vec3(uVision < 1.5 ? 0.02 + thermal(vWp.xz, 0.0) * 0.25 : 0.0), 1.0); return; }
  vec2 p = vWp.xz;
  vec2 flow = normalize(uWind + 0.001) * uTime;
  float k = 1.0 / (1.0 + dist * 0.0016);
  vec2 n = (texture2D(uNoise, p * 0.019 + flow * 0.010).rb - 0.5) * 0.9
         + (texture2D(uNoise, p * 0.071 - flow.yx * 0.021).br - 0.5) * 0.7
         + (texture2D(uNoise, p * 0.23 + flow * 0.05).rb - 0.5) * 0.45 * k;
  // Rotor downwash: rings racing outward under a low drone.
  vec2 w = p - uWash.xy;
  float r = length(w);
  n += (w / max(r, 0.5)) * sin(r * 0.62 - uTime * 15.0) * exp(-r * 0.045) * uWash.z * 1.1;
  vec3 N = normalize(vec3(n.x * 0.23 * (0.35 + 0.65 * k), 1.0, n.y * 0.23 * (0.35 + 0.65 * k)));
  vec3 R = reflect(I, N);
  R.y = abs(R.y);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(-I, N), 0.0), 5.0);
  vec3 col = uWater * (0.55 + 0.45 * max(uSunDir.y, 0.1)) * (0.6 + 0.4 * uHorizon);
  col = mix(col, skyColor(R), clamp(fres, 0.0, 1.0));
  col += min(uSunCol * pow(max(dot(R, uSunDir), 0.0), 380.0) * 5.5, vec3(3.2));   // capped, or the glitter path swallows whatever flies over it
  // The burning bank, mirrored: walk the reflected ray across the fire map.
  vec2 dir = R.xz / max(R.y, 0.12);
  float fire = 0.0;
  for (int i = 1; i <= 4; i++) { vec2 uv = gridUv(p + dir * (9.0 * float(i * i))); fire += textureLod(uBurn, uv, 1.5 + float(i) * 0.6).r * onGrid(uv); }
  col += vec3(1.0, 0.36, 0.07) * fire * (0.35 + 2.2 * fres);
  col += vec3(0.75, 0.8, 0.82) * smoothstep(0.55, 1.0, uWash.z * exp(-r * 0.06) * (0.6 + 0.6 * texture2D(uNoise, p * 0.2 - uTime * 0.2).g)) * 0.35;
  gl_FragColor = vec4(applyAir(col, vWp), 1.0);
}`;

/** River surface. Flat plane: terrain hides it everywhere but the carved channel. */
export function Water({ wash }: { wash?: Vector3 }) {
  const world = useWorld();
  const material = useMemo(
    () => new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...world.uniforms, uWater: { value: world.atmosphere.water }, uWash: { value: wash ?? new Vector3() } } }),
    [world, wash],
  );
  return (
    <mesh position={[0, WATER_LEVEL, 0]} rotation={[-Math.PI / 2, 0, 0]} material={material}>
      <planeGeometry args={[12000, 12000]} />
    </mesh>
  );
}
