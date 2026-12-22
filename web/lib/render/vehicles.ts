/** The six national drones and trucks, modelled on the pitch-deck concept art (public/teams/<CODE>/). +Z is forward. */
import type { BufferGeometry } from 'three';
import { FLEETS, type CountryCode } from '@/lib/config/fleets';
import { decalGeometry, ModelKit, rotorGeometry, type Finish, type Station } from './modelKit';

export interface VehicleParts {
  body: BufferGeometry;
  rotors?: BufferGeometry;
  tip?: string;
  decal?: { geometry: BufferGeometry; text: string; colour: string };
}

const CARBON: Finish = { color: '#1b1d20', metal: 0.35, rough: 0.42 };
const RUBBER: Finish = { color: '#0d0e0f', rough: 0.95 };
const STEEL: Finish = { color: '#8c9196', metal: 0.9, rough: 0.32 };
const GLASS: Finish = { color: '#0c1a24', metal: 0.9, rough: 0.06 };
const paint = (color: string, rough = 0.32): Finish => ({ color, metal: 0.15, rough });
const lamp = (color: string, glow: number): Finish => ({ color, glow, rough: 0.4 });

interface DroneSpec {
  arms: 4 | 6;
  reach: number;
  arm: Finish;
  band?: string;
  motor: string;
  ring: string;
  tip: string;
  hull: Station[];
  livery: (p: { a: number; x: number; y: number; z: number }) => Finish;
  tank: { st: Station[]; livery: (p: { x: number; y: number; z: number }) => Finish; y: number; alongX?: boolean };
  skid: Finish;
  gimbal: { r: number; color: string };
  text: string;
  textColour: string;
  /** Side lettering: centre y, z, plate width, hull half-width there, lean. */
  textAt: [number, number, number, number, number];
}

