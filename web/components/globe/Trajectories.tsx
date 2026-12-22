'use client';
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector2, Vector3 } from 'three';
import { trajectoryManager } from '@/lib/geo/trajectory';
import type { DroneUnit } from '@/lib/engine/DroneUnit';
import { useGame } from '@/store/gameStore';

/**
 * Dispatch arcs: a great-circle ribbon of constant screen width. The stretch already flown
 * burns cyan behind a bright head; the stretch ahead is a faint line of dashes streaming to the fire.
 */
const VERT = /* glsl */ `
attribute vec3 aTangent;
attribute vec2 aST;   // side (-1..1), distance along (0..1)
uniform vec2 uRes;
uniform float uWidth;
varying vec2 vST;
varying float vFacing;
void main() {
  vST = aST;
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(position + aTangent * 0.002, 1.0);
  vec2 d = (b.xy / b.w - a.xy / a.w) * uRes;
  d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
  a.xy += vec2(-d.y, d.x) * aST.x * uWidth / uRes * a.w;
  vFacing = dot(normalize(position), normalize(cameraPosition - position));
  gl_Position = a;
}`;
const FRAG = /* glsl */ `
uniform float uProgress, uTime, uDashes;
varying vec2 vST;
varying float vFacing;
void main() {
  float s = abs(vST.x), t = vST.y;
  float core = exp(-s * s * 22.0), halo = exp(-s * s * 4.0) * (1.0 - s);
  float flown = smoothstep(0.004, -0.004, t - uProgress);
  float behind = max(0.0, uProgress - t);
  float head = flown * exp(-behind * 16.0);
  float dash = smoothstep(0.28, 0.2, abs(fract(t * uDashes - uTime * 0.6) - 0.5));
  vec3 col = vec3(0.10, 0.75, 1.0) * flown * (core * 0.9 + halo * 0.22);
  col += vec3(0.75, 0.97, 1.0) * head * (core * 5.0 + halo * 0.9);
  col += vec3(0.85, 0.92, 1.0) * (1.0 - flown) * core * (0.10 + 0.5 * dash);
  gl_FragColor = vec4(col * smoothstep(-0.12, 0.1, vFacing), 1.0);
}`;

function Arc({ drone }: { drone: DroneUnit }) {
  const mesh = useMemo(() => {
    const traj = trajectoryManager.build(drone.id, drone.origin, drone.destination);
    const n = traj.points.length, pos = new Float32Array(n * 6), tan = new Float32Array(n * 6), st = new Float32Array(n * 4), index: number[] = [];
    const d = new Vector3();
    traj.points.forEach((p, i) => {
      d.subVectors(traj.points[Math.min(n - 1, i + 1)], traj.points[Math.max(0, i - 1)]).normalize();
      for (const k of [0, 1]) {
        p.toArray(pos, (i * 2 + k) * 3);
        d.toArray(tan, (i * 2 + k) * 3);
        st.set([k * 2 - 1, i / (n - 1)], (i * 2 + k) * 2);
      }
      if (i < n - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aTangent', new BufferAttribute(tan, 3));
    g.setAttribute('aST', new BufferAttribute(st, 2));
    g.setIndex(index);
    const uniforms = { uProgress: { value: 0 }, uTime: { value: 0 }, uWidth: { value: 9 }, uRes: { value: new Vector2(1, 1) }, uDashes: { value: Math.min(60, Math.max(8, traj.distanceKm / 60)) } };
    const m = new Mesh(g, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2 }));
    m.frustumCulled = false;
    m.raycast = () => {};
    return m;
  }, [drone.id, drone.origin, drone.destination]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as ShaderMaterial).dispose();
    },
    [mesh],
  );

  useFrame(({ clock, size }) => {
    const live = useGame.getState().drones.find((d) => d.id === drone.id);
    const u = (mesh.material as ShaderMaterial).uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uRes.value.set(size.width, size.height);
    u.uProgress.value = live && live.state !== 'returning' ? live.t : 1;
  });
  return <primitive object={mesh} />;
}

const leaders = (s: ReturnType<typeof useGame.getState>) => s.drones.filter((d) => d.swarmIndex === 0).map((d) => d.id).join();

export function Trajectories() {
  // One arc per sortie; the list only changes when a sortie launches or lands.
  const ids = useGame(leaders);
  const drones = useGame.getState().drones;
  return (
    <>
      {ids && ids.split(',').map((id) => {
        const d = drones.find((x) => x.id === id);
        return d && <Arc key={id} drone={d} />;
      })}
    </>
  );
}
