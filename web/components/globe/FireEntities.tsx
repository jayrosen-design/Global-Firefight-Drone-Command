'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { AdditiveBlending, Group, PlaneGeometry, ShaderMaterial } from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { latLonToVector3, surfaceFrame } from '@/lib/geo/wgs84';
import { intensity, type Fire } from '@/lib/engine/fire';
import { autoFeed, useGame } from '@/store/gameStore';
import { isDrag } from '@/lib/geo/clicks';
import { useGlobeTiles } from '@/lib/tiles/TilesContext';
import { SurfaceTracker } from '@/lib/tiles/surface';
import { FLEETS } from '@/lib/config/fleets';
import { threateningFire } from '@/lib/engine/objectives';
import { noiseTexture2D } from '@/lib/render/noise';

/** A plume that stands on the surface and leans with it, over a soft glow; it stays legible looking straight down. */
const FLAME_VERT = /* glsl */ `
varying vec2 vP;
varying float vLean;
uniform float uSize;
void main() {
  vec4 base = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 up = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  float unit = length(up);
  vec2 lean = up.xy / unit;
  vLean = length(lean);
  vec2 y = vLean > 0.02 ? lean / vLean : vec2(0.0, 1.0);
  vP = position.xy;
  base.xy += (vec2(y.y, -y.x) * position.x + y * position.y) * uSize * unit;
  gl_Position = projectionMatrix * base;
  // Sort as if held above the ground, so the globe never slices through it.
  vec4 lifted = projectionMatrix * vec4(base.xy, base.z + uSize * unit * 1.5, 1.0);
  gl_Position.z = lifted.z / lifted.w * gl_Position.w;
}`;
const FLAME_FRAG = /* glsl */ `
varying vec2 vP;
varying float vLean;
uniform sampler2D uNoise;
uniform float uTime, uSeed, uHeat;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float n = texture2D(uNoise, vP * 0.21 + vec2(uSeed, uSeed * 0.7 - uTime * 0.16)).b * 0.6 + texture2D(uNoise, vP * 0.47 + vec2(-uSeed, uSeed - uTime * 0.31)).r * 0.4;
  // Taller and thinner toward the tip the more it is seen from the side.
  vec2 q = vP;
  q.x *= 1.0 + vLean * max(q.y, 0.0) * 1.7;
  q.y = q.y > 0.0 ? q.y * mix(1.0, 0.62, vLean) : q.y * mix(1.0, 1.9, vLean);
  float body = smoothstep(0.0, 0.42, 0.5 - length(q) * 1.15 + (n - 0.5) * 0.75);
  float glow = exp(-r * r * 5.0) * (1.0 - r);
  vec3 c = mix(vec3(1.0, 0.13, 0.015), vec3(1.0, 0.52, 0.10), body);
  c = mix(c, vec3(1.0, 0.86, 0.52), smoothstep(0.72, 1.0, body * (0.7 + uHeat * 0.35)));
  float beat = 0.88 + 0.12 * sin(uTime * (3.0 + uHeat * 4.0) + uSeed * 40.0);
  gl_FragColor = vec4((c * body * (0.75 + uHeat * 0.75) + vec3(1.0, 0.2, 0.03) * glow * (0.22 + uHeat * 0.3)) * beat, 1.0);
}`;
const FLAME_QUAD = new PlaneGeometry(2, 2);

/**
 * Engaged fires (scenario presets or promoted hotspots): a burning plume scaled
 * by FRP, plus a hover/selection label and containment ring.
 */
