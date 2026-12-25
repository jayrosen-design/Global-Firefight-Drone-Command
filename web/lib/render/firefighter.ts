/**
 * The hose firefighter of each nation's crew, in the colours of the pitch-deck figure (public/teams/<CODE>/crew/4.webp).
 * Metres, standing on y = 0 and facing +Z. Each moving part is its own mesh with its joint at the origin.
 */
import { type BufferGeometry, CylinderGeometry, Matrix4 } from 'three';
import type { CountryCode } from '@/lib/config/fleets';
import { ModelKit, type Finish } from './modelKit';

/** Joint heights and where they sit across the body. */
export const JOINT = { hip: 0.94, hipX: 0.105, knee: 0.45, waist: 1, shoulder: 0.46, neck: 0.58 } as const;
/** Tip of the nozzle and the hose's end, from the shoulders. */
export const NOZZLE_TIP: [number, number, number] = [-0.07, -0.25, 0.86];
export const HOSE_END: [number, number, number] = [-0.21, -0.33, 0.06];

export interface FirefighterParts { hips: BufferGeometry; torso: BufferGeometry; head: BufferGeometry; arms: BufferGeometry; thigh: BufferGeometry; shin: BufferGeometry }

interface Kit { jacket: string; trousers: string; band: string; helmet: string; badge: string; gloves: string; hose: string; mask: boolean; pack: 'cylinder' | 'roll' }
export const KITS: Record<CountryCode, Kit> = {
  USA: { jacket: '#4b5727', trousers: '#353c22', band: '#dfe63a', helmet: '#3c3b26', badge: '#c9a13b', gloves: '#1e2020', hose: '#c9b458', mask: true, pack: 'cylinder' },
  CAN: { jacket: '#b32c1a', trousers: '#9c2517', band: '#e6d98c', helmet: '#c8261c', badge: '#f4f1ea', gloves: '#1c1d1f', hose: '#d8d2c0', mask: true, pack: 'cylinder' },
  BRA: { jacket: '#a8281c', trousers: '#8f2318', band: '#e2d25e', helmet: '#f0bd1c', badge: '#1a7a3a', gloves: '#26282a', hose: '#d9b52c', mask: true, pack: 'cylinder' },
  CHN: { jacket: '#c0381a', trousers: '#a53016', band: '#e8dc4a', helmet: '#c81f1a', badge: '#f2c230', gloves: '#1b1c1e', hose: '#c23a26', mask: true, pack: 'cylinder' },
  DEU: { jacket: '#343936', trousers: '#2b2f2d', band: '#e4e83c', helmet: '#3d4444', badge: '#d9dcdc', gloves: '#141516', hose: '#d6c49a', mask: true, pack: 'cylinder' },
  AUS: { jacket: '#bd8f2b', trousers: '#8d6d28', band: '#eef08a', helmet: '#edb92c', badge: '#23407c', gloves: '#2a2b28', hose: '#a83a26', mask: false, pack: 'roll' },
};

const cloth = (color: string): Finish => ({ color, rough: 0.88, metal: 0 });
const hivis = (color: string): Finish => ({ color, rough: 0.5, metal: 0, glow: 0.22 });
const DARK: Finish = { color: '#1a1c1d', rough: 0.75, metal: 0.1 };
const BOOT: Finish = { color: '#2a201a', rough: 0.8, metal: 0 };
const METAL: Finish = { color: '#8f9498', rough: 0.35, metal: 0.8 };
const VISOR: Finish = { color: '#14242e', rough: 0.08, metal: 0.8 };
const SKIN: Finish = { color: '#b9825e', rough: 0.8, metal: 0 };

/** One ring of a garment: a squashed cone frustum between two heights. */
const ring = (k: ModelKit, y0: number, y1: number, r0: number, r1: number, f: Finish, depth = 0.7) =>
  k.add(new CylinderGeometry(r1, r0, y1 - y0, 20, 1), new Matrix4().makeScale(1, 1, depth).setPosition(0, (y0 + y1) / 2, 0), f);

