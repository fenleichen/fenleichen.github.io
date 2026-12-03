import { coverRect } from './scene.ts'

/**
 * Lucky koi (锦鲤) in the river, painted like a Chinese ink-and-colour painting (paintKoi in
 * art/painter.js): a red-and-white one everywhere, and on wider screens a smaller golden one.
 *
 * They live under the water, behind the whole page, so they never need to keep clear of the text: they
 * glide slowly through the lower part of the screen, in from one side and out the other along a gentle
 * curve, and come back after a short gap. Every few seconds one leaps: it bursts out of the water near
 * the bottom of the screen, curls into a C about a body length up, and dives back in, with droplets and a
 * big ring in the water where it leaves and where it lands. A pointer that comes close makes a fish turn
 * away and dart off for a moment.
 *
 * This module only moves the fish and builds their meshes. The water renderer (WaterRenderer.ts) draws
 * them in the same frames as the water: under the surface into a layer of their own, which the water then
 * shows through its ripples, softened and tinted; in the air on top of the water.
 *
 * Each fish is a strip of triangles along its spine, textured with its painting, so it bends: a wave runs
 * down the body from head to tail as it swims, the long veil tail ripples behind it, and the fins (strips
 * of their own) flutter.
 */

/** Where everything is in a koi's atlas, in atlas px (mirrors KOI in art/painter.js). */
const ATLAS = {
  size: 1024,
  nose: 1000,
  tailTip: 24,
  top: { y: 0, h: 320 },
  side: { y: 320, h: 384 },
  fin: { y: 704, h: 160, w: 512, root: 18, tip: 498 },
} as const
/** The fish from nose to tail tip, in atlas px. */
const FISH_PX = ATLAS.nose - ATLAS.tailTip
/** Half the body's width (atlas px, seen from above) where the pectoral and pelvic fins join it. */
const PECTORAL = { at: 0.2, half: 64 }
const PELVIC = { at: 0.52, half: 58 }

interface Kind {
  /** Which painting: 0 the red-and-white koi, 1 the golden one. */
  look: 0 | 1
  /** Length, relative to the first fish. */
  size: number
  /**
   * Seconds from the page opening to its first leap, and between leaps after that (to the moment it leaves
   * the water): at random in these ranges.
   */
  firstLeap: [number, number]
  leapEvery: [number, number]
  /** Whether it swims on phones too. */
  phone: boolean
  /** The stretch of water it keeps to, as scene-space y (0..1 down the painting, see SCENE). */
  band: [number, number]
  /** How strongly it shows under the surface: the golden one swims a little deeper. */
  depth: number
}

/** In drawing order, so the golden fish passes under the red-and-white one. */
const SCHOOL: Kind[] = [
  { look: 1, size: 0.7, firstLeap: [6, 9], leapEvery: [9, 14], phone: false, band: [0.67, 0.84], depth: 0.82 },
  { look: 0, size: 1, firstLeap: [2, 3.9], leapEvery: [5, 8], phone: true, band: [0.72, 0.9], depth: 1 },
]

/** The red-and-white fish's length (nose to tail tip), as a share of the screen width. */
const LENGTH = 0.4
const LENGTH_PHONE = 0.75
/** Screens up to this wide (CSS px) count as phones. */
const PHONE_MAX = 640
/** Gliding speed in body lengths per second, and tail beats per second at that speed. */
const SWIM = 0.4
const BEAT = 0.8
/** How fast it turns while gliding (radians per second): slowly, so its path curves gently. */
const TURN = 0.5
/** Seconds out of sight between crossings. */
const GAP: [number, number] = [0.8, 2]
/**
 * A leap's seconds in the air; the moment before it when the fish speeds up toward the surface; and how long
 * it still shows under the surface after leaving it (fading as it bursts out).
 */
const LEAP_S = 1.4
const PRE_S = 0.2
const LEAVE_S = 0.25
/** Seconds to fade back in under the surface after it lands. */
const LAND_FADE_S = 0.6
/** How far a leap carries it forward, and how deep its middle is when the leap starts and ends (body lengths). */
const LEAP_TRAVEL = 0.55
const LEAP_SUNK = 0.6
/** Its body's bend in the air, in radians from nose to tail: a C, deepest (the sum) at the top of the leap. */
const LEAP_BEND = [1.2, 0.95] as const
/** A pointer this close (CSS px, plus this many body lengths) startles it. */
const FLEE_PX = 60
const FLEE_REACH = 0.3
/** Strength of the rings where it leaves the water and where it lands (the renderer's ripple strength). */
const SPLASH_OUT = 2
const SPLASH_IN = 1.8
/** Droplets in each splash, and gravity on them in body lengths per second squared. */
const DROPS = 16
const GRAVITY = 2.6

