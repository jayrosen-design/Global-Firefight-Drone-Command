/**
 * GLSL shared by every surface in the tactical world, plus the patch that adds it
 * to three's built-in materials. One place decides what haze, burn scars, wet
 * ground, retardant and firelight look like, so terrain, trees, houses and
 * streamed photogrammetry all agree.
 */
import type { IUniform, Material, WebGLProgramParametersWithUniforms } from 'three';

export const WORLD_PARS = /* glsl */ `
uniform float uTime;
uniform float uVision;       // 0 standard, 1 thermal, 2 lidar
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uFog;           // density, height falloff, base height
uniform sampler2D uBurn;     // burn, char, wet, stain
uniform sampler2D uNoise;
uniform vec3 uGrid;          // half extent, 1 / extent, 1 = active
uniform vec3 uStain;
uniform vec4 uFronts[6];     // xyz of each fire front, w = strength

vec2 gridUv(vec2 xz) { return (xz + uGrid.x) * uGrid.y; }
float onGrid(vec2 uv) { vec2 e = step(vec2(0.0), uv) * step(uv, vec2(1.0)); return e.x * e.y * uGrid.z; }
vec4 burnState(vec2 xz) { vec2 uv = gridUv(xz); return textureLod(uBurn, uv, 0.0) * onGrid(uv); }

vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, pow(h, 0.45));
  c = mix(c, uHaze, exp(-h * 8.0) * 0.8);
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunCol * (pow(s, 5.0) * 0.04 + pow(s, 40.0) * 0.13);
  // Fires light the smoke along the skyline behind them.
  for (int i = 0; i < 6; i++) {
    if (uFronts[i].w <= 0.0) continue;
    vec3 v = uFronts[i].xyz - cameraPosition;
    float dist = length(v);
    float a = max(dot(d, v / dist), 0.0);
    c += vec3(1.0, 0.30, 0.06) * uFronts[i].w * pow(a, 22.0) * exp(-h * 5.0) * 0.55 * smoothstep(300.0, 1600.0, dist);
  }
  return c;
}

/** Exponential height fog, lit by the sky it hides. */
vec3 applyAir(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float d = max(length(v), 1.0);
  vec3 dir = v / d;
  float k = dir.y * uFog.y * d;
  float path = abs(k) < 1e-3 ? 1.0 : (1.0 - exp(-k)) / k;
  float od = uFog.x * exp(-(cameraPosition.y - uFog.z) * uFog.y) * d * path;
  float t = exp(-od);
  vec3 air = skyColor(normalize(vec3(dir.x, max(dir.y, 0.015), dir.z)));
  return air + (col - air) * t;
}

/** Anything burning, burnt or wet within a few hundred metres? Most of the map is not, and skips the work below. */
bool nearFire(vec2 xz) { vec2 uv = gridUv(xz); return onGrid(uv) > 0.5 && dot(textureLod(uBurn, uv, 5.0), vec4(1.0)) > 0.0015; }

/** Orange light thrown by the nearby front. Reads blurred mips of the burn map: soft area light, no light sources. */
vec3 fireLight(vec3 wp, vec3 n) {
  vec2 uv = gridUv(wp.xz);
  float px = uGrid.y * 110.0;
  float c = textureLod(uBurn, uv, 3.0).r;
  float r = textureLod(uBurn, uv + vec2(px, 0.0), 3.5).r, l = textureLod(uBurn, uv - vec2(px, 0.0), 3.5).r;
  float f = textureLod(uBurn, uv + vec2(0.0, px), 3.5).r, b = textureLod(uBurn, uv - vec2(0.0, px), 3.5).r;
  float far = textureLod(uBurn, uv, 5.0).r;
  vec3 dir = normalize(vec3((r - l) * 5.0, 0.28 + c * 1.6, (f - b) * 5.0));
  float ndl = clamp(dot(n, dir) * 0.65 + 0.35, 0.0, 1.0);
  float flick = 0.86 + 0.14 * sin(uTime * 9.0 + wp.x * 0.03) * sin(uTime * 13.7 + wp.z * 0.04);
  float e = (c * 1.5 + (r + l + f + b) * 0.75 + far * 1.4) * flick;
  return vec3(1.0, 0.31, 0.06) * e * ndl * 3.6;
}

/** Ground state painted onto an albedo: char, glowing embers, wet sheen, suppressant coat. Returns emission. */
vec3 applyBurn(inout vec3 albedo, vec2 xz, float keep) {
  // Break up the cell grid: warp the lookup, then erode the edges with noise.
  vec2 w = (texture2D(uNoise, xz * 0.012).rb - 0.5) * 20.0;
  vec4 s = burnState(xz + w);
  // Two rotated scales per lookup, so the tiles never line up into a visible weave.
  vec2 rot = mat2(0.80, 0.60, -0.60, 0.80) * xz;
  float n = texture2D(uNoise, xz * 0.031).r * 0.6 + texture2D(uNoise, rot * 0.0137).a * 0.4;
  float fine = texture2D(uNoise, rot * 0.17).b * 0.6 + texture2D(uNoise, xz * 0.061).b * 0.4;
  float ch = smoothstep(0.12, 0.62, s.g + (n - 0.5) * 0.7) * keep;
  vec3 ash = mix(vec3(0.012, 0.011, 0.010), vec3(0.15, 0.145, 0.14), smoothstep(0.5, 0.72, fine * 0.5 + n * 0.55));
  albedo = mix(albedo, ash, ch * 0.94);
  float coat = smoothstep(0.22, 0.6, s.a + (n - 0.5) * 0.55) * keep;
  albedo = mix(albedo, uStain * (0.75 + fine * 0.5), coat * 0.88);
  float wet = smoothstep(0.05, 0.7, s.b) * keep;
  albedo *= 1.0 - wet * 0.45 * (1.0 - coat * 0.6);
  // Live embers: veins of heat in the ash, brightest where the front just passed.
  float cell = texture2D(uNoise, rot * 0.037 + uTime * 0.002).g * 0.6 + texture2D(uNoise, xz * 0.0091).g * 0.4;
  float vein = smoothstep(0.52, 0.86, cell + (fine - 0.5) * 0.9);
  float pulse = 0.6 + 0.4 * sin(uTime * 2.1 + n * 40.0);
  float hot = s.r * 1.3 + ch * smoothstep(0.02, 0.4, textureLod(uBurn, gridUv(xz), 2.0).r) * 0.9;
  vec3 ember = vec3(1.0, 0.23, 0.03) * vein * pulse * hot * (1.0 - wet) * 9.0;
  ember += vec3(1.0, 0.30, 0.045) * smoothstep(0.3, 0.95, s.r + (n - 0.5) * 0.7) * (0.35 + 1.4 * vein) * 1.6 * (1.0 - wet);
  return ember * keep;
}

float thermal(vec2 xz, float base) {
  vec4 s = burnState(xz + (texture2D(uNoise, xz * 0.012).rb - 0.5) * 20.0);
  float n = texture2D(uNoise, xz * 0.05).r;
  float halo = onGrid(gridUv(xz)) * textureLod(uBurn, gridUv(xz), 3.0).r;
  return max(base + n * 0.05 + s.g * 0.2 * (0.6 + n) + halo * 0.55 - s.b * 0.16, 0.012) + s.r * (0.55 + n * 0.9);
}
`;

