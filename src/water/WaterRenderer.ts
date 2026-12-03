import { coverRect } from './scene.ts'
import { VERTEX_SHADER, fragmentShader, rippleLife } from './shaders.ts'

export type WaterStatus = 'loading' | 'ready' | 'unsupported'

export interface WaterImages {
  /** The dusk painting (shown first) and the water mask. */
  dusk: string
  mask: string
  /** The same scene later in the evening; loaded once dusk is showing. */
  late: string
  night: string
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const seconds = () => performance.now() / 1000

const MAX_DPR = 1.5
const MAX_PIXELS = 3_200_000
const TRAIL_SPACING = 13 // CSS px between trail ripples at a gentle pace: close, so a sweep leaves a dense trail
const TRAIL_MIN = 0.32
const TRAIL_MAX = 0.8
const CLICK_STRENGTH = 1.35
/** The koi breaking the surface: a little stronger than a click. */
const SPLASH_STRENGTH = 1.6
/** Strength of the trail left at a given pointer speed (CSS px per second). */
const trailStrength = (speed: number) => clamp(TRAIL_MIN + speed / 2600, TRAIL_MIN, TRAIL_MAX)
/** A resting pointer keeps sending rings at about 80% of the strength of one moving at an easy pace. */
const RESTING_STRENGTH = 0.8 * trailStrength(500)
/** Seconds between resting rings: one every 0.3 to 0.4 s, never quite regular. */
const restingInterval = () => 0.3 + Math.random() * 0.1
const POINTER_RADIUS = 44
const CALM_FPS = 60
const IDLE_FPS = 30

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
] as const
type UniformName = (typeof UNIFORMS)[number]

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
 * of evening (as the page scrolls), a resize. Then the water sleeps.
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
  private readonly onStatus: (status: WaterStatus) => void
  private readonly resizeObserver: ResizeObserver
  private readonly rippleData: Float32Array
  private readonly urls: WaterImages

  private program: WebGLProgram | null = null
  private buffer: WebGLBuffer | null = null
  private images: Partial<Record<Painting | 'mask', HTMLImageElement>> = {}
  private textures: Partial<Record<Painting | 'mask', WebGLTexture>> = {}
  private uniforms = {} as Record<UniformName, WebGLUniformLocation | null>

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

    this.initGL()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    this.resize()
    this.bindEvents()
    void this.load()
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

  setMotion(motion: boolean) {
    if (motion === this.motion) return
    this.motion = motion
    this.requestFrame()
  }

  /**
   * A strong ring, and a smaller echo, where something breaks the surface (the koi leaping out or diving
   * back in), at a point in viewport coordinates. Wakes the water for a few seconds; nothing while ripples are off.
   */
  splash(clientX: number, clientY: number) {
    if (!this.enabled) return
    const now = seconds()
    const { x, y } = this.toCanvas(clientX, clientY)
    this.spawn(x, y, SPLASH_STRENGTH, now)
    this.spawn(x, y, SPLASH_STRENGTH * 0.45, now + 0.14)
    this.requestFrame()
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

  /** Dusk and the mask first, so the water shows as soon as possible; the later paintings follow. */
  private async load() {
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

  private initGL() {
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
    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = compile(gl.FRAGMENT_SHADER, fragmentShader(this.maxRipples))
    const program = gl.createProgram()
    if (!program) throw new Error('could not create program')
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.bindAttribLocation(program, 0, 'aPosition')
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`program link failed: ${gl.getProgramInfoLog(program)}`)
    }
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

  private releaseGL() {
    const gl = this.gl
    for (const t of Object.values(this.textures)) if (t) gl.deleteTexture(t)
    this.textures = {}
    if (this.buffer) gl.deleteBuffer(this.buffer)
    if (this.program) gl.deleteProgram(this.program)
    this.buffer = null
    this.program = null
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

  private moveTo(clientX: number, clientY: number) {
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
    this.revealed = false
    this.onStatus('unsupported')
  }

  private onContextRestored = () => {
    if (this.destroyed) return
    try {
      this.initGL()
      this.uploadTextures()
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
    // pointer look smooth at 60fps (no need for 120 on fast screens); and a
    // change of evening alone (while scrolling) is redrawn at up to ~30fps.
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
    if (busy || resting) {
      this.raf = requestAnimationFrame(this.frame)
    } else {
      // Nothing is moving: the water sleeps until the next pointer event,
      // scroll, resize or setting change.
      this.lastFrame = 0
    }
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

    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.program)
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
  }
}