/** Vertices are five floats: x, y (CSS px), u, v (atlas, 0..1), alpha. */
export const VERTEX_FLOATS = 5
const SEGMENTS = 40
const FIN_SEGMENTS = 6
const MAX_VERTICES = (SEGMENTS + 4 * FIN_SEGMENTS) * 6
const TRAIL_POINTS = 112

export interface KoiMesh {
  /** 0 the red-and-white koi's painting, 1 the golden one's. */
  look: number
  /** Triangles, VERTEX_FLOATS per vertex. */
  data: Float32Array
  /** Number of vertices. */
  count: number
  /** In the air only: the water line (CSS px) below which the fish is still under water, so hidden. */
  waterline: number
}

/** Where a fish is, for tests and debugging. */
export interface KoiSnapshot {
  look: number
  mode: string
  /** Where its nose is (CSS px). */
  x: number
  y: number
  length: number
  leaps: number
  /** Which way it's heading (radians), and how startled it is (0..1). */
  heading: number
  fear: number
  /** In the air: how far through the leap (0..1). */
  progress: number
  /** The box its last drawn mesh covers (CSS px: left, top, right, bottom), or null if it isn't drawn. */
  box: [number, number, number, number] | null
}

type Mode = 'swim' | 'away' | 'pre' | 'air'

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** The signed difference between two angles, in -π..π. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

export class KoiSchool {
  /** Meshes under the surface, in drawing order, and in the air. Rebuilt by every step. */
  readonly under: KoiMesh[] = []
  readonly air: KoiMesh[] = []
  /** Droplets, as triangles in the same vertex layout (u and v run -1..1 across each drop). */
  readonly drops = new Float32Array(DROPS * 4 * 6 * VERTEX_FLOATS)
  dropCount = 0

  private readonly fish: Fish[]
  private readonly splash: (x: number, y: number, strength: number) => void
  private particles: Drop[] = []
  private now = 0
  private w = 0
  private h = 0
  private visibleH = 0
  private pointer = { x: 0, y: 0, on: false }

  /** `splash` rings the water at a point (CSS px) with a ripple of the given strength. */
  constructor(splash: (x: number, y: number, strength: number) => void) {
    this.splash = splash
    this.fish = SCHOOL.map((kind) => new Fish(kind))
  }

  /** The canvas size (CSS px), and how much of its height is on screen (a phone's toolbars can cover the bottom). */
  resize(w: number, h: number, visibleH: number) {
    const changed = w !== this.w || h !== this.h
    if (!changed && visibleH === this.visibleH) return
    const first = this.w === 0
    this.w = w
    this.h = h
    this.visibleH = visibleH
    const phone = w <= PHONE_MAX
    const cover = coverRect(w, h)
    const bottom = Math.min(h, visibleH) * 0.95
    for (const f of this.fish) {
      f.active = f.kind.phone || !phone
      f.len = (phone ? LENGTH_PHONE : LENGTH) * w * f.kind.size
      const y1 = Math.min(f.kind.band[1] * cover.height - cover.offsetY, bottom - 0.08 * f.len)
      f.bandTop = Math.min(f.kind.band[0] * cover.height - cover.offsetY, y1 - 0.06 * h)
      f.bandBottom = y1
    }
    if (!changed) return
    // the red-and-white fish first: the golden one starts out heading the other way
    for (const f of [...this.fish].sort((a, b) => a.kind.look - b.kind.look)) {
      if (first) this.start(f)
      else this.enter(f, f.dir < 0 ? 1 : -1, rand(0.15, 0.5))
    }
  }

  /** Where the pointer is (CSS px), and whether it's over the page. */
  setPointer(x: number, y: number, on: boolean) {
    this.pointer.x = x
    this.pointer.y = y
    this.pointer.on = on
  }

  snapshot(): KoiSnapshot[] {
    return this.fish
      .filter((f) => f.active)
      .map((f) => {
        const air = f.mode === 'air'
        const progress = air ? clamp((this.now - f.leapStart) / LEAP_S, 0, 1) : 0
        const drawn = air ? f.airMesh : this.under.includes(f.swimMesh) ? f.swimMesh : null
        return { look: f.kind.look, mode: f.mode, x: air ? f.airNoseX : f.x, y: air ? f.airNoseY : f.y, length: f.len, leaps: f.leaps, heading: f.heading, fear: f.fear, progress, box: drawn ? bounds(drawn) : null }
      })
  }

  /** Moves everything on by `dt` seconds and rebuilds the meshes. */
  step(dt: number) {
    this.now += dt
    this.under.length = 0
    this.air.length = 0
    for (const f of this.fish) {
      if (!f.active) continue
      this.move(f, dt)
      if (f.mode === 'air') {
        const leaving = (this.now - f.leapStart) / LEAVE_S
        if (leaving < 1) {
          f.buildSwim(f.kind.depth * (1 - leaving))
          this.under.push(f.swimMesh)
        }
        f.buildAir(this.now)
        this.air.push(f.airMesh)
      } else if (f.mode !== 'away' && f.fade > 0.001 && f.onScreen(this.w, this.h)) {
        f.buildSwim(f.fade * f.kind.depth)
        this.under.push(f.swimMesh)
      }
    }
    this.moveDrops(dt)
  }

