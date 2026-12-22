'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BufferAttribute, BufferGeometry, Color, DepthTexture, HalfFloatType, LinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, PerspectiveCamera, Scene, ShaderMaterial, UnsignedIntType,
  Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, type IUniform, AdditiveBlending,
} from 'three';
import { COMPOSITE, DOWN, FINAL, FS_VERT, RAYS, SMOOTH, UP } from '@/lib/render/pipelineShaders';
import { useQuality, type Quality } from '@/lib/render/quality';
import { MAX_FRONTS, useWorld, type World } from '@/components/world/World';
import type { volumeUniforms } from '@/components/world/Smoke';

const triangle = (() => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
})();

class Pass {
  readonly scene = new Scene();
  readonly material: ShaderMaterial;
  constructor(fragmentShader: string, uniforms: Record<string, IUniform>, additive = false) {
    this.material = new ShaderMaterial({ vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: additive ? AdditiveBlending : NoBlending, transparent: additive });
    const mesh = new Mesh(triangle, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }
}

const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const target = (w: number, h: number) => new WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });

/** Shake, flash and other one-shot camera feedback that the final pass renders. */
export interface PipelineFx {
  /** 0…1, decays by itself. */
  punch: number;
  /** Lidar emitter (the drone), world space. */
  scan: Vector3;
}

class Renderer {
  private scene!: WebGLRenderTarget;
  private smoke!: WebGLRenderTarget;
  private comp!: WebGLRenderTarget;
  private rays!: WebGLRenderTarget;
  private smokeSoft!: WebGLRenderTarget;
  private raysSoft!: WebGLRenderTarget;
  private mips: WebGLRenderTarget[] = [];
  private size = new Vector2(0, 0);
  private readonly v = new Vector3();
  private readonly v4 = new Vector4();
  private readonly black = new Color(0);
  private readonly composite: Pass;
  private readonly raysPass: Pass;
  private readonly smooth: Pass;
  private readonly down: Pass;
  private readonly up: Pass;
  private readonly final: Pass;

