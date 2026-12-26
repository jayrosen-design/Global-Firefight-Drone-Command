'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, type DirectionalLight, Mesh, MeshBasicMaterial, type Object3D, PMREMGenerator, Scene, SphereGeometry, type Texture } from 'three';
import type { LocalFire, LocalStructure } from '@/components/tactical/useLocalPlacements';
import { useTacticalTerrain } from '@/components/tactical/TacticalWorld';
import { patchWorldMaterial } from '@/lib/render/glsl';
import type { VisionMode } from '@/store/gameStore';
import type { Vector3 } from 'three';
import { Flames } from './Flames';
import { Forest } from './Forest';
import { Grass } from './Grass';
import { Ground } from './Ground';
import { Homes } from './Homes';
import { Particles } from './Particles';
import { Settlement } from './Settlement';
import { createSkyMaterial, Sky } from './Sky';
import { Smoke, type volumeUniforms } from './Smoke';
import { Water } from './Water';
import { useWorld } from './World';

/** Everything around the drone: land, sky, light, fire. Procedural ground, or the site's real 3D tiles re-lit to match. */
export function Environment({ fires, structures, vision, volume, wash }: { fires: LocalFire[]; structures: LocalStructure[]; vision: VisionMode; volume: ReturnType<typeof volumeUniforms>; wash?: Vector3 }) {
  const world = useWorld();
  return (
    <>
      <Lighting />
      <Sky />
      {world.real ? (
        <TileSkin />
      ) : (
        <>
          <Ground />
          <Forest clearings={structures} />
          {world.site && <Grass />}
          <Water wash={wash} />
        </>
      )}
      {world.site ? <Homes /> : <Settlement structures={structures} vision={vision} />}
      <Flames fires={fires} />
      <Smoke fires={fires} volume={volume} />
      <Particles />
    </>
  );
}

/** Sun, sky fill and reflections. The world is static, so its shadows are rendered once and cost nothing per frame. */
function Lighting() {
  const world = useWorld();
  const { gl, scene } = useThree();
  const { atmosphere: a, quality } = world, near = !!world.site;
  const sun = useRef<DirectionalLight>(null);
  const colours = useMemo(() => {
    const power = Math.max(a.sunColor.r, a.sunColor.g, a.sunColor.b);
    return { sun: a.sunColor.clone().multiplyScalar(1 / power), power, sky: a.zenith.clone().lerp(a.haze, 0.45), ground: a.soil.clone().lerp(a.haze, 0.3).multiplyScalar(0.55) };
  }, [a]);

  useEffect(() => {
    const pmrem = new PMREMGenerator(gl), tmp = new Scene();
    const material = createSkyMaterial(world), ball = new Mesh(new SphereGeometry(1, 24, 12), material);
    tmp.add(ball);
    const target = pmrem.fromScene(tmp, 0.02, 0.1, 10);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.75;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
      ball.geometry.dispose();
      material.dispose();
    };
  }, [gl, scene, world]);

  // Re-render the static shadow map once the forest and town for this world have mounted.
  const pending = useRef(3);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    pending.current = 3;
  }, [gl, world]);
  useFrame(() => {
    if (pending.current > 0 && --pending.current === 0) gl.shadowMap.needsUpdate = true;
  });

  const d = a.sunDir;
  return (
    <>
      <hemisphereLight args={[colours.sky, colours.ground, a.ambient * 3.1]} />
      <directionalLight
        ref={sun}
        color={colours.sun}
        intensity={colours.power * 1.25}
        position={[d.x * 6000, d.y * 6000, d.z * 6000]}
        castShadow={!world.real}
        shadow-mapSize={[quality.shadowMap, quality.shadowMap]}
        shadow-camera-left={near ? -620 : -3300}
        shadow-camera-right={near ? 620 : 3300}
        shadow-camera-top={near ? 420 : 2200}
        shadow-camera-bottom={near ? -420 : -2200}
        shadow-camera-near={500}
        shadow-camera-far={12500}
        shadow-bias={-0.0009}
        shadow-normalBias={near ? 0.5 : 2.4}
      />
    </>
  );
}

const PHOTO = /* glsl */ `
diffuseColor.rgb *= uPhotoTint;
heat = 0.05 + 0.22 * dot(diffuseColor.rgb, vec3(0.33));`;

/** Re-lights streamed photogrammetry: dusk grade, haze, burn scars, retardant and firelight, same as procedural ground. */
function TileSkin() {
  const world = useWorld();
  const { tiles } = useTacticalTerrain();
  useEffect(() => {
    if (!tiles) return;
    const tint = { value: world.atmosphere.photoTint.clone().multiply(new Color(1.25, 1.25, 1.25)) };
    const skins = new Map<Object3D, { mesh: Mesh; original: Mesh['material']; skin: MeshBasicMaterial }[]>();
    const apply = (root: Object3D) => {
      if (skins.has(root)) return;
      const list: { mesh: Mesh; original: Mesh['material']; skin: MeshBasicMaterial }[] = [];
      root.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshBasicMaterial;
        const skin = patchWorldMaterial(new MeshBasicMaterial({ map: src.map as Texture | null, color: src.color, vertexColors: src.vertexColors, side: src.side }), world.uniforms, {
          key: 'gf-photo', unlit: true, burnKeep: '0.92', uniforms: { uPhotoTint: tint }, fragmentPars: 'uniform vec3 uPhotoTint;', albedo: PHOTO,
        });
        list.push({ mesh, original: mesh.material, skin });
        mesh.material = skin;
      });
      skins.set(root, list);
    };
    const drop = (root: Object3D) => {
      for (const s of skins.get(root) ?? []) {
        s.mesh.material = s.original;
        s.skin.dispose();
      }
      skins.delete(root);
    };
    const onLoad = (e: { scene: Object3D }) => apply(e.scene);
    const onDispose = (e: { scene: Object3D }) => drop(e.scene);
    tiles.forEachLoadedModel((s: Object3D) => apply(s));
    tiles.addEventListener('load-model', onLoad);
    tiles.addEventListener('dispose-model', onDispose);
    return () => {
      tiles.removeEventListener('load-model', onLoad);
      tiles.removeEventListener('dispose-model', onDispose);
      for (const root of [...skins.keys()]) drop(root);
    };
  }, [tiles, world]);
  return null;
}