  // ------------------------------------------------------------------ behaviour

  /** The red-and-white fish starts where it will be well on screen for its first leap; the golden one across from it. */
  private start(f: Fish) {
    f.leapAt = this.now + rand(...f.kind.firstLeap) - PRE_S
    f.leapFrom = this.now + f.kind.firstLeap[0] - PRE_S
    const red = this.fish.find((o) => o.kind.look === 0)
    const dir = f === red || !red ? (Math.random() < 0.5 ? 1 : -1) : -red.dir
    // how far across the screen it is (in the way it's heading) when it first leaps
    const at = f === red ? rand(0.3, 0.6) : rand(0.55, 0.8)
    const mid = dir > 0 ? at * this.w : (1 - at) * this.w
    const nose = mid + dir * 0.45 * f.len - dir * SWIM * f.len * (f.leapAt + PRE_S - this.now)
    this.place(f, nose, rand(f.bandTop, f.bandBottom), dir)
  }

  /** Brings a fish (back) in from one side of the screen (`side` -1 left, 1 right), `from` body lengths in. */
  private enter(f: Fish, side: number, from = 0) {
    const x = side < 0 ? (from - 0.03) * f.len : this.w - (from - 0.03) * f.len
    this.place(f, x, rand(f.bandTop, f.bandBottom), -side)
    if (f.leapAt < this.now) f.leapAt = this.now + rand(1, 2)
  }

  private place(f: Fish, x: number, y: number, dir: number) {
    f.mode = 'swim'
    f.dir = dir
    f.x = x
    f.y = y
    f.heading = dir > 0 ? rand(-0.15, 0.15) : Math.PI + rand(-0.15, 0.15)
    f.speed = SWIM * f.len
    f.fear = 0
    f.boost = 0
    f.fade = 1
    f.wander = rand(0, Math.PI * 2)
    f.wanderRate = rand(0.35, 0.6)
    f.resetTrail()
  }

  private move(f: Fish, dt: number) {
    const now = this.now
    f.phase += dt * Math.PI * 2 * BEAT * (0.75 + 0.6 * (f.speed / (SWIM * f.len)))
    f.finPhase += dt * Math.PI * 2 * (0.9 + 0.8 * f.fear)

    if (f.mode === 'air') {
      if (now - f.leapStart < LEAP_S) {
        // (the fish under the surface, fading out, carries on a moment)
        if (now - f.leapStart < LEAVE_S) this.glide(f, dt)
        this.flyTo(f, (now - f.leapStart) / LEAP_S)
        return
      }
      this.land(f)
    }

    if (f.mode === 'away') {
      // out of sight, still swimming on; back after a short gap, or sooner to be in time for its next leap
      this.glide(f, dt)
      const comingIn = (0.48 * f.len + 0.08 * this.w) / (SWIM * f.len)
      if (now >= f.awayUntil || now >= f.leapAt - comingIn) {
        const left = f.x < this.w / 2 ? -1 : 1
        this.enter(f, Math.random() < 0.65 ? left : -left)
      }
      return
    }

    // steer gently toward the far side, wandering up and down within its stretch of water
    f.wander += dt * f.wanderRate
    const mid = (f.bandTop + f.bandBottom) / 2
    const half = (f.bandBottom - f.bandTop) / 2
    const wy = mid + half * 0.75 * Math.sin(f.wander)
    let desired = Math.atan2(wy - f.y, f.dir * 1.2 * f.len)

    // a pointer close by: turn away from it and dart off, then calm down
    if (this.pointer.on && f.mode === 'swim') {
      const reach = FLEE_PX + FLEE_REACH * f.len
      const d = Math.min(Math.hypot(this.pointer.x - f.x, this.pointer.y - f.y), Math.hypot(this.pointer.x - f.midX, this.pointer.y - f.midY))
      if (d < reach) f.fear = Math.max(f.fear, 1 - (0.4 * d) / reach)
    }
    if (f.fear > 0.05) {
      const away = Math.atan2(f.midY - this.pointer.y, f.midX - this.pointer.x)
      desired += turnTo(desired, away) * clamp(f.fear * 1.6, 0, 1)
    }
    f.fear *= Math.exp(-dt / 0.9)
    f.boost *= Math.exp(-dt / 0.7)
    if (f.fear < 0.3 && Math.abs(Math.cos(f.heading)) > 0.3) f.dir = Math.cos(f.heading) > 0 ? 1 : -1

    const maxTurn = (TURN + 2.4 * f.fear) * dt
    f.heading += clamp(turnTo(f.heading, desired), -maxTurn, maxTurn)
    f.speed = SWIM * f.len * (1 + 1.5 * f.fear + 0.6 * f.boost)
    if (f.mode === 'pre') {
      const k = (now - f.leapStart) / PRE_S
      f.speed *= 1 + k
      if (k >= 1) {
        this.takeOff(f)
        return
      }
    } else if (f.fade < 1) {
      f.fade = Math.min(1, f.fade + dt / LAND_FADE_S)
    }
    this.glide(f, dt)

    // gone off the far side: out of sight for a moment
    if ((f.dir > 0 && f.x > this.w + 1.05 * f.len) || (f.dir < 0 && f.x < -1.05 * f.len)) {
      f.mode = 'away'
      f.awayUntil = now + rand(...GAP)
      return
    }
    // leap when it's due, or a little early (never before the shortest gap between leaps) if by then it
    // would have swum too near the edge of the screen to leap
    if (f.mode === 'swim' && now >= f.leapFrom && this.mayLeap(f)) {
      const left = (f.dir > 0 ? 0.92 * this.w - f.midX : f.midX - 0.08 * this.w) / Math.max(1, f.speed)
      if (now >= f.leapAt || left < f.leapAt - now + PRE_S) {
        f.mode = 'pre'
        f.leapStart = now
      }
    }
  }

