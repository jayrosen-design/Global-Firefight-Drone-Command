/**
 * Builds a vehicle out of many small parts but hands the GPU a single mesh:
 * every vertex carries its own colour, metalness, roughness and glow.
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, ShaderMaterial, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
} from 'three';
import type { VisionMode } from '@/store/gameStore';

export interface Finish {
  color: string;
  metal?: number;
  rough?: number;
  /** Emission strength; >1 blooms. In thermal it reads as heat. */
  glow?: number;
}
export interface Station { z: number; w: number; h: number; y?: number; /** Superellipse exponent: 2 = round, 6 = boxy. */ n?: number }

const v = (p: [number, number, number]) => new Vector3(...p);
const Y = new Vector3(0, 1, 0);

export class ModelKit {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private readonly c = new Color();

  add(g: BufferGeometry, m: Matrix4, f: Finish) {
    const src = g.index ? g.toNonIndexed() : g;
    src.applyMatrix4(m);
    const p = src.attributes.position.array, n = src.attributes.normal.array;
    this.c.set(f.color);
    for (let i = 0; i < p.length; i += 3) {
      this.pos.push(p[i], p[i + 1], p[i + 2]);
      this.nor.push(n[i], n[i + 1], n[i + 2]);
      this.finish(this.c, f);
    }
    g.dispose();
    src.dispose();
    return this;
  }
  private finish(c: Color, f: Finish) {
    this.col.push(c.r, c.g, c.b);
    this.mat.push(f.metal ?? 0.1, f.rough ?? 0.5, f.glow ?? 0);
  }
  box(at: [number, number, number], size: [number, number, number], f: Finish, rot: [number, number, number] = [0, 0, 0]) {
    const m = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), rot[0]).premultiply(new Quaternion().setFromAxisAngle(Y, rot[1])).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), rot[2])));
    return this.add(new BoxGeometry(...size), m.setPosition(...at), f);
  }
  /** Tapered rod between two points. */
  rod(a: [number, number, number], b: [number, number, number], r0: number, r1: number, f: Finish, sides = 10) {
    const A = v(a), B = v(b), d = B.clone().sub(A);
    const m = new Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(Y, d.clone().normalize()), new Vector3(1, 1, 1));
    return this.add(new CylinderGeometry(r1, r0, d.length(), sides, 1), m, f);
  }
  ball(at: [number, number, number], r: number, f: Finish, scale: [number, number, number] = [1, 1, 1], detail = 14) {
    return this.add(new SphereGeometry(r, detail, Math.round(detail * 0.7)), new Matrix4().makeScale(...scale).setPosition(...at), f);
  }
  /** Flat ring lying in the XZ plane. */
  hoop(at: [number, number, number], r: number, tube: number, f: Finish) {
    return this.add(new TorusGeometry(r, tube, 6, 28), new Matrix4().makeRotationX(Math.PI / 2).setPosition(...at), f);
  }
  /** Fuselage skinned over cross-sections along Z. `paint` picks the finish per panel, so livery edges stay crisp. */
  loft(st: Station[], sides: number, paint: (p: { a: number; x: number; y: number; z: number }) => Finish, at: [number, number, number] = [0, 0, 0], alongX = false) {
    const ring = (s: Station, a: number) => {
      const e = 2 / (s.n ?? 2.4), c = Math.cos(a), q = Math.sin(a);
      return new Vector3(Math.sign(c) * Math.abs(c) ** e * s.w, (s.y ?? 0) + Math.sign(q) * Math.abs(q) ** e * s.h, s.z);
    };
    const swap = (p: Vector3) => (alongX ? new Vector3(p.z, p.y, -p.x) : p);
    const nrm = (i: number, a: number) => {
      const s = st[i], da = 0.05, t = ring(s, a + da).sub(ring(s, a - da));
      const l = ring(st[Math.min(st.length - 1, i + 1)], a).sub(ring(st[Math.max(0, i - 1)], a));
      return swap(t.cross(l).normalize());
    };
    const O = v(at), c = new Color();
    for (let i = 0; i < st.length - 1; i++)
      for (let k = 0; k < sides; k++) {
        const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
        const p = [ring(st[i], a0), ring(st[i], a1), ring(st[i + 1], a1), ring(st[i + 1], a0)];
        const n = [nrm(i, a0), nrm(i, a1), nrm(i + 1, a1), nrm(i + 1, a0)];
        const mid = p.reduce((s, q) => s.add(q), new Vector3()).multiplyScalar(0.25);
        const f = paint({ a: (a0 + a1) / 2, x: mid.x, y: mid.y, z: mid.z });
        c.set(f.color);
        // Winding must agree with the analytic normal, or double-sided shading flips it.
        const face = swap(p[1].clone().sub(p[0])).cross(swap(p[2].clone().sub(p[0])));
        for (const q of face.dot(n[0]) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
          const w = swap(p[q].clone()).add(O);
          this.pos.push(w.x, w.y, w.z);
          this.nor.push(n[q].x, n[q].y, n[q].z);
          this.finish(c, f);
        }
      }
    // Caps
    for (const end of [0, st.length - 1]) {
      const mid = new Vector3(0, st[end].y ?? 0, st[end].z), dir = swap(new Vector3(0, 0, end ? 1 : -1));
      for (let k = 0; k < sides; k++) {
        const a = ring(st[end], (k / sides) * Math.PI * 2), b = ring(st[end], ((k + 1) / sides) * Math.PI * 2);
        const f = paint({ a: 0, x: 0, y: mid.y, z: mid.z });
        c.set(f.color);
        for (const q of swap(a.clone().sub(mid)).cross(swap(b.clone().sub(mid))).dot(dir) >= 0 ? [mid, a, b] : [mid, b, a]) {
          const w = swap(q.clone()).add(O);
          this.pos.push(w.x, w.y, w.z);
          this.nor.push(dir.x, dir.y, dir.z);
          this.finish(c, f);
        }
      }
    }
    return this;
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aMat', new BufferAttribute(new Float32Array(this.mat), 3));
    g.computeBoundingSphere();
    return g;
  }
}

