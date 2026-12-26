/**
 * What the parts of a house are made of. Boards, bricks and tiles are drawn in metres from each part's place on
 * its wall, so the pattern runs on across every joint, and each material chars, glows and burns through in its
 * own way.
 */
import { MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking, type IUniform } from 'three';
import { patchWorldMaterial } from './glsl';

const ATTRIBUTES = /* glsl */ `
attribute vec4 aSize;    // width, height, thickness; rise of the top edge at the right
attribute vec4 aTint;    // colour; rise at the left
`;
/** Parts are unit boxes: size and slant happen here, so the instance matrix is a plain rotation and place. */
const SHAPE = /* glsl */ `
transformed = position * aSize.xyz;
if (position.y > 0.0) transformed.y += mix(aTint.w, aSize.w, position.x + 0.5);
`;

const VERTEX_PARS = /* glsl */ `
${ATTRIBUTES}
attribute vec4 aInfo;    // material, u, v, random
attribute vec4 aState;   // char, flame, wet, fire indoors
uniform float uUnit;
varying vec3 vL;
varying vec3 vN;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vTint;
varying vec3 vSpan;
varying vec4 vInfo;
varying vec4 vState;`;
const VERTEX = /* glsl */ `
${SHAPE}
vL = transformed / uUnit; vN = normal; vTint = aTint.rgb; vInfo = aInfo; vState = aState; vSpan = aSize.xyz / uUnit;
{ mat3 r = mat3(modelMatrix) * mat3(instanceMatrix); vRight = r[0]; vUp = r[1]; }`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uUnit;
varying vec3 vL;
varying vec3 vN;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vTint;
varying vec3 vSpan;
varying vec4 vInfo;
varying vec4 vState;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec4 grainAt(vec2 p) { return texture2D(uNoise, p); }
/** The dark line along the lower edge of a course: never thinner than a pixel, fainter instead. */
float lineAt(float f, float wide, float px) { float w = max(wide, px * 1.3); return smoothstep(w, 0.0, f) * min(1.0, wide * 1.6 / w); }
`;

/*
 * p: metres along and up the wall (or slope). bump: slope of the surface along p, so relief catches the light.
 * Fine patterns fade to their average before they get smaller than a pixel.
 */
const ALBEDO = /* glsl */ `
int m = int(vInfo.x + 0.5);
// The thin edges of a sheet of cladding or roofing pass for its face, or every joint would show as a line.
bool sheet = m < 3 || (m > 3 && m < 7), front = abs(vN.z) > 0.5 || sheet;
vec2 p = front ? vL.xy + vInfo.yz : abs(vN.y) > 0.5 ? vL.xz + vInfo.yz : vL.zy + vInfo.zy;
float px = max(length(fwidth(p)) * 0.7, 1e-4);
vec3 T = normalize(vRight), B = normalize(vUp), N = cross(T, B), c = mix(vec3(dot(vTint, vec3(0.30, 0.56, 0.14))), vTint, 0.72) * 0.86;
vec3 face = sheet && vN.z > -0.5 ? N : normalize(T * vN.x + B * vN.y + N * vN.z);
vec2 bump = vec2(0.0);
vec4 g1 = grainAt(p * 0.17 + vInfo.w), g2 = grainAt(p * 0.83 + vInfo.w * 3.0);
bool inside = front && vN.z < 0.0 && m != 3 && m != 11;
bool eats = true;                                   // burns through to nothing
float gloss = 0.0;
if (m == 0) {                                       // lap siding
  float k = p.y / 0.17, row = floor(k), f = fract(k), keep = 1.0 - smoothstep(0.03, 0.10, px);
  float joint = step(0.985, fract((p.x + h1(row) * 3.7) / 3.7));
  c *= 0.93 + 0.12 * h1(row + floor((p.x + h1(row) * 3.7) / 3.7) * 7.0) * keep;
  c *= (1.0 - keep * (0.75 * lineAt(f, 0.13, px / 0.17) + 0.35 * joint)) * (1.06 - 0.16 * keep * (1.0 - f));
  c *= 0.93 + 0.14 * grainAt(vec2(p.x * 0.15, p.y * 2.4)).b;
  bump.y = -0.22 * keep;
} else if (m == 1) {                                // brick, running bond
  vec2 k = p / vec2(0.235, 0.078); k.x += 0.5 * mod(floor(k.y), 2.0);
  vec2 id = floor(k), f = fract(k), e = min(f, 1.0 - f) * vec2(0.235, 0.078);
  float keep = 1.0 - smoothstep(0.02, 0.055, px), mortar = (1.0 - smoothstep(0.003, 0.009 + px, min(e.x, e.y))) * keep;
  c *= mix(1.0, 0.62 + 0.62 * h2(id) , keep) * (0.85 + 0.3 * g2.b);
  c = mix(c, vec3(0.50, 0.47, 0.43), mortar * 0.85 + (1.0 - keep) * 0.16);
  bump = mortar * vec2(sign(f.x - 0.5) * step(e.x, e.y), sign(f.y - 0.5) * step(e.y, e.x)) * 0.7;
  eats = false;
} else if (m == 2) {                                // plaster
  c *= 0.86 + 0.16 * g1.r + 0.12 * g2.b;
  c *= 1.0 - 0.28 * smoothstep(0.62, 0.8, grainAt(vec2(p.x * 0.33, p.y * 0.05)).r) * smoothstep(0.0, 2.0, p.y);
  bump = (g2.rb - 0.5) * 0.16;
} else if (m == 3) {                                // timber
  vec2 q = vSpan.x > vSpan.y ? vL.xy : vL.yx;
  float line = grainAt(vec2(q.x * 0.11 + vInfo.w * 7.0, q.y * 2.6 + vInfo.w)).b;
  c *= 0.68 + 0.62 * line;
  eats = false;
} else if (m == 4) {                                // asphalt shingles
  float k = p.y / 0.145, row = floor(k), f = fract(k), x = p.x / 0.31 + h1(row) * 5.0, keep = 1.0 - smoothstep(0.03, 0.10, px);
  c *= mix(1.0, 0.66 + 0.66 * h2(vec2(row, floor(x))), keep) * (0.75 + 0.5 * g2.b);
  c *= 1.0 - keep * (0.65 * lineAt(f, 0.18, px / 0.145) + 0.4 * step(0.93, fract(x)) * step(f, 0.8));
  bump.y = -0.16 * keep;
} else if (m == 5) {                                // clay tiles
  float k = p.y / 0.34, row = floor(k), f = fract(k), x = p.x / 0.21, a = (fract(x) - 0.5) * 6.2832, keep = 1.0 - smoothstep(0.03, 0.10, px);
  c *= mix(1.0, 0.62 + 0.7 * h2(vec2(row, floor(x))), keep) * (0.8 + 0.4 * g2.b);
  c *= 1.0 - keep * (0.7 * lineAt(f, 0.16, px / 0.34) + 0.5 * smoothstep(0.55, 1.0, abs(fract(x) - 0.5) * 2.0));
  bump = keep * vec2(sin(a) * 0.95, -0.16);
} else if (m == 6) {                                // corrugated iron
  float x = p.x / 0.12, a = x * 6.2832, keep = 1.0 - smoothstep(0.025, 0.07, px), seam = step(0.985, fract(p.x / 0.76));
  c *= 0.86 + 0.24 * h1(floor(p.x / 0.76)) - 0.35 * seam;
  c = mix(c, vec3(0.27, 0.12, 0.06), smoothstep(0.52, 0.78, g1.r * 0.6 + g2.r * 0.45) * 0.75);
  c *= 1.0 - keep * 0.34 * (0.5 + 0.5 * cos(a));
  bump.x = keep * sin(a) * 0.62;
  gloss = 0.35; eats = false;
} else if (m == 8) {                                // a window: glazing bars, sky in the glass, a room behind it
  vec2 q = (vL.xy / vSpan.xy + 0.5) * vec2(2.0, vSpan.y > 1.0 ? 2.0 : 1.0), f = fract(q), e = min(f, 1.0 - f) * vSpan.xy / vec2(2.0, vSpan.y > 1.0 ? 2.0 : 1.0);
  float bar = 1.0 - smoothstep(0.022, 0.03 + px, min(e.x, e.y));
  vec3 V = normalize(vWp - cameraPosition), R = reflect(V, face);
  vec3 t = vec3(dot(V, T), dot(V, B), max(-dot(V, face), 0.05));
  vec2 room = vL.xy + t.xy / t.z * 1.4 * (0.7 + 0.6 * vInfo.w);
  float curtain = smoothstep(0.24, 0.34, abs(vL.x + t.x / t.z * 0.12) / vSpan.x), fold = 0.7 + 0.3 * sin((vL.x + t.x / t.z * 0.12) * 60.0);
  float lamp = step(0.62, vInfo.w);
  vec3 deep = mix(vec3(0.10, 0.075, 0.05), vec3(0.03, 0.025, 0.02), smoothstep(0.0, 1.1, abs(room.y) + abs(fract(room.x * 0.3) - 0.5)));
  deep = mix(deep * (0.5 + 5.5 * lamp), vec3(0.42, 0.37, 0.30) * fold * (0.35 + 1.0 * lamp), curtain);
  float lick = grainAt(vec2(room.x * 0.10 + vInfo.w, room.y * 0.08 - uTime * 0.55)).r * 0.6 + grainAt(vec2(room.x * 0.21, room.y * 0.17 - uTime * 0.9 + vInfo.w)).g * 0.5;
  deep = mix(deep, vec3(3.2, 0.85, 0.10) * smoothstep(0.30, 0.85, lick) + vec3(0.7, 0.12, 0.012), smoothstep(0.02, 0.35, vState.w));
  float fr = 0.05 + 0.95 * pow(1.0 - max(-dot(V, face), 0.0), 5.0);
  c = mix(vec3(0.015), c, bar);
  emit += (deep * (1.0 - fr) + skyColor(R) * fr * 1.1) * (1.0 - bar) * (1.0 - 0.8 * smoothstep(0.1, 0.4, vState.x));
  eats = false;
} else if (m == 9) {                                // door
  vec2 q = vL.xy / vSpan.xy + 0.5, k = vec2(fract(q.x * 2.0), fract(q.y * 2.3 + 0.1)), e = min(k, 1.0 - k);
  float inset = smoothstep(0.10, 0.14, e.x) * smoothstep(0.08, 0.12, e.y);
  c *= 0.78 + 0.24 * inset; bump = vec2(0.0, (1.0 - inset) * inset * 2.0);
  c = mix(c, vec3(0.75, 0.6, 0.3), step(length((q - vec2(0.88, 0.46)) * vSpan.xy), 0.04));
} else if (m == 10) {                               // concrete
  c *= 0.72 + 0.34 * g1.r + 0.16 * g2.b; eats = false;
} else if (m == 11) {                               // pickets
  float x = vL.x / 0.145, f = abs(fract(x) - 0.5) * 2.0, tip = vSpan.y * 0.5 - f * 0.07;
  bool rail = abs(abs(vL.y) - vSpan.y * 0.26) < 0.05;
  if ((f > 0.68 && !rail) || vL.y > tip) discard;
  c *= (rail && f > 0.68 ? 0.62 : 1.0) * (0.8 + 0.26 * h1(floor(x) + vInfo.y) + 0.1 * g2.b);
} else if (m == 12) {                               // floorboards
  float k = p.y / 0.13, f = fract(k); c *= (0.72 + 0.4 * h1(floor(k))) * (1.0 - 0.55 * smoothstep(0.08, 0.0, f)) * (0.8 + 0.4 * grainAt(vec2(p.x * 0.2, p.y * 3.0)).b);
  if (abs(vN.y) < 0.5) c *= 0.7;
} else if (m == 13) {                               // louvred shutter
  float f = fract(vL.y / 0.075), rim = step(vSpan.x * 0.5 - 0.07, abs(vL.x));
  c *= mix(0.55 + 0.6 * f, 1.0, rim); bump.y = mix(-0.4, 0.0, rim);
} else c *= 0.9 + 0.14 * g2.b;                      // painted trim
if (inside) { c = mix(vec3(0.46, 0.42, 0.36), vec3(0.32, 0.24, 0.16), float(m == 4 || m == 5 || m == 6)) * (0.7 + 0.5 * g1.r); bump = vec2(0.0); }
// Years of weather: darker along the foot of a wall and in streaks.
if (front && m < 3) c *= 0.74 + 0.26 * smoothstep(0.0, 0.7, p.y + g1.r * 0.3);