  private glide(f: Fish, dt: number) {
    f.x += Math.cos(f.heading) * f.speed * dt
    f.y += Math.sin(f.heading) * f.speed * dt
    f.pushTrail()
  }

  /**
   * A leap needs the fish on screen, heading across and calm, and nobody else in the air. The golden fish
   * also gives way to the red-and-white one when that one's leap is due.
   */
  private mayLeap(f: Fish) {
    if (f.fear > 0.25 || f.fade < 0.95 || Math.abs(Math.cos(f.heading)) < 0.5) return false
    if (!this.inLeapRange(f)) return false
    return !this.fish.some(
      (o) =>
        o !== f &&
        o.active &&
        (o.mode === 'pre' || o.mode === 'air' || this.now - o.lastLanding < 0.5 || (o.kind.look < f.kind.look && o.mode === 'swim' && this.now > o.leapFrom && this.inLeapRange(o))),
    )
  }

  private inLeapRange(f: Fish) {
    return f.midX > 0.08 * this.w && f.midX < 0.92 * this.w
  }

  private takeOff(f: Fish) {
    const dir = Math.cos(f.heading) >= 0 ? 1 : -1
    const x0 = f.midX
    const y0 = clamp(f.midY, f.bandTop, f.bandBottom)
    const room = dir > 0 ? 0.92 * this.w - x0 : x0 - 0.08 * this.w
    f.leap = {
      x0,
      y0,
      dir,
      travel: clamp(LEAP_TRAVEL * f.len, 0, Math.max(0, room)),
      // about a body length up, a little less where the screen is too short for that
      rise: Math.max(0.6 * f.len, Math.min(f.len, y0 - 0.12 * f.len - 0.05 * this.h)),
      out: false,
      in: false,
    }
    f.mode = 'air'
    f.leapStart = this.now
    f.leaps++
    f.leapAt = this.now + rand(...f.kind.leapEvery) - PRE_S
    f.leapFrom = this.now + f.kind.leapEvery[0] - PRE_S
    this.flyTo(f, 0)
  }

  /** The middle of its body follows a parabola from under the water line, up `rise` above it, and back under. */
  private flyTo(f: Fish, s: number) {
    const l = f.leap
    f.airX = l.x0 + l.dir * l.travel * s
    f.airY = l.y0 + LEAP_SUNK * f.len - (l.rise + LEAP_SUNK * f.len) * 4 * s * (1 - s)
    if (!l.out && s >= 0.04) {
      l.out = true
      this.burst(l.x0 + l.dir * 0.1 * f.len, l.y0, f.len, l.dir, SPLASH_OUT)
    }
    if (!l.in && s >= 0.86) {
      l.in = true
      this.burst(l.x0 + l.dir * (l.travel * 0.92 + 0.12 * f.len), l.y0, f.len, l.dir, SPLASH_IN)
    }
  }

  /** Back under the surface where it dived in, heading on the same way, fading in as it goes down. */
  private land(f: Fish) {
    const l = f.leap
    this.place(f, l.x0 + l.dir * (l.travel + 0.45 * f.len), l.y0 + 0.04 * f.len, l.dir)
    f.heading = l.dir > 0 ? 0.08 : Math.PI - 0.08
    f.resetTrail()
    f.fade = 0
    f.boost = 1
    f.lastLanding = this.now
  }

