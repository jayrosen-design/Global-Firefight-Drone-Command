'use client';
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { HalfFloatType, LinearFilter, type PerspectiveCamera, WebGLRenderTarget } from 'three';
import { Bloom, Pass } from '@/lib/render/passes';
import { GLOBE_FINAL } from '@/lib/render/pipelineShaders';
import { phoneSharpness, QUALITY, useQuality } from '@/lib/render/quality';

/** HDR bloom for the globe, so fires and flight arcs glow. */
export function GlobePipeline() {
  const { gl, scene, camera, size } = useThree();
  const tier = useQuality((s) => s.tier);
  const p = useMemo(() => {
    const q = QUALITY[tier];
    const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, samples: q.msaa });
    return { target, dpr: Math.max(1, q.dpr), bloom: new Bloom(q.bloomLevels), final: new Pass(GLOBE_FINAL, { tColor: { value: null }, tBloom: { value: null }, uAspect: { value: 1 }, uTime: { value: 0 } }) };
  }, [tier]);
  useEffect(
    () => () => {
      p.target.dispose();
      p.bloom.dispose();
      p.final.material.dispose();
    },
    [p],
  );
  useFrame(({ clock }) => {
    const ratio = Math.min(gl.getPixelRatio(), p.dpr * phoneSharpness(size.width, size.height)), w = Math.max(16, Math.round(size.width * ratio)), h = Math.max(16, Math.round(size.height * ratio));
    if (p.target.width !== w || p.target.height !== h) {
      p.target.setSize(w, h);
      p.bloom.resize(w, h);
    }
    gl.setRenderTarget(p.target);
    gl.render(scene, camera as PerspectiveCamera);
    p.bloom.render(gl, p.target);
    const u = p.final.material.uniforms;
    u.tColor.value = p.target.texture;
    u.tBloom.value = p.bloom.texture;
    u.uAspect.value = w / h;
    u.uTime.value = clock.elapsedTime;
    p.final.draw(gl, null);
  }, 1);
  return null;
}
