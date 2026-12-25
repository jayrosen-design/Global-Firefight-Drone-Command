'use client';
import { create } from 'zustand';
import { soundOn } from '@/lib/audio';

/** High-frequency tactical telemetry, kept separate from the game store to avoid per-frame re-renders of the whole HUD tree. */
interface Telemetry {
  altitude: number;
  airspeed: number;
  heading: number;
  targetFireId: string | null;
  targetDistance: number;
  reticleLocked: boolean;
  nearCivilian: boolean;
  civiliansRemaining: number;
  lastDropKnockdownMW: number;
  /** How much of the last drop landed on flame, 0–1; `lastDropAt` (ms) re-triggers the readout. */
  lastDropQuality: number;
  /** That drop put the fire out. */
  lastDropOut: boolean;
  lastDropAt: number;
  /** Consecutive solid hits; each one makes the next drop bite harder. */
  streak: number;
  /** Burning mass inside the predicted footprint, 0–1. */
  aim: number;
  /** Over open water and low enough to fill the tank. */
  scooping: boolean;
  /** Above the refill, at any height. */
  overWater: boolean;
  /** Bearing (deg, relative to the nose) and distance (m) to the nearest refill. */
  waterBearing: number;
  waterDistance: number;
  /** On foot, 0–1: water pressure in the line (and whether it has to build up again first), and how hot the suit is. */
  pressure: number;
  spent: boolean;
  heat: number;
  /** When the suit last had enough (ms), to re-trigger the warning. */
  burntAt: number;
  /** Local arena position (m) for the tactical minimap / debugging. */
  x: number;
  z: number;
  mapStatus: 'loading' | 'ready' | 'failed' | 'off';
  sound: boolean;
  set: (t: Partial<Telemetry>) => void;
}

export const useTelemetry = create<Telemetry>((set) => ({
  altitude: 0,
  airspeed: 0,
  heading: 0,
  targetFireId: null,
  targetDistance: 0,
  reticleLocked: false,
  nearCivilian: false,
  civiliansRemaining: 0,
  lastDropKnockdownMW: 0,
  lastDropQuality: 0,
  lastDropOut: false,
  lastDropAt: 0,
  streak: 0,
  aim: 0,
  scooping: false,
  overWater: false,
  waterBearing: 0,
  waterDistance: 0,
  pressure: 1,
  spent: false,
  heat: 0,
  burntAt: 0,
  x: 0,
  z: 0,
  mapStatus: 'off',
  sound: soundOn(),
  set: (t) => set(t),
}));

/** Draws the tactical radar into a 2D context; set by the 3D scene, called by the HUD a few times a second. */
export const radar: { paint: ((ctx: CanvasRenderingContext2D, size: number) => void) | null } = { paint: null };

/** Marker over the nearest burning front. The 3D scene moves this element every frame, so it stays glued to the fire. */
export const beacon: { el: HTMLDivElement | null } = { el: null };
