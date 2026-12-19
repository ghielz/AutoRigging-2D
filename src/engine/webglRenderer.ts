import { RigMesh, Vec2 } from '../types/rig';

const VERT_SRC = `
attribute vec2 a_pos;
attribute vec2 a_uv;
uniform vec2 u_resolution;
uniform vec2 u_offset;
uniform float u_scale;
varying vec2 v_uv;

void main() {
  vec2 screenPos = a_pos * u_scale + u_offset;
  vec2 zeroToOne = screenPos / u_resolution;
  vec2 clip = zeroToOne * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
}
`;

const FRAG_SRC = `
precision mediump float;
uniform sampler2D u_tex;
uniform vec4 u_tint;
uniform float u_tintMix;
varying vec2 v_uv;

void main() {
  vec4 texel = texture2D(u_tex, v_uv);
  vec3 col = mix(texel.rgb, u_tint.rgb, u_tintMix);
  gl_FragColor = vec4(col, texel.a * u_tint.a);
}
`;

export interface RenderPassOptions {
  clear?: boolean;
  tint?: [number, number, number, number];
  tintMix?: number;
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL shader creation failed');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL shader error: ${log}`);
  }
  return shader;
}

/**
 * GPU-accelerated WebGL 2D textured triangle renderer with multi-pass Onion Skinning tint support.
 */
export class WebGLMeshRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vbo: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;
  private aPosLoc = -1;
  private aUvLoc = -1;
  private uResLoc: WebGLUniformLocation | null = null;
  private uOffsetLoc: WebGLUniformLocation | null = null;
  private uScaleLoc: WebGLUniformLocation | null = null;
  private uTexLoc: WebGLUniformLocation | null = null;
  private uTintLoc: WebGLUniformLocation | null = null;
  private uTintMixLoc: WebGLUniformLocation | null = null;
  private vertexBufferData = new Float32Array(0);
  private textureSource: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = false) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer,
    });
    if (!gl) return;

    this.gl = gl;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.gl = null;
      return;
    }

    this.program = prog;
    this.aPosLoc = gl.getAttribLocation(prog, 'a_pos');
    this.aUvLoc = gl.getAttribLocation(prog, 'a_uv');
    this.uResLoc = gl.getUniformLocation(prog, 'u_resolution');
    this.uOffsetLoc = gl.getUniformLocation(prog, 'u_offset');
    this.uScaleLoc = gl.getUniformLocation(prog, 'u_scale');
    this.uTexLoc = gl.getUniformLocation(prog, 'u_tex');
    this.uTintLoc = gl.getUniformLocation(prog, 'u_tint');
    this.uTintMixLoc = gl.getUniformLocation(prog, 'u_tintMix');

    this.vbo = gl.createBuffer();
    this.texture = gl.createTexture();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  get isWebGLReady(): boolean {
    return this.gl !== null && this.program !== null;
  }

  uploadTexture(sourceCanvas: HTMLCanvasElement): void {
    this.textureSource = sourceCanvas;
    const gl = this.gl;
    if (!gl || !this.texture) return;

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
  }

  clear(): void {
    const gl = this.gl;
    if (gl) {
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else {
      const ctx = this.canvas.getContext('2d');
      ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  render(
    mesh: RigMesh,
    deformedVerts: Vec2[],
    offsetX: number,
    offsetY: number,
    scale: number,
    dpr = 1,
    options: RenderPassOptions = {}
  ): void {
    const { clear = true, tint = [1, 1, 1, 1], tintMix = 0 } = options;
    const gl = this.gl;
    if (!gl || !this.program || !this.vbo || !this.texture) {
      this.renderCanvas2DFallback(mesh, deformedVerts, offsetX, offsetY, scale, clear, tint[3]);
      return;
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    if (clear) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    const triCount = Math.floor(mesh.triangles.length / 3);
    if (triCount === 0 || deformedVerts.length === 0) return;

    const neededFloats = triCount * 3 * 4;
    if (this.vertexBufferData.length < neededFloats) {
      this.vertexBufferData = new Float32Array(neededFloats);
    }

    const buf = this.vertexBufferData;
    const tris = mesh.triangles;
    const verts = mesh.vertices;
    let ptr = 0;

    for (let i = 0; i < triCount * 3; i++) {
      const vi = tris[i];
      const dv = deformedVerts[vi];
      const rv = verts[vi];
      buf[ptr++] = dv.x;
      buf[ptr++] = dv.y;
      buf[ptr++] = rv.u;
      buf[ptr++] = rv.v;
    }

    gl.useProgram(this.program);
    gl.uniform2f(this.uResLoc, w, h);
    gl.uniform2f(this.uOffsetLoc, offsetX * dpr, offsetY * dpr);
    gl.uniform1f(this.uScaleLoc, scale * dpr);
    gl.uniform4f(this.uTintLoc, tint[0], tint[1], tint[2], tint[3]);
    gl.uniform1f(this.uTintMixLoc, tintMix);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uTexLoc, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, neededFloats), gl.DYNAMIC_DRAW);

    const stride = 4 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(this.aPosLoc);
    gl.vertexAttribPointer(this.aPosLoc, 2, gl.FLOAT, false, stride, 0);

    gl.enableVertexAttribArray(this.aUvLoc);
    gl.vertexAttribPointer(
      this.aUvLoc,
      2,
      gl.FLOAT,
      false,
      stride,
      2 * Float32Array.BYTES_PER_ELEMENT
    );

    gl.drawArrays(gl.TRIANGLES, 0, triCount * 3);
  }

  private renderCanvas2DFallback(
    mesh: RigMesh,
    deformedVerts: Vec2[],
    offsetX: number,
    offsetY: number,
    scale: number,
    clear: boolean,
    alpha: number
  ): void {
    const ctx = this.canvas.getContext('2d');
    const img = this.textureSource;
    if (!ctx || !img) return;

    if (clear) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    const tris = mesh.triangles;
    const verts = mesh.vertices;

    for (let i = 0; i < tris.length; i += 3) {
      const i0 = tris[i];
      const i1 = tris[i + 1];
      const i2 = tris[i + 2];

      const u0 = verts[i0].x;
      const v0 = verts[i0].y;
      const u1 = verts[i1].x;
      const v1 = verts[i1].y;
      const u2 = verts[i2].x;
      const v2 = verts[i2].y;

      const x0 = deformedVerts[i0].x * scale + offsetX;
      const y0 = deformedVerts[i0].y * scale + offsetY;
      const x1 = deformedVerts[i1].x * scale + offsetX;
      const y1 = deformedVerts[i1].y * scale + offsetY;
      const x2 = deformedVerts[i2].x * scale + offsetX;
      const y2 = deformedVerts[i2].y * scale + offsetY;

      const denom = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
      if (Math.abs(denom) < 1e-4) continue;

      const m11 = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / denom;
      const m12 = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / denom;
      const m21 = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / denom;
      const m22 = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / denom;
      const dx = (x0 * (u1 * v2 - u2 * v1) + x1 * (u2 * v0 - u0 * v2) + x2 * (u0 * v1 - u1 * v0)) / denom;
      const dy = (y0 * (u1 * v2 - u2 * v1) + y1 * (u2 * v0 - u0 * v2) + y2 * (u0 * v1 - u1 * v0)) / denom;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.clip();
      ctx.transform(m11, m12, m21, m22, dx, dy);
      ctx.drawImage(img, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.vbo) gl.deleteBuffer(this.vbo);
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.program) gl.deleteProgram(this.program);
    this.gl = null;
  }
}
