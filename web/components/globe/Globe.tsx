'use client';
import { useMemo, useRef } from 'react';
import { BackSide, CustomBlending, type DirectionalLight, OneFactor, OneMinusSrcAlphaFactor, Ray, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { EARTH_RADIUS_KM, GLOBE_RADIUS, vector3ToLatLon, WGS84_A, WGS84_B } from '@/lib/geo/wgs84';
import { autoFeed, useGame } from '@/store/gameStore';
import { TileBasemap } from './TileBasemap';
import { isDrag } from '@/lib/geo/clicks';
import { haversineKm } from '@/lib/geo/wgs84';
import { clickFire } from './FireEntities';

/** Direction to the sun, shared by the map lighting and the air glow. */
const SUN = new Vector3(1, 0, 0);

/** The sun keeps to the viewer's upper left, so every theatre is worked in daylight with the terminator at the far limb. */
export function Sun() {
  const light = useRef<DirectionalLight>(null);
  useFrame(({ camera }) => {
    const c = camera.position, r = Math.hypot(c.x, c.z) || 1;
    SUN.copy(c).normalize().multiplyScalar(0.8);
    SUN.x -= (c.z / r) * 0.55;
    SUN.z += (c.x / r) * 0.55;
    SUN.y += 0.25;
    SUN.normalize();
    light.current?.position.copy(SUN);
  });
  return (
    <>
      <ambientLight intensity={1.15} color="#dfe9ff" />
      <directionalLight ref={light} intensity={2.5} color="#fff3e0" />
    </>
  );
}

const ATMO_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;
/**
 * Air glow from the closest approach of each view ray to the planet: dense and white-blue
 * at the limb, thinning to deep blue, warm where the sun grazes the terminator.
 */
const ATMO_FRAG = /* glsl */ `
uniform vec3 uSun;
uniform float uOver;   // 1 = haze over the disc, 0 = halo beyond it
varying vec3 vWorld;
void main() {
  vec3 d = normalize(vWorld - cameraPosition);
  float along = -dot(cameraPosition, d);
  vec3 p = cameraPosition + d * max(along, 0.0);
  float h = length(p) - 1.0;
  vec3 n = uOver > 0.5 ? normalize(vWorld) : normalize(p);
  float sun = dot(n, uSun);
  float day = smoothstep(-0.28, 0.45, sun);
  float dusk = exp(-pow((sun + 0.02) / 0.16, 2.0));
  vec3 blue = mix(vec3(0.02, 0.07, 0.20), vec3(0.16, 0.46, 1.0), day);
  vec3 col = blue + vec3(1.0, 0.34, 0.10) * dusk * 0.55;
  float a;
  if (uOver > 0.5) {
    float rim = 1.0 - max(dot(n, -d), 0.0);
    a = pow(rim, 3.4) * (0.35 + 0.75 * day);
    col = mix(col, vec3(0.62, 0.82, 1.0), pow(rim, 9.0) * day * 0.7);
  } else {
    a = exp(-max(h, 0.0) * 62.0) * 0.95 + exp(-max(h, 0.0) * 19.0) * 0.30;
    a *= 0.22 + 0.9 * day;
  }
  gl_FragColor = vec4(col * a * 1.5, a * (uOver > 0.5 ? 0.85 : 0.0));
}`;

/**
 * God Eye globe adapter: the WGS84 ellipsoid with NASA's Blue Marble,
 * under streamed 3D or raster tiles, and its atmosphere. All click handling
 * on the bare globe (carrier placement, carrier MOVE orders) lives here.
 */
/** Ray ∩ sphere of radius r about the origin (closest hit), or null. */
function hitSphere(ray: Ray, r: number, out: Vector3): Vector3 | null {
  const o = ray.origin, d = ray.direction;
  const b = o.dot(d);
  const c = o.lengthSq() - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0) return null;
  return out.copy(d).multiplyScalar(t).add(o);
}

/** The base map as the real ellipsoid sunk 1 km: a perfect sphere would poke through the imagery away from the equator. */
const ELLIPSOID: [number, number, number] = [WGS84_A, WGS84_B, WGS84_A].map((m) => (m / 1000 - 1) / EARTH_RADIUS_KM) as [number, number, number];

export function Globe({ tilesActive = false }: { tilesActive?: boolean }) {
  const texture = useMemo(() => {
    const t = new TextureLoader().load('/globe/blue-marble.webp');
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, []);
  const over = useMemo(() => ({ uSun: { value: SUN }, uOver: { value: 1 } }), []);
  const halo = useMemo(() => ({ uSun: { value: SUN }, uOver: { value: 0 } }), []);

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (isDrag(e)) return;
    const st = useGame.getState();
    // With streamed tiles the pick point comes from the sunken fallback sphere; re-intersect at the true radius.
    const p = hitSphere(e.ray, GLOBE_RADIUS + 0.0005, new Vector3()) ?? e.point;
    const ll = vector3ToLatLon(p);
    if (st.placingCarrier) return st.placeCarrierAt(ll);
    if (st.selection?.type === 'carrier' && st.moveArmed) {
      st.moveCarrier(st.selection.id, ll);
      st.setMoveArmed(false);
      return;
    }
    // Near-miss on a burning fire counts as clicking it (fires are small targets in a cluster).
    const snapKm = (e.camera.position.length() - 1) * 6371 * 0.045;
    const near = st.fires
      .filter((f) => !f.extinguished && haversineKm(f, ll) < snapKm)
      .sort((a, b) => haversineKm(a, ll) - haversineKm(b, ll))[0];
    if (near) return clickFire(near.id);
    if (st.selection) st.select(null);
    // Any other click on the globe opens a live feed of that point.
    autoFeed(ll);
  };

  return (
    <group>
      <mesh onClick={onClick} onPointerMissed={() => undefined} scale={tilesActive ? 0.9965 : ELLIPSOID}>
        <sphereGeometry args={[GLOBE_RADIUS, 128, 96]} />
        <meshStandardMaterial map={texture} roughness={0.95} />
      </mesh>
      {!tilesActive && <TileBasemap />}
      {/* Haze over the disc */}
      <mesh scale={1.0035} raycast={() => null}>
        <sphereGeometry args={[GLOBE_RADIUS, 128, 80]} />
        <shaderMaterial vertexShader={ATMO_VERT} fragmentShader={ATMO_FRAG} uniforms={over} transparent depthWrite={false} blending={CustomBlending} blendSrc={OneFactor} blendDst={OneMinusSrcAlphaFactor} />
      </mesh>
      {/* Halo beyond the limb */}
      <mesh scale={1.17} raycast={() => null}>
        <sphereGeometry args={[GLOBE_RADIUS, 96, 64]} />
        <shaderMaterial vertexShader={ATMO_VERT} fragmentShader={ATMO_FRAG} uniforms={halo} transparent depthWrite={false} side={BackSide} blending={CustomBlending} blendSrc={OneFactor} blendDst={OneMinusSrcAlphaFactor} />
      </mesh>
    </group>
  );
}
