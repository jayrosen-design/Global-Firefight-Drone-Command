'use client';
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { type PerspectiveCamera, Vector3 } from 'three';
import { latLonToVector3 } from '@/lib/geo/wgs84';
import { useGame } from '@/store/gameStore';
import { useCompact } from '@/lib/device';

/** Closest the camera may get to the globe centre (globe radii): ~38 km altitude, close enough to tell a fire cluster apart. */
const MIN_DISTANCE = 1.006;
/** Beside live feeds the mission panel covers this much (px) of the left of a narrower globe. */
const PANEL = 312;

/** Orbit camera that flies smoothly to scenario centres and selected entities. */
export function CameraRig() {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, size } = useThree();
  const compact = useCompact();
  const beside = useGame((s) => s.feeds.length > 0) && !compact;
  const request = useGame((s) => s.cameraRequest);
  const target = useRef<Vector3 | null>(null);

  useEffect(() => {
    if (!request) return;
    target.current = latLonToVector3(request.lat, request.lon, 0).normalize().multiplyScalar(request.distance);
  }, [request]);

  // Centre the view in what the panel leaves free, so opening a feed doesn't slide the fires underneath it.
  useEffect(() => {
    const cam = camera as PerspectiveCamera;
    if (beside) cam.setViewOffset(size.width, size.height, -PANEL / 2, 0, size.width, size.height);
    else cam.clearViewOffset();
  }, [camera, beside, size]);

  useFrame((_, dt) => {
    const t = target.current;
    if (t) {
      const k = 1 - Math.exp(-dt * 3.2);
      camera.position.lerp(t, k);
      // Keep the camera outside the globe during the slerp-ish lerp.
      const minR = MIN_DISTANCE;
      if (camera.position.length() < minR) camera.position.setLength(minR);
      // Relative to altitude: a fixed cut-off that is invisible from orbit is half a screen up close.
      if (camera.position.distanceTo(t) < (t.length() - 1) * 0.004) target.current = null;
    }
    const c = controls.current;
    if (c) {
      const d = camera.position.length();
      // Depth precision follows the camera out, so surface layers a kilometre apart don't flicker from orbit.
      const cam = camera as PerspectiveCamera, near = Math.max(0.0005, (d - 1) * 0.2);
      if (Math.abs(near / cam.near - 1) > 0.05) {
        cam.near = near;
        cam.updateProjectionMatrix();
      }
      // Up close the ground keeps pace with the finger or mouse (0.12 is one to one); from orbit a swipe spins the globe.
      c.rotateSpeed = Math.min(0.8, (d - 1) * (0.15 + 0.3 * Math.min(1, d - 1)));
      c.update();
    }
  });

  // Taking hold of the globe ends any fly-to still under way.
  return <OrbitControls ref={controls} onStart={() => (target.current = null)} enablePan={false} minDistance={MIN_DISTANCE} maxDistance={5.5} enableDamping dampingFactor={0.08} zoomSpeed={0.6} />;
}
