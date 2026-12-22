/** Building blocks for fullscreen post-processing, shared by the tactical and globe pipelines. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, HalfFloatType, type IUniform, LinearFilter, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, Vector2, type WebGLRenderer, WebGLRenderTarget } from 'three';
import { DOWN, FS_VERT, UP } from './pipelineShaders';

const triangle = (() => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
})();
const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

export const hdrTarget = (w: number, h: number) => new WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });

export class Pass {
  private readonly scene = new Scene();
  readonly material: ShaderMaterial;
  constructor(fragmentShader: string, uniforms: Record<string, IUniform>, additive = false) {
    this.material = new ShaderMaterial({ vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: additive ? AdditiveBlending : NoBlending, transparent: additive });
    const mesh = new Mesh(triangle, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }
  draw(gl: WebGLRenderer, out: WebGLRenderTarget | null) {
    gl.setRenderTarget(out);
    gl.render(this.scene, flat);
  }
}

/** Mip-chain bloom: each level half the size of the last, then summed back up. */
export class Bloom {
  private mips: WebGLRenderTarget[] = [];
  private readonly down = new Pass(DOWN, { tColor: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } });
  private readonly up = new Pass(UP, { tColor: { value: null }, uPx: { value: new Vector2() }, uGain: { value: 0.82 } }, true);

  constructor(private readonly levels: number) {}

  resize(w: number, h: number) {
    this.freeTargets();
    let mw = w >> 1, mh = h >> 1;
    for (let i = 0; i < this.levels && mw > 4 && mh > 4; i++, mw >>= 1, mh >>= 1) this.mips.push(hdrTarget(mw, mh));
  }
  get texture() {
    return this.mips[0].texture;
  }
  render(gl: WebGLRenderer, source: WebGLRenderTarget) {
    const d = this.down.material.uniforms, u = this.up.material.uniforms, auto = gl.autoClear;
    let src = source;
    this.mips.forEach((m, i) => {
      d.tColor.value = src.texture;
      d.uPx.value.set(1 / src.width, 1 / src.height);
      d.uFirst.value = i === 0 ? 1 : 0;
      this.down.draw(gl, m);
      src = m;
    });
    gl.autoClear = false;
    for (let i = this.mips.length - 1; i > 0; i--) {
      const m = this.mips[i];
      u.tColor.value = m.texture;
      u.uPx.value.set(1 / m.width, 1 / m.height);
      this.up.draw(gl, this.mips[i - 1]);
    }
    gl.autoClear = auto;
  }
  private freeTargets() {
    for (const m of this.mips) m.dispose();
    this.mips = [];
  }
  dispose() {
    this.freeTargets();
    this.down.material.dispose();
    this.up.material.dispose();
  }
}
