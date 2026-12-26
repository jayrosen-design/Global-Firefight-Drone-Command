/**
 * Houses built the way houses are: slab, studs, cladding, rafters, roofing, windows, a porch, a chimney.
 * Every part is a box with a place in the building, so a fire can take them away one at a time and the rest
 * can fall down. Measured in metres from the middle of the floor: x along the ridge, z to the front.
 */
import { Quaternion, Vector3 } from 'three';

export const enum Mat { Siding, Brick, Plaster, Timber, Shingle, Tile, Iron, Trim, Glass, Door, Concrete, Picket, Boards, Shutter }
/** What holds a part up, and so when it comes down. */
export const enum Role { Base, Wall, Roof, Frame, Porch, Chimney, Yard }

export interface Part {
  mat: Mat;
  role: Role;
  at: Vector3;
  size: [number, number, number];
  /** Local x runs along the part, y up it, z out of the building. */
  turn: Quaternion;
  /** Where the part sits on its wall or roof, so boards and bricks carry on from one to the next. */
  u: number;
  v: number;
  tint: string;
  /** Extra height at the left and right end of the top edge: gables. */
  rise: [number, number];
  /** Wall parts that topple as one piece. */
  set: number;
}

interface Style {
  walls: Mat;
  tints: string[];
  /** Dark timbers over the plaster. */
  frame?: string;
  roof: Mat;
  roofs: string[];
  trim: string;
  shutters?: string;
  door: string;
  storeys: 1 | 2;
  pitch: number;
  porch: 'step' | 'veranda';
  chimney?: boolean;
  fence?: boolean;
}

/** What people build in each of the seven places. */
const STYLES: Record<string, Style> = {
  saxon: { walls: Mat.Plaster, tints: ['#d9d0bb', '#d8c79c', '#c9cdbf'], frame: '#3a2a1e', roof: Mat.Tile, roofs: ['#8a3f2a', '#7a3a2b'], trim: '#e6e1d4', shutters: '#3f5a44', door: '#4a3323', storeys: 2, pitch: 0.95, porch: 'step', chimney: true, fence: true },
  lahaina: { walls: Mat.Siding, tints: ['#b9cdbf', '#d8cba6', '#a9c3cf'], roof: Mat.Iron, roofs: ['#6f7d78', '#8a4a3a'], trim: '#ece8dc', door: '#2f6a6d', storeys: 1, pitch: 0.55, porch: 'veranda', fence: true },
  paradise: { walls: Mat.Siding, tints: ['#c4b699', '#9fb0b5', '#c9c4b4'], roof: Mat.Shingle, roofs: ['#4a4440', '#57493d'], trim: '#ece7da', door: '#7a2f25', storeys: 1, pitch: 0.62, porch: 'veranda', chimney: true, fence: true },
  fortmcmurray: { walls: Mat.Siding, tints: ['#a9b4ba', '#c2b79f', '#8f9f96'], roof: Mat.Shingle, roofs: ['#3b3d42', '#4a4643'], trim: '#eeeeea', door: '#2f4a68', storeys: 2, pitch: 0.7, porch: 'step', chimney: true, fence: true },
  chongqing: { walls: Mat.Plaster, tints: ['#d8d3c4', '#cfc6b2'], frame: '#33231a', roof: Mat.Tile, roofs: ['#4a4c50', '#54514e'], trim: '#5a3a28', door: '#5a2a1c', storeys: 2, pitch: 0.66, porch: 'veranda' },
  pantanal: { walls: Mat.Plaster, tints: ['#e2dac6', '#dcc48f', '#d9d6cc'], roof: Mat.Tile, roofs: ['#9a5333', '#8d4a30'], trim: '#e9e4d6', shutters: '#2f5f86', door: '#2f5f86', storeys: 1, pitch: 0.5, porch: 'veranda', fence: true },
  blacksummer: { walls: Mat.Brick, tints: ['#8a4b36', '#9a6a4c', '#7c4436'], roof: Mat.Iron, roofs: ['#8f9698', '#6f3b34'], trim: '#e4dcc8', door: '#36523f', storeys: 1, pitch: 0.58, porch: 'veranda', chimney: true },
};

const Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
const STOREY = 2.75;
/** The floor stands this far above the ground. */
export const PLINTH = 0.4;

/** A flat working surface, a wall or a roof slope: parts are placed on it by x along, y up and z out. */
interface Face { at: Vector3; turn: Quaternion }
interface Opening { x: number; y0: number; y1: number; w: number; door?: boolean }

