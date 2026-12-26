/**
 * Firefighter Blitz: one firefighter on foot, one hose, one small patch of burning ground.
 *
 * The world is drawn at the scale the drones are, four units to a metre, so the same trees, flames and
 * smoke surround someone who stands seven units tall. Everything here is in those units.
 */
import type { CountryCode } from '@/lib/config/fleets';
import type { Scenario } from '@/lib/config/scenarios';
import { terrainHeight } from '@/lib/tactical/local';
import type { Fire } from './fire';

/** World units per metre at eye level. */
export const UNIT = 4;

export const FOOT = {
  /** Running, and running flat out with the nozzle down. */
  run: 38,
  sprint: 56,
  /** Pushing back against the jet. */
  sprayPace: 0.62,
  /** How far the water carries. */
  range: 112,
  /** How far it splashes where it lands. */
  splash: 14,
  /** Litres a second at full pressure. */
  flow: 520,
  /** Seconds of spraying in a full line, seconds to build it up again, and how much it takes to restart a spent one. */
  drain: 8,
  recover: 2.8,
  restart: 0.25,
  /** Standing among flames this dense cooks the suit in `heatSeconds`; out of them it cools in `coolSeconds`. */
  heatRadius: 21,
  heatMass: 6,
  heatSeconds: 3,
  coolSeconds: 4,
  /** What a suit that has had enough costs: seconds on the clock, and seconds of stumbling back. */
  overheatPenalty: 5,
  stagger: 0.9,
  survivors: 2,
  rescueReach: 12,
  /** The next fire has to go out within this many seconds to keep the combo. */
  comboSeconds: 10,
  /** A fire is out when this share of it is left. */
  outShare: 0.05,
  /** For each litre that lands on flame. */
  pointsPerLitre: 0.15,
} as const;

/** Around 1 each: legs, litres, reach, and time the suit takes. */
export interface FootStats { speed: number; flow: number; range: number; suit: number; foam?: boolean }
/** The hose team member on each nation's crew (fourth in the deck's line-up), and what they are good at. */
export const HOSE_CREW = 3;
export const FIREFIGHTERS: Record<CountryCode, FootStats> = {
  USA: { speed: 1, flow: 1.15, range: 1, suit: 1 },
  CAN: { speed: 1, flow: 1, range: 0.95, suit: 1.15, foam: true },
  BRA: { speed: 1.18, flow: 0.95, range: 0.95, suit: 0.95, foam: true },
  CHN: { speed: 0.96, flow: 1, range: 1.3, suit: 0.95 },
  DEU: { speed: 0.9, flow: 1.1, range: 1, suit: 1.4 },
  AUS: { speed: 1.12, flow: 1, range: 1.05, suit: 1.05 },
};

/** Per campaign fire: hot spots, seconds, how fast they spread, and a terrain seed whose middle is walkable open ground. */
export const FOOT_MISSIONS: Record<string, { fires: number; seconds: number; spread: number; seed: number }> = {
  saxon: { fires: 3, seconds: 45, spread: 0.15, seed: 797 },
  lahaina: { fires: 4, seconds: 60, spread: 0.15, seed: 842 },
  paradise: { fires: 5, seconds: 75, spread: 0.15, seed: 391 },
  fortmcmurray: { fires: 5, seconds: 70, spread: 0.2, seed: 69 },
  chongqing: { fires: 5, seconds: 70, spread: 0.25, seed: 162 },
  pantanal: { fires: 6, seconds: 75, spread: 0.28, seed: 679 },
  blacksummer: { fires: 6, seconds: 85, spread: 0.3, seed: 617 },
};

/** The hose reaches this far from the middle, and nothing burns past the edge of it. */
export const AREA = 205;
/** Fire grid for the area: cells a metre and a half across. */
export const FOOT_GRID = { n: 128, cell: 6 };

export interface House { x: number; z: number; w: number; d: number; yaw: number }
export interface FootSite {
  seed: number;
  spread: number;
  /** Where the round starts, facing the fire; the engine is parked behind. */
  start: { x: number; z: number; yaw: number };
  engine: { x: number; z: number; yaw: number };
  fires: [number, number][];
  houses: House[];
  survivors: [number, number][];
}

/** The parked fire engine's size. */
export const ENGINE = { w: 13, d: 38, h: 18 };

