/**
 * Blitz, the arcade mode: one clock, every fire in the area. Drone Blitz is flown and its rules are here;
 * Firefighter Blitz is played on foot and adds its own in firefighter.ts. Kept apart from the campaign's
 * economy: the game store runs a round, the 3D view plays it.
 */
import { FLEETS, SUPPRESSANT_EFFECTIVENESS, type CountryCode } from '@/lib/config/fleets';
import type { Scenario } from '@/lib/config/scenarios';
import { createDrone, nextSortie, type DroneUnit } from './DroneUnit';
import type { Fire } from './fire';
import type { HomeState } from '@/lib/sim/structure';
import { FOOT_MISSIONS } from './firefighter';
import { siteSeed, toLand, toLocal } from '@/lib/tactical/local';

export const BLITZ = {
  /** Seconds from the first frame to GO. */
  countdown: 2.4,
  /** Simulated seconds per second: untouched fires grow by a quarter to a half over a round. */
  timeScale: 15,
  /** Times the campaign's top speed, and how much harder the frame can lean into a turn or a stop. */
  speed: 1.3,
  agility: 1.5,
  /** Starts lower, and the pump throws the load down (m/s): a drop lands in half the time. */
  altitude: 74,
  dropDown: 45,
  /** Seconds for the tank to refill itself. */
  refill: 14,
  survivors: 3,
  survivorSeconds: 5,
  rescueHeight: 110,
  maxCombo: 5,
  points: { fireOut: 1000, survivor: 500, home: 1000, secondLeft: 100 },
} as const;

/** Share of a drop the tank must hold before it can let go: one, less rounding. */
export const FULL_LOAD = 0.98;

/** Megawatts a perfect drop knocks down, and drops to a tank. Speed and turning come from the fleet. */
export const BLITZ_DRONES: Record<CountryCode, { power: number; tank: number }> = {
  USA: { power: 240, tank: 5 },
  CAN: { power: 260, tank: 4 },
  BRA: { power: 190, tank: 9 },
  CHN: { power: 215, tank: 7 },
  DEU: { power: 210, tank: 7 },
  AUS: { power: 200, tank: 6 },
};

/** The campaign fires, by scenario id: a short name and the seconds on the clock. */
export const BLITZ_MISSIONS: Record<string, { name: string; seconds: number }> = {
  saxon: { name: 'Saxony', seconds: 75 },
  lahaina: { name: 'Lahaina', seconds: 80 },
  paradise: { name: 'Paradise', seconds: 90 },
  fortmcmurray: { name: 'Fort McMurray', seconds: 90 },
  chongqing: { name: 'Chongqing', seconds: 90 },
  pantanal: { name: 'Pantanal', seconds: 100 },
  blacksummer: { name: 'Black Summer', seconds: 100 },
};
export const BLITZ_ORDER = Object.keys(BLITZ_MISSIONS);

/** Who the round is played as. */
export type BlitzRole = 'drone' | 'firefighter';
export const blitzMission = (role: BlitzRole, s: Scenario) => (role === 'drone'
  ? { fires: s.fires.length, seconds: BLITZ_MISSIONS[s.id].seconds }
  : FOOT_MISSIONS[s.id]);

/** 3 gold, 2 silver, 1 bronze, 0 fires still burning. */
export type Medal = 0 | 1 | 2 | 3;
/** Share of the clock that must be left for each medal above bronze. */
const GOLD = 0.35;
const SILVER = 0.15;

export interface BlitzRun {
  /** Goes up with every start, so the 3D world knows to light the fires again. */
  id: number;
  role: BlitzRole;
  country: CountryCode;
  missionId: string;
  phase: 'ready' | 'live' | 'won' | 'lost';
  /** Seconds to GO, then seconds left. */
  clock: number;
  limit: number;
  score: number;
  /** Fires out so far. */
  out: number;
  /** Drops let go and drops on target; on foot, water sprayed and water that met flame. */
  drops: number;
  hits: number;
  /** On foot: fires put out in quick succession, and seconds left to add the next. */
  chain: number;
  chainLeft: number;
  bestCombo: number;
  rescued: number;
  /** On foot: how each house in the area is doing. */
  homes: HomeState[];
  medal: Medal;
  /** This run beat the saved score for the mission. */
  record: boolean;
}

