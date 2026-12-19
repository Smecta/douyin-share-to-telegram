// WebGL 流动光斑背景 — 原生 WebGL，无第三方依赖，打包进 popup.js。
//
// 关键点：liquid-glass 的折射层通过 dom-snapshot 的 ctx.drawImage(canvas) 把背景
// 画进纹理。WebGL canvas 默认 preserveDrawingBuffer=false，drawImage 会拿到空白，
// 所以这里必须显式开启 preserveDrawingBuffer:true，玻璃才能折射到动态背景。

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform vec3 uBase, uC1, uC2, uC3;
uniform float uGlow;
uniform float uSubtract; // 1 = 浅色减色模型（白底显出品牌色），0 = 深色加法发光

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.0; a *= 0.5; }
  return v;
}
float glowAt(vec2 uv, vec2 c, float k){
  float d = distance(uv, c);
  return exp(-d * d * k);
}
void main(){
  vec2 uv = vUv;
  float t = uTime * 0.055;
  float n = fbm(uv * 2.1 + vec2(t * 0.5, -t * 0.4));
  // 三团缓慢漂移的品牌光斑：抖音粉 / 紫 / 青
  float g1 = glowAt(uv, vec2(0.12 + 0.10 * sin(t),        0.92 + 0.08 * cos(t * 0.7)), 5.2);
  float g2 = glowAt(uv, vec2(0.95 + 0.10 * cos(t * 0.8),  0.15 + 0.08 * sin(t * 0.6)), 6.0);
  float g3 = glowAt(uv, vec2(1.05 + 0.12 * sin(t * 0.5),  0.80 + 0.07 * cos(t)),       7.0);
  float wob = 0.82 + 0.30 * n;
  vec3 col = uBase;
  if (uSubtract > 0.5) {
    // 浅色：从白底减去各光斑的补色，得到柔和但可见的粉/紫/青。
    vec3 ink = (1.0 - uC1) * g1 * 0.52
             + (1.0 - uC2) * (g1 * 0.26 + g2 * 0.34)
             + (1.0 - uC3) * g3 * 0.42;
    col -= ink * wob * uGlow * 0.85;
  } else {
    // 深色：加色发光。
    col += uC1 * g1 * 0.52 * wob * uGlow;
    col += uC2 * (g1 * 0.26 + g2 * 0.34) * wob * uGlow;
    col += uC3 * g3 * 0.42 * wob * uGlow;
  }
  col = mix(col, uBase, 0.08 + 0.08 * n);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

type Palette = { base: number[]; c1: number[]; c2: number[]; c3: number[]; glow: number }

const PALETTES: Record<'light' | 'dark', Palette> = {
  light: {
    base: [0.99, 0.985, 0.99],
    c1: [1.0, 0.45, 0.62],
    c2: [0.72, 0.56, 1.0],
    c3: [0.35, 0.88, 0.86],
    glow: 1.0,
  },
  dark: {
    base: [0.075, 0.055, 0.105],
    c1: [0.99, 0.17, 0.33],
    c2: [0.66, 0.33, 0.97],
    c3: [0.145, 0.956, 0.933],
    glow: 1.0,
  },
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, src)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

export type AppTheme = 'light' | 'dark'

export type WebGLBackground = {
  setTheme: (theme: AppTheme) => void
  dispose: () => void
}

/** 挂一个全屏 WebGL 流动光斑背景。主题由外部控制，可与 CSS 主题同步切换。
 *  WebGL 不可用时静默降级（保留 CSS 背景），返回的对象方法均为空操作。 */
export function mountWebGLBackground(canvas: HTMLCanvasElement, initialTheme: AppTheme): WebGLBackground {
  const noop: WebGLBackground = { setTheme: () => {}, dispose: () => {} }
  let gl: WebGLRenderingContext | null = null
  try {
    gl = canvas.getContext('webgl', {
      preserveDrawingBuffer: true, // 让 dom-snapshot 的 drawImage 能读到画面
      antialias: true,
      alpha: false,
      powerPreference: 'low-power',
    }) as WebGLRenderingContext | null
  } catch {
    gl = null
  }
  if (!gl) return noop

  const vs = compile(gl, gl.VERTEX_SHADER, VERT)
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
  const program = gl.createProgram()
  if (!vs || !fs || !program) return noop
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return noop
  gl.useProgram(program)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const aPos = gl.getAttribLocation(program, 'aPos')
  gl.enableVertexAttribArray(aPos)
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

  const uTime = gl.getUniformLocation(program, 'uTime')
  const uBase = gl.getUniformLocation(program, 'uBase')
  const uC1 = gl.getUniformLocation(program, 'uC1')
  const uC2 = gl.getUniformLocation(program, 'uC2')
  const uC3 = gl.getUniformLocation(program, 'uC3')
  const uGlow = gl.getUniformLocation(program, 'uGlow')
  const uSubtract = gl.getUniformLocation(program, 'uSubtract')

  let theme: AppTheme = initialTheme
  const applyPalette = () => {
    const dark = theme === 'dark'
    const p = PALETTES[theme]
    gl!.uniform3fv(uBase, p.base)
    gl!.uniform3fv(uC1, p.c1)
    gl!.uniform3fv(uC2, p.c2)
    gl!.uniform3fv(uC3, p.c3)
    gl!.uniform1f(uGlow, p.glow)
    gl!.uniform1f(uSubtract, dark ? 0 : 1)
  }
  applyPalette()

  const resize = () => {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2)
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl!.viewport(0, 0, canvas.width, canvas.height)
  }
  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)

  let raf = 0
  let time = 0
  const frame = () => {
    time += 0.016
    gl!.uniform1f(uTime, time)
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4)
    raf = requestAnimationFrame(frame)
  }
  frame()

  return {
    setTheme: (next: AppTheme) => {
      if (next === theme) return
      theme = next
      applyPalette()
    },
    dispose: () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      gl!.deleteBuffer(buffer)
      gl!.deleteProgram(program)
      gl!.deleteShader(vs)
      gl!.deleteShader(fs)
    },
  }
}
