/** Fullscreen passes. `uv` runs 0..1; every input is linear HDR until the final pass. */
export const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TONEMAP = /* glsl */ `
// Stephen Hill's fit of the ACES film curve.
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }`;

const LINEAR_Z = /* glsl */ `
uniform vec2 uNearFar;
float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }`;

/**
 * Raymarched passes offset each ray by an ordered 4x4 pattern; averaging the same
 * 4x4 block (respecting depth edges) turns 16 cheap neighbours into one smooth sample.
 */
export const BAYER = /* glsl */ `
float bayer4(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int a = q.x ^ q.y;
  return (float(((a & 1) << 3) | ((q.y & 1) << 2) | ((a & 2)) | ((q.y & 2) >> 1)) + 0.5) / 16.0;
}`;
export const SMOOTH = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tDepth;
uniform vec2 uPx;
${LINEAR_Z}
void main() {
  float z = viewZ(texture2D(tDepth, vUv).r), wsum = 0.0;
  vec4 sum = vec4(0.0);
  for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
    vec2 o = vUv + (vec2(float(i), float(j)) - 0.5) * uPx;
    float w = 1.0 / (0.03 + abs(viewZ(texture2D(tDepth, o).r) - z) / z);
    sum += texture2D(tColor, o) * w;
    wsum += w;
  }
  gl_FragColor = sum / wsum;
}`;

/** Scene + smoke, with heat shimmer over the fire fronts. */
export const COMPOSITE = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene, tSmoke, tDepth, uNoise;
uniform vec2 uSmokeRes;     // smoke target size
uniform float uTime, uAspect, uShimmer;
uniform vec4 uHeat[6];      // screen xy, radius, strength
${LINEAR_Z}
void main() {
  vec2 uv = vUv;
  if (uShimmer > 0.0) {
    float h = 0.0;
    for (int i = 0; i < 6; i++) {
      if (uHeat[i].w <= 0.0) continue;
      vec2 d = (uv - uHeat[i].xy) * vec2(uAspect, 1.0) / uHeat[i].z;
      h += uHeat[i].w * exp(-d.x * d.x * 1.2 - (d.y - 0.35) * (d.y - 0.35) * 1.6);
    }
    if (h > 0.01) {
      vec2 n = texture2D(uNoise, uv * vec2(uAspect, 1.0) * 1.7 - vec2(0.0, uTime * 0.16)).rb - 0.5;
      uv += n * min(h, 1.0) * uShimmer * 0.011;
    }
  }
  vec3 col = texture2D(tScene, uv).rgb;
  // Depth-aware upsample: weigh the four nearest smoke texels by how well their depth matches this pixel.
  float z = viewZ(texture2D(tDepth, uv).r);
  vec2 st = uv * uSmokeRes - 0.5, f = fract(st), base = (floor(st) + 0.5) / uSmokeRes, px = 1.0 / uSmokeRes;
  vec4 sum = vec4(0.0); float wsum = 0.0;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 o = base + vec2(float(i), float(j)) * px;
    float w = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
    w *= 1.0 / (0.02 + abs(viewZ(texture2D(tDepth, o).r) - z) / z) + 1e-4;
    sum += texture2D(tSmoke, o) * w; wsum += w;
  }
  vec4 smoke = sum / max(wsum, 1e-5);
  gl_FragColor = vec4(col * (1.0 - smoke.a) + smoke.rgb, 1.0);
}`;

/** Light shafts: march toward the sun, gathering open sky that is brighter than the haze. */
export const RAYS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tDepth;
uniform vec3 uSun;      // screen xy, visibility
${BAYER}
void main() {
  vec2 d = (uSun.xy - vUv) / 26.0;
  vec2 p = vUv + d * bayer4(gl_FragCoord.xy);
  vec3 acc = vec3(0.0); float w = 1.0;
  for (int i = 0; i < 26; i++) {
    if (p.x > 0.0 && p.y > 0.0 && p.x < 1.0 && p.y < 1.0) {
      float sky = step(0.99999, texture2D(tDepth, p).r);
      acc += min(max(texture2D(tColor, p).rgb - 0.9, 0.0), 5.0) * sky * w;
    }
    w *= 0.945; p += d;
  }
  gl_FragColor = vec4(acc / 26.0 * uSun.z, 1.0);
}`;

/** 13-tap downsample; the first level clamps fireflies. */
export const DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uPx;
uniform float uFirst;
vec3 s(vec2 o) { vec3 c = texture2D(tColor, vUv + o * uPx).rgb; return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12) : c; }
void main() {
  vec3 c = s(vec2(0.0)) * 0.125;
  c += (s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) * 0.125;
  c += (s(vec2(-2.0, 0.0)) + s(vec2(2.0, 0.0)) + s(vec2(0.0, -2.0)) + s(vec2(0.0, 2.0))) * 0.0625;
  c += (s(vec2(-2.0, -2.0)) + s(vec2(2.0, -2.0)) + s(vec2(-2.0, 2.0)) + s(vec2(2.0, 2.0))) * 0.03125;
  if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.55, 1.6, l); }
  gl_FragColor = vec4(c, 1.0);
}`;