const DRONES: Record<CountryCode, DroneSpec> = {
  // White fuselage with a red sash, orange-tipped props, tail boom and fin.
  USA: {
    arms: 6, reach: 1.28, arm: CARBON, motor: '#1c1e21', ring: '#ff4a12', tip: '#ff5a14',
    hull: [{ z: -0.62, w: 0.1, h: 0.1, y: 0.1 }, { z: -0.5, w: 0.24, h: 0.2, y: 0.08, n: 3 }, { z: -0.15, w: 0.34, h: 0.3, y: 0.06, n: 3 }, { z: 0.25, w: 0.33, h: 0.29, y: 0.03, n: 3 }, { z: 0.58, w: 0.25, h: 0.2, y: -0.03, n: 2.8 }, { z: 0.8, w: 0.12, h: 0.1, y: -0.09 }],
    livery: ({ y, z }) => (y < -0.12 + z * 0.1 ? paint('#3a3e43') : y < -0.02 + z * 0.12 ? paint('#d8222a') : paint('#eef0f2', 0.25)),
    tank: { y: -0.42, st: [{ z: -0.42, w: 0.1, h: 0.1 }, { z: -0.32, w: 0.22, h: 0.17 }, { z: 0.26, w: 0.22, h: 0.17 }, { z: 0.38, w: 0.12, h: 0.1 }], livery: () => paint('#d6dadd') },
    skid: CARBON, gimbal: { r: 0.12, color: '#e4e6e8' }, text: 'USFS', textColour: '#1c2b52', textAt: [0.12, -0.05, 0.42, 0.345, 0.16],
  },
  // Red and white octagonal hull, GPS dome, ribbed grey tank.
  CAN: {
    arms: 6, reach: 1.22, arm: CARBON, band: '#c8321e', motor: '#c8321e', ring: '#1b1c1e', tip: '#2a2c2f',
    hull: [{ z: -0.5, w: 0.16, h: 0.1, n: 5 }, { z: -0.4, w: 0.34, h: 0.2, n: 4.5 }, { z: 0, w: 0.43, h: 0.25, n: 4.5 }, { z: 0.36, w: 0.36, h: 0.21, n: 4.5 }, { z: 0.52, w: 0.18, h: 0.1, n: 5 }],
    livery: ({ y, z }) => (y > 0.16 ? paint('#eceae4') : Math.abs(z + 0.04) < 0.22 ? paint('#f2f1ec') : paint('#c4281a')),
    tank: { y: -0.46, st: [{ z: -0.32, w: 0.24, h: 0.1, n: 5 }, { z: -0.26, w: 0.34, h: 0.17, n: 5 }, { z: 0.26, w: 0.34, h: 0.17, n: 5 }, { z: 0.32, w: 0.24, h: 0.1, n: 5 }], livery: ({ x }) => paint(Math.abs((x * 6) % 1) < 0.22 ? '#8f918d' : '#c6c7c2', 0.55) },
    skid: { color: '#3a3d40', metal: 0.5, rough: 0.5 }, gimbal: { r: 0.1, color: '#25272a' }, text: 'CANADA', textColour: '#202020', textAt: [0.03, -0.04, 0.42, 0.44, 0.05],
  },
  // Green hull, yellow-banded arms, yellow saddle tank with a green belt.
  BRA: {
    arms: 6, reach: 1.32, arm: paint('#17803a'), band: '#f5cf12', motor: '#17803a', ring: '#141617', tip: '#f5cf12',
    hull: [{ z: -0.55, w: 0.14, h: 0.1, n: 3 }, { z: -0.4, w: 0.33, h: 0.21, n: 3.4 }, { z: 0.05, w: 0.4, h: 0.26, y: 0.01, n: 3.4 }, { z: 0.42, w: 0.33, h: 0.2, y: -0.02, n: 3.2 }, { z: 0.6, w: 0.16, h: 0.1, y: -0.05, n: 3 }],
    livery: ({ x, y, z }) => (y > 0.2 && Math.abs(x) + Math.abs(z + 0.05) < 0.2 ? paint(Math.hypot(x, z + 0.05) < 0.07 ? '#12308c' : '#ffdf00') : y > -0.15 && y < -0.09 ? paint('#f5cf12') : paint('#168a3c', 0.26)),
    tank: { y: -0.46, alongX: true, st: [{ z: -0.42, w: 0.1, h: 0.1 }, { z: -0.32, w: 0.24, h: 0.2 }, { z: -0.05, w: 0.27, h: 0.22 }, { z: 0.05, w: 0.27, h: 0.22 }, { z: 0.32, w: 0.24, h: 0.2 }, { z: 0.42, w: 0.1, h: 0.1 }], livery: ({ y }) => paint(Math.abs(y) < 0.035 ? '#17803a' : '#f4c414') },
    skid: { color: '#4a4e51', metal: 0.6, rough: 0.4 }, gimbal: { r: 0.11, color: '#1c1e20' }, text: 'AEROBOMBEIRO', textColour: '#ffffff', textAt: [0.06, 0, 0.52, 0.41, 0.08],
  },
  // Long faceted red body, white tank, oversized black gimbal.
  CHN: {
    arms: 6, reach: 1.32, arm: CARBON, motor: '#c4161c', ring: '#c9a14a', tip: '#2a2c2f',
    hull: [{ z: -0.62, w: 0.2, h: 0.12, n: 7 }, { z: -0.5, w: 0.36, h: 0.2, n: 7 }, { z: 0, w: 0.4, h: 0.23, n: 7 }, { z: 0.42, w: 0.36, h: 0.2, y: -0.01, n: 7 }, { z: 0.64, w: 0.24, h: 0.12, y: -0.04, n: 7 }],
    livery: ({ x, y, z }) => (z > 0.5 && Math.abs(x) < 0.2 && y < 0 ? { ...CARBON } : z > 0.42 && y < -0.06 ? paint('#c9a14a') : y > 0.18 && z > 0.1 && z < 0.34 && x > -0.2 && x < 0.1 ? paint(x < -0.1 ? '#ffde00' : '#de2910') : paint('#c4161c', 0.24)),
    tank: { y: -0.44, st: [{ z: -0.34, w: 0.22, h: 0.1, n: 5 }, { z: -0.28, w: 0.3, h: 0.17, n: 5 }, { z: 0.22, w: 0.3, h: 0.17, n: 5 }, { z: 0.28, w: 0.22, h: 0.1, n: 5 }], livery: () => paint('#e9e8e3') },
    skid: CARBON, gimbal: { r: 0.18, color: '#1c1e21' }, text: 'CHINA', textColour: '#ffffff', textAt: [0.05, -0.05, 0.42, 0.41, 0.03],
  },
  // Boxy fire-engine red with hi-vis yellow bands on hull and tank.
  DEU: {
    arms: 6, reach: 1.32, arm: CARBON, motor: '#1b1c1e', ring: '#3a3c3f', tip: '#2a2c2f',
    hull: [{ z: -0.58, w: 0.26, h: 0.15, n: 6 }, { z: -0.48, w: 0.38, h: 0.23, n: 6 }, { z: 0.1, w: 0.41, h: 0.25, n: 6 }, { z: 0.48, w: 0.36, h: 0.2, y: -0.02, n: 6 }, { z: 0.62, w: 0.24, h: 0.13, y: -0.05, n: 6 }],
    livery: ({ y, z }) => (z > 0.38 && y > -0.06 && y < 0.03 ? { color: '#e6f01a', rough: 0.4, glow: 0.25 } : y > 0.2 && z > 0.22 && z < 0.4 ? paint(z > 0.33 ? '#ffce00' : '#151515') : paint('#cf1119', 0.22)),
    tank: { y: -0.5, st: [{ z: -0.38, w: 0.28, h: 0.14, n: 4 }, { z: -0.3, w: 0.36, h: 0.22, n: 4.5 }, { z: 0.24, w: 0.36, h: 0.22, n: 4.5 }, { z: 0.32, w: 0.28, h: 0.14, n: 4 }], livery: ({ y }) => (Math.abs(y - 0.02) < 0.045 ? { color: '#e6f01a', rough: 0.4, glow: 0.25 } : paint('#cf1119', 0.22)) },
    skid: CARBON, gimbal: { r: 0.13, color: '#cf1119' }, text: 'FEUERWEHR', textColour: '#f4f4f4', textAt: [0.0, -0.12, 0.62, 0.415, 0.02],
  },
  // Olive quad with a faceted crown and a yellow-capped tank.
  AUS: {
    arms: 4, reach: 1.38, arm: paint('#4d5c41', 0.5), motor: '#4d5c41', ring: '#ff6a1f', tip: '#2f342b',
    hull: [{ z: -0.58, w: 0.18, h: 0.12, n: 4 }, { z: -0.42, w: 0.4, h: 0.24, n: 4 }, { z: 0, w: 0.48, h: 0.3, y: 0.02, n: 3.6 }, { z: 0.42, w: 0.4, h: 0.23, n: 4 }, { z: 0.6, w: 0.2, h: 0.12, y: -0.03, n: 4 }],
    livery: ({ x, y, z }) => (y > 0.16 && z > 0.12 && z < 0.42 && Math.abs(x) < 0.2 ? paint(x < 0 && z > 0.27 ? '#c8102e' : '#012169') : paint(y > 0.2 ? '#5a6a4c' : '#4c5b40', 0.5)),
    tank: { y: -0.5, alongX: true, st: [{ z: -0.44, w: 0.18, h: 0.12, n: 4 }, { z: -0.34, w: 0.29, h: 0.2, n: 4 }, { z: 0.34, w: 0.29, h: 0.2, n: 4 }, { z: 0.44, w: 0.18, h: 0.12, n: 4 }], livery: ({ z }) => paint(Math.abs(z) > 0.24 ? '#d9b02c' : '#465539', 0.45) },
    skid: paint('#46543a', 0.5), gimbal: { r: 0.12, color: '#1c1e20' }, text: 'FIRE', textColour: '#e8c23a', textAt: [0.02, 0.02, 0.4, 0.485, 0.06],
  },
};