export interface HousePlan {
  parts: Part[];
  /** Metres: up to the eaves, and how much higher the ridge is. */
  eaves: number;
  ridge: number;
  /** How far a veranda reaches out in front; 0 without one. */
  porch: number;
}

/** Splits a run at the given points, then until no piece is longer than `max`. */
function cuts(points: number[], max: number): number[] {
  const at = [...points].sort((a, b) => a - b), out = [at[0]];
  for (let i = 1; i < at.length; i++) {
    const from = at[i - 1], gap = at[i] - from;
    if (gap < 0.02) continue;
    const n = Math.ceil(gap / max);
    for (let k = 1; k <= n; k++) out.push(from + (gap * k) / n);
  }
  return out;
}

export function housePlan(place: string, w: number, d: number, seed: number): HousePlan {
  const s = STYLES[place];
  let rnd = (seed * 7919 + 13) % 233280;
  const r = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const wallTint = pick(s.tints), roofTint = pick(s.roofs), wood = '#8a6a48';
  const H = STOREY * s.storeys, ridge = (d / 2) * s.pitch, parts: Part[] = [];

  const put = (f: Face, mat: Mat, role: Role, [x, y, z]: number[], size: Part['size'], o: { tint?: string; turn?: Quaternion; rise?: [number, number]; set?: number } = {}) =>
    void parts.push({
      mat, role, size, at: new Vector3(x, y, z).applyQuaternion(f.turn).add(f.at), turn: o.turn ? f.turn.clone().multiply(o.turn) : f.turn,
      u: x, v: y, tint: o.tint ?? '#ffffff', rise: o.rise ?? [0, 0], set: o.set ?? -1,
    });
  /** Cladding and roofing overlap a finger's width, so no daylight shows between the sheets. */
  const lap = 0.02;
  const face = (x: number, z: number, yaw: number): Face => ({ at: new Vector3(x, 0, z), turn: new Quaternion().setFromAxisAngle(Y, yaw) });
  const middle = face(0, 0, 0);

  put(middle, Mat.Concrete, Role.Base, [0, -1.2, 0], [w + 0.16, 2.4, d + 0.16], { tint: '#8d8880' });
  put(middle, Mat.Boards, Role.Base, [0, 0.02, 0], [w - 0.3, 0.05, d - 0.3], { tint: '#8b6b4b' });

  // Walls. Openings decide where the cladding is cut; studs stand behind every joint.
  const wall = (n: number, f: Face, L: number, gable: number, openings: Opening[]) => {
    const set = (x: number) => n * 8 + Math.min(7, Math.floor(((x + L / 2) / L) * Math.round(L / 2.6)));
    const top = (x: number) => H + gable * (1 - Math.abs(x) / (L / 2));
    const xs = cuts([-L / 2, L / 2, ...(gable ? [0] : []), ...openings.flatMap((o) => [o.x - o.w / 2, o.x + o.w / 2])], 1.25);
    for (let i = 0; i < xs.length; i++) {
      const x = Math.max(-L / 2 + 0.05, Math.min(L / 2 - 0.05, xs[i])), h = top(x) - 0.04;
      if (!openings.some((o) => Math.abs(xs[i] - o.x) < o.w / 2 - 0.02)) for (let k = 0; k < s.storeys + (gable ? 1 : 0); k++) {
        const a = k * STOREY, b = k < s.storeys ? a + STOREY : h;
        if (b - a > 0.3) put(f, Mat.Timber, Role.Wall, [x, (a + b) / 2, -0.12], [0.09, b - a, 0.11], { tint: wood, set: set(x) });
      }
      if (i === xs.length - 1) break;
      const x0 = xs[i], x1 = xs[i + 1], cx = (x0 + x1) / 2, cw = x1 - x0, low = Math.min(top(x0), top(x1)), rise: [number, number] = [top(x0) - low, top(x1) - low];
      let y = 0;
      const through = openings.filter((o) => cx > o.x - o.w / 2 && cx < o.x + o.w / 2).sort((a, b) => a.y0 - b.y0);
      for (const o of [...through, { y0: low, y1: low }]) {
        const last = o.y0 === low, span = Math.max(o.y0 - y, last && gable ? 0.02 : 0), rows = Math.ceil(span / 1.4);
        if (span > 0.015) for (let k = 0; k < rows; k++) {
          const h1 = span / rows;
          put(f, s.walls, Role.Wall, [cx, y + h1 * (k + 0.5), -0.03], [cw + lap, h1 + lap, 0.06], { tint: wallTint, rise: last && k === rows - 1 ? rise : undefined, set: set(cx) });
        }
        y = o.y1;
      }
      put(f, Mat.Timber, Role.Wall, [cx, H - 0.05, -0.12], [cw, 0.1, 0.12], { tint: wood, set: set(cx) });
      if (s.frame) {
        // Timber framing shows on the outside: posts, rails at every sill and lintel, and braces in the blank panels.
        for (let k = 0; k <= s.storeys; k++) put(f, Mat.Timber, Role.Wall, [cx, Math.min(H - 0.09, k * STOREY + 0.09), 0.012], [cw, 0.18, 0.05], { tint: s.frame, set: set(cx) });
        if (!openings.some((o) => Math.abs(xs[i] - o.x) < o.w / 2 - 0.02 && !o.door)) put(f, Mat.Timber, Role.Wall, [x0 + (i ? 0 : 0.08), top(x0) / 2, 0.016], [0.16, top(x0) - (gable && i ? 0.12 : 0), 0.05], { tint: s.frame, set: set(cx) });
        if (!through.length && r() < 0.45) for (let k = 0; k < s.storeys; k++) put(f, Mat.Timber, Role.Wall, [cx, k * STOREY + STOREY / 2, 0.01], [0.13, Math.hypot(cw, STOREY) - 0.3, 0.045], { tint: s.frame, turn: new Quaternion().setFromAxisAngle(Z, Math.atan2(cw, STOREY) * (r() < 0.5 ? 1 : -1)), set: set(cx) });
      }
    }
    if (s.frame) put(f, Mat.Timber, Role.Wall, [L / 2 - 0.08, H / 2, 0.016], [0.16, H, 0.05], { tint: s.frame, set: set(L / 2 - 0.1) });
    else if (s.walls === Mat.Siding) for (const e of [-1, 1]) put(f, Mat.Trim, Role.Wall, [e * (L / 2 - 0.05), H / 2, 0.012], [0.14, H, 0.05], { tint: s.trim, set: set(e * (L / 2 - 0.1)) });
    for (const o of openings) {
      const h = o.y1 - o.y0, cy = (o.y0 + o.y1) / 2, at = { set: set(o.x) }, trim = { ...at, tint: s.trim };
      if (o.door) put(f, Mat.Door, Role.Wall, [o.x, cy, -0.05], [o.w, h, 0.06], { ...at, tint: s.door });
      else {
        put(f, Mat.Glass, Role.Wall, [o.x, cy, -0.055], [o.w, h, 0.03], { ...at, tint: s.trim });
        put(f, Mat.Trim, Role.Wall, [o.x, o.y0 - 0.03, 0.06], [o.w + 0.3, 0.07, 0.18], trim);
        if (s.shutters) for (const e of [-1, 1]) put(f, Mat.Shutter, Role.Wall, [o.x + e * (o.w * 0.75 + 0.1), cy, 0.045], [o.w * 0.48, h, 0.045], { ...at, tint: s.shutters });
      }
      put(f, Mat.Trim, Role.Wall, [o.x, o.y1 + 0.06, 0.035], [o.w + 0.26, 0.13, 0.08], trim);
      for (const e of [-1, 1]) put(f, Mat.Trim, Role.Wall, [o.x + e * (o.w / 2 + 0.05), cy, 0.03], [0.1, h, 0.075], trim);
    }
  };
  const row = (L: number, n: number, y: number, width: number, skip = -9): Opening[] =>
    Array.from({ length: n }, (_, i) => ({ x: ((i + 0.5) / n - 0.5) * L, y0: y + 0.85, y1: y + 2.15, w: width })).filter((o) => Math.abs(o.x - skip) > 1);
  const door = (Math.floor(r() * 2) * 2 - 1) * w * 0.1, front: Opening[] = [{ x: door, y0: 0, y1: 2.1, w: 1, door: true }], back: Opening[] = [], side: Opening[] = [];
  for (let k = 0; k < s.storeys; k++) {
    const y = k * STOREY;
    front.push(...(k ? row(w * 0.92, 4, y, 1.1) : [-0.36, -0.12, 0.12, 0.36].map((q) => ({ x: q * w, y0: 0.7, y1: 2.15, w: 1.35 })).filter((o) => Math.abs(o.x - door) > 1.5)));
    back.push(...row(w * 0.9, 4, y, 1.15));
    side.push(...row(d * 0.86, 2, y, 1.05));
  }
  // An attic window under the ridge, where there is room for one.
  const attic: Opening[] = ridge > 2.6 ? [{ x: 0, y0: H + 0.35, y1: H + 1.35, w: 0.9 }] : [];
  wall(0, face(0, d / 2, 0), w, 0, front);
  wall(1, face(w / 2, 0, Math.PI / 2), d - 0.13, ridge, [...side, ...attic]);
  wall(2, face(0, -d / 2, Math.PI), w, 0, back);
  wall(3, face(-w / 2, 0, -Math.PI / 2), d - 0.13, ridge, side);

  // Rooms: a wall across the middle, so looking in through a window shows more than the far side.
  for (let i = 0; i < 6; i++) for (let k = 0; k < s.storeys; k++) if (i !== 2) put(face(w * 0.12, 0, Math.PI / 2), Mat.Plaster, Role.Frame, [((i + 0.5) / 6 - 0.5) * (d - 0.4), k * STOREY + STOREY / 2, 0], [(d - 0.4) / 6, STOREY - 0.05, 0.1], { tint: '#cfc6b4' });
  for (let k = 1; k < s.storeys; k++) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) put(middle, Mat.Boards, Role.Frame, [((i + 0.5) / 6 - 0.5) * (w - 0.3), k * STOREY, ((j + 0.5) / 3 - 0.5) * (d - 0.3)], [(w - 0.3) / 6, 0.16, (d - 0.3) / 3], { tint: '#8b6b4b' });

  // Roof: rafters and joists first, then the covering in sheets.
  const slope = Math.atan(s.pitch), out = 0.5, S = (d / 2 + out) / Math.cos(slope), len = w + 0.8, roofFace = (yaw: number, y: number, z: number): Face => ({
    at: new Vector3(0, y, z), turn: new Quaternion().setFromAxisAngle(Y, yaw).multiply(new Quaternion().setFromAxisAngle(X, slope - Math.PI / 2)),
  });
  const bays = Math.round(w / 1.25);
  for (const yaw of [0, Math.PI]) {
    const f = roofFace(yaw, H + ridge + 0.12, 0), nx = Math.ceil(len / 1.45);
    for (let i = 0; i <= bays; i++) put(f, Mat.Timber, Role.Frame, [(i / bays - 0.5) * (w - 0.1), -S / 2, -0.12], [0.07, S - 0.1, 0.16], { tint: wood });
    for (let i = 0; i < nx; i++) for (let j = 0; j < 4; j++) put(f, s.roof, Role.Roof, [((i + 0.5) / nx - 0.5) * len, -((j + 0.5) / 4) * S, 0], [len / nx + lap, S / 4 + lap, 0.07], { tint: roofTint });
    for (let i = 0; i < 5; i++) {
      const x = ((i + 0.5) / 5 - 0.5) * len;
      put(f, Mat.Trim, Role.Roof, [x, -S + 0.02, -0.12], [len / 5, 0.04, 0.2], { tint: s.trim });
      put(f, Mat.Trim, Role.Roof, [x, -S - 0.06, -0.06], [len / 5, 0.12, 0.12], { tint: s.frame ?? s.trim });
    }
    for (const e of [-1, 1]) for (let j = 0; j < 3; j++) put(f, Mat.Trim, Role.Roof, [e * (len / 2 + 0.02), -((j + 0.5) / 3) * S, -0.07], [0.05, S / 3, 0.24], { tint: s.frame ?? s.trim });
  }
  for (let i = 0; i <= bays; i++) put(face((i / bays - 0.5) * (w - 0.1), 0, Math.PI / 2), Mat.Timber, Role.Frame, [0, H + 0.05, 0], [d - 0.2, 0.15, 0.07], { tint: wood });
  for (let i = 0; i < 9; i++) put(middle, s.roof === Mat.Shingle ? Mat.Shingle : s.roof === Mat.Tile ? Mat.Tile : Mat.Trim, Role.Roof, [((i + 0.5) / 9 - 0.5) * len, H + ridge + 0.15, 0], [len / 9, 0.09, 0.34], { tint: roofTint });

  // Porch.
  const reach = s.porch === 'veranda' ? 2.1 : 1.3, across = s.porch === 'veranda' ? w : 2.4, cx = s.porch === 'veranda' ? 0 : door, yard = d / 2 + reach;
  const pf = face(0, d / 2, 0), roofY = Math.min(H, STOREY) - 0.12, tilt = 0.22;
  put(pf, s.porch === 'veranda' ? Mat.Boards : Mat.Concrete, Role.Base, [cx, -0.6, reach / 2 + 0.08], [across, 1.12, reach], { tint: s.porch === 'veranda' ? '#8f7355' : '#938e86' });
  const posts = s.porch === 'veranda' ? 5 : 2;
  for (let i = 0; i < posts; i++) {
    const x = cx + (i / (posts - 1) - 0.5) * (across - 0.3);
    put(pf, Mat.Trim, Role.Porch, [x, roofY / 2 - 0.2, reach - 0.12], [0.14, roofY - 0.25, 0.14], { tint: s.frame ?? s.trim });
    const next = cx + ((i + 1) / (posts - 1) - 0.5) * (across - 0.3);
    if (s.porch === 'veranda' && i < posts - 1 && Math.abs((x + next) / 2 - door) > 1.4) put(pf, Mat.Picket, Role.Porch, [(x + next) / 2, 0.45, reach - 0.12], [next - x - 0.12, 0.85, 0.05], { tint: s.frame ?? s.trim });
  }
  const pr: Face = { at: new Vector3(cx, roofY + 0.12, d / 2), turn: new Quaternion().setFromAxisAngle(X, tilt - Math.PI / 2) }, pn = Math.ceil(across / 1.45);
  for (let i = 0; i < pn; i++) for (let j = 0; j < 2; j++) put(pr, s.roof, Role.Porch, [((i + 0.5) / pn - 0.5) * (across + 0.4), -((j + 0.5) / 2) * (reach + 0.3), 0], [(across + 0.4) / pn, (reach + 0.3) / 2, 0.06], { tint: roofTint });
  put(pf, Mat.Trim, Role.Porch, [cx, roofY - 0.36, reach - 0.12], [across, 0.16, 0.1], { tint: s.frame ?? s.trim });
  for (let i = 0; i < 2; i++) put(pf, Mat.Concrete, Role.Base, [door, -0.3 - i * 0.2, reach + 0.25 + i * 0.3], [1.5, 0.5, 0.34], { tint: '#938e86' });

  if (s.chimney) {
    const f = face(w * 0.27, d * 0.16, 0), tall = H + ridge + 0.7, n = Math.round(tall / 0.9);
    for (let i = 0; i < n; i++) put(f, Mat.Brick, Role.Chimney, [0, (i + 0.5) * (tall / n), 0], [0.95, tall / n, 0.75], { tint: '#8a4f3c' });
    put(f, Mat.Concrete, Role.Chimney, [0, tall + 0.05, 0], [1.1, 0.12, 0.9], { tint: '#a09a90' });
    put(f, Mat.Concrete, Role.Chimney, [0, tall + 0.24, 0], [0.4, 0.3, 0.4], { tint: '#9a5a40' });
  }

  // Yard: `y` here is metres above the ground, wherever that is.
  for (let i = 0; i < 5; i++) put(middle, Mat.Concrete, Role.Yard, [door + (r() - 0.5) * 0.12, 0.02, yard + 1.15 + i * 0.95], [1.15, 0.1, 0.8], { tint: '#9a958c' });
  if (s.fence) {
    const fw = w / 2 + 3.6, fz = yard + 6, bz = -d / 2 - 3.4, seg = 2.1;
    const run = (f: Face, L: number, gate?: number) => {
      const n = Math.round(L / seg);
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n - 0.5) * L;
        put(f, Mat.Timber, Role.Yard, [x - L / n / 2, 0.55, -0.05], [0.11, 1.15, 0.11], { tint: s.trim });
        if ((gate === undefined || Math.abs(x - gate) > 1.1) && r() > 0.05) put(f, Mat.Picket, Role.Yard, [x, 0.55, 0], [L / n - 0.02, 0.95, 0.04], { tint: s.trim });
      }
    };
    run(face(0, fz, 0), fw * 2, door);
    run(face(fw, (fz + bz) / 2, Math.PI / 2), fz - bz);
    run(face(-fw, (fz + bz) / 2, -Math.PI / 2), fz - bz);
    const post = door + 1.5;
    put(middle, Mat.Timber, Role.Yard, [post, 0.55, fz + 0.5], [0.1, 1.1, 0.1], { tint: '#6b4f36' });
    put(middle, Mat.Trim, Role.Yard, [post, 1.18, fz + 0.5], [0.24, 0.26, 0.5], { tint: '#5a6a72' });
  }
  for (let i = 0; i < 2; i++) put(middle, Mat.Trim, Role.Yard, [-w / 2 - 0.5, 0.52, -d * 0.1 + i * 0.75], [0.55, 1.05, 0.6], { tint: i ? '#2f4f3a' : '#2c3238' });
  return { parts, eaves: H, ridge, porch: s.porch === 'veranda' ? reach : 0 };
}
