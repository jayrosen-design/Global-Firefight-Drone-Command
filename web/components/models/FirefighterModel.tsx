'use client';
import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import type { CountryCode } from '@/lib/config/fleets';
import type { VisionMode } from '@/store/gameStore';
import { firefighterParts, JOINT } from '@/lib/render/firefighter';
import { vehicleMaterial } from '@/lib/render/modelKit';

export interface FirefighterPose {
  /** Phase of the run, radians: one full turn is two strides. */
  stride: number;
  /** 0 standing … 1 running flat out. */
  effort: number;
  /** Which way the legs carry the body, from where it faces (radians). */
  legs: number;
  /** Nozzle up (+) or down (−), radians. */
  pitch: number;
  /** Leaning into the jet's push, or a run. */
  lean: number;
  /** Knocked back by the heat, 1 → 0. */
  stagger: number;
}
export const restPose = (): FirefighterPose => ({ stride: 0, effort: 0, legs: 0, pitch: -0.12, lean: 0, stagger: 0 });

/** One firefighter with a hose, posed from `pose` every frame. Metres, +Z forward. `arms` is handed back so the jet knows where the nozzle is. */
export function FirefighterModel({ country, pose, vision = 'standard', arms }: { country: CountryCode; pose: MutableRefObject<FirefighterPose>; vision?: VisionMode; arms?: MutableRefObject<Group | null> }) {
  const parts = useMemo(() => firefighterParts(country), [country]);
  const material = vehicleMaterial(vision);
  const body = useRef<Group>(null), hips = useRef<Group>(null), upper = useRef<Group>(null), head = useRef<Group>(null), own = useRef<Group>(null);
  const legs = useRef<{ thigh: Group | null; shin: Group | null }[]>([{ thigh: null, shin: null }, { thigh: null, shin: null }]);
  const gun = arms ?? own;

  useFrame(({ clock }) => {
    const p = pose.current, t = clock.elapsedTime, run = p.effort, s = Math.sin(p.stride), breath = Math.sin(t * 2.1) * 0.012;
    // Feet push off twice a stride; the body rides over them.
    body.current?.position.setY(run * (Math.abs(Math.cos(p.stride)) * 0.075 - 0.05) - p.stagger * 0.12 - (1 - run) * 0.015);
    hips.current?.rotation.set(0, p.legs, 0);
    legs.current.forEach(({ thigh, shin }, i) => {
      const side = i ? -1 : 1, swing = s * side, lift = Math.max(0, Math.cos(p.stride) * side);
      // Standing, one foot goes forward and the knees stay soft: braced against the hose.
      thigh?.rotation.set(-swing * 0.85 * run - (side > 0 ? 0.26 : -0.14) * (1 - run) - 0.12 * run - p.stagger * 0.4, 0, side * 0.07 * (1 - run));
      shin?.rotation.set((0.22 + lift * 1.35) * run + (side > 0 ? 0.24 : 0.1) * (1 - run) + p.stagger * 0.7, 0, 0);
    });
    upper.current?.rotation.set(p.lean + run * 0.16 + breath - p.stagger * 0.55 - p.pitch * 0.2, -s * 0.1 * run, -s * 0.03 * run);
    head.current?.rotation.set(-p.lean - run * 0.12 - p.pitch * 0.35 + p.stagger * 0.3, s * 0.06 * run, 0);
    gun.current?.rotation.set(-p.pitch * 0.8 - p.lean - run * 0.16 + p.stagger * 0.5, s * 0.05 * run, 0);
  });

  return (
    <group ref={body}>
      <group ref={hips} position={[0, JOINT.hip, 0]}>
        <mesh geometry={parts.hips} material={material} />
        {[0, 1].map((i) => (
          <group key={i} position={[i ? -JOINT.hipX : JOINT.hipX, 0, 0]} ref={(g) => { legs.current[i].thigh = g; }}>
            <mesh geometry={parts.thigh} material={material} />
            <group position={[0, -JOINT.knee, 0]} ref={(g) => { legs.current[i].shin = g; }}>
              <mesh geometry={parts.shin} material={material} />
            </group>
          </group>
        ))}
      </group>
      <group ref={upper} position={[0, JOINT.waist, 0]}>
        <mesh geometry={parts.torso} material={material} />
        <group ref={head} position={[0, JOINT.neck, 0]}><mesh geometry={parts.head} material={material} /></group>
        <group ref={gun} position={[0, JOINT.shoulder, 0]}><mesh geometry={parts.arms} material={material} /></group>
      </group>
    </group>
  );
}