const VERT_PARS = /* glsl */ `
varying vec3 vWp;
`;
const VERT_WP = /* glsl */ `
{ vec4 wpos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wpos = instanceMatrix * wpos;
#endif
  vWp = (modelMatrix * wpos).xyz; }
`;

export interface PatchOptions {
  /** Extra uniforms and GLSL declarations. */
  uniforms?: Record<string, IUniform>;
  vertexPars?: string;
  /** Runs after <begin_vertex>; may edit `transformed`. */
  vertex?: string;
  fragmentPars?: string;
  /** Runs after <color_fragment>; edits `diffuseColor.rgb`, may set `emit`, `heat`, `nrm`. */
  albedo?: string;
  /** How strongly the burn map applies: ground 1, structures less. '0.0' disables. */
  burnKeep?: string;
  /** Unlit photogrammetry: skip the light sum, keep firelight. */
  unlit?: boolean;
  key: string;
}

/**
 * Adds the world shading to a MeshLambert/Basic material. Lighting, shadows and
 * instancing stay three's own.
 */
export function patchWorldMaterial<T extends Material>(mat: T, world: Record<string, IUniform>, o: PatchOptions): T {
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, world, o.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_PARS}\n${VERT_PARS}\n${o.vertexPars ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertex ?? ''}\n${VERT_WP}`);
    let f = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_PARS}\n${VERT_PARS}\n${o.fragmentPars ?? ''}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 emit = vec3(0.0);
        float heat = 0.09;
        vec3 nrm = vec3(0.0);
        bool lively = nearFire(vWp.xz);
        ${o.albedo ?? ''}
        ${o.burnKeep === '0.0' ? '' : `if (lively) emit += applyBurn(diffuseColor.rgb, vWp.xz, ${o.burnKeep ?? '1.0'});`}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        {
          vec3 worldN = ${o.unlit ? 'vec3(0.0, 1.0, 0.0)' : 'inverseTransformDirection(normal, viewMatrix)'};
          if (uVision < 0.5) {
            gl_FragColor.rgb += emit;
            if (lively) gl_FragColor.rgb += diffuseColor.rgb * fireLight(vWp, worldN);
            gl_FragColor.rgb = applyAir(gl_FragColor.rgb, vWp);
          } else if (uVision < 1.5) {
            float t = thermal(vWp.xz, heat * (0.55 + 0.45 * worldN.y)) * ${o.burnKeep === '0.0' ? '1.0' : `mix(0.6, 1.0, ${o.burnKeep ?? '1.0'})`};
            gl_FragColor.rgb = vec3(t);
          } else {
            gl_FragColor.rgb = vec3(burnState(vWp.xz).r, burnState(vWp.xz).g, 0.0);
          }
        }`,
      );
    if (!o.unlit) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (dot(nrm, nrm) > 0.0) normal = normalize((viewMatrix * vec4(nrm, 0.0)).xyz);');
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => o.key;
  return mat;
}