  constructor(private readonly world: World, private readonly q: Quality, private readonly volume: ReturnType<typeof volumeUniforms>, private readonly fx: PipelineFx) {
    const u = world.uniforms;
    this.composite = new Pass(COMPOSITE, {
      tScene: { value: null }, tSmoke: { value: null }, tDepth: { value: null }, uNoise: u.uNoise, uSmokeRes: { value: new Vector2() }, uTime: u.uTime, uAspect: { value: 1 }, uShimmer: { value: 1 },
      uHeat: { value: Array.from({ length: MAX_FRONTS }, () => new Vector4()) }, uNearFar: volume.uNearFar,
    });
    this.raysPass = new Pass(RAYS, { tColor: { value: null }, tDepth: { value: null }, uSun: { value: new Vector3() } });
    this.smooth = new Pass(SMOOTH, { tColor: { value: null }, tDepth: { value: null }, uPx: { value: new Vector2() }, uNearFar: volume.uNearFar });
    this.down = new Pass(DOWN, { tColor: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } });
    this.up = new Pass(UP, { tColor: { value: null }, uPx: { value: new Vector2() }, uGain: { value: 1 } }, true);
    this.final = new Pass(FINAL, {
      tColor: { value: null }, tBloom: { value: null }, tRays: { value: null }, tDepth: { value: null }, uTime: u.uTime, uExposure: { value: world.atmosphere.exposure }, uVision: u.uVision, uAspect: { value: 1 }, uFxaa: { value: q.msaa ? 0 : 1 },
      uPunch: { value: 0 }, uPx: { value: new Vector2() }, uInvView: { value: null }, uInvProj: { value: null }, uCam: { value: new Vector3() }, uScan: { value: fx.scan }, uElev: { value: new Vector2(-70, 330) }, uNearFar: volume.uNearFar,
    });
  }

  private resize(w: number, h: number) {
    if (this.size.x === w && this.size.y === h) return;
    this.disposeTargets();
    this.size.set(w, h);
    this.scene = new WebGLRenderTarget(w, h, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, samples: this.q.msaa });
    this.scene.depthTexture = new DepthTexture(w, h, UnsignedIntType);
    this.scene.depthTexture.minFilter = this.scene.depthTexture.magFilter = NearestFilter;
    this.smoke = target(Math.round(w * this.q.smokeScale), Math.round(h * this.q.smokeScale));
    this.comp = target(w, h);
    this.smokeSoft = target(this.smoke.width, this.smoke.height);
    this.rays = target(Math.round(w / 4), Math.round(h / 4));
    this.raysSoft = target(this.rays.width, this.rays.height);
    let mw = w >> 1, mh = h >> 1;
    for (let i = 0; i < this.q.bloomLevels && mw > 4 && mh > 4; i++, mw >>= 1, mh >>= 1) this.mips.push(target(mw, mh));
  }

  private filter(gl: WebGLRenderer, from: WebGLRenderTarget, to: WebGLRenderTarget) {
    const s = this.smooth.material.uniforms;
    s.tColor.value = from.texture;
    s.tDepth.value = this.scene.depthTexture;
    s.uPx.value.set(1 / from.width, 1 / from.height);
    this.draw(gl, this.smooth, to);
  }

  private draw(gl: WebGLRenderer, pass: Pass, out: WebGLRenderTarget | null) {
    gl.setRenderTarget(out);
    gl.render(pass.scene, flat);
  }

  render(gl: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, cssW: number, cssH: number, scale: number) {
    const ratio = Math.min(gl.getPixelRatio(), this.q.dpr) * scale;
    // Even sizes keep the bloom chain aligned.
    this.resize(Math.max(64, Math.round((cssW * ratio) / 4) * 4), Math.max(64, Math.round((cssH * ratio) / 4) * 4));
    const { world, volume, size } = this;
    const vision = world.uniforms.uVision.value as number;
    const auto = gl.autoClear;
    gl.autoClear = true;

    gl.setRenderTarget(this.scene);
    gl.setClearColor(this.black, 1);
    gl.render(scene, camera);

    volume.uNearFar.value.set(camera.near, camera.far);
    volume.uDepth.value = this.scene.depthTexture;
    volume.uRes.value.set(1 / this.smoke.width, 1 / this.smoke.height);
    gl.setRenderTarget(this.smoke);
    gl.setClearColor(this.black, 0);
    if (vision < 1.5 && world.volumes.children.length) gl.render(world.volumes, camera);
    else gl.clear();
    this.filter(gl, this.smoke, this.smokeSoft);

    const aspect = size.x / size.y, c = this.composite.material.uniforms;
    c.tScene.value = this.scene.texture;
    c.tSmoke.value = this.smokeSoft.texture;
    c.tDepth.value = this.scene.depthTexture;
    c.uSmokeRes.value.set(this.smoke.width, this.smoke.height);
    c.uAspect.value = aspect;
    c.uShimmer.value = vision > 1.5 ? 0 : 1;
    this.projectHeat(camera, c.uHeat.value as Vector4[]);
    this.draw(gl, this.composite, this.comp);

    const f = this.final.material.uniforms;
    if (this.q.godrays && vision < 0.5) {
      const r = this.raysPass.material.uniforms, sun = this.v.copy(world.atmosphere.sunDir);
      const facing = sun.dot(camera.getWorldDirection(new Vector3()));
      sun.multiplyScalar(5000).add(camera.position).project(camera);
      const off = Math.max(Math.abs(sun.x), Math.abs(sun.y));
      const vis = facing > 0 ? Math.max(0, 1 - Math.max(0, off - 0.9) / 0.9) : 0;
      r.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5, vis * 0.5);
      r.tColor.value = this.comp.texture;
      r.tDepth.value = this.scene.depthTexture;
      if (vis > 0) {
        this.draw(gl, this.raysPass, this.rays);
        this.filter(gl, this.rays, this.raysSoft);
      } else {
        gl.setRenderTarget(this.raysSoft);
        gl.clear();
      }
    }

    if (vision < 1.5) {
      const d = this.down.material.uniforms, u = this.up.material.uniforms;
      let src = this.comp;
      this.mips.forEach((m, i) => {
        d.tColor.value = src.texture;
        d.uPx.value.set(1 / src.width, 1 / src.height);
        d.uFirst.value = i === 0 ? 1 : 0;
        this.draw(gl, this.down, m);
        src = m;
      });
      gl.autoClear = false;
      for (let i = this.mips.length - 1; i > 0; i--) {
        const m = this.mips[i];
        u.tColor.value = m.texture;
        u.uPx.value.set(1 / m.width, 1 / m.height);
        u.uGain.value = 0.82;
        this.draw(gl, this.up, this.mips[i - 1]);
      }
      gl.autoClear = true;
    }

    f.tColor.value = this.comp.texture;
    f.tBloom.value = this.mips[0].texture;
    f.tRays.value = this.raysSoft.texture;
    f.tDepth.value = this.scene.depthTexture;
    f.uAspect.value = aspect;
    f.uPx.value.set(1 / size.x, 1 / size.y);
    f.uInvView.value = camera.matrixWorld;
    f.uInvProj.value = camera.projectionMatrixInverse;
    f.uCam.value.copy(camera.position);
    f.uPunch.value = this.fx.punch;
    if (world.real) f.uElev.value.x = world.field.at(0, 0) - 110;
    this.draw(gl, this.final, null);
    if (world.overlay.children.length) {
      gl.autoClear = false;
      gl.render(world.overlay, camera);
    }
    gl.autoClear = auto;
  }

  /** Fire fronts in screen space, for the shimmer. */
  private projectHeat(camera: PerspectiveCamera, out: Vector4[]) {
    const fronts = this.world.uniforms.uFronts.value as Vector4[];
    for (let i = 0; i < MAX_FRONTS; i++) {
      out[i].w = 0;
      if (fronts[i].w <= 0.02) continue;
      const p = this.v4.set(fronts[i].x, fronts[i].y, fronts[i].z, 1).applyMatrix4(camera.matrixWorldInverse);
      if (p.z > -40) continue;
      const depth = -p.z, r = ((this.world.sim.fronts[i]?.radius ?? 80) * 1.5) / (depth * Math.tan((camera.fov * Math.PI) / 360) * 2);
      p.applyMatrix4(camera.projectionMatrix);
      out[i].set((p.x / p.w) * 0.5 + 0.5, (p.y / p.w) * 0.5 + 0.5, Math.max(0.02, r), Math.min(1, fronts[i].w * 1.4) * Math.min(1, 900 / depth));
    }
  }

  private disposeTargets() {
    if (!this.scene) return;
    this.scene.depthTexture?.dispose();
    for (const t of [this.scene, this.smoke, this.smokeSoft, this.comp, this.rays, this.raysSoft, ...this.mips]) t.dispose();
    this.mips = [];
  }

  dispose() {
    this.disposeTargets();
    for (const p of [this.composite, this.raysPass, this.smooth, this.down, this.up, this.final]) p.material.dispose();
  }
}

