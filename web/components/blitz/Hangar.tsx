'use client';
import { useMemo, useRef, type PointerEvent } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Box3, Color, type Group, type PerspectiveCamera, Vector3 } from 'three';
import { FLEETS, fleetUiColor, type CountryCode } from '@/lib/config/fleets';
import type { BlitzRole } from '@/lib/engine/blitz';
import { droneParts } from '@/lib/render/vehicles';
import { DroneModel } from '@/components/models/DroneModel';
import { FirefighterModel, restPose } from '@/components/models/FirefighterModel';
import { Studio } from '@/components/hud/ArmoryViewer';

/** Every airframe is drawn this wide, whatever its real size, so each one fills the stage. */
const SPAN = 5;
const PAD = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform float uTime;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p), a = atan(p.y, p.x) / 6.28318 + 0.5;
  float ring = smoothstep(0.014, 0.0, abs(r - 0.82)) + 0.55 * smoothstep(0.008, 0.0, abs(r - 0.66));
  float tick = step(0.75, fract(a * 60.0 + uTime * 0.4)) * smoothstep(0.035, 0.025, abs(r - 0.9)) * 0.7;
  float glow = 0.5 * exp(-r * r * 3.0);
  gl_FragColor = vec4(uColor, min(1.0, ring + tick + glow) * smoothstep(1.0, 0.94, r));
}`;
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

/** What the pointer does to the turntable: `turn` radians still to go, `spin` how fast it keeps going by itself. */
interface Table { turn: number; spin: number; held: boolean }

/** The picked drone (a swarm brings its wingmen) or firefighter on a lit pad. Drag to spin. */
export function Hangar({ country, role }: { country: CountryCode; role: BlitzRole }) {
  const table = useRef<Table>({ turn: 0, spin: 0.4, held: false });
  const last = useRef(0);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = e.clientX;
    table.current.held = true;
  };
  const move = (e: PointerEvent) => {
    if (!table.current.held) return;
    table.current.turn += (e.clientX - last.current) * 0.011;
    last.current = e.clientX;
  };
  const up = () => {
    table.current.held = false;
  };
  return (
    <div className="hangar" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <Canvas camera={{ fov: 30, position: [0, 3, 12] }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }}>
        <Studio />
        <directionalLight position={[5, 8, 6]} intensity={2.6} color="#eef6ff" />
        <directionalLight position={[-7, 2, -5]} intensity={2.2} color={fleetUiColor(country)} />
        {role === 'drone' ? <Stage key={country} country={country} table={table.current} /> : <Figure key={country} country={country} table={table.current} />}
      </Canvas>
    </div>
  );
}

function Stage({ country, table }: { country: CountryCode; table: Table }) {
  const spin = useRef<Group>(null);
  const wing = useRef<Group>(null);
  const age = useRef(0);
  const { scale, middle, height } = useMemo(() => {
    const { body, rotors } = droneParts(country, false), box = new Box3();
    for (const g of [body!, rotors!]) {
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
    const size = box.getSize(new Vector3()), k = SPAN / Math.max(size.x, size.z);
    return { scale: k, middle: box.getCenter(new Vector3()).multiplyScalar(-k), height: size.y * k };
  }, [country]);
  const still = useStill();

  useFrame(({ camera, clock, size }, dt) => {
    age.current += dt;
    // Drops in turning, then settles into a hover.
    const left = still ? 0 : (1 - Math.min(1, age.current / 0.55)) ** 3;
    if (!table.held && !still) table.turn += table.spin * dt;
    if (spin.current) {
      spin.current.rotation.y = -0.65 + table.turn - left * 2.4;
      spin.current.position.y = height / 2 + 0.8 + left * 2.2 + (still ? 0 : Math.sin(clock.elapsedTime * 1.4) * 0.09);
    }
    if (wing.current) wing.current.position.y = 2.6 + left * 3 + (still ? 0 : Math.sin(clock.elapsedTime * 1.1 + 1) * 0.12);
    // Back off until the whole airframe fits, in a wide stage or a tall one.
    const cam = camera as PerspectiveCamera, half = Math.tan((cam.fov * Math.PI) / 360), d = Math.max(3.1 / (half * (size.width / size.height)), 2.05 / half);
    cam.position.set(0, 1.2 + d * 0.27, d);
    cam.lookAt(0, height / 2 + 0.35, 0);
  });

  return (
    <>
      <group ref={spin}>
        <group position={middle} scale={scale}>
          <DroneModel country={country} />
        </group>
      </group>
      {FLEETS[country].drone.swarmSize > 1 && (
        <group ref={wing}>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * 3.4, 0, -5.5]} rotation={[0.06, -0.5 * side, 0]} scale={scale * 0.62}>
              <DroneModel country={country} />
            </group>
          ))}
        </group>
      )}
      <Pad country={country} size={7.6} />
    </>
  );
}

/** Metres → stage units: a firefighter stands as tall as a drone is wide. */
const FIGURE = 2.45;

/** The firefighter, nozzle ready, shifting their weight. */
function Figure({ country, table }: { country: CountryCode; table: Table }) {
  const spin = useRef<Group>(null);
  const pose = useRef(restPose());
  const age = useRef(0);
  const still = useStill();
  useFrame(({ camera, clock, size }, dt) => {
    age.current += dt;
    const left = still ? 0 : (1 - Math.min(1, age.current / 0.55)) ** 3;
    if (!table.held && !still) table.turn += table.spin * dt;
    if (spin.current) spin.current.rotation.y = 0.5 + table.turn - left * 2.4;
    pose.current.pitch = -0.12 + (still ? 0 : Math.sin(clock.elapsedTime * 0.7) * 0.07);
    const cam = camera as PerspectiveCamera, half = Math.tan((cam.fov * Math.PI) / 360), d = Math.max(2.1 / (half * (size.width / size.height)), 2.95 / half);
    cam.position.set(0, 2.2 + d * 0.1, d);
    cam.lookAt(0, 2.35, 0);
  });
  return (
    <>
      <group ref={spin} scale={FIGURE}><FirefighterModel country={country} pose={pose} /></group>
      <Pad country={country} size={5.6} />
    </>
  );
}

const useStill = () => useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);

function Pad({ country, size }: { country: CountryCode; size: number }) {
  const uniforms = useMemo(() => ({ uColor: { value: new Color(fleetUiColor(country)).multiplyScalar(0.8) }, uTime: { value: 0 } }), [country]);
  useFrame(({ clock }) => void (uniforms.uTime.value = clock.elapsedTime));
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[size, size]} />
      <shaderMaterial vertexShader={VERT} fragmentShader={PAD} uniforms={uniforms} transparent depthWrite={false} />
    </mesh>
  );
}
