'use client';
import { useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Group, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CountryCode } from '@/lib/config/fleets';
import { FLEETS } from '@/lib/config/fleets';
import { DroneModel } from '@/components/models/DroneModel';
import { CarrierModel } from '@/components/models/CarrierModel';

function Turntable({ country }: { country: CountryCode }) {
  const drone = useRef<Group>(null);
  const rig = useRef<Group>(null);
  useFrame(({ clock }, dt) => {
    if (rig.current) rig.current.rotation.y += dt * 0.35;
    if (drone.current) drone.current.position.y = 3.2 + Math.sin(clock.elapsedTime * 1.4) * 0.14;
  });
  const accent = FLEETS[country].drone.livery.accent;
  return (
    <group ref={rig}>
      <group ref={drone} position={[0, 3.2, 0]} scale={1.15} rotation={[0.08, 0, 0]}>
        <DroneModel country={country} />
      </group>
      <group position={[0, 0, 0]} scale={0.95}>
        <CarrierModel country={country} selected />
      </group>
      {/* Pad */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <ringGeometry args={[3.2, 3.4, 64]} />
        <meshBasicMaterial color={accent} transparent opacity={0.6} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
        <circleGeometry args={[3.2, 64]} />
        <meshStandardMaterial color="#0a1620" roughness={0.9} metalness={0.2} />
      </mesh>
      <pointLight color={accent} intensity={40} distance={12} position={[0, 2.5, 0]} />
    </group>
  );
}

/** Softbox reflections, so paint, carbon and glass read as what they are. */
export function Studio() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl), target = pmrem.fromScene(new RoomEnvironment(), 0.03);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.55;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Rotating 3D showcase of a nation's drone and carrier for the country select screen. */
export function ArmoryViewer({ country }: { country: CountryCode }) {
  return (
    <Canvas camera={{ position: [6.6, 4.3, 7.6], fov: 34 }} onCreated={({ camera }) => camera.lookAt(0, 1.75, 0)} dpr={[1, 1.5]} gl={{ antialias: true, alpha: true }} style={{ background: 'transparent' }}>
      <Studio />
      <directionalLight position={[6, 9, 5]} intensity={2.2} color="#e8f4ff" />
      <directionalLight position={[-6, 3, -4]} intensity={0.8} color="#5ef2ff" />
      <spotLight position={[0, 12, 0]} angle={0.5} penumbra={0.6} intensity={120} color="#ffffff" />
      <Turntable country={country} />
    </Canvas>
  );
}