  private burst(x: number, y: number, len: number, dir: number, strength: number) {
    this.splash(x, y, strength)
    for (let i = 0; i < DROPS; i++) {
      if (this.particles.length >= DROPS * 4) this.particles.shift()
      const big = i < 4
      this.particles.push({
        x: x + rand(-0.12, 0.12) * len,
        y: y - rand(0, 0.02) * len,
        vx: (rand(-0.55, 0.55) + dir * 0.15) * len,
        vy: -rand(big ? 0.5 : 0.7, big ? 1 : 1.7) * len,
        r: rand(big ? 0.012 : 0.006, big ? 0.018 : 0.012) * len,
        y0: y + 0.01 * len,
        g: GRAVITY * len,
        age: 0,
      })
    }
  }

  private moveDrops(dt: number) {
    let o = 0
    const out = this.drops
    this.particles = this.particles.filter((p) => {
      p.age += dt
      p.vy += p.g * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      return p.age < 1.6 && !(p.vy > 0 && p.y > p.y0)
    })
    for (const p of this.particles) {
      const r = Math.max(1.5, p.r)
      const a = Math.min(1, p.age / 0.05) * (1 - smooth(1.1, 1.6, p.age))
      // stretched a little along its flight
      const sp = Math.hypot(p.vx, p.vy) || 1
      const ux = (p.vx / sp) * r * 1.35
      const uy = (p.vy / sp) * r * 1.35
      const vx = (-p.vy / sp) * r
      const vy = (p.vx / sp) * r
      const corners = [
        [p.x - ux - vx, p.y - uy - vy, -1, -1],
        [p.x + ux - vx, p.y + uy - vy, 1, -1],
        [p.x - ux + vx, p.y - uy + vy, -1, 1],
        [p.x + ux + vx, p.y + uy + vy, 1, 1],
      ]
      for (const k of [0, 1, 2, 2, 1, 3]) {
        const c = corners[k]
        out[o++] = c[0]
        out[o++] = c[1]
        out[o++] = c[2]
        out[o++] = c[3]
        out[o++] = a
      }
    }
    this.dropCount = o / VERTEX_FLOATS
  }
}

interface Drop {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  /** The water line it falls back into. */
  y0: number
  g: number
  age: number
}

class Fish {
  readonly kind: Kind
  readonly swimMesh: KoiMesh
  readonly airMesh: KoiMesh
  active = true
  mode: Mode = 'swim'
  /** Length nose to tail tip, and the stretch of water it keeps to (CSS px). */
  len = 100
  bandTop = 0
  bandBottom = 0
  /** The nose, which way it's heading (radians, screen space) and how fast (px/s). */
  x = 0
  y = 0
  heading = 0
  speed = 0
  /** The middle of its body, as of the last mesh. */
  midX = 0
  midY = 0
  /** The side of the screen it's heading for: 1 right, -1 left. */
  dir = 1
  /** Startled by the pointer (1, fading), and the extra speed of a dive (1, fading). */
  fear = 0
  boost = 0
  /** The wave down its body, its fins' flutter, and its slow wander up and down. */
  phase = 0
  finPhase = 0
  wander = 0
  wanderRate = 0.5
  /** How visible it is under the surface (0..1). */
  fade = 1
  awayUntil = 0
  /** When its next leap is due, and the earliest it may leap. */
  leapAt = 0
  leapFrom = 0
  leapStart = 0
  lastLanding = -10
  leaps = 0
  /** In the air: the middle of its body, and its nose. */
  airX = 0
  airY = 0
  airNoseX = 0
  airNoseY = 0
  leap = { x0: 0, y0: 0, dir: 1, travel: 0, rise: 0, out: false, in: false }

  /** Where the nose has been: a ring of points a fixed distance apart, newest last. */
  private readonly trail = new Float32Array(TRAIL_POINTS * 2)
  private trailStart = 0
  private trailCount = 0
  private spacing = 1
  /** The spine: points from the front of the strip to its end, and the direction (toward the nose) at each. */
  private readonly sx = new Float32Array(SEGMENTS + 1)
  private readonly sy = new Float32Array(SEGMENTS + 1)
  private readonly nx = new Float32Array(SEGMENTS + 1)
  private readonly ny = new Float32Array(SEGMENTS + 1)
  private readonly fx = new Float32Array(FIN_SEGMENTS + 1)
  private readonly fy = new Float32Array(FIN_SEGMENTS + 1)

  constructor(kind: Kind) {
    this.kind = kind
    this.swimMesh = { look: kind.look, data: new Float32Array(MAX_VERTICES * VERTEX_FLOATS), count: 0, waterline: 0 }
    this.airMesh = { look: kind.look, data: new Float32Array(SEGMENTS * 6 * VERTEX_FLOATS), count: 0, waterline: 0 }
  }