const built = new Map<CountryCode, FirefighterParts>();
export function firefighterParts(code: CountryCode): FirefighterParts {
  const known = built.get(code);
  if (known) return known;
  const c = KITS[code], jacket = cloth(c.jacket), trousers = cloth(c.trousers), band = hivis(c.band), helmet: Finish = { color: c.helmet, rough: 0.32, metal: 0.1 }, gloves = cloth(c.gloves);

  const hips = new ModelKit();
  ring(hips, -0.14, 0.08, 0.17, 0.185, trousers, 0.78);

  const torso = new ModelKit();
  ring(torso, -0.2, -0.13, 0.243, 0.236, jacket);
  ring(torso, -0.13, -0.075, 0.24, 0.236, band);
  ring(torso, -0.075, 0.02, 0.236, 0.212, jacket);
  ring(torso, 0.02, 0.07, 0.218, 0.218, DARK, 0.74);
  ring(torso, 0.07, 0.24, 0.212, 0.232, jacket);
  ring(torso, 0.24, 0.3, 0.237, 0.239, band);
  ring(torso, 0.3, 0.43, 0.235, 0.215, jacket);
  torso.ball([0, 0.43, 0], 0.222, jacket, [1, 0.42, 0.68], 18);
  ring(torso, 0.48, 0.59, 0.1, 0.092, jacket, 0.95);
  torso.box([0, 0.045, 0.158], [0.07, 0.055, 0.03], METAL).box([0.09, 0.36, 0.142], [0.07, 0.05, 0.02], { color: c.badge, rough: 0.5 });
  for (const x of [-0.115, 0.115]) {
    torso.box([x, 0.27, 0.152], [0.05, 0.44, 0.02], DARK, [-0.05, 0, 0]);
    torso.box([x, 0.49, 0], [0.05, 0.025, 0.28], DARK);
    torso.box([x * 1.5, -0.02, 0.15], [0.09, 0.11, 0.05], cloth(c.jacket));
  }
  if (c.pack === 'cylinder') {
    torso.box([0, 0.24, -0.17], [0.24, 0.46, 0.04], DARK);
    torso.rod([0, 0.0, -0.245], [0, 0.42, -0.245], 0.082, 0.082, { color: '#c9a63a', rough: 0.35, metal: 0.4 }, 16);
    torso.ball([0, 0.42, -0.245], 0.082, { color: '#c9a63a', rough: 0.35, metal: 0.4 }).ball([0, 0.0, -0.245], 0.082, DARK);
    for (const y of [0.1, 0.33]) torso.rod([0, y - 0.015, -0.245], [0, y + 0.015, -0.245], 0.088, 0.088, DARK, 16);
    torso.rod([0, -0.07, -0.245], [0, -0.13, -0.245], 0.03, 0.03, METAL);
  } else {
    // A rolled spare length on the back instead of an air cylinder.
    for (const y of [0.12, 0.2, 0.28]) torso.rod([-0.17, y, -0.23], [0.17, y, -0.23], 0.075, 0.075, { color: c.hose, rough: 0.8 }, 12);
    torso.box([0, 0.2, -0.17], [0.22, 0.42, 0.04], DARK);
  }

  const head = new ModelKit();
  head.ball([0, 0.1, 0.005], 0.1, c.mask ? DARK : SKIN, [0.95, 1.22, 1.08], 16);
  head.rod([0, -0.06, -0.01], [0, 0.04, 0], 0.062, 0.066, c.mask ? DARK : SKIN, 12);
  if (c.mask) {
    head.ball([0, 0.115, 0.045], 0.085, VISOR, [0.98, 0.86, 0.95], 16);
    head.rod([0, 0.03, 0.1], [0, 0.035, 0.155], 0.042, 0.034, METAL, 12);
    const drop: [number, number, number][] = [[0, 0.03, 0.15], [0.05, -0.06, 0.18], [0.1, -0.17, 0.17], [0.13, -0.28, 0.14]];
    for (let i = 0; i < 3; i++) head.rod(drop[i], drop[i + 1], 0.02, 0.02, DARK, 8);
  } else {
    for (const x of [-0.036, 0.036]) head.ball([x, 0.125, 0.1], 0.013, DARK, [1, 1, 0.6], 8);
    head.box([0, 0.09, 0.112], [0.022, 0.04, 0.02], SKIN);
  }
  head.ball([0, 0.185, -0.005], 0.142, helmet, [0.96, 0.78, 1.14], 20);
  head.add(new CylinderGeometry(0.155, 0.185, 0.03, 24, 1), new Matrix4().makeScale(0.94, 1, 1.14).setPosition(0, 0.175, 0.005), helmet);
  head.box([0, 0.29, -0.005], [0.028, 0.035, 0.24], helmet);
  head.box([0, 0.235, 0.148], [0.07, 0.07, 0.015], { color: c.badge, rough: 0.4, metal: 0.3 }, [-0.45, 0, 0]);
  head.box([0, 0.1, -0.105], [0.17, 0.16, 0.02], cloth(c.jacket), [0.15, 0, 0]);
  head.rod([0.142, 0.2, 0.03], [0.142, 0.2, 0.12], 0.018, 0.022, DARK, 10).ball([0.142, 0.2, 0.122], 0.02, { color: '#fff2cf', glow: 7 }, [1, 1, 0.4], 10);

  const arms = new ModelKit();
  const limb = (a: [number, number, number], b: [number, number, number], h: [number, number, number]) => {
    arms.ball(a, 0.088, jacket).rod(a, b, 0.078, 0.066, jacket, 12).ball(b, 0.067, jacket).rod(b, h, 0.066, 0.05, jacket, 12);
    const cuff = (t: number): [number, number, number] => [b[0] + (h[0] - b[0]) * t, b[1] + (h[1] - b[1]) * t, b[2] + (h[2] - b[2]) * t];
    arms.rod(cuff(0.55), cuff(0.75), 0.063, 0.059, band, 12).rod(cuff(0.86), h, 0.055, 0.05, gloves, 12).ball(h, 0.055, gloves, [1, 0.9, 1.15]);
  };
  limb([-0.225, -0.01, 0], [-0.33, -0.26, 0], [-0.17, -0.31, 0.26]);
  limb([0.225, -0.01, 0], [0.27, -0.23, 0.19], [-0.05, -0.27, 0.52]);
  arms.rod(HOSE_END, [-0.16, -0.31, 0.3], 0.034, 0.034, { color: c.hose, rough: 0.8 }, 12);
  arms.rod([-0.16, -0.31, 0.3], [-0.13, -0.285, 0.47], 0.042, 0.042, METAL, 14).rod([-0.13, -0.285, 0.47], [-0.09, -0.26, 0.7], 0.036, 0.036, DARK, 14);
  arms.rod([-0.09, -0.26, 0.7], NOZZLE_TIP, 0.044, 0.062, DARK, 16).rod([-0.075, -0.252, 0.82], NOZZLE_TIP, 0.066, 0.066, { color: '#d9482a', rough: 0.5 }, 16);
  arms.rod([-0.12, -0.28, 0.5], [-0.13, -0.38, 0.46], 0.02, 0.022, DARK, 8).box([-0.115, -0.215, 0.53], [0.075, 0.015, 0.02], METAL);

  const thigh = new ModelKit();
  thigh.ball([0, 0, 0], 0.1, trousers).rod([0, 0, 0], [0, -JOINT.knee, 0], 0.105, 0.082, trousers, 14).ball([0, -JOINT.knee, 0], 0.083, trousers);
  thigh.box([0, -0.42, 0.075], [0.12, 0.14, 0.03], DARK, [0.05, 0, 0]);

  const shin = new ModelKit();
  shin.rod([0, 0, 0], [0, -0.36, 0], 0.083, 0.078, trousers, 14).rod([0, -0.22, 0], [0, -0.28, 0], 0.085, 0.084, band, 14);
  shin.rod([0, -0.34, -0.005], [0, -0.45, 0], 0.066, 0.064, BOOT, 12).ball([0, -0.44, 0.06], 0.075, BOOT, [0.88, 0.62, 1.75], 12).box([0, -0.475, 0.045], [0.125, 0.03, 0.29], DARK);

  const parts = { hips: hips.build(), torso: torso.build(), head: head.build(), arms: arms.build(), thigh: thigh.build(), shin: shin.build() };
  built.set(code, parts);
  return parts;
}
