'use client';
import { useMemo } from 'react';
import { FLEETS, type CountryCode } from '@/lib/config/fleets';
import type { VisionMode } from '@/store/gameStore';
import { decalMaterial, vehicleMaterial } from '@/lib/render/modelKit';
import { carrierParts } from '@/lib/render/vehicles';

/** Mobile Command Carrier (6x6 truck) in each nation's livery. +Z is the cab. */
export function CarrierModel({ country, selected = false, vision = 'standard', detail = 'full', ring = true }: { country: CountryCode; selected?: boolean; vision?: VisionMode; detail?: 'full' | 'low'; ring?: boolean }) {
  const parts = useMemo(() => carrierParts(country, detail === 'low'), [country, detail]);
  return (
    <group>
      <mesh geometry={parts.body} material={vehicleMaterial(vision)} />
      {parts.decal && vision === 'standard' && <mesh geometry={parts.decal.geometry} material={decalMaterial(parts.decal.text, parts.decal.colour)} />}
      {/* Selection ring */}
      {ring && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[2.6, 2.85, 48]} />
          <meshBasicMaterial color={selected ? '#5ef2ff' : FLEETS[country].carrier.livery.accent} transparent opacity={selected ? 0.95 : 0.35} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
