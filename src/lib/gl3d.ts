import { boundsRadius, Quad } from './blockModel';

/**
 * Минимальный WebGL-просмотрщик: ортографическая камера, вращение мышью, текстуры без сглаживания
 * (nearest — пиксели остаются чёткими, как в игре), отсечение прозрачных пикселей.
 */
export interface TexData { w: number; h: number; data: Uint8ClampedArray }

const VS = `
attribute vec3 a_pos; attribute vec2 a_uv; attribute vec3 a_col;
uniform mat4 u_mvp; uniform vec2 u_uvScale;
varying vec2 v_uv; varying vec3 v_col;
void main() { v_uv = a_uv * u_uvScale; v_col = a_col; gl_Position = u_mvp * vec4(a_pos, 1.0); }`;
const FS = `
precision mediump float;
uniform sampler2D u_tex; varying vec2 v_uv; varying vec3 v_col;
void main() {
  vec4 c = texture2D(u_tex, v_uv);
  if (c.a < 0.02) discard;
  gl_FragColor = vec4(c.rgb * v_col, c.a);
}`;

type Mat = number[];
const mul = (a: Mat, b: Mat): Mat => {
  const o = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return o;
};
const rotX = (r: number): Mat => { const c = Math.cos(r), s = Math.sin(r); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
const rotY = (r: number): Mat => { const c = Math.cos(r), s = Math.sin(r); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
const ortho = (hw: number, hh: number, depth: number): Mat => [1 / hw, 0, 0, 0, 0, 1 / hh, 0, 0, 0, 0, -1 / depth, 0, 0, 0, 0, 1];

interface Group { tex: string; buf: WebGLBuffer; count: number }

export class Viewer3D {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private groups: Group[] = [];
  private textures = new Map<string, { t: WebGLTexture; w: number; h: number }>();
  private radius = 1;
  yaw = -0.7; pitch = 0.5; zoom = 1; spin = true;
  private raf = 0;
  private last = 0;
  private dragging = false;
  private cleanup: (() => void)[] = [];
  private loc: Record<string, number | WebGLUniformLocation | null> = {};

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
    if (!gl) throw new Error('webgl');
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
    this.prog = prog;
    gl.useProgram(prog);
    for (const a of ['a_pos', 'a_uv', 'a_col']) this.loc[a] = gl.getAttribLocation(prog, a);
    for (const u of ['u_mvp', 'u_uvScale', 'u_tex']) this.loc[u] = gl.getUniformLocation(prog, u);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    // вращение мышью / пальцем
    let lx = 0, ly = 0;
    const down = (e: PointerEvent) => { this.dragging = true; this.spin = false; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.yaw += (e.clientX - lx) * 0.012;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + (e.clientY - ly) * 0.012));
      lx = e.clientX; ly = e.clientY;
      this.draw();
    };
    const up = () => { this.dragging = false; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); this.zoom = Math.max(0.5, Math.min(3, this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); this.draw(); };
    const dbl = () => { this.yaw = -0.7; this.pitch = 0.5; this.zoom = 1; this.spin = true; };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('dblclick', dbl);
    this.cleanup.push(() => {
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel); canvas.removeEventListener('dblclick', dbl);
    });
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      if (this.spin && !this.dragging) { this.yaw += Math.min(0.1, (t - this.last) / 1000) * 0.6; }
      this.last = t;
      if (this.spin || this.dragging || this.dirty) { this.dirty = false; this.draw(); }
    };
    this.raf = requestAnimationFrame(loop);
  }

  private dirty = true;

  /** Заменить геометрию. Текстуры загружаются отдельно (setTexture) по id из Quad.tex */
  setQuads(quads: Quad[]) {
    const gl = this.gl;
    for (const g of this.groups) gl.deleteBuffer(g.buf);
    this.groups = [];
    this.radius = boundsRadius(quads);
    const byTex = new Map<string, Quad[]>();
    for (const q of quads) (byTex.get(q.tex) ?? byTex.set(q.tex, []).get(q.tex)!).push(q);
    for (const [tex, qs] of byTex) {
      const f = new Float32Array(qs.length * 6 * 8);
      let o = 0;
      for (const q of qs) {
        const col = q.tint ?? [1, 1, 1];
        for (const i of [0, 1, 2, 0, 2, 3]) {
          f[o++] = q.p[i][0]; f[o++] = q.p[i][1]; f[o++] = q.p[i][2];
          f[o++] = q.uv[i][0]; f[o++] = q.uv[i][1];
          f[o++] = col[0] * q.shade; f[o++] = col[1] * q.shade; f[o++] = col[2] * q.shade;
        }
      }
      const buf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, f, gl.STATIC_DRAW);
      this.groups.push({ tex, buf, count: qs.length * 6 });
    }
    this.dirty = true;
  }

  setTexture(id: string, img: TexData) {
    const gl = this.gl;
    let t = this.textures.get(id);
    if (!t) { t = { t: gl.createTexture()!, w: img.w, h: img.h }; this.textures.set(id, t); }
    t.w = img.w; t.h = img.h;
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.w, img.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.dirty = true;
  }

  private draw() {
    const gl = this.gl, c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const half = (this.radius * 1.08) / this.zoom;
    const aspect = w / h;
    const mvp = mul(ortho(half * Math.max(1, aspect), half * Math.max(1, 1 / aspect), this.radius * 4), mul(rotX(this.pitch), rotY(this.yaw)));
    gl.uniformMatrix4fv(this.loc.u_mvp as WebGLUniformLocation, false, new Float32Array(mvp));
    gl.uniform1i(this.loc.u_tex as WebGLUniformLocation, 0);
    for (const g of this.groups) {
      const t = this.textures.get(g.tex);
      if (!t) continue;
      gl.bindTexture(gl.TEXTURE_2D, t.t);
      // у анимированных текстур (лента кадров) показываем первый кадр
      gl.uniform2f(this.loc.u_uvScale as WebGLUniformLocation, 1, t.h > t.w ? t.w / t.h : 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
      const pos = this.loc.a_pos as number, uv = this.loc.a_uv as number, col = this.loc.a_col as number;
      gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(uv); gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(col); gl.vertexAttribPointer(col, 3, gl.FLOAT, false, 32, 20);
      gl.drawArrays(gl.TRIANGLES, 0, g.count);
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    const gl = this.gl;
    for (const g of this.groups) gl.deleteBuffer(g.buf);
    for (const t of this.textures.values()) gl.deleteTexture(t.t);
    gl.deleteProgram(this.prog);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
