import { viewport } from '../lib/viewport.ts'
import { type KoiMesh, KoiSchool, VERTEX_FLOATS } from './koi.ts'
import { coverRect } from './scene.ts'
import { KOI_VERTEX_SHADER, VERTEX_SHADER, fragmentShader, koiFragmentShader, rippleLife } from './shaders.ts'
import type { Veil } from './veils.ts'

export type WaterStatus = 'loading' | 'ready' | 'unsupported'

export interface WaterImages {
  /** The dusk painting (shown first) and the water mask. */
  dusk: string
  mask: string
  /** The same scene later in the evening; loaded once dusk is showing. */
  late: string
  night: string
  /** The koi's paintings (art/painter.js): the red-and-white one, then the golden one. Loaded alongside dusk. */
  koi: readonly [string, string]
}

export interface WaterOptions {
  images: WaterImages
  enabled: boolean
  motion: boolean
  /** How far into the evening the scene starts: 0 dusk, 1 late dusk, 2 night. */
  sky?: number
  onStatus: (status: WaterStatus) => void
}

interface Ripple {
  x: number
  y: number
  born: number
  strength: number
}

type GL = WebGLRenderingContext | WebGL2RenderingContext
type Painting = 'dusk' | 'late' | 'night'
interface KoiLayer {
  framebuffer: WebGLFramebuffer
  texture: WebGLTexture
  width: number
  height: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const seconds = () => performance.now() / 1000

const MAX_DPR = 1.5
const MAX_PIXELS = 3_200_000
const TRAIL_SPACING = 13 // CSS px between trail ripples at a gentle pace: close, so a sweep leaves a dense trail
const TRAIL_MIN = 0.32
const TRAIL_MAX = 0.8
const CLICK_STRENGTH = 1.35
/** Strength of the trail left at a given pointer speed (CSS px per second). */
const trailStrength = (speed: number) => clamp(TRAIL_MIN + speed / 2600, TRAIL_MIN, TRAIL_MAX)
/** A resting pointer keeps sending rings at about 80% of the strength of one moving at an easy pace. */
const RESTING_STRENGTH = 0.8 * trailStrength(500)
/** Seconds between resting rings: one every 0.3 to 0.4 s, never quite regular. */
const restingInterval = () => 0.3 + Math.random() * 0.1
const POINTER_RADIUS = 44
const CALM_FPS = 60
const IDLE_FPS = 30
/** The resolution of the layer the koi swim in under the surface, relative to the canvas: a little soft, as under water. */
const KOI_LAYER = 0.6
/** Texture units: the koi layer as the water samples it, and a koi's painting as its mesh does. */
const KOI_LAYER_UNIT = 4
const KOI_ATLAS_UNIT = 5

const UNIFORMS = [
  'uSceneA',
  'uSceneB',
  'uMix',
  'uMask',
  'uResolution',
  'uPixelRatio',
  'uCover',
  'uTime',
  'uRipples',
  'uRippleCount',
  'uPointer',
  'uAmbient',
  'uNight',
  'uKoi',
  'uKoiOn',
] as const
type UniformName = (typeof UNIFORMS)[number]
const KOI_UNIFORMS = ['uCss', 'uAtlas', 'uMode', 'uNight', 'uWaterline', 'uVeils', 'uVeilCount'] as const
type KoiUniformName = (typeof KOI_UNIFORMS)[number]

function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.decoding = 'async'
  img.src = src
  return img.decode().then(() => img)
}

/**
 * Full-screen WebGL water. Owns its canvas (created here so React strict-mode
 * remounts always get a fresh context) and listens to pointer events on the
 * window, so the page content above it stays fully interactive.
 *
 * Nothing is drawn unless something changes: ripples, the pointer, the time
 * of evening (as the page scrolls), a resize. Then the water sleeps. The koi
 * (koi.ts) are drawn here too, in the same frames: while they swim and nothing
 * else moves, the water runs at 30 frames a second.
 */