  /** Whether any of it can be on screen (it reaches about a body length and a half from its nose). */
  onScreen(w: number, h: number) {
    const r = 1.5 * this.len
    return this.x > -r && this.x < w + r && this.y > -r && this.y < h + r
  }

  /** A straight trail behind the nose, as if it had been swimming this way all along. */
  resetTrail() {
    this.spacing = this.len / 64
    this.trailStart = 0
    this.trailCount = 0
    const bx = -Math.cos(this.heading)
    const by = -Math.sin(this.heading)
    for (let i = TRAIL_POINTS - 1; i >= 0; i--) this.addPoint(this.x + bx * this.spacing * i, this.y + by * this.spacing * i)
    this.midX = this.x + bx * 0.45 * this.len
    this.midY = this.y + by * 0.45 * this.len
  }

  pushTrail() {
    const last = (this.trailStart + this.trailCount - 1) % TRAIL_POINTS
    const lx = this.trail[last * 2]
    const ly = this.trail[last * 2 + 1]
    const d = Math.hypot(this.x - lx, this.y - ly)
    if (d < this.spacing) return
    const steps = Math.min(TRAIL_POINTS, Math.floor(d / this.spacing))
    for (let i = 1; i <= steps; i++) {
      const t = (i * this.spacing) / d
      this.addPoint(lx + (this.x - lx) * t, ly + (this.y - ly) * t)
    }
  }

  private addPoint(x: number, y: number) {
    let i: number
    if (this.trailCount < TRAIL_POINTS) {
      i = (this.trailStart + this.trailCount) % TRAIL_POINTS
      this.trailCount++
    } else {
      i = this.trailStart
      this.trailStart = (this.trailStart + 1) % TRAIL_POINTS
    }
    this.trail[i * 2] = x
    this.trail[i * 2 + 1] = y
  }

  /**
   * The spine along its path: point i at distance `dist(i)` behind the nose (ascending; negative is ahead
   * of it, along its heading), with the path's direction there (toward the nose).
   */
  private samplePath(dist: (i: number) => number) {
    let ax = this.x
    let ay = this.y
    let bx = ax
    let by = ay
    let walked = 0
    let seg = 0
    let k = this.trailCount - 1
    let tx = Math.cos(this.heading)
    let ty = Math.sin(this.heading)
    for (let i = 0; i <= SEGMENTS; i++) {
      const d = dist(i)
      if (d <= 0) {
        this.sx[i] = this.x - tx * d
        this.sy[i] = this.y - ty * d
        this.nx[i] = tx
        this.ny[i] = ty
        continue
      }
      while (walked + seg < d && k >= 0) {
        walked += seg
        ax = bx
        ay = by
        const j = (this.trailStart + k) % TRAIL_POINTS
        bx = this.trail[j * 2]
        by = this.trail[j * 2 + 1]
        k--
        seg = Math.hypot(bx - ax, by - ay)
        if (seg > 1e-6) {
          tx = (ax - bx) / seg
          ty = (ay - by) / seg
        }
      }
      // (past the end of the trail it carries straight on)
      this.sx[i] = ax - tx * (d - walked)
      this.sy[i] = ay - ty * (d - walked)
      this.nx[i] = tx
      this.ny[i] = ty
    }
  }

  /** Index of the spine point `u` of the way from nose to tail tip. */
  private spineAt(u: number) {
    const k = this.len / FISH_PX
    return clamp(Math.round((((ATLAS.size - ATLAS.nose) * k + u * this.len) / (ATLAS.size * k)) * SEGMENTS), 1, SEGMENTS - 1)
  }

  /** The fish seen from above, under the surface: its body bending in a travelling wave, its fins fluttering. */
  buildSwim(alpha: number) {
    const L = this.len
    const k = L / FISH_PX
    const front = (ATLAS.size - ATLAS.nose) * k // the strip starts this far ahead of the nose
    const step = (ATLAS.size * k) / SEGMENTS
    this.samplePath((i) => i * step - front)

    // a wave down the body, small at the head and growing toward the tail; the veil ripples on beyond it
    const pace = clamp(this.speed / (SWIM * L) - 1, 0, 1.5)
    const amp = 0.85 + 0.3 * pace
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = (i * step - front) / L
      const body = (0.012 + 0.05 * s * s) * Math.sin(Math.PI * 2 * (s / 0.95) - this.phase)
      const veil = s > 0.62 ? 0.026 * Math.pow((s - 0.62) / 0.4, 1.5) * Math.sin(Math.PI * 2 * (s / 0.32) - 1.7 * this.phase + 0.8) : 0
      const off = (body * amp + veil) * L
      // along the path's normal (to the fish's left)
      this.sx[i] += this.ny[i] * off
      this.sy[i] -= this.nx[i] * off
    }
    this.fromSpine()
    const m = this.spineAt(0.45)
    this.midX = this.sx[m]
    this.midY = this.sy[m]