function FireEntity({ fire }: { fire: Fire }) {
  const group = useRef<Group>(null);
  const label = useRef<HTMLDivElement>(null);
  const tiles = useGlobeTiles();
  const tracker = useMemo(() => new SurfaceTracker(), []);
  const selected = useGame((s) => s.selection?.type === 'fire' && s.selection.id === fire.id);
  const hovered = useGame((s) => s.hoverFireId === fire.id);
  // Name of the structure this fire threatens (protect objectives), so players know which fire matters.
  const threat = useGame((s) => s.scenario?.objectives.find((o) => o.protect && threateningFire(o, s.fires)?.id === fire.id)?.protect?.label);
  const { position, quaternion } = useMemo(() => {
    const p = latLonToVector3(fire.lat, fire.lon, 0);
    const { up, north, east } = surfaceFrame(fire.lat, fire.lon);
    const g = new Group();
    g.matrix.makeBasis(east, up, north.clone().negate());
    g.quaternion.setFromRotationMatrix(g.matrix);
    return { position: p, quaternion: g.quaternion.clone() };
  }, [fire.lat, fire.lon]);

  const inten = intensity(fire);
  const flame = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLAME_VERT,
        fragmentShader: FLAME_FRAG,
        uniforms: { uNoise: { value: noiseTexture2D() }, uTime: { value: 0 }, uSeed: { value: (fire.lat * 7.31 + fire.lon * 3.17) % 1 }, uHeat: { value: 0 }, uSize: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    [fire.lat, fire.lon],
  );
  useEffect(() => () => flame.dispose(), [flame]);

  useFrame(({ clock, camera }) => {
    if (group.current) {
      const d = camera.position.length() - 1;
      group.current.scale.setScalar(Math.max(0.00005, Math.min(0.004, d * 0.012)));
      const km = tracker.update(tiles, fire.lat, fire.lon, clock.elapsedTime);
      latLonToVector3(fire.lat, fire.lon, km, group.current.position);
      const facing = position.clone().normalize().dot(camera.position.clone().normalize());
      group.current.visible = facing > -0.05;
      // From far out a cluster's labels only cover each other; hovering still names one.
      if (label.current) label.current.style.opacity = facing > 0.08 && (d < 0.7 || selected || hovered) ? '1' : '0';
    }
    flame.uniforms.uTime.value = clock.elapsedTime;
    flame.uniforms.uHeat.value = inten;
    flame.uniforms.uSize.value = 1.8 + inten * 3.2;
  });

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (isDrag(e)) return;
    clickFire(fire.id);
  };

  const showLabel = selected || hovered || fire.source === 'scenario';
  return (
    <group ref={group} position={position} quaternion={quaternion}>
      {!fire.extinguished && <mesh geometry={FLAME_QUAD} material={flame} frustumCulled={false} raycast={() => null} renderOrder={5} />}
      {/* Fixed-size invisible click target: the flame and ring shrink as the fire is knocked down, just when players click again. */}
      <mesh userData={{ fire: true }} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} onClick={onClick} onPointerOver={() => useGame.getState().setHoverFire(fire.id)} onPointerOut={() => useGame.getState().setHoverFire(null)}>
        <circleGeometry args={[2.4, 24]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      {/* Ground ring: threat radius (red) → contained (cyan) → extinguished (grey) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} onClick={onClick}>
        <ringGeometry args={[1.4 + inten * 2, 1.7 + inten * 2, 48]} />
        <meshBasicMaterial color={fire.extinguished ? '#5a6b75' : fire.contained ? '#5ef2ff' : selected ? '#ffffff' : '#ff5a1f'} transparent opacity={selected || hovered ? 0.95 : 0.55} toneMapped={false} />
      </mesh>
      {showLabel && (
        // Anchored at the fire and lifted in screen space: from the near-overhead campaign camera a 3D "up" offset
        // would draw the label right on top of the fire it names.
        <Html ref={label} position={[0, 0, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div
            data-rank={selected || hovered ? 900 : fire.extinguished ? 0 : (threat ? 300 : fire.label ? 200 : 100) + fire.initialFrp / 100}
            className={`hud-label ${fire.extinguished ? 'hud-label--out' : selected ? 'hud-label--selected' : ''}`}
            style={{ transform: 'translateY(calc(-50% - 30px))' }}
          >
            {(fire.label || selected || hovered) && <div className="hud-label__title">{fire.label ?? 'ACTIVE FIRE'}</div>}
            <div className="hud-label__meta">
              {fire.extinguished ? 'EXTINGUISHED' : `${fire.frp.toFixed(0)} MW${fire.contained ? ' · CONTAINED' : fire.holdSec > 0 ? ' · HELD' : ''}`}
            </div>
            {!fire.extinguished && threat && <div className="hud-label__threat">THREATENS {threat.toUpperCase()}</div>}
            {!fire.extinguished && (
              <div className="hud-label__bar">
                <div style={{ width: `${Math.max(0, Math.min(1, 1 - fire.frp / fire.initialFrp)) * 100}%` }} />
              </div>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}

/** One click sends drones (from the selected carrier if it can reach, else the nearest that can) and opens a feed. */
export function clickFire(fireId: string) {
  const st = useGame.getState();
  const fire = st.fires.find((f) => f.id === fireId);
  if (!fire) return;
  const sent = !fire.extinguished && st.dispatchTo(fire.id);
  if (!sent || st.selection?.type !== 'carrier') st.select({ type: 'fire', id: fire.id });
  autoFeed({ lat: fire.lat, lon: fire.lon }, { fireId: fire.id });
}

export function FireEntities() {
  const fires = useGame((s) => s.fires);
  return (
    <>
      {fires.map((f) => (
        <FireEntity key={f.id} fire={f} />
      ))}
    </>
  );
}

export function fleetColor(code: keyof typeof FLEETS) {
  return FLEETS[code].drone.livery.accent;
}
