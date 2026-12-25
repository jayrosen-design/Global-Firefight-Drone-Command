'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, MeshLambertMaterial, Object3D } from 'three';
import { UNIT } from '@/lib/engine/firefighter';
import { patchWorldMaterial } from '@/lib/render/glsl';
import { riverDistance, RIVER_HALF_WIDTH } from '@/lib/tactical/local';
import type { LocalStructure } from '@/components/tactical/useLocalPlacements';
import { useGame, type VisionMode } from '@/store/gameStore';
import { useGroundRing } from './GroundRing';
import { useWorld } from './World';

/** Unit building: walls with a gable (or flat) roof. aRoof: 0 wall, 1 roof. */
function buildingGeometry(gable: boolean): BufferGeometry {
  const p: number[] = [], roof: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], r: number) => {
    p.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) roof.push(r);
  };
  const h = gable ? 0.62 : 1, b = -0.4; // walls run below ground so slopes never show a gap
  quad([-0.5, b, 0.5], [0.5, b, 0.5], [0.5, h, 0.5], [-0.5, h, 0.5], 0);
  quad([0.5, b, -0.5], [-0.5, b, -0.5], [-0.5, h, -0.5], [0.5, h, -0.5], 0);
  quad([0.5, b, 0.5], [0.5, b, -0.5], [0.5, h, -0.5], [0.5, h, 0.5], 0);
  quad([-0.5, b, -0.5], [-0.5, b, 0.5], [-0.5, h, 0.5], [-0.5, h, -0.5], 0);
  if (gable) {
    const e = 0.57, y = h - 0.05;
    quad([-e, y, e], [e, y, e], [e, 1, 0], [-e, 1, 0], 1);
    quad([e, y, -e], [-e, y, -e], [-e, 1, 0], [e, 1, 0], 1);
    p.push(0.5, h, 0.5, 0.5, h, -0.5, 0.5, 0.97, 0, -0.5, h, -0.5, -0.5, h, 0.5, -0.5, 0.97, 0);
    for (let i = 0; i < 6; i++) roof.push(0);
  } else {
    quad([-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5], 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('aRoof', new BufferAttribute(new Float32Array(roof), 1));
  g.computeVertexNormals();
  return g;
}

const ALBEDO = /* glsl */ `
float id = fract(sin(dot(floor(vRoot), vec2(41.3, 289.1))) * 43758.5453);
vec3 wall = mix(vec3(0.62, 0.57, 0.50), mix(vec3(0.42, 0.24, 0.17), vec3(0.50, 0.55, 0.58), step(0.5, fract(id * 5.0))), step(0.45, id));
vec3 roof = mix(vec3(0.16, 0.13, 0.12), vec3(0.34, 0.13, 0.09), step(0.6, fract(id * 11.0)));
diffuseColor.rgb = mix(wall, roof, vRoof) * (0.8 + 0.3 * texture2D(uNoise, vWp.xz * 0.2 + vWp.y * 0.1).b);
// Window grid in metres, a few of them still lit.
vec2 face = abs(vN.x) > abs(vN.z) ? vWp.zy : vWp.xy;
vec2 cell = vec2(3.4, 3.2) * uUnit, g2 = face / cell, w = abs(fract(g2) - 0.5);
float win = step(w.x, 0.24) * step(w.y, 0.27) * (1.0 - vRoof) * step(abs(vN.y), 0.3);
float lit = step(0.52, fract(sin(dot(floor(g2) + id * 77.0, vec2(12.9, 78.2))) * 43758.5));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.04, 0.05), win);
emit += vec3(1.0, 0.62, 0.28) * win * lit * 1.1;
heat = 0.24 + win * 0.2;`;

interface Placed { x: number; z: number; w: number; d: number; h: number; yaw: number }

function useBuildings(items: Placed[], gable: boolean, unit: number) {
  const world = useWorld();
  const mesh = useMemo(() => {
    const material = patchWorldMaterial(new MeshLambertMaterial(), world.uniforms, {
      key: 'gf-building',
      burnKeep: '0.75',
      uniforms: { uUnit: { value: unit } },
      vertexPars: 'attribute float aRoof; varying float vRoof; varying vec3 vN; varying vec2 vRoot;',
      vertex: 'vRoof = aRoof; vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal; vRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;',
      fragmentPars: 'uniform float uUnit; varying float vRoof; varying vec3 vN; varying vec2 vRoot;',
      albedo: ALBEDO,
    });
    const m = new InstancedMesh(buildingGeometry(gable), material, Math.max(1, items.length));
    m.count = items.length;
    const o = new Object3D();
    items.forEach((b, i) => {
      o.position.set(b.x, world.field.at(b.x, b.z), b.z);
      o.rotation.y = b.yaw;
      o.scale.set(b.w, b.h, b.d);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.computeBoundingSphere();
    m.castShadow = m.receiveShadow = true;
    return m;
  }, [world, items, gable, unit]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as MeshLambertMaterial).dispose(); mesh.dispose(); }, [mesh]);
  return mesh;
}

/**
 * Protected sites. On procedural ground each gets its landmark buildings, helipad and a
 * surrounding neighbourhood; photogrammetry already shows the real town, so only the
 * perimeter and label are drawn there.
 */
export function Settlement({ structures, vision }: { structures: LocalStructure[]; vision: VisionMode }) {
  const world = useWorld();
  const blitz = useGame((s) => !!s.blitz);
  const key = structures.map((s) => `${s.id}:${Math.round(s.x)}:${Math.round(s.z)}`).join();
  const { houses, blocks } = useMemo(() => {
    const houses: Placed[] = [], blocks: Placed[] = [];
    if (world.real) return { houses, blocks };
    if (world.site) return { houses: world.site.houses, blocks };
    let rnd = 7919 + structures.length * 13 + world.seed;
    const r = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
    for (const s of structures) {
      const yaw = r() * Math.PI, c = Math.cos(yaw), n = Math.sin(yaw);
      const at = (dx: number, dz: number) => ({ x: s.x + dx * c + dz * n, z: s.z - dx * n + dz * c });
      blocks.push({ ...at(0, 0), w: 58, d: 22, h: 17, yaw }, { ...at(-20, 21), w: 18, d: 24, h: 12, yaw }, { ...at(24, 18), w: 14, d: 18, h: 9, yaw }, { ...at(10, -2), w: 14, d: 12, h: 23, yaw });
      // Streets: houses line up along the landmark's axes with ragged gaps.
      for (let i = 0; i < 74; i++) {
        const row = Math.floor(r() * 7) - 3, along = (Math.floor(r() * 18) - 8.5) * 24 + (r() - 0.5) * 6;
        const p = r() < 0.5 ? at(along, row * 52 + (r() < 0.5 ? -13 : 13)) : at(row * 52 + (r() < 0.5 ? -13 : 13), along);
        if (Math.hypot(p.x - s.x, p.z - s.z) < 62 || Math.abs(riverDistance(p.x, p.z, world.seed)) < RIVER_HALF_WIDTH + 45) continue;
        if (houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 17)) continue;
        houses.push({ ...p, w: 11 + r() * 6, d: 8 + r() * 3, h: 7 + r() * 3, yaw: yaw + (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.12 });
      }
    }
    return { houses, blocks };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, world]);
  const unit = world.site ? UNIT : 1;
  const houseMesh = useBuildings(houses, true, unit);
  const blockMesh = useBuildings(blocks, false, unit);
  return (
    <group>
      {houses.length > 0 && <primitive object={houseMesh} />}
      {blocks.length > 0 && <primitive object={blockMesh} />}
      {/* Blitz is about the fires; the towns are there, unlabelled. */}
      {!blitz && structures.map((s) => (
        <Site key={s.id} s={s} vision={vision} />
      ))}
    </group>
  );
}

const RING = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform float uTime;
void main() {
  float dash = smoothstep(0.42, 0.5, abs(fract(vUv.x * 36.0 - uTime * 0.12) - 0.5));
  gl_FragColor = vec4(uColor * 1.6, (0.25 + 0.6 * (1.0 - dash)) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.7, vUv.y));
}`;

function Site({ s, vision }: { s: LocalStructure; vision: VisionMode }) {
  const world = useWorld();
  const g = useRef<Group>(null);
  const uniforms = useMemo(() => ({ uColor: { value: new Color('#ffd54f') }, uTime: world.uniforms.uTime }), [world]);
  const ring = useGroundRing(RING, uniforms);
  const next = useRef(0);
  useFrame(({ clock }) => {
    uniforms.uColor.value.set(vision === 'ir' ? '#ffffff' : '#ffd54f');
    if (clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + (world.real ? 1 : 30);
    ring.drape(s.x, s.z, 76, 80, (x, z) => world.field.at(x, z));
    g.current?.position.set(s.x, world.field.at(s.x, s.z), s.z);
  });
  return (
    <>
      <primitive object={ring.mesh} />
      <group ref={g}>
        <Html position={[0, 52, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`hud-label ${vision === 'ir' ? 'hud-label--ir' : vision === 'lidar' ? 'hud-label--lidar' : 'hud-label--structure'}`}>
            <div className="hud-label__title">◇ PROTECT · {s.label}</div>
            <div className="hud-label__meta">${(s.valueUSD / 1e6).toFixed(0)}M AT RISK</div>
          </div>
        </Html>
      </group>
    </>
  );
}