/** Frame-time targets (ms). Above SLOW the picture gets cheaper; well below FAST it earns resolution back. */
const SLOW = 21, FAST = 14.5;

/**
 * Replaces R3F's default render with the HDR pipeline and keeps it on budget:
 * internal resolution flexes first (70–100%), and in AUTO a tier that still can't
 * keep up steps down.
 */
export function Pipeline({ volume, fx, govern = true }: { volume: ReturnType<typeof volumeUniforms>; fx: PipelineFx; govern?: boolean }) {
  const world = useWorld();
  const { gl, scene, camera, size } = useThree();
  const pipeline = useMemo(() => new Renderer(world, world.quality, volume, fx), [world, volume, fx]);
  useEffect(() => () => pipeline.dispose(), [pipeline]);
  const g = useRef({ scale: 1, avg: 16, n: 0, floor: 0 });

  useFrame((_, dt) => {
    fx.punch = Math.max(0, fx.punch - dt * 2.4);
    const s = g.current;
    if (govern) {
      const ms = dt * 1000;
      // Ignore hitches (tab switches, shader compiles); they say nothing about steady cost.
      if (ms < 250) {
        s.avg += (ms - s.avg) * 0.05;
        if (++s.n > 50) {
          if (s.avg > SLOW) {
            if (s.scale > 0.7) s.scale = Math.max(0.7, s.scale * Math.min(0.94, Math.sqrt(SLOW / s.avg)));
            else if (useQuality.getState().mode === 'auto' && ++s.floor >= 2) useQuality.getState().stepDown();
            s.n = 0;
          } else {
            s.floor = 0;
            if (s.avg < FAST && s.scale < 1) s.scale = Math.min(1, s.scale * 1.04);
            s.n = 20;
          }
        }
      }
    }
    pipeline.render(gl, scene, camera as PerspectiveCamera, size.width, size.height, s.scale);
  }, 1);
  return null;
}