/** The nearest spot outside a box standing on the ground, for something `r` wide at (x, z); null when it is clear of it. */
export function outside(b: { x: number; z: number; w: number; d: number; yaw: number }, x: number, z: number, r: number): [number, number] | null {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z;
  let u = c * dx - s * dz, v = s * dx + c * dz;
  const du = b.w / 2 + r - Math.abs(u), dv = b.d / 2 + r - Math.abs(v);
  if (du <= 0 || dv <= 0) return null;
  if (du < dv) u += Math.sign(u || 1) * du;
  else v += Math.sign(v || 1) * dv;
  return [b.x + c * u + s * v, b.z - s * u + c * v];
}

/** The hills, with a level plot cut into them for each house and its yard. */
export const footHeight = ({ seed, houses }: Pick<FootSite, 'seed' | 'houses'>) => {
  const plots = houses.map((h) => ({ ...h, y: terrainHeight(h.x, h.z, seed), c: Math.cos(h.yaw), s: Math.sin(h.yaw) }));
  return (x: number, z: number) => {
    let y = terrainHeight(x, z, seed);
    for (const p of plots) {
      const dx = x - p.x, dz = z - p.z, out = Math.max(Math.abs(p.c * dx - p.s * dz) - p.w / 2, Math.abs(p.s * dx + p.c * dz) - p.d / 2);
      if (out > 60) continue;
      const t = Math.min(1, Math.max(0, (60 - out) / 38));
      y += (p.y - y) * t * t * (3 - 2 * t);
    }
    return y;
  };
};

/** Lays out one patch of ground. The same mission is the same patch every time, so it can be learned. */
export function footSite(s: Scenario): FootSite {
  const { fires: count, seed, spread } = FOOT_MISSIONS[s.id];
  let rnd = (seed * 7919 + 101) % 233280;
  const r = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  // Work from the upwind side: smoke and flame lean away from the firefighter, not into their face.
  const blow = ((s.wind.directionDeg + 180) * Math.PI) / 180, wx = Math.sin(blow), wz = -Math.cos(blow);
  const yaw = Math.atan2(wx, wz), at = (ahead: number, left: number): [number, number] => [wx * ahead + wz * left, wz * ahead - wx * left];
  const [sx, sz] = at(-150, 0), [ex, ez] = at(-186, 34);
  const taken: { x: number; z: number; r: number }[] = [{ x: sx, z: sz, r: 62 }, { x: ex, z: ez, r: 34 }];
  const place = (radius: number, gap: number, near = 0): [number, number] => {
    for (let slack = 1; ; slack *= 0.97) {
      const a = r() * Math.PI * 2, d = near + (radius - near) * Math.sqrt(r()), x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < (t.r + gap) * slack)) continue;
      taken.push({ x, z, r: gap });
      return [x, z];
    }
  };
  const fires = Array.from({ length: count }, (_, i) => place(i ? 150 : 40, 44));
  const houses = Array.from({ length: 4 }, (_, i) => {
    const [x, z] = place(i < 2 ? 165 : 230, i < 2 ? 34 : 40, i < 2 ? 40 : 190);
    const w = 48 + r() * 14, d = 34 + r() * 8;
    r(); // was the height; still drawn so that nothing after it moves
    return { x, z, w, d, yaw: yaw + (r() - 0.5) * 0.9 };
  });
  const survivors = Array.from({ length: FOOT.survivors }, () => place(160, 22));
  return { seed, spread, start: { x: sx, z: sz, yaw }, engine: { x: ex, z: ez, yaw: yaw - 0.5 }, fires, houses, survivors };
}

export function footFires(s: Scenario): Fire[] {
  return footSite(s).fires.map((local, i) => {
    const frp = 70 + ((i * 37) % 5) * 22;
    return {
      id: `${s.id}-foot-${i}`, ...s.center, local, frp, initialFrp: frp,
      propertyRemainingUSD: 0, propertyInitialUSD: 0, populationRemaining: 0, populationInitial: 0,
      extinguished: false, contained: false, holdSec: 0, burnTime: 0, source: 'scenario',
    };
  });
}

/** Air drag on the jet, per second. */
const DRAG = 0.3;
const GRAVITY = 27;

/** The launch velocity that lands a jet on a point `dx, dy, dz` away, in this wind: lobbed a little, to clear bumps and be seen. */
export function aimJet(dx: number, dy: number, dz: number, windX: number, windZ: number): [number, number, number] {
  const t = 0.25 + Math.hypot(dx, dz) / 95, k = DRAG / (1 - Math.exp(-DRAG * t));
  const drift = t - 1 / k;
  return [(dx - windX * drift) * k, (dy + (GRAVITY * drift) / DRAG) * k, (dz - windZ * drift) * k];
}