export class WaterRenderer {
  /** Returns null when WebGL is unavailable or would run in slow software mode. */
  static create(container: HTMLElement, options: WaterOptions): WaterRenderer | null {
    const canvas = document.createElement('canvas')
    canvas.className = 'scene__canvas'
    canvas.setAttribute('aria-hidden', 'true')
    const attrs: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: true,
    }
    const gl = (canvas.getContext('webgl2', attrs) ?? canvas.getContext('webgl', attrs)) as GL | null
    if (!gl) return null
    container.appendChild(canvas)
    try {
      return new WaterRenderer(canvas, gl, options)
    } catch (error) {
      console.warn('Water effect unavailable:', error)
      canvas.remove()
      return null
    }
  }

  private readonly canvas: HTMLCanvasElement
  private readonly gl: GL
  private readonly isWebGL2: boolean
  private readonly maxRipples: number
  private readonly maxVeils: number
  private readonly onStatus: (status: WaterStatus) => void
  private readonly resizeObserver: ResizeObserver
  private readonly rippleData: Float32Array
  private readonly urls: WaterImages

  private program: WebGLProgram | null = null
  private buffer: WebGLBuffer | null = null
  private images: Partial<Record<Painting | 'mask', HTMLImageElement>> = {}
  private textures: Partial<Record<Painting | 'mask', WebGLTexture>> = {}
  private uniforms = {} as Record<UniformName, WebGLUniformLocation | null>
  private koiProgram: WebGLProgram | null = null
  private koiBuffer: WebGLBuffer | null = null
  private koiUniforms = {} as Record<KoiUniformName, WebGLUniformLocation | null>
  private koiImages: HTMLImageElement[] = []
  private koiTextures: WebGLTexture[] = []
  private koiLayer: KoiLayer | null = null
  /** Boxes behind the page's text, where the fish show only faintly (see veils.ts), and those on screen now. */
  private veils: Veil[] = []
  private readonly veilData: Float32Array
  /** The fish, while motion is allowed and their paintings have loaded. */
  private school: KoiSchool | null = null
  /** Time gone by since the fish last moved on (they move with each frame drawn). */
  private koiTime = 0
  /** Where the pointer is for the fish, which notice it whether or not ripples are on. */
  private koiPointer = { x: 0, y: 0, inside: false }
  /** Frames drawn, for tests. */
  private frames = 0

  private enabled: boolean
  private motion: boolean
  private destroyed = false
  private lost = false
  private revealed = false
  /** 0 dusk, 1 late dusk, 2 night. */
  private sky: number

  private cssW = 1
  private cssH = 1
  private pixelRatio = 1

  private raf = 0
  private lastFrame = 0
  private lastDraw = 0
  /** Scene time for the shimmer: it only advances while the water is awake, so nothing jumps when it wakes. */
  private clock = 0

  private ripples: Ripple[] = []
  private lastSpawn: { x: number; y: number; t: number } | null = null
  /** When the next resting ring is due (0 = not scheduled). */
  private nextRest = 0
  /**
   * `clientX/Y` is the last known viewport position; `x/y` the same point in
   * canvas pixels. `inside` means a mouse or pen is over the page, or a finger
   * is down on it.
   */
  private pointer = { clientX: 0, clientY: 0, x: 0, y: 0, inside: false, lastMove: -10, strength: 0 }

  private constructor(canvas: HTMLCanvasElement, gl: GL, options: WaterOptions) {
    this.canvas = canvas
    this.gl = gl
    this.isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext
    this.enabled = options.enabled
    this.motion = options.motion
    this.onStatus = options.onStatus
    this.urls = options.images
    this.sky = clamp(options.sky ?? 0, 0, 2)

    const vectors = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number
    this.maxRipples = clamp(vectors - 16, 8, 64)
    this.rippleData = new Float32Array(this.maxRipples * 4)
    this.maxVeils = clamp(vectors - 8, 4, 32)
    this.veilData = new Float32Array(this.maxVeils * 4)

    this.initGL()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    this.resize()
    this.bindEvents()
    void this.load()
    // for tests and debugging: where the fish are, how many frames have been drawn, how many ripples are running
    Object.defineProperty(canvas, 'koi', { value: () => ({ fish: this.school?.snapshot() ?? [], frames: this.frames, ripples: this.ripples.length }) })
  }

  // ------------------------------------------------------------------ public

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return
    this.enabled = enabled
    if (!enabled) {
      this.ripples = []
      this.lastSpawn = null
      this.nextRest = 0
    }
    this.requestFrame()
  }

  /** Motion off (reduced motion): no shimmer and no koi; back on, the koi start afresh. */
  setMotion(motion: boolean) {
    if (motion === this.motion) return
    this.motion = motion
    this.school = null
    this.requestFrame()
  }

  /** Where the page's text sits on washes, cards and the nav (measureVeils), for the koi to show faintly behind. */
  setVeils(veils: Veil[]) {
    this.veils = veils
  }

  /** How far into the evening: 0 dusk, 1 late dusk, 2 night. Redraws once if it changed. */
  setSky(sky: number) {
    const next = clamp(sky, 0, 2)
    if (Math.abs(next - this.sky) < 0.002) return
    this.sky = next
    this.requestFrame()
  }

  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver.disconnect()
    this.unbindEvents()
    this.releaseGL()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
    this.canvas.remove()
  }

  // ------------------------------------------------------------------ setup

  /** Dusk and the mask first, so the water shows as soon as possible (the koi alongside); the later paintings follow. */
  private async load() {
    void this.loadKoi()
    try {
      const [dusk, mask] = await Promise.all([loadImage(this.urls.dusk), loadImage(this.urls.mask)])
      if (this.destroyed) return
      this.images.dusk = dusk
      this.images.mask = mask
      if (!this.lost) {
        this.uploadTextures()
        this.requestFrame()
      }
    } catch (error) {
      if (this.destroyed) return
      console.warn('Water effect could not load its images:', error)
      this.onStatus('unsupported')
      return
    }
    for (const name of ['late', 'night'] as const) {
      try {
        const img = await loadImage(this.urls[name])
        if (this.destroyed) return
        this.images[name] = img
        if (!this.lost) {
          this.uploadTextures([name])
          this.requestFrame()
        }
      } catch (error) {
        // without it the scene simply stays at the latest painting that did load
        console.warn(`Water effect could not load the ${name} painting:`, error)
      }
    }
  }

  /** The koi's paintings. Without them the water simply has no fish. */
  private async loadKoi() {
    try {
      const images = await Promise.all(this.urls.koi.map(loadImage))
      if (this.destroyed) return
      this.koiImages = images
      if (!this.lost) {
        this.uploadKoi()
        this.requestFrame()
      }
    } catch (error) {
      if (!this.destroyed) console.warn('The koi could not load their paintings:', error)
    }
  }

  private link(vertex: string, fragment: string, attributes: string[]): WebGLProgram {
    const gl = this.gl
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('could not create shader')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(shader)
        gl.deleteShader(shader)
        throw new Error(`shader compile failed: ${log}`)
      }
      return shader
    }
    const vs = compile(gl.VERTEX_SHADER, vertex)
    const fs = compile(gl.FRAGMENT_SHADER, fragment)
    const program = gl.createProgram()
    if (!program) throw new Error('could not create program')
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name))
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`program link failed: ${gl.getProgramInfoLog(program)}`)
    }
    return program
  }

  private initGL() {
    const gl = this.gl
    const koi = this.link(KOI_VERTEX_SHADER, koiFragmentShader(this.maxVeils), ['aPos', 'aUV', 'aAlpha'])
    this.koiProgram = koi
    gl.useProgram(koi)
    for (const name of KOI_UNIFORMS) this.koiUniforms[name] = gl.getUniformLocation(koi, name)
    gl.uniform1i(this.koiUniforms.uAtlas, KOI_ATLAS_UNIT)
    this.koiBuffer = gl.createBuffer()

    const program = this.link(VERTEX_SHADER, fragmentShader(this.maxRipples), ['aPosition'])
    this.program = program
    gl.useProgram(program)
    for (const name of UNIFORMS) this.uniforms[name] = gl.getUniformLocation(program, name)

    // one triangle that covers the whole viewport
    this.buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    gl.uniform1i(this.uniforms.uSceneA, 0)
    gl.uniform1i(this.uniforms.uSceneB, 1)
    gl.uniform1i(this.uniforms.uMask, 2)
    gl.uniform1i(this.uniforms.uKoi, KOI_LAYER_UNIT)
  }

  /** Uploads the named images (all loaded ones by default), replacing any earlier textures for them. */
  private uploadTextures(names: (Painting | 'mask')[] = ['dusk', 'late', 'night', 'mask']) {
    const gl = this.gl
    for (const name of names) {
      const img = this.images[name]
      if (!img) continue
      const old = this.textures[name]
      if (old) gl.deleteTexture(old)
      const tex = gl.createTexture()
      if (!tex) throw new Error('could not create texture')
      // WebGL1 can only mipmap power-of-two textures, and the paintings are 2560 x 1600
      const mipmap = name !== 'mask' && this.isWebGL2
      gl.activeTexture(gl.TEXTURE3) // a spare unit, so uploading never disturbs what a draw has bound
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
      if (mipmap) gl.generateMipmap(gl.TEXTURE_2D)
      this.textures[name] = tex
    }
  }

  /** The koi's paintings, premultiplied (so their soft edges filter cleanly) and mipmapped (they're often drawn small). */
  private uploadKoi() {
    const gl = this.gl
    for (const t of this.koiTextures) gl.deleteTexture(t)
    this.koiTextures = this.koiImages.map((img) => {
      const tex = gl.createTexture()
      if (!tex) throw new Error('could not create texture')
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.generateMipmap(gl.TEXTURE_2D) // the paintings are 1024 x 1024, so this works in WebGL1 too
      return tex
    })
  }

  /** The layer the koi swim in under the surface, (re)made to match the canvas. */
  private ensureKoiLayer(): KoiLayer | null {
    const gl = this.gl
    const width = Math.max(1, Math.round(this.canvas.width * KOI_LAYER))
    const height = Math.max(1, Math.round(this.canvas.height * KOI_LAYER))
    let layer = this.koiLayer
    if (layer && layer.width === width && layer.height === height) return layer
    if (!layer) {
      const framebuffer = gl.createFramebuffer()
      const texture = gl.createTexture()
      if (!framebuffer || !texture) return null
      layer = { framebuffer, texture, width: 0, height: 0 }
      this.koiLayer = layer
    }
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, layer.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layer.texture, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    layer.width = width
    layer.height = height
    return ok ? layer : null
  }

  private releaseGL() {
    const gl = this.gl
    for (const t of Object.values(this.textures)) if (t) gl.deleteTexture(t)
    this.textures = {}
    if (this.buffer) gl.deleteBuffer(this.buffer)
    if (this.program) gl.deleteProgram(this.program)
    this.buffer = null
    this.program = null
    for (const t of this.koiTextures) gl.deleteTexture(t)
    this.koiTextures = []
    if (this.koiLayer) {
      gl.deleteFramebuffer(this.koiLayer.framebuffer)
      gl.deleteTexture(this.koiLayer.texture)
    }
    this.koiLayer = null
    if (this.koiBuffer) gl.deleteBuffer(this.koiBuffer)
    if (this.koiProgram) gl.deleteProgram(this.koiProgram)
    this.koiBuffer = null
    this.koiProgram = null
  }

  private resize = () => {
    const rect = this.canvas.getBoundingClientRect()
    const w = Math.max(1, rect.width)
    const h = Math.max(1, rect.height)
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    if (w * h * dpr * dpr > MAX_PIXELS) dpr = Math.sqrt(MAX_PIXELS / (w * h))
    const bw = Math.max(1, Math.round(w * dpr))
    const bh = Math.max(1, Math.round(h * dpr))
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw
      this.canvas.height = bh
    }
    this.cssW = w
    this.cssH = h
    this.pixelRatio = bw / w
    if (this.pointer.inside) this.syncPointer()
    this.requestFrame()
  }

  // ------------------------------------------------------------------ input

  private bindEvents() {
    const passive = { passive: true }
    window.addEventListener('pointermove', this.onPointerMove, passive)
    window.addEventListener('pointerdown', this.onPointerDown, passive)
    window.addEventListener('pointerup', this.onPointerUp, passive)
    window.addEventListener('pointercancel', this.onPointerUp, passive)
    window.addEventListener('touchmove', this.onTouchMove, passive)
    window.addEventListener('touchend', this.onTouchEnd, passive)
    window.addEventListener('touchcancel', this.onTouchEnd, passive)
    window.addEventListener('blur', this.onLeave)
    document.addEventListener('mouseout', this.onMouseOut, passive)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.canvas.addEventListener('webglcontextlost', this.onContextLost)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored)
  }

  private unbindEvents() {
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointercancel', this.onPointerUp)
    window.removeEventListener('touchmove', this.onTouchMove)
    window.removeEventListener('touchend', this.onTouchEnd)
    window.removeEventListener('touchcancel', this.onTouchEnd)
    window.removeEventListener('blur', this.onLeave)
    document.removeEventListener('mouseout', this.onMouseOut)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
  }

  /** Viewport coordinates → canvas CSS pixels. Measured per event, so scrolling and resizing can't drift. */
  private toCanvas(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  /** Re-maps the last known pointer position, for when the canvas may have moved or resized under a still pointer. */
  private syncPointer() {
    const { x, y } = this.toCanvas(this.pointer.clientX, this.pointer.clientY)
    this.pointer.x = x
    this.pointer.y = y
  }

  /** The fish keep an eye on the pointer even with ripples off. */
  private koiSee(clientX: number, clientY: number) {
    const { x, y } = this.toCanvas(clientX, clientY)
    this.koiPointer.x = x
    this.koiPointer.y = y
    this.koiPointer.inside = true
  }

  private moveTo(clientX: number, clientY: number) {
    this.koiSee(clientX, clientY)
    if (!this.enabled) return
    const now = seconds()
    const { x, y } = this.toCanvas(clientX, clientY)
    this.pointer.clientX = clientX
    this.pointer.clientY = clientY
    this.pointer.x = x
    this.pointer.y = y
    this.pointer.inside = true
    this.pointer.lastMove = now
    this.trail(x, y, now)
    this.requestFrame()
  }

  private onPointerMove = (e: PointerEvent) => {
    if (e.isPrimary) this.moveTo(e.clientX, e.clientY)
  }

  private onTouchMove = (e: TouchEvent) => {
    // Pointer events stop once a touch turns into a scroll; touchmove keeps reporting.
    const t = e.touches[0]
    if (t) this.moveTo(t.clientX, t.clientY)
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.isPrimary) this.koiSee(e.clientX, e.clientY)
    if (!this.enabled || !e.isPrimary || e.button > 0) return
    const now = seconds()
    const { x, y } = this.toCanvas(e.clientX, e.clientY)
    this.pointer.clientX = e.clientX
    this.pointer.clientY = e.clientY
    this.pointer.x = x
    this.pointer.y = y
    this.pointer.inside = true
    this.pointer.lastMove = now
    this.spawn(x, y, CLICK_STRENGTH, now)
    this.spawn(x, y, 0.55, now + 0.12) // a smaller echo just behind the first ring
    this.lastSpawn = { x, y, t: now }
    this.requestFrame()
  }

  /** A finger or pen lifting off: no more resting rings. */
  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') this.onLeave()
  }

  /** Ends a touch that turned into a scroll (pointer events stopped at pointercancel). */
  private onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length === 0) this.onLeave()
  }

  private onMouseOut = (e: MouseEvent) => {
    if (!e.relatedTarget) this.onLeave()
  }

  private onVisibility = () => {
    if (document.hidden) this.onLeave()
    else this.requestFrame()
  }

  /** The pointer left the window, the tab was hidden or the finger lifted. */
  private onLeave = () => {
    this.pointer.inside = false
    this.koiPointer.inside = false
    this.lastSpawn = null
    this.nextRest = 0
    this.requestFrame()
  }

  /** Leaves a short trail of overlapping ripples behind a moving pointer. */
  private trail(x: number, y: number, now: number) {
    const last = this.lastSpawn
    if (!last || now - last.t > 0.6) {
      // first touch after a pause: ring out from exactly where the pointer is
      this.spawn(x, y, TRAIL_MIN + 0.1, now)
      this.lastSpawn = { x, y, t: now }
      return
    }
    const dx = x - last.x
    const dy = y - last.y
    const dist = Math.hypot(dx, dy)
    const dt = Math.max(now - last.t, 1 / 240)
    const speed = dist / dt
    const spacing = TRAIL_SPACING + speed * 0.012
    if (dist < spacing) return
    const strength = trailStrength(speed)
    const steps = dist > 360 ? 1 : Math.min(6, Math.floor(dist / spacing))
    for (let i = 1; i <= steps; i++) {
      const k = i / steps
      this.spawn(last.x + dx * k, last.y + dy * k, strength, now - (1 - k) * dt)
    }
    this.lastSpawn = { x, y, t: now }
  }

  private spawn(x: number, y: number, strength: number, born: number) {
    if (this.ripples.length >= this.maxRipples) this.ripples.shift()
    this.ripples.push({ x, y, born, strength })
  }

  // ------------------------------------------------------------------ context loss

  private onContextLost = (e: Event) => {
    e.preventDefault()
    this.lost = true
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.program = null
    this.buffer = null
    this.textures = {}
    this.koiProgram = null
    this.koiBuffer = null
    this.koiTextures = []
    this.koiLayer = null
    this.revealed = false
    this.onStatus('unsupported')
  }

  private onContextRestored = () => {
    if (this.destroyed) return
    try {
      this.initGL()
      this.uploadTextures()
      if (this.koiImages.length) this.uploadKoi()
      this.lost = false
      this.requestFrame()
    } catch (error) {
      console.warn('Water effect could not recover:', error)
    }
  }

  // ------------------------------------------------------------------ frame loop

  private requestFrame() {
    if (this.raf || this.destroyed || this.lost) return
    this.raf = requestAnimationFrame(this.frame)
  }

  private frame = (ms: number) => {
    this.raf = 0
    if (this.destroyed || this.lost || !this.textures.dusk || !this.textures.mask || !this.program) return
    if (document.hidden) {
      // nothing is drawn while the tab is hidden; becoming visible requests a frame
      this.lastFrame = 0
      return
    }
    const now = ms / 1000
    const dt = this.lastFrame ? clamp(now - this.lastFrame, 0, 0.1) : 0
    this.lastFrame = now
    if (this.motion) this.clock += dt
    const swimming = this.swimming()
    if (swimming) this.koiTime += dt

    // the fingertip presses in while moving and relaxes when resting
    const t = seconds()
    const moving = t - this.pointer.lastMove < 0.15
    const target = this.enabled && this.pointer.inside ? (moving ? 1 : 0.35) : 0
    const rate = target > this.pointer.strength ? 10 : 4
    this.pointer.strength += (target - this.pointer.strength) * (1 - Math.exp(-dt * rate))
    if (Math.abs(target - this.pointer.strength) < 0.002) this.pointer.strength = target

    // a resting pointer keeps the water alive with rings from right under it
    const resting = this.enabled && this.motion && this.pointer.inside && !document.hidden
    if (resting && !moving) {
      if (!this.nextRest) this.nextRest = (this.lastSpawn?.t ?? t) + restingInterval()
      if (t >= this.nextRest) {
        this.syncPointer()
        const { x, y } = this.pointer
        this.spawn(x, y, RESTING_STRENGTH * (0.9 + Math.random() * 0.2), t)
        this.lastSpawn = { x, y, t }
        this.nextRest = t + restingInterval()
      }
    } else {
      this.nextRest = 0
    }

    this.ripples = this.ripples.filter((r) => t - r.born < rippleLife(r.strength))
    const busy = this.ripples.length > 0 || moving || this.pointer.strength !== target

    // Pace: every frame while the pointer moves; expanding rings under a still
    // pointer look smooth at 60fps (no need for 120 on fast screens); and the
    // koi swimming, or a change of evening alone (while scrolling), are
    // redrawn at up to ~30fps.
    const settling = moving || this.pointer.strength !== target
    const fps = settling ? 0 : busy ? CALM_FPS : IDLE_FPS
    if (fps && this.revealed && now - this.lastDraw < 1 / fps - 0.004) {
      this.raf = requestAnimationFrame(this.frame)
      return
    }
    this.draw(t)
    this.lastDraw = now
    if (!this.revealed) {
      this.revealed = true
      this.onStatus('ready')
    }
    if (busy || resting || swimming) {
      this.raf = requestAnimationFrame(this.frame)
    } else {
      // Nothing is moving: the water sleeps until the next pointer event,
      // scroll, resize or setting change.
      this.lastFrame = 0
    }
  }

  /** Whether the koi are in the water (motion allowed, paintings loaded); starts them the first time. */
  private swimming(): boolean {
    if (!this.motion || this.koiTextures.length < 2 || !this.koiProgram) return false
    this.school ??= new KoiSchool((x, y, strength) => {
      // a big ring where a fish leaves or enters the water, and a smaller echo (even with pointer ripples off)
      const now = seconds()
      this.spawn(x, y, strength, now)
      this.spawn(x, y, strength * 0.45, now + 0.14)
    })
    return true
  }

  /** The two paintings to mix for the current time of evening, falling back to what has loaded. */
  private paintings(): [WebGLTexture, WebGLTexture, number] {
    const { dusk, late, night } = this.textures
    const base = dusk as WebGLTexture
    if (this.sky <= 1 || !late) return late ? [base, late, this.sky] : [base, base, 0]
    return night ? [late, night, this.sky - 1] : [late, late, 0]
  }

  private draw(t: number) {
    const gl = this.gl
    const u = this.uniforms
    const cover = coverRect(this.cssW, this.cssH)
    this.frames++

    // the koi move on, and those under the surface are drawn into their layer
    const school = this.swimming() ? this.school : null
    let under = false
    if (school) {
      school.resize(this.cssW, this.cssH, Math.min(this.cssH, viewport.height))
      school.setPointer(this.koiPointer.x, this.koiPointer.y, this.koiPointer.inside)
      school.step(this.koiTime)
      this.koiTime = 0
      this.placeVeils()
      under = school.under.length > 0 && this.drawKoiLayer(school.under)
    }

    let count = 0
    for (const r of this.ripples) {
      const age = t - r.born
      if (age < 0) continue // a delayed echo that hasn't started yet
      this.rippleData.set([r.x, r.y, age, r.strength], count * 4)
      count++
    }

    const [a, b, mix] = this.paintings()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, a)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, b)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.textures.mask as WebGLTexture)

    gl.activeTexture(gl.TEXTURE0 + KOI_LAYER_UNIT)
    gl.bindTexture(gl.TEXTURE_2D, under && this.koiLayer ? this.koiLayer.texture : null)

    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.program)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.uniform1f(u.uKoiOn, under ? 1 : 0)
    gl.uniform1f(u.uMix, mix)
    gl.uniform1f(u.uNight, clamp(this.sky - 1, 0, 1))
    gl.uniform2f(u.uResolution, this.canvas.width, this.canvas.height)
    gl.uniform1f(u.uPixelRatio, this.pixelRatio)
    gl.uniform4f(u.uCover, cover.width, cover.height, cover.offsetX, cover.offsetY)
    gl.uniform1f(u.uTime, this.clock % 600)
    gl.uniform4fv(u.uRipples, this.rippleData)
    gl.uniform1i(u.uRippleCount, count)
    gl.uniform4f(u.uPointer, this.pointer.x, this.pointer.y, this.pointer.strength, POINTER_RADIUS)
    gl.uniform1f(u.uAmbient, this.motion ? 1 : 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // fish in the air, and the droplets of their splashes, on top of the water
    if (school && (school.air.length || school.dropCount)) {
      this.useKoiProgram(1)
      for (const mesh of school.air) this.drawKoi(mesh)
      if (school.dropCount) {
        gl.uniform1f(this.koiUniforms.uMode, 2)
        gl.bufferData(gl.ARRAY_BUFFER, school.drops.subarray(0, school.dropCount * VERTEX_FLOATS), gl.DYNAMIC_DRAW)
        gl.drawArrays(gl.TRIANGLES, 0, school.dropCount)
      }
      this.doneWithKoi()
    }
  }

  private veilCount = 0

  /**
   * The boxes behind the text that are on screen now, in canvas coordinates: the page scrolls, the canvas
   * doesn't (it's fixed to the top of the viewport, so no need to measure it every frame).
   */
  private placeVeils() {
    const scroll = viewport.y
    let n = 0
    for (const v of this.veils) {
      if (n >= this.maxVeils) break
      const dy = v.fixed ? 0 : -scroll
      const y0 = v.y0 + dy
      const y1 = v.y1 + dy
      if (y1 < 0 || y0 > this.cssH || v.x1 < 0 || v.x0 > this.cssW) continue
      this.veilData.set([v.x0, y0, v.x1, y1], n * 4)
      n++
    }
    this.veilCount = n
  }

  /** Draws the fish under the surface into the koi layer. False if there's no layer to draw into. */
  private drawKoiLayer(meshes: KoiMesh[]): boolean {
    const gl = this.gl
    const layer = this.ensureKoiLayer()
    if (!layer) return false
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
    gl.viewport(0, 0, layer.width, layer.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.useKoiProgram(0)
    for (const mesh of meshes) this.drawKoi(mesh)
    this.doneWithKoi()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return true
  }

  /** The koi program, blending premultiplied colour over what's there. `mode`: 0 under the surface, 1 in the air. */
  private useKoiProgram(mode: number) {
    const gl = this.gl
    const ku = this.koiUniforms
    gl.useProgram(this.koiProgram)
    gl.uniform2f(ku.uCss, this.cssW, this.cssH)
    gl.uniform1f(ku.uMode, mode)
    gl.uniform1f(ku.uNight, clamp(this.sky - 1, 0, 1))
    gl.uniform4fv(ku.uVeils, this.veilData)
    gl.uniform1i(ku.uVeilCount, this.veilCount)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.koiBuffer)
    const stride = VERTEX_FLOATS * 4
    gl.enableVertexAttribArray(1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8)
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 16)
  }

  private drawKoi(mesh: KoiMesh) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + KOI_ATLAS_UNIT)
    gl.bindTexture(gl.TEXTURE_2D, this.koiTextures[mesh.look])
    gl.uniform1f(this.koiUniforms.uWaterline, mesh.waterline)
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data.subarray(0, mesh.count * VERTEX_FLOATS), gl.DYNAMIC_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count)
  }

  /** Back to the water's state: no blending, only its one attribute. */
  private doneWithKoi() {
    const gl = this.gl
    gl.disable(gl.BLEND)
    gl.disableVertexAttribArray(1)
    gl.disableVertexAttribArray(2)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  }
}