export const comboOf = (streak: number) => Math.max(1, Math.min(BLITZ.maxCombo, streak));
export const medalFor = (limit: number, left: number): Medal => (left >= limit * GOLD ? 3 : left >= limit * SILVER ? 2 : 1);
/** Finish within this many seconds for gold. */
export const goldSeconds = (limit: number) => Math.floor(limit * (1 - GOLD));

const RADIUS = 720;
const FIRE_GAP = 400;
const TOWN_GAP = 270;

/**
 * Where the fires burn, in metres from the middle of the area: the real complex drawn in close, keeping
 * its shape, then nudged until fires are clear of each other, of the towns and of the river.
 */
export function blitzLayout(s: Scenario): [number, number][] {
  const seed = siteSeed(s.center);
  const towns = s.objectives.flatMap((o) => (o.protect ? [toLocal(s.center, o.protect)] : []));
  const real = s.fires.map((f) => toLocal(s.center, f, 1, Infinity));
  const mid = [0, 1].map((k) => real.reduce((a, p) => a + p[k], 0) / real.length);
  const far = Math.max(...real.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1])));
  let spots = real.map<[number, number]>((p) => {
    const dx = p[0] - mid[0], dz = p[1] - mid[1], r = Math.hypot(dx, dz) || 1, k = (RADIUS * Math.sqrt(r / far)) / r;
    return [dx * k, dz * k];
  });
  for (let pass = 0; pass < 200; pass++) {
    spots = spots.map(([x, z], i) => {
      const keepOff = (px: number, pz: number, gap: number, share: number) => {
        const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz) || 1;
        if (d >= gap) return;
        x += (dx / d) * (gap - d) * share;
        z += (dz / d) * (gap - d) * share;
      };
      spots.forEach((q, j) => j !== i && keepOff(q[0], q[1], FIRE_GAP, 0.5));
      towns.forEach((t) => keepOff(t[0], t[1], TOWN_GAP, 1));
      const r = Math.hypot(x, z);
      return toLand(x * Math.min(1, RADIUS / r), z * Math.min(1, RADIUS / r), seed);
    });
  }
  return spots;
}

/** Ids stay the same from one round to the next, so the smoke and flames already on screen are reused. */
export function blitzFires(s: Scenario): Fire[] {
  const biggest = Math.max(...s.fires.map((f) => f.frp));
  return blitzLayout(s).map((local, i) => {
    const frp = 240 + 360 * (s.fires[i].frp / biggest);
    return {
      id: `${s.id}-blitz-${i}`, ...s.center, local, label: s.fires[i].label, frp, initialFrp: frp,
      propertyRemainingUSD: 0, propertyInitialUSD: 0, populationRemaining: 0, populationInitial: 0,
      extinguished: false, contained: false, holdSec: 0, burnTime: 0, source: 'scenario',
    };
  });
}

/** The chosen drone (a swarm flies its whole sortie), already over the area with a tank tuned for the mode. */
export function blitzSortie(country: CountryCode, s: Scenario, targetFireId: string): DroneUnit[] {
  const { swarmSize, suppressant } = FLEETS[country].drone, { power, tank } = BLITZ_DRONES[country], sortie = nextSortie();
  const dropLitres = power / (0.6 * 1.2 * SUPPRESSANT_EFFECTIVENESS[suppressant] * swarmSize);
  return Array.from({ length: swarmSize }, (_, i) => ({
    ...createDrone(country, 'blitz', s.center, targetFireId, s.center, 0, i, swarmSize, sortie),
    state: 'onstation' as const, t: 1, dropLitres, payloadLitres: dropLitres * tank, payloadMax: dropLitres * tank,
  }));
}

export interface BlitzBest { score: number; medal: Medal; country: CountryCode }
const KEY = 'gf-blitz';
/** Each role keeps its own scores. */
export const bestKey = (role: BlitzRole, missionId: string) => (role === 'drone' ? missionId : `foot:${missionId}`);

export function loadBests(): Record<string, BlitzBest> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {}; // private window or damaged entry: start fresh
  }
}

/** Keeps the best score and the best medal under a `bestKey`. Returns whether the score is a new record. */
export function saveBest(key: string, run: BlitzBest): boolean {
  const all = loadBests(), was = all[key], record = !was || run.score > was.score;
  all[key] = { ...(record ? run : was), medal: Math.max(run.medal, was?.medal ?? 0) as Medal };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Not kept, still shown for this round.
  }
  return record;
}
