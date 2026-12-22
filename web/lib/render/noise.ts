/** Tileable noise textures for the terrain, flame and smoke shaders. Built once per page and shared by every canvas. */
import { Data3DTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, RGFormat, UnsignedByteType } from 'three';

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = (() => {
  const r = prng(1337), p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return Uint8Array.from({ length: 1024 }, (_, i) => p[i & 255]);
})();
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const grad = (h: number, x: number, y: number, z: number) => {
  const g = h & 15, u = g < 8 ? x : y, v = g < 4 ? y : g === 12 || g === 14 ? x : z;
  return (g & 1 ? -u : u) + (g & 2 ? -v : v);
};

/** Perlin noise repeating every `p` lattice cells. */
function perlin(x: number, y: number, z: number, p: number, s: number) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const fx = x - X, fy = y - Y, fz = z - Z, u = fade(fx), v = fade(fy), w = fade(fz);
  const m = (a: number) => ((a % p) + p) % p;
  const h = (i: number, j: number, k: number) => PERM[PERM[PERM[(m(X + i) + s) & 255] + m(Y + j)] + m(Z + k)];
  return lerp(
    lerp(lerp(grad(h(0, 0, 0), fx, fy, fz), grad(h(1, 0, 0), fx - 1, fy, fz), u), lerp(grad(h(0, 1, 0), fx, fy - 1, fz), grad(h(1, 1, 0), fx - 1, fy - 1, fz), u), v),
    lerp(lerp(grad(h(0, 0, 1), fx, fy, fz - 1), grad(h(1, 0, 1), fx - 1, fy, fz - 1), u), lerp(grad(h(0, 1, 1), fx, fy - 1, fz - 1), grad(h(1, 1, 1), fx - 1, fy - 1, fz - 1), u), v),
    w,
  );
}

/** Inverted cellular noise (1 at feature points): the cauliflower billows of a smoke column. */
function worley(p: number, dims: 2 | 3, seed: number) {
  const r = prng(seed), n = dims === 3 ? p * p * p : p * p;
  const pts = Float32Array.from({ length: n * 3 }, () => r());
  return (x: number, y: number, z: number) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    let best = 9;
    for (let k = dims === 3 ? -1 : 0; k <= (dims === 3 ? 1 : 0); k++)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const cx = (X + i + p) % p, cy = (Y + j + p) % p, cz = (Z + k + p) % p;
          const o = ((dims === 3 ? cz * p * p : 0) + cy * p + cx) * 3;
          const dx = X + i + pts[o] - x, dy = Y + j + pts[o + 1] - y, dz = dims === 3 ? Z + k + pts[o + 2] - z : 0;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < best) best = d;
        }
    return 1 - Math.min(1, Math.sqrt(best));
  };
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
let noise2d: DataTexture | null = null;
let noise3d: Data3DTexture | null = null;

/** 256² RGBA: R soft fbm, G cellular, B fine grain fbm, A independent soft fbm. */
export function noiseTexture2D(): DataTexture {
  if (noise2d) return noise2d;
  const N = 256, d = new Uint8Array(N * N * 4), w1 = worley(8, 2, 5), w2 = worley(16, 2, 6);
  const fbm = (x: number, y: number, base: number, oct: number, s: number) => {
    let sum = 0, amp = 0.5;
    for (let o = 0, f = base; o < oct; o++, f *= 2, amp *= 0.5) sum += perlin(x * f, y * f, s * 0.37, f, s + o * 31) * amp;
    return sum * 0.85 + 0.5;
  };
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i += 4) {
      const u = x / N, v = y / N;
      d[i] = byte(fbm(u, v, 4, 5, 1));
      d[i + 1] = byte(w1(u * 8, v * 8, 0) * 0.65 + w2(u * 16, v * 16, 0) * 0.35);
      d[i + 2] = byte(fbm(u, v, 24, 3, 77));
      d[i + 3] = byte(fbm(u, v, 3, 5, 140));
    }
  noise2d = new DataTexture(d, N, N, RGBAFormat, UnsignedByteType);
  noise2d.wrapS = noise2d.wrapT = RepeatWrapping;
  noise2d.magFilter = LinearFilter;
  noise2d.minFilter = LinearMipmapLinearFilter;
  noise2d.generateMipmaps = true;
  noise2d.anisotropy = 4;
  noise2d.needsUpdate = true;
  return noise2d;
}

/** 48³ RG: R perlin-worley billows, G fine cellular erosion detail. */
export function noiseTexture3D(): Data3DTexture {
  if (noise3d) return noise3d;
  const N = 48, d = new Uint8Array(N * N * N * 2);
  const a = worley(4, 3, 11), b = worley(8, 3, 12), c = worley(12, 3, 13);
  for (let z = 0, i = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++, i += 2) {
        const u = x / N, v = y / N, w = z / N;
        const wb = b(u * 8, v * 8, w * 8);
        const cell = a(u * 4, v * 4, w * 4) * 0.62 + wb * 0.38;
        const p = perlin(u * 4, v * 4, w * 4, 4, 3) * 0.5 + perlin(u * 8, v * 8, w * 8, 8, 9) * 0.25 + 0.5;
        d[i] = byte(cell * 0.72 + p * 0.36 - 0.04);
        d[i + 1] = byte(wb * 0.55 + c(u * 12, v * 12, w * 12) * 0.45);
      }
  noise3d = new Data3DTexture(d, N, N, N);
  noise3d.format = RGFormat;
  noise3d.type = UnsignedByteType;
  noise3d.minFilter = noise3d.magFilter = LinearFilter;
  noise3d.wrapS = noise3d.wrapT = noise3d.wrapR = RepeatWrapping;
  noise3d.unpackAlignment = 1;
  noise3d.needsUpdate = true;
  return noise3d;
}

