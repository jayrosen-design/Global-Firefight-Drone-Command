'use client';
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import type { BufferGeometry, Group } from 'three';
import { useGame, type VisionMode } from '@/store/gameStore';
import { useWorld } from '@/components/world/World';
import { type Finish, ModelKit, vehicleMaterial } from '@/lib/render/modelKit';
import { Kind } from '@/lib/sim/particles';
import { useTacticalTerrain } from './TacticalWorld';

export interface Civilian {
  id: number;
  x: number;
  z: number;
  rescued: boolean;
}

/** Trapped civilians, waving under green signal smoke; thermal and LIDAR tag them. */
export function Civilians({ civilians, vision, scale = FIGURE_SCALE }: { civilians: Civilian[]; vision: VisionMode; scale?: number }) {
  return (
    <group>
      {civilians.filter((c) => !c.rescued).map((c) => (
        <CivilianFigure key={c.id} c={c} vision={vision} scale={scale} />
      ))}
    </group>
  );
}

/** Someone in a hi-vis jacket with both arms up, one hand holding a flare. The jacket is warm enough to glow in thermal. */
const figure = (() => {
  let g: BufferGeometry | undefined;
  return () => {
    if (g) return g;
    const vest: Finish = { color: '#ff6a1a', rough: 0.7, glow: 0.7 }, dark: Finish = { color: '#20242b', rough: 0.9 }, skin: Finish = { color: '#c98d68', rough: 0.8, glow: 0.5 };
    const k = new ModelKit();
    for (const x of [-0.14, 0.14]) k.rod([x, 0, 0], [x * 0.8, 0.85, 0], 0.1, 0.12, dark, 7);
    k.rod([0, 0.82, 0], [0, 1.45, 0], 0.22, 0.26, vest, 10);
    k.ball([0, 1.68, 0], 0.15, skin, [1, 1.15, 1], 10);
    k.ball([0, 1.76, 0], 0.17, { color: '#f4d21f', rough: 0.4, glow: 0.4 }, [1, 0.7, 1.1], 10);
    for (const x of [-1, 1]) k.rod([x * 0.24, 1.38, 0], [x * 0.52, 2.05, 0], 0.075, 0.055, vest, 7);
    k.ball([0.54, 2.2, 0], 0.09, { color: '#7dffb3', glow: 14 }, [1, 1.6, 1], 8);
    return (g = k.build());
  };
})();

const FIGURE_SCALE = 2.4; // larger than life, to match the drones
const SMOKE = [0.16, 0.95, 0.5];

function CivilianFigure({ c, vision, scale }: { c: Civilian; vision: VisionMode; scale: number }) {
  const g = useRef<Group>(null);
  const terrain = useTacticalTerrain();
  const { pool } = useWorld();
  const state = useRef({ ground: 0, next: 0, puff: Math.random() });
  useFrame(({ clock }, dtRaw) => {
    const node = g.current, s = state.current;
    if (!node) return;
    const t = clock.elapsedTime + c.id * 1.7;
    const x = c.x + Math.sin(t * 0.6) * 3, z = c.z + Math.cos(t * 0.45) * 3;
    if (clock.elapsedTime >= s.next) {
      s.next = clock.elapsedTime + 0.3;
      s.ground = terrain.height(x, z);
    }
    node.position.set(x, s.ground, z);
    node.rotation.set(0, Math.sin(t * 0.4) * 1.2, Math.sin(t * 5) * 0.16);
    // Signal smoke: what a pilot actually looks for.
    if (useGame.getState().paused) return;
    s.puff += Math.min(dtRaw, 0.05) * 3;
    if (s.puff < 1) return;
    s.puff--;
    pool.spawn(Kind.Steam, x + 1.2, s.ground + 6, z, (Math.random() - 0.5) * 2, 12, (Math.random() - 0.5) * 2, 0.9, 3.6, SMOKE[0], SMOKE[1], SMOKE[2], Math.random());
  });
  return (
    <group ref={g}>
      <mesh geometry={figure()} material={vehicleMaterial(vision)} scale={scale} />
      {vision !== 'standard' && (
        <Html position={[0, 16, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`hud-label ${vision === 'ir' ? 'hud-label--ir' : 'hud-label--lidar'}`}>
            <div className="hud-label__title">▣ {vision === 'ir' ? 'PERSONNEL' : 'SURVIVOR'}</div>
          </div>
        </Html>
      )}
    </group>
  );
}
