/**
 * Local tangent-plane projection for the tactical view. 1 unit = 1 metre,
 * with geography compressed by COMPRESSION so a 15 km fire complex fits within
 * a flyable ~2 km arena.
 */
import { fbm, ridged } from './noise';
import type { LatLon } from '@/lib/geo/wgs84';

export const COMPRESSION = 0.12;
export const ARENA = 3000; // metres, half-width
/** Procedural river surface height. The channel is carved below it, so the water plane only shows in the valley. */
export const WATER_LEVEL = -46;
export const RIVER_HALF_WIDTH = 62;
const M_PER_DEG_LAT = 110_540;

export function toLocal(origin: LatLon, p: LatLon, compression = COMPRESSION, clampM = ARENA): [number, number] {
  const mPerDegLon = 111_320 * Math.cos((origin.lat * Math.PI) / 180);
  const x = (p.lon - origin.lon) * mPerDegLon * compression;
  const z = -(p.lat - origin.lat) * M_PER_DEG_LAT * compression;
  return [Math.max(-clampM, Math.min(clampM, x)), Math.max(-clampM, Math.min(clampM, z))];
}

/** Terrain seed for a place: the same spot always gets the same hills and river. */
export const siteSeed = (p: LatLon) => Math.abs(Math.round(p.lat * 13 + p.lon * 7)) % 1000;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** River frame for a seed: heading and how far the channel passes from the arena centre. */
function riverFrame(seed: number) {
  const a = seed * 2.399963; // golden angle: neighbouring seeds get unrelated headings
  return { cos: Math.cos(a), sin: Math.sin(a), offset: 760 + (seed % 7) * 25 };
}

/** Signed distance (m) from the river centreline; the channel meanders 500–1100 m from the arena centre. */
export function riverDistance(x: number, z: number, seed: number): number {
  const { cos, sin, offset } = riverFrame(seed);
  const u = x * cos + z * sin;
  const v = -x * sin + z * cos;
  const centre = offset + Math.sin(u / 430 + seed) * 105 + Math.sin(u / 1250 + seed * 1.7) * 170;
  const slope = (Math.cos(u / 430 + seed) * 105) / 430 + (Math.cos(u / 1250 + seed * 1.7) * 170) / 1250;
  return (v - centre) / Math.sqrt(1 + slope * slope);
}

/** Nearest point on dry land: pushes anything placed in the river (fires, towns, survivors) back onto the bank. */
export function toLand(x: number, z: number, seed: number, margin = RIVER_HALF_WIDTH + 150): [number, number] {
  const d = riverDistance(x, z, seed);
  if (Math.abs(d) >= margin) return [x, z];
  const { cos, sin } = riverFrame(seed);
  const push = (d < 0 ? -margin : margin) - d;
  return [x - sin * push, z + cos * push];
}

export function terrainHeight(x: number, z: number, seed = 11): number {
  const n = fbm(x / 900 + 10, z / 900 + 10, 5, seed);
  const ridge = fbm(x / 2600, z / 2600, 3, seed + 40);
  let h = (n - 0.5) * 230 + (ridge - 0.5) * 260;
  // Mountains rise outside the flyable arena so every horizon has a skyline.
  const r = Math.hypot(x, z);
  if (r > 1700) h += ridged(x / 2300 + 3, z / 2300 + 7, 5, seed + 80) * 980 * smoothstep(1700, 6800, r);
  // Hollows level off above the water table; only the river channel floods.
  const table = WATER_LEVEL + 9;
  if (h < table + 40) h = table + 40 * Math.exp((h - table - 40) / 40);
  // River valley: hills ease down to the banks, then the bed drops below the water plane.
  const d = Math.abs(riverDistance(x, z, seed));
  if (d < 760) {
    const bank = smoothstep(RIVER_HALF_WIDTH, 760, d);
    const floor = WATER_LEVEL + 7 + Math.max(0, n - 0.4) * 26;
    h = floor + (Math.max(h, floor) - floor) * bank;
    h += (WATER_LEVEL - 9 - h) * (1 - smoothstep(RIVER_HALF_WIDTH * 0.55, RIVER_HALF_WIDTH + 34, d));
  }
  return h;
}

/** Forest density 0..1 at a point; shared by tree placement, the ground shader's canopy tint and the fire's fuel map. */
export function forestDensity(x: number, z: number, seed: number): number {
  const d = Math.abs(riverDistance(x, z, seed));
  const open = smoothstep(0.42, 0.58, fbm(x / 420 + 31, z / 420 + 17, 3, seed + 200));
  return open * smoothstep(RIVER_HALF_WIDTH + 26, RIVER_HALF_WIDTH + 80, d);
}