export const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uPx;
uniform float uGain;
void main() {
  vec3 c = texture2D(tColor, vUv).rgb * 4.0;
  c += (texture2D(tColor, vUv + uPx * vec2(1.0, 0.0)).rgb + texture2D(tColor, vUv - uPx * vec2(1.0, 0.0)).rgb + texture2D(tColor, vUv + uPx * vec2(0.0, 1.0)).rgb + texture2D(tColor, vUv - uPx * vec2(0.0, 1.0)).rgb) * 2.0;
  c += texture2D(tColor, vUv + uPx).rgb + texture2D(tColor, vUv - uPx).rgb + texture2D(tColor, vUv + uPx * vec2(1.0, -1.0)).rgb + texture2D(tColor, vUv + uPx * vec2(-1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 16.0 * uGain, 1.0);
}`;

export const FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tBloom, tRays, tDepth;
uniform float uTime, uExposure, uVision, uAspect, uFxaa, uPunch;
uniform vec2 uPx;            // 1 / internal resolution
uniform mat4 uInvView, uInvProj;
uniform vec3 uCam, uScan;    // camera, lidar emitter
uniform vec2 uElev;          // lidar ramp: base, range
${LINEAR_Z}

${TONEMAP}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 worldAt(vec2 uv, float d) {
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return (uInvView * vec4(v.xyz / v.w, 1.0)).xyz;
}

/** Edge-directed blur for tiers without MSAA. */
vec3 scene(vec2 uv) {
  vec3 m = texture2D(tColor, uv).rgb;
  if (uFxaa < 0.5) return m;
  vec3 W = vec3(0.3, 0.59, 0.11);
  float nw = dot(texture2D(tColor, uv + vec2(-1.0, -1.0) * uPx).rgb, W), ne = dot(texture2D(tColor, uv + vec2(1.0, -1.0) * uPx).rgb, W);
  float sw = dot(texture2D(tColor, uv + vec2(-1.0, 1.0) * uPx).rgb, W), se = dot(texture2D(tColor, uv + vec2(1.0, 1.0) * uPx).rgb, W), c = dot(m, W);
  nw /= 1.0 + nw; ne /= 1.0 + ne; sw /= 1.0 + sw; se /= 1.0 + se; c /= 1.0 + c;
  float lo = min(c, min(min(nw, ne), min(sw, se))), hi = max(c, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.03, hi * 0.12)) return m;
  vec2 dir = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -6.0, 6.0) * uPx;
  return 0.5 * (texture2D(tColor, uv - dir * 0.1667).rgb + texture2D(tColor, uv + dir * 0.1667).rgb);
}

/** Point cloud rebuilt from depth: world-anchored dots, coloured by height, with a sweep pulse from the drone. */
vec3 lidar(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  if (d > 0.99999) return vec3(0.0);
  vec3 p = worldAt(uv, d);
  vec3 px = worldAt(uv + vec2(uPx.x, 0.0), texture2D(tDepth, uv + vec2(uPx.x, 0.0)).r) - p;
  vec3 py = worldAt(uv + vec2(0.0, uPx.y), texture2D(tDepth, uv + vec2(0.0, uPx.y)).r) - p;
  vec3 n = abs(normalize(cross(px, py) + 1e-6));
  float dist = length(p - uCam);
  vec2 q = n.y > 0.6 ? p.xz : n.x > n.z ? p.zy : p.xy;
  float cell = exp2(floor(log2(max(dist * 0.0085, 0.35))));
  vec2 id = floor(q / cell), f = fract(q / cell) - 0.5;
  vec2 j = vec2(hash(id), hash(id + 17.3)) - 0.5;
  float r = length((f - j * 0.55) * cell) / (dist * uPx.y * 1.15);
  float dotA = smoothstep(1.7, 0.7, r) * step(0.12, hash(id + 5.1));
  float e = clamp((p.y - uElev.x) / uElev.y, 0.0, 1.0);
  vec3 ramp = e < 0.35 ? mix(vec3(0.02, 0.16, 0.55), vec3(0.02, 0.75, 0.85), e / 0.35) : e < 0.7 ? mix(vec3(0.02, 0.75, 0.85), vec3(0.35, 1.0, 0.45), (e - 0.35) / 0.35) : mix(vec3(0.35, 1.0, 0.45), vec3(1.0, 0.95, 0.5), (e - 0.7) / 0.3);
  vec3 s = texture2D(tColor, uv).rgb;
  ramp = mix(ramp, vec3(1.0, 0.25, 0.04) * 1.6, clamp(s.r * 1.6, 0.0, 1.0));
  ramp = mix(ramp, vec3(0.75, 0.35, 0.9), clamp(s.g - s.r, 0.0, 1.0) * 0.55);
  float from = length(p.xz - uScan.xz);
  float ring = mod(uTime * 420.0, 2600.0);
  float sweep = exp(-abs(from - ring) * 0.022) * 1.6 + exp(-max(ring - from, 0.0) * 0.0016) * step(from, ring) * 0.5;
  float fade = exp(-dist * 0.00022);
  return ramp * (dotA * (0.75 + sweep * 1.5) + sweep * 0.05) * fade;
}

void main() {
  vec2 uv = vUv, c = uv - 0.5;
  float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0));
  vec3 col;
  if (uVision > 1.5) {
    col = lidar(uv) + texture2D(tBloom, uv).rgb * 0.0;
    col = srgb(clamp(col, 0.0, 1.0));
  } else if (uVision > 0.5) {
    // Uncooled-sensor look: soft optics, auto-gain, fixed-pattern noise, blooming hot spots.
    float t = scene(uv).r + texture2D(tBloom, uv).r * 0.35;
    float line = hash(vec2(floor(uv.y / uPx.y * 0.5), 3.0)) - 0.5;
    t = t * 2.6 / (1.0 + t * 2.4);   // long shoulder: flames keep their shape instead of clipping to one white blob
    t = pow(t, 0.9) + line * 0.010 + (hash(uv * 911.0 + fract(uTime)) - 0.5) * 0.045;
    col = vec3(clamp(t, 0.0, 1.0)) * (1.0 - r2 * 0.55);
  } else {
    // Slight dispersion toward the corners, stronger for a moment after a hit.
    float ca = (0.0012 + uPunch * 0.004) * r2 * 2.0;
    vec3 m = scene(uv);
    col = vec3(texture2D(tColor, uv + c * ca).r * 0.5 + m.r * 0.5, m.g, texture2D(tColor, uv - c * ca).b * 0.5 + m.b * 0.5);
    col += texture2D(tBloom, uv).rgb * 0.5 + texture2D(tRays, uv).rgb;
    col *= uExposure * (1.0 + uPunch * 0.12) * 1.22 * (1.0 - r2 * 0.3);
    col = aces(col);
    // Grade: cool the shadows a touch, keep fire saturated.
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, 1.09);
    col += vec3(-0.010, 0.0, 0.016) * (1.0 - smoothstep(0.0, 0.35, l));
    col = srgb(clamp(col, 0.0, 1.0));
    col += (hash(uv * 1371.0 + fract(uTime * 1.7)) - 0.5) * 0.022;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

/** Globe view: bloom and a breath of vignette. Map imagery passes through as published; only light brighter than paper rolls off. */
export const GLOBE_FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor, tBloom;
uniform float uAspect, uTime;
${TONEMAP}
vec3 shoulder(vec3 c) {
  float peak = max(c.r, max(c.g, c.b)), knee = 0.6;
  if (peak <= knee) return c;
  float held = knee + (1.0 - knee) * (1.0 - exp(-(peak - knee) / (1.0 - knee)));
  return mix(c * held / peak, vec3(held), smoothstep(1.0, 9.0, peak) * 0.8);
}
void main() {
  vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec3 col = texture2D(tColor, vUv).rgb + texture2D(tBloom, vUv).rgb * 0.5;
  col = srgb(shoulder(col * (1.0 - dot(c, c) * 0.16)));
  col += (fract(sin(dot(vUv * 971.0 + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
}`;