    let n = 0
    const out = this.swimMesh.data
    // fins first, under the body: long pectorals behind the head, smaller pelvics halfway down
    const flap = Math.sin(this.finPhase)
    for (const side of [-1, 1]) {
      n = this.fin(out, n, PECTORAL, side, 0.21 * L, 0.78 + 0.22 * flap * side, alpha * 0.85, k, 0)
      n = this.fin(out, n, PELVIC, side, 0.12 * L, 0.6 + 0.16 * Math.sin(this.finPhase + 1.3) * side, alpha * 0.85, k, 1.7)
    }
    this.swimMesh.count = this.strip(out, n, (ATLAS.top.h / 2) * k, ATLAS.top.y, ATLAS.top.h, alpha, 1)
  }

  /**
   * A fin: a short strip from its root on the body (on `side`, -1 or 1), sweeping back and out at `spread`
   * radians from the body, curling with the flutter (`lag` sets it apart from the other fins).
   */
  private fin(out: Float32Array, n: number, joint: { at: number; half: number }, side: number, length: number, spread: number, alpha: number, k: number, lag: number) {
    const F = ATLAS.fin
    const i = this.spineAt(joint.at)
    // the body's direction (toward the nose) and its left there
    const tl = Math.hypot(this.sx[i - 1] - this.sx[i + 1], this.sy[i - 1] - this.sy[i + 1]) || 1
    const fx = (this.sx[i - 1] - this.sx[i + 1]) / tl
    const fy = (this.sy[i - 1] - this.sy[i + 1]) / tl
    const lx = fy * side
    const ly = -fx * side
    // the root sits just inside the body's edge
    const rx = this.sx[i] + lx * joint.half * k * 0.82
    const ry = this.sy[i] + ly * joint.half * k * 0.82
    // pointing back and out
    let dx = -fx * Math.cos(spread) + lx * Math.sin(spread)
    let dy = -fy * Math.cos(spread) + ly * Math.sin(spread)
    const kf = length / (F.tip - F.root)
    const seg = (F.w * kf) / FIN_SEGMENTS
    // the strip starts a little before the root (the painting's margin), and curls back toward the tail as it flutters
    let x = rx - dx * F.root * kf
    let y = ry - dy * F.root * kf
    const back = Math.sign(dx * -fy - dy * -fx) || 1
    for (let j = 0; j <= FIN_SEGMENTS; j++) {
      this.fx[j] = x
      this.fy[j] = y
      const curl = back * (0.05 + 0.1 * Math.sin(this.finPhase - lag - j * 0.9)) * (j / FIN_SEGMENTS)
      const c = Math.cos(curl)
      const s = Math.sin(curl)
      const ndx = dx * c - dy * s
      dy = dx * s + dy * c
      dx = ndx
      x += dx * seg
      y += dy * seg
    }
    // the painting's leading edge (the top of its band) faces forward
    const half = (F.h / 2) * kf
    let vTop = F.y / ATLAS.size
    let vBottom = (F.y + F.h) / ATLAS.size
    if ((this.fy[1] - this.fy[0]) * fx - (this.fx[1] - this.fx[0]) * fy < 0) [vTop, vBottom] = [vBottom, vTop]
    const edge = (j: number) => {
      const a = Math.max(0, j - 1)
      const b = Math.min(FIN_SEGMENTS, j + 1)
      const ex = this.fy[b] - this.fy[a]
      const ey = -(this.fx[b] - this.fx[a])
      const e = Math.hypot(ex, ey) || 1
      return [(ex / e) * half, (ey / e) * half]
    }
    for (let j = 0; j < FIN_SEGMENTS; j++) {
      const [e0x, e0y] = edge(j)
      const [e1x, e1y] = edge(j + 1)
      n = quad(
        out,
        n,
        [this.fx[j] + e0x, this.fy[j] + e0y, this.fx[j] - e0x, this.fy[j] - e0y],
        [this.fx[j + 1] + e1x, this.fy[j + 1] + e1y, this.fx[j + 1] - e1x, this.fy[j + 1] - e1y],
        (j / FIN_SEGMENTS) * (F.w / ATLAS.size),
        ((j + 1) / FIN_SEGMENTS) * (F.w / ATLAS.size),
        vTop,
        vBottom,
        alpha,
      )
    }
    return n
  }

  /** Directions from the spine points themselves (smoother than the path's). */
  private fromSpine() {
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = Math.max(0, i - 1)
      const b = Math.min(SEGMENTS, i + 1)
      const tx = this.sx[a] - this.sx[b]
      const ty = this.sy[a] - this.sy[b]
      const l = Math.hypot(tx, ty) || 1
      this.nx[i] = tx / l
      this.ny[i] = ty / l
    }
  }

  /**
   * The textured strip along the spine: the band's top edge on the fish's left (or, with `flip` -1, its
   * right: a fish leaping to the left is the mirror image of one leaping to the right, back still up).
   */
  private strip(out: Float32Array, n: number, half: number, bandY: number, bandH: number, alpha: number, flip: number) {
    const v0 = bandY / ATLAS.size
    const v1 = (bandY + bandH) / ATLAS.size
    for (let i = 0; i < SEGMENTS; i++) {
      const l0x = this.ny[i] * flip * half
      const l0y = -this.nx[i] * flip * half
      const l1x = this.ny[i + 1] * flip * half
      const l1y = -this.nx[i + 1] * flip * half
      n = quad(
        out,
        n,
        [this.sx[i] + l0x, this.sy[i] + l0y, this.sx[i] - l0x, this.sy[i] - l0y],
        [this.sx[i + 1] + l1x, this.sy[i + 1] + l1y, this.sx[i + 1] - l1x, this.sy[i + 1] - l1y],
        1 - i / SEGMENTS,
        1 - (i + 1) / SEGMENTS,
        v0,
        v1,
        alpha,
      )
    }
    return n
  }

  /**
   * The fish seen from the side, in the air at its current point of the leap: its body an arc (a C, deepest
   * at the top), turning from nose-up to nose-down, its tail flicking. Built facing right, then mirrored for
   * a leap to the left.
   */
  buildAir(now: number) {
    const L = this.len
    const k = L / FISH_PX
    const l = this.leap
    const s = clamp((now - this.leapStart) / LEAP_S, 0, 1)
    const front = (ATLAS.size - ATLAS.nose) * k
    const step = (ATLAS.size * k) / SEGMENTS
    const ref = this.spineAt(0.42)
    // nose up (-70°) to nose down (+70°), turning fastest over the top
    const e = s * s * (3 - 2 * s)
    const facing = (-70 + 140 * (0.5 * s + 0.5 * e)) * (Math.PI / 180)
    const bend = (LEAP_BEND[0] + LEAP_BEND[1] * Math.sin(Math.PI * s)) / L
    const flick = 0.5 * Math.sin(Math.PI * 2 * 2.6 * s * LEAP_S)
    // its direction (toward the nose) at a point along the strip: turning steadily down the body, the tail flicking
    const angle = (i: number) => {
      const u = (i * step - front) / L
      const tail = u > 0.6 ? flick * smooth(0.6, 1.02, u) * ((u - 0.6) / 0.4) : 0
      return facing - bend * (i - ref) * step - tail
    }
    const cx = this.airX
    this.sx[ref] = cx
    this.sy[ref] = this.airY
    for (let i = ref + 1; i <= SEGMENTS; i++) {
      const a = angle(i - 0.5)
      this.sx[i] = this.sx[i - 1] - Math.cos(a) * step
      this.sy[i] = this.sy[i - 1] - Math.sin(a) * step
    }
    for (let i = ref - 1; i >= 0; i--) {
      const a = angle(i + 0.5)
      this.sx[i] = this.sx[i + 1] + Math.cos(a) * step
      this.sy[i] = this.sy[i + 1] + Math.sin(a) * step
    }
    if (l.dir < 0) for (let i = 0; i <= SEGMENTS; i++) this.sx[i] = 2 * cx - this.sx[i]
    this.airNoseX = this.sx[this.spineAt(0)]
    this.airNoseY = this.sy[this.spineAt(0)]
    this.fromSpine()
    this.airMesh.count = this.strip(this.airMesh.data, 0, (ATLAS.side.h / 2) * k, ATLAS.side.y, ATLAS.side.h, 1, l.dir)
    this.airMesh.waterline = l.y0
  }
}

function bounds(mesh: KoiMesh): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < mesh.count; i++) {
    const x = mesh.data[i * VERTEX_FLOATS]
    const y = mesh.data[i * VERTEX_FLOATS + 1]
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], y)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], y)
  }
  return b
}

/**
 * Two triangles from one edge of a strip to the next. Each edge is [top x, top y, bottom x, bottom y]: top on
 * the band's top in the painting (v = vTop), bottom on its bottom.
 */
function quad(out: Float32Array, n: number, a: number[], b: number[], u0: number, u1: number, vTop: number, vBottom: number, alpha: number) {
  let o = n * VERTEX_FLOATS
  const put = (x: number, y: number, u: number, v: number) => {
    out[o++] = x
    out[o++] = y
    out[o++] = u
    out[o++] = v
    out[o++] = alpha
  }
  put(a[0], a[1], u0, vTop)
  put(a[2], a[3], u0, vBottom)
  put(b[0], b[1], u1, vTop)
  put(b[0], b[1], u1, vTop)
  put(a[2], a[3], u0, vBottom)
  put(b[2], b[3], u1, vBottom)
  return n + 6
}