const CODE: Record<VisionMode, number> = { standard: 0, ir: 1, lidar: 2 };
const materials = new Map<VisionMode, MeshStandardMaterial>();
/** One material for every vehicle in a given sensor mode. */
export function vehicleMaterial(vision: VisionMode): MeshStandardMaterial {
  let m = materials.get(vision);
  if (m) return m;
  m = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uVisionMode = { value: CODE[vision] };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aMat; varying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMat; uniform float uVisionMode;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMat.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.x;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * vMat.z;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        if (uVisionMode > 1.5) gl_FragColor.rgb = vec3(0.0);
        else if (uVisionMode > 0.5) gl_FragColor.rgb = vec3(0.16 + 0.22 * max(normal.z, 0.0) + min(vMat.z, 2.0) * 0.55);`);
  };
  m.customProgramCacheKey = () => 'gf-vehicle';
  materials.set(vision, m);
  return m;
}

const ROTOR_VERT = 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const ROTOR_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTurn, uSpin, uVisionMode;
uniform vec3 uTip;
void main() {
  float r = length(vUv);
  if (r > 1.0 || r < 0.05) discard;
  float a = atan(vUv.y, vUv.x) + uTurn;
  float lobe = abs(sin(a));                         // two blades
  float blade = smoothstep(0.10 / max(r, 0.12), 0.0, lobe);
  // Turning: a translucent disc with two smeared ghosts. Parked: just the blades.
  float smear = pow(1.0 - lobe, 3.0);
  float alpha = mix(blade * 0.95, 0.10 + 0.34 * smear, uSpin) * smoothstep(1.0, 0.97, r);
  if (alpha < 0.01) discard;
  vec3 c = mix(vec3(0.035, 0.038, 0.042), uTip, smoothstep(0.86, 0.88, r));
  if (uVisionMode > 1.5) c = vec3(0.0);
  else if (uVisionMode > 0.5) c = vec3(0.3);
  gl_FragColor = vec4(c, alpha);
}`;
/** Rotor discs. Every rotor of a vehicle is in one mesh; `uTurn` spins them together. */
export const rotorMaterial = (tip: string, spin: boolean, vision: VisionMode) =>
  new ShaderMaterial({ vertexShader: ROTOR_VERT, fragmentShader: ROTOR_FRAG, uniforms: { uTurn: { value: 0 }, uSpin: { value: spin ? 1 : 0 }, uVisionMode: { value: CODE[vision] }, uTip: { value: new Color(tip) } }, transparent: true, depthWrite: false, side: DoubleSide });

export function rotorGeometry(at: [number, number, number][], radius: number): BufferGeometry {
  const p: number[] = [], uv: number[] = [];
  for (const [x, y, z] of at)
    for (const [u, w] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      p.push(x + (u * 2 - 1) * radius, y, z + (w * 2 - 1) * radius);
      uv.push(u, w);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}

const decals = new Map<string, MeshBasicMaterial>();
/** Stencilled lettering on a transparent plate. */
export function decalMaterial(text: string, colour: string): MeshBasicMaterial {
  const key = text + colour;
  let m = decals.get(key);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d')!;
  let px = 84;
  do g.font = `900 ${px}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
  while (g.measureText(text).width > 496 && (px -= 4) > 20);
  g.fillStyle = colour;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 52);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  m = new MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.35, side: DoubleSide, color: '#b9b9b9' });
  decals.set(key, m);
  return m;
}

/** Decal plates (width, height at a position, facing `n`) merged into one mesh. */
export function decalGeometry(plates: { at: [number, number, number]; w: number; h: number; face: 'left' | 'right' | 'top' | 'front'; tilt?: number }[]): BufferGeometry {
  const p: number[] = [], uv: number[] = [];
  for (const d of plates) {
    // u = reading direction, w = up, as seen by someone facing the plate.
    const t = d.tilt ?? 0, c = Math.cos(t), s = Math.sin(t);
    const [U, W] = d.face === 'right' ? [[0, 0, 1], [s, c, 0]] : d.face === 'left' ? [[0, 0, -1], [-s, c, 0]] : d.face === 'top' ? [[-1, 0, 0], [0, 0, 1]] : [[1, 0, 0], [0, c, -s]];
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      const i = (a - 0.5) * d.w, j = (b - 0.5) * d.h;
      p.push(d.at[0] + U[0] * i + W[0] * j, d.at[1] + U[1] * i + W[1] * j, d.at[2] + U[2] * i + W[2] * j);
      uv.push(a, b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}