const cache = new Map<string, VehicleParts>();
const memo = (key: string, make: () => VehicleParts) => {
  let p = cache.get(key);
  if (!p) cache.set(key, (p = make()));
  return p;
};

export const droneParts = (code: CountryCode, low: boolean) =>
  memo(`drone:${code}:${low}`, () => {
    const s = DRONES[code] ?? DRONES.USA, k = new ModelKit(), sides = low ? 10 : 28;
    k.loft(s.hull, sides, s.livery);
    k.loft(s.tank.st, low ? 8 : 20, s.tank.livery, [0, s.tank.y, 0], s.tank.alongX);
    const rotors: [number, number, number][] = [], turn = s.arms === 6 ? Math.PI / 6 : Math.PI / 4;
    for (let i = 0; i < s.arms; i++) {
      const a = turn + (i / s.arms) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a), r = s.reach, at = (d: number, y: number): [number, number, number] => [x * d, y, z * d];
      k.rod(at(0.2, 0.03), at(r, 0.07), 0.062, 0.046, s.arm, low ? 5 : 10);
      k.rod([x * r, 0, z * r], [x * r, 0.2, z * r], 0.115, 0.105, paint(s.motor), low ? 7 : 16);
      rotors.push([x * r, 0.29, z * r]);
      if (low) continue;
      k.rod(at(0.3, 0.035), at(0.44, 0.04), 0.078, 0.072, s.band ? paint(s.band) : CARBON, 12);
      if (s.band) k.rod(at(r * 0.72, 0.057), at(r * 0.79, 0.06), 0.056, 0.055, paint(s.band), 12);
      k.rod([x * r, -0.035, z * r], [x * r, 0.03, z * r], 0.122, 0.12, { color: s.ring, metal: 0.4, rough: 0.35, glow: 0.35 }, 16);
      k.rod([x * r, 0.2, z * r], [x * r, 0.24, z * r], 0.09, 0.075, STEEL, 14);
      k.rod([x * r, 0.24, z * r], [x * r, 0.31, z * r], 0.032, 0.026, CARBON, 8);
      // Navigation lights: red to port, green to starboard, white aft.
      k.ball(at(r + 0.125, 0.05), 0.022, lamp(z < -0.6 ? '#ffffff' : x > 0 ? '#ff2a1a' : '#23ff5a', 7), [1, 1, 1], 6);
    }
    if (!low) {
      const ty = s.tank.y, sy = ty - 0.52;
      for (const x of [-1, 1]) {
        for (const z of [-0.32, 0.34]) k.rod([x * 0.24, -0.12, z * 0.8], [x * 0.6, sy, z], 0.034, 0.026, s.skid, 8);
        k.rod([x * 0.6, sy, -0.62], [x * 0.6, sy, 0.62], 0.036, 0.036, s.skid, 10);
        k.rod([x * 0.6, sy, 0.62], [x * 0.6, sy + 0.1, 0.78], 0.036, 0.024, s.skid, 8);
        k.rod([x * 0.6, sy, -0.62], [x * 0.6, sy + 0.05, -0.74], 0.036, 0.024, s.skid, 8);
      }
      // Tank cradle, release valve, gimbal camera
      k.box([0, (ty - 0.02) / 2 - 0.08, 0], [0.34, 0.16, 0.5], CARBON);
      k.rod([0, ty - 0.12, -0.05], [0, ty - 0.3, -0.05], 0.09, 0.055, STEEL, 12);
      const g = s.gimbal, gz = 0.56;
      k.rod([0, -0.1, gz - 0.06], [0, ty + 0.14, gz], 0.035, 0.035, CARBON, 8);
      k.ball([0, ty + 0.02, gz], g.r, paint(g.color, 0.3), [1, 1, 1], 18);
      k.rod([0, ty, gz + g.r * 0.62], [0, ty - 0.02, gz + g.r * 1.12], g.r * 0.6, g.r * 0.52, CARBON, 14);
      k.ball([0, ty - 0.02, gz + g.r * 1.08], g.r * 0.44, GLASS, [1, 1, 0.45], 12);
      // Landing light and anti-collision strobe
      k.ball([0, -0.16, 0.66], 0.035, lamp('#fff2d8', 9), [1, 1, 0.6], 8);
      k.ball([0, 0.31, -0.32], 0.03, lamp('#ff3322', 8), [1, 1, 1], 8);
      if (code === 'USA') {
        k.loft([{ z: -1.62, w: 0.05, h: 0.055 }, { z: -1.1, w: 0.075, h: 0.08 }, { z: -0.5, w: 0.12, h: 0.12 }], 14, () => paint('#dfe3e6', 0.3), [0, 0.03, 0]);
        k.box([0, 0.3, -1.6], [0.035, 0.52, 0.26], paint('#eef0f2'), [-0.38, 0, 0]);
        k.box([0, -0.1, -1.62], [0.035, 0.22, 0.2], paint('#eef0f2'), [0.4, 0, 0]);
        k.rod([0, 0.3, -0.12], [0, 0.46, -0.12], 0.016, 0.016, CARBON, 6);
        k.ball([0, 0.5, -0.12], 0.085, paint('#f6f6f6', 0.2), [1, 0.95, 1], 16);
        k.rod([0, 0.348, 0.2], [0, 0.356, 0.2], 0.11, 0.11, paint('#1d2b55'), 24);
        k.rod([0, 0.35, 0.2], [0, 0.36, 0.2], 0.062, 0.062, paint('#ffffff'), 5);
      }
      if (code === 'CAN') {
        k.rod([0, 0.23, 0], [0, 0.31, 0], 0.22, 0.2, paint('#efeeea', 0.3), 28);
        k.ball([0, 0.31, 0], 0.2, paint('#f6f5f1', 0.25), [1, 0.32, 1], 22);
      }
      if (code === 'BRA') k.loft([{ z: -0.3, w: 0.04, h: 0.04 }, { z: -0.24, w: 0.11, h: 0.11 }, { z: 0.24, w: 0.11, h: 0.11 }, { z: 0.3, w: 0.04, h: 0.04 }], 14, () => paint('#17803a', 0.25), [0.44, ty + 0.16, -0.05]);
      if (code === 'CHN') k.rod([-0.2, -0.24, 0.5], [-0.34, -0.36, 1.15], 0.02, 0.012, CARBON, 8);
      if (code === 'DEU') for (const x of [-0.14, 0.14]) k.rod([x, ty - 0.2, 0.2], [x, ty - 0.32, 0.26], 0.03, 0.018, STEEL, 8);
      if (code === 'AUS' || code === 'CHN' || code === 'DEU') k.box([0, 0.25, -0.24], [0.26, 0.03, 0.2], CARBON);
    }
    const [ty, tz, tw, hx, tilt] = s.textAt;
    return {
      body: k.build(),
      rotors: rotorGeometry(rotors, low ? 0.5 : 0.52),
      tip: s.tip,
      decal: low ? undefined : { text: s.text, colour: s.textColour, geometry: decalGeometry([{ at: [hx + 0.006, ty, tz], w: tw, h: tw * 0.19, face: 'left', tilt }, { at: [-hx - 0.006, ty, tz], w: tw, h: tw * 0.19, face: 'right', tilt }]) },
    };
  });

