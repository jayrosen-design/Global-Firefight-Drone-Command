'use client';
/**
 * Graphics tiers. AUTO picks a starting tier from the GPU, then the governor in
 * the render pipeline trades internal resolution (and, if that is not enough,
 * the tier itself) for a steady frame rate.
 */
import { create } from 'zustand';

export type Tier = 'low' | 'medium' | 'high' | 'ultra';
export const TIERS: Tier[] = ['low', 'medium', 'high', 'ultra'];

export interface Quality {
  /** Device-pixel cap for the internal render target. */
  dpr: number;
  msaa: 0 | 2 | 4;
  /** Smoke raymarch resolution relative to the scene, and samples per ray. */
  smokeScale: number;
  smokeSteps: number;
  bloomLevels: number;
  godrays: boolean;
  trees: number;
  /** Distance (m) inside which trees use the full mesh. */
  treeNear: number;
  terrainSegments: number;
  shadowMap: number;
  flames: number;
  particles: number;
  /** Tufts around a firefighter on foot. */
  grass: number;
}

export const QUALITY: Record<Tier, Quality> = {
  low: { dpr: 0.8, msaa: 0, smokeScale: 0.25, smokeSteps: 18, bloomLevels: 4, godrays: false, trees: 6000, treeNear: 240, terrainSegments: 192, shadowMap: 1024, flames: 500, particles: 1600, grass: 2200 },
  medium: { dpr: 1, msaa: 2, smokeScale: 0.33, smokeSteps: 26, bloomLevels: 5, godrays: true, trees: 14000, treeNear: 420, terrainSegments: 288, shadowMap: 2048, flames: 1000, particles: 3200, grass: 8000 },
  high: { dpr: 1.25, msaa: 4, smokeScale: 0.5, smokeSteps: 36, bloomLevels: 6, godrays: true, trees: 26000, treeNear: 700, terrainSegments: 384, shadowMap: 4096, flames: 1800, particles: 6000, grass: 16000 },
  ultra: { dpr: 1.75, msaa: 4, smokeScale: 0.5, smokeSteps: 56, bloomLevels: 6, godrays: true, trees: 42000, treeNear: 1100, terrainSegments: 512, shadowMap: 4096, flames: 2600, particles: 9000, grass: 26000 },
};

/** Live feed windows: small canvases, so resolution is cheap but geometry is not. */
export const FEED_QUALITY: Quality = { ...QUALITY.low, dpr: 1, smokeScale: 0.5, smokeSteps: 22, trees: 5000, particles: 900 };

/** A phone's picture has a quarter of a laptop's pixels and is held closer, so the same tier can afford to draw it sharper. */
export const phoneSharpness = (width: number, height: number) => (Math.min(width, height) < 520 ? 1.6 : 1);

const KEY = 'gf-graphics';

/** First guess from the GPU name; the governor corrects it within seconds. */
function guessTier(): Tier {
  if (typeof document === 'undefined') return 'medium';
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  if (/mobile|adreno|mali|powervr/i.test(name) || /Android|iPhone|iPad/i.test(navigator.userAgent)) return 'low';
  if (/nvidia|geforce|rtx|radeon rx|radeon pro|apple m\d/i.test(name)) return 'high';
  return 'medium';
}

interface QualityState {
  /** User choice. */
  mode: 'auto' | Tier;
  /** Tier in effect. */
  tier: Tier;
  setMode: (m: 'auto' | Tier) => void;
  /** Governor only: step down one tier. Returns false at the bottom. */
  stepDown: () => boolean;
}

export const useQuality = create<QualityState>((set, get) => {
  let saved: string | null = null;
  try {
    saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  } catch {
    // Storage blocked: fall through to AUTO.
  }
  const mode = saved && (TIERS as string[]).includes(saved) ? (saved as Tier) : 'auto';
  return {
    mode,
    tier: mode === 'auto' ? guessTier() : mode,
    setMode: (m) => {
      try {
        localStorage.setItem(KEY, m);
      } catch {
        // Not persisted; still applies for this session.
      }
      set({ mode: m, tier: m === 'auto' ? guessTier() : m });
    },
    stepDown: () => {
      const i = TIERS.indexOf(get().tier);
      if (i <= 0) return false;
      set({ tier: TIERS[i - 1] });
      return true;
    },
  };
});