// Fire. Two sizes of noise decide where the char bites first, so edges are ragged and no two parts burn alike.
float ch = vState.x, flame = vState.y, wet = vState.z;
float n = grainAt(p * 0.11 + 0.37).r * 0.6 + grainAt(p * 0.41).b * 0.4;
float black = smoothstep(0.0, 0.34, ch * 1.3 - n * 0.62) ;
float soot = smoothstep(0.02, 0.5, ch) * (eats || m == 3 ? 0.6 : 0.35);
float crack = smoothstep(0.42, 0.62, grainAt(p * vec2(0.9, 1.5)).g * 0.7 + g2.b * 0.35);
float ash = smoothstep(0.75, 1.3, ch) * smoothstep(0.45, 0.75, g1.b);
c = mix(c, c * 0.22, soot);
c = mix(c, mix(vec3(0.010, 0.009, 0.008), vec3(0.048, 0.044, 0.040), crack) + ash * vec3(0.13, 0.125, 0.12), black * (eats || m == 3 ? 0.97 : 0.5));
float flick = 0.72 + 0.28 * sin(uTime * 11.0 + vInfo.w * 40.0 + p.x * 2.0) * sin(uTime * 6.3 + p.y * 3.0);
if (eats && m != 9) {
  float gone = ch * 1.18 - 0.60 - n * 0.62;
  if (gone > 0.0) discard;
  emit += vec3(5.5, 1.25, 0.12) * smoothstep(-0.10, 0.0, gone) * smoothstep(0.0, 0.25, flame) * flick;
}
// Glowing seams, wide and slow rather than speckled.
float seam = smoothstep(0.60, 0.30, grainAt(p * vec2(0.35, 0.6) + 0.13).g) * (0.4 + 0.6 * (1.0 - crack));
emit += vec3(2.0, 0.36, 0.03) * black * seam * flame * flame * flick * (m == 8 ? 0.0 : eats ? 1.0 : m == 3 ? 0.55 : 0.0);
// Walls near their own flames, and rooms with a fire in them, light up.
emit += c * vec3(1.0, 0.36, 0.08) * flame * 1.5 * flick;
if (inside || m == 3 || m == 12) emit += (c + 0.02) * vec3(1.0, 0.34, 0.07) * vState.w * 3.4 * flick;
// Water runs down in streaks.
float damp = wet * smoothstep(0.38, 0.62, grainAt(vec2(p.x * 0.9, p.y * 0.12)).r);
c *= 1.0 - 0.45 * damp;
gloss = max(gloss * (1.0 - black), damp * 0.22);
if (gloss > 0.02) {
  vec3 V = normalize(vWp - cameraPosition);
  emit += skyColor(reflect(V, normalize(face - T * bump.x * 0.5 - B * bump.y * 0.5))) * gloss * (0.05 + 0.6 * pow(1.0 - max(-dot(V, face), 0.0), 4.0));
}
if (front && vN.z > -0.5) nrm = normalize(face - T * bump.x - B * bump.y);
diffuseColor.rgb = c;
heat = 0.16 + flame * 1.6 + vState.w * 0.25 + black * 0.12;`;

export function houseMaterial(world: Record<string, IUniform>, unit: number) {
  return patchWorldMaterial(new MeshLambertMaterial(), world, { key: 'gf-house', burnKeep: '0.0', uniforms: { uUnit: { value: unit } }, vertexPars: VERTEX_PARS, vertex: VERTEX, fragmentPars: FRAGMENT_PARS, albedo: ALBEDO });
}

/** The same shapes for the shadow map. */
export function houseShadow() {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${ATTRIBUTES}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${SHAPE}`);
  };
  m.customProgramCacheKey = () => 'gf-house-shadow';
  return m;
}
