'use client';
import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import type { CountryCode } from '@/lib/config/fleets';
import type { VisionMode } from '@/store/gameStore';
import { decalMaterial, rotorMaterial, vehicleMaterial } from '@/lib/render/modelKit';
import { droneParts } from '@/lib/render/vehicles';

/**
 * A national drone in three draw calls: body, rotor discs, lettering. +Z is the nose,
 * +Y up. `detail="low"` drops the small parts for the globe, where drones are a few pixels.
 */
export function DroneModel({ country, vision = 'standard', spin = true, detail = 'full' }: { country: CountryCode; vision?: VisionMode; spin?: boolean; detail?: 'full' | 'low' }) {
  const parts = useMemo(() => droneParts(country, detail === 'low'), [country, detail]);
  const rotor = useMemo(() => rotorMaterial(parts.tip!, spin, vision), [parts, spin, vision]);
  useEffect(() => () => rotor.dispose(), [rotor]);
  useFrame((_, dt) => {
    if (spin) rotor.uniforms.uTurn.value = (rotor.uniforms.uTurn.value + dt * 17) % 6.2832;
  });
  return (
    <group>
      <mesh geometry={parts.body} material={vehicleMaterial(vision)} />
      <mesh geometry={parts.rotors} material={rotor} renderOrder={65} />
      {parts.decal && vision === 'standard' && <mesh geometry={parts.decal.geometry} material={decalMaterial(parts.decal.text, parts.decal.colour)} />}
    </group>
  );
}