const TRUCK_TEXT: Record<CountryCode, string> = { USA: 'USFS GUARDIAN', CAN: 'FIRE · INCENDIE', BRA: 'AEROBOMBEIRO', CHN: 'AIR CONTROL', DEU: 'FEUERWEHR', AUS: 'NSW RFS · FIRE' };

/** 6x6 mobile command carrier: crew cab, module with a drone deck on the roof, mast and dish. */
export const carrierParts = (code: CountryCode, low: boolean) =>
  memo(`truck:${code}:${low}`, () => {
    const l = FLEETS[code].carrier.livery, k = new ModelKit();
    const main = paint(l.primary, 0.3), side = paint(l.secondary, 0.3), trim = paint(l.accent, 0.35);
    // Chassis and wheels
    k.box([0, 0.42, -0.05], [0.72, 0.16, 3.7], CARBON);
    for (const z of [1.28, -0.62, -1.34])
      for (const x of [-1, 1]) {
        k.rod([x * 0.5, 0.33, z], [x * 0.79, 0.33, z], 0.33, 0.33, RUBBER, low ? 10 : 24);
        if (low) continue;
        k.rod([x * 0.78, 0.33, z], [x * 0.8, 0.33, z], 0.2, 0.18, STEEL, 18);
        k.rod([x * 0.79, 0.33, z], [x * 0.83, 0.33, z], 0.07, 0.05, CARBON, 10);
        k.box([x * 0.66, 0.72, z], [0.34, 0.05, 0.82], CARBON);
      }
    // Cab: sloped screen, bonnet, grille
    k.loft([{ z: 0.72, w: 0.66, h: 0.5, y: 1.0, n: 9 }, { z: 1.22, w: 0.66, h: 0.5, y: 1.0, n: 9 }, { z: 1.52, w: 0.63, h: 0.33, y: 0.83, n: 8 }, { z: 1.92, w: 0.6, h: 0.26, y: 0.76, n: 7 }], low ? 12 : 32, ({ y, z }) => (z > 1.22 && y > 0.98 ? GLASS : y < 0.62 ? main : side));
    k.box([0, 0.5, 2.0], [1.36, 0.2, 0.16], CARBON);
    // Command module
    k.box([0, 1.08, -0.72], [1.36, 1.0, 2.62], main);
    k.box([0, 0.98, -0.72], [1.385, 0.2, 2.63], trim);
    k.box([0, 1.6, -0.72], [1.42, 0.06, 2.68], side);
    k.rod([0, 1.63, -0.2], [0, 1.65, -0.2], 0.52, 0.52, { color: '#23272b', rough: 0.9 }, low ? 12 : 36);
    k.rod([0, 1.63, -1.35], [0, 1.65, -1.35], 0.52, 0.52, { color: '#23272b', rough: 0.9 }, low ? 12 : 36);
    // Beacons
    for (const x of [-0.42, 0.42]) k.box([x, 1.55, 1.0], [0.3, 0.09, 0.14], lamp(x < 0 ? '#ff2a18' : '#2a6bff', 5));
    if (!low) {
      for (const z of [-0.2, -1.35]) k.hoop([0, 1.66, z], 0.46, 0.014, lamp(l.accent, 2.2));
      for (const x of [-1, 1]) {
        k.box([x * 0.665, 1.16, 1.0], [0.015, 0.34, 0.36], GLASS);
        k.box([x * 0.78, 1.18, 1.36], [0.05, 0.2, 0.1], CARBON);
        k.rod([x * 0.66, 1.2, 1.36], [x * 0.78, 1.2, 1.36], 0.012, 0.012, CARBON, 6);
        k.ball([x * 0.42, 0.74, 1.99], 0.075, lamp('#fff3d6', 8), [1, 1, 0.5], 10);
        k.box([x * 0.52, 0.62, -2.04], [0.16, 0.1, 0.02], lamp('#ff1a10', 4));
        // Equipment lockers, deck rails, ladder
        for (const z of [-1.62, -1.0, -0.3, 0.28]) k.box([x * 0.695, 0.82, z], [0.012, 0.3, 0.5], { color: '#b8bcc0', metal: 0.7, rough: 0.45 });
        for (const z of [-2.0, -1.35, -0.7, -0.05, 0.55]) k.rod([x * 0.68, 1.63, z], [x * 0.68, 1.86, z], 0.012, 0.012, STEEL, 6);
        k.rod([x * 0.68, 1.86, -2.0], [x * 0.68, 1.86, 0.55], 0.014, 0.014, STEEL, 6);
        k.rod([x * 0.16, 0.55, -2.06], [x * 0.16, 1.66, -2.06], 0.014, 0.014, STEEL, 6);
      }
      for (let i = 0; i < 6; i++) k.rod([-0.16, 0.66 + i * 0.17, -2.06], [0.16, 0.66 + i * 0.17, -2.06], 0.011, 0.011, STEEL, 6);
      for (let i = 0; i < 5; i++) k.box([0, 0.66 + i * 0.05, 1.925], [0.62, 0.018, 0.02], CARBON);
      // Mast with a dish
      k.rod([0.5, 1.6, 0.42], [0.5, 2.55, 0.42], 0.035, 0.022, STEEL, 8);
      k.loft([{ z: 0, w: 0.03, h: 0.03 }, { z: 0.05, w: 0.18, h: 0.18 }, { z: 0.12, w: 0.27, h: 0.27 }], 22, () => paint('#e8eaec', 0.4), [0.5, 2.6, 0.42]);
      k.rod([0.5, 2.6, 0.44], [0.5, 2.6, 0.68], 0.012, 0.012, CARBON, 6);
      k.rod([-0.56, 1.6, 0.42], [-0.56, 2.7, 0.42], 0.012, 0.006, CARBON, 6);
      k.ball([-0.56, 2.7, 0.42], 0.026, lamp('#ff2a1a', 9), [1, 1, 1], 6);
    }
    const dark = ['#ffffff', '#f4f4f4', '#f2f2f2'].includes(l.primary.toLowerCase());
    return {
      body: k.build(),
      decal: low ? undefined : { text: TRUCK_TEXT[code], colour: dark ? '#151515' : '#ffffff', geometry: decalGeometry([{ at: [0.694, 1.34, -0.72], w: 1.7, h: 0.32, face: 'left' }, { at: [-0.694, 1.34, -0.72], w: 1.7, h: 0.32, face: 'right' }]) },
    };
  });
