import bodyUrl from '../assets/koi-body.png'
import tailUrl from '../assets/koi-tail.png'
import topUrl from '../assets/koi-top.png'
import maskUrl from '../assets/water-mask.png'
import { viewport, watchLayout } from '../lib/viewport.ts'
import { coverRect, SCENE } from './scene.ts'

/**
 * Koi in the river: two on wide screens, one on phones. Between leaps each
 * swims slowly under the surface (the fish seen from above, soft and a little
 * blurred); every so often, or when someone clicks near it, it leaps out in an
 * arc, flicks its tail at the top and dives back in, with droplets and a strong
 * ripple where it leaves the water and where it lands. The fish keep a little
 * apart and take turns to leap.
 *
 * They cost almost nothing while they swim: each stretch of swimming is
 * planned once and handed to the browser as a transform animation, which the
 * compositor runs without JavaScript or a redraw of the water. The water only
 * wakes for the splashes.
 *
 * They never sit under text. Where the text is gets measured when the layout
 * changes; a fish only swims to clear water, and if scrolling brings text over
 * it, it dives out of sight and comes back up somewhere clear once the page is
 * still. On wide screens they keep to the water right of the content.
 */

interface Look {
  /** Length, relative to LENGTH. */
  size: number
  /** Time to its first leap (from when the page opens) and between leaps after that (ms): at random in these ranges. */
  firstLeap: [number, number]
  leapEvery: [number, number]
  /** Extra classes on its pictures (the .koi--* rules in src/styles/global.css). */
  className?: string
  /** Whether it lives on phones too, where the only clear water is the gaps between the text. */
  phone: boolean
}

/**
 * The fish: a coral one everywhere, leaping soon after the page opens, and on wide screens a smaller golden
 * one that leaps less often.
 */
const SCHOOL: Look[] = [
  { size: 1, firstLeap: [4000, 8000], leapEvery: [8000, 14000], phone: true },
  { size: 0.8, firstLeap: [14000, 20000], leapEvery: [12000, 20000], className: 'koi--gold', phone: false },
]

/** Where the fish sits in its sprites (mirrors KOI in art/painter.js). */
const SIDE = { w: 512, h: 224, nose: 476, tailTip: 26, joint: 168 }
const TOP = { w: 384, h: 160, nose: 362, tailTip: 24 }

/**
 * Body length of a fish of size 1 (px). On wider screens it's in proportion to the painting, which is
 * scaled to cover the screen: LENGTH at the painting's full size (2560 px wide), within these bounds. The
 * bounds come from the clear water beside the content: much bigger, and there's nowhere left to leap.
 */
const LENGTH = 205
const LENGTH_MIN = 100
const LENGTH_MAX = 160
const LENGTH_PHONE = 80
/** Body lengths per second. */
const SWIM_SPEED = 0.3
const LEAP_MS = 1200
/**
 * How high the leap rises, and how far forward it carries, in body lengths. On phones it rises a little
 * less: the clear gaps between the text there are never tall enough for a full leap and its splash.
 */
const LEAP_HEIGHT = 1.5
const LEAP_HEIGHT_PHONE = 1.1
const LEAP_TRAVEL = 1.25
/**
 * Leap sizes, tried biggest first: where there isn't room for a full leap (on a 1280 x 800 screen the
 * clear water beside the content is a strip about 60 px tall), the fish makes a smaller hop rather than
 * none. A hop of size s rises s times as high, carries less far forward and is quicker (see hopShape).
 */
const HOPS = [1, 0.7, 0.45]
/** Half the swimming sprite's diagonal, in body lengths: the box it may cover at any angle. */
const REACH = 0.62
/** A click this close to the fish (in body lengths) makes it leap, at most this often. */
const CLICK_REACH = 0.9
const CLICK_COOLDOWN = 3000
/** How far apart the fish keep (in their average body length), where they are and where they're headed. */
const APART = 1.6
/** After one fish lands, how long the others wait before leaping (ms). */
const LEAP_GAP = 1500
/** On wide screens, where there's no text beside it, a fish stays right of this fraction of the width. */
const RIGHT_SIDE = 0.55
/** Clear space kept around text (px). */
const MARGIN = 12
/** Elements the fish shouldn't swim behind, besides text. */
const SOLID = '.card, .carousel, .contact__actions, .hero__links, .hero__cue, .hero__hint, .sketch-button'

type Pt = { x: number; y: number }
type Box = { x0: number; y0: number; x1: number; y1: number }
type Sample = { t: number; x: number; y: number; a: number }

const rand = (a: number, b: number) => a + Math.random() * (b - a)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Puts the fish in the river. `root` is a box covering the scene, behind the page; `splash` makes a strong
 * ripple at a point in viewport coordinates (the water renderer's splash). Returns a function that takes
 * them out again.
 */
export function startKoi(root: HTMLElement, splash: (x: number, y: number) => void): () => void {
  const school: Koi[] = []
  for (const look of SCHOOL) school.push(new Koi({ root, splash, look, school }))
  return () => {
    for (const koi of school) koi.destroy()
  }
}

interface KoiOptions {
  root: HTMLElement
  splash: (x: number, y: number) => void
  look: Look
  /** Every fish in the river, this one included. */
  school: readonly Koi[]
}

class Koi {
  private readonly root: HTMLElement
  private readonly splash: (x: number, y: number) => void
  private readonly look: Look
  private readonly school: readonly Koi[]
  private readonly swimEl: HTMLDivElement
  private readonly leapEl: HTMLDivElement
  private readonly tailEl: HTMLImageElement
  private readonly phone = window.matchMedia('(max-width: 640px)')

  /** Body length (px), and the size of the scene box. */
  private len = LENGTH
  private width = 0
  private height = 0
  private waterTop = 0
  private mask: { w: number; h: number; data: Uint8ClampedArray } | null = null
  /** Text and solid boxes in page coordinates; the header's in viewport coordinates. */
  private obstacles: Box[] = []
  private fixed: Box[] = []

  private state: 'off' | 'hidden' | 'swim' | 'leap' = 'off'
  private pos: Pt = { x: 0, y: 0 }
  private heading = 0
  private swimAnim: Animation | null = null
  private path: Sample[] = []
  private leapAnims: Animation[] = []
  private drops = new Map<Animation, HTMLElement>()
  private leapBox: Box | null = null
  /** Where the leap in the air left the water and where it comes down. */
  private leapEnds: Pt[] = []
  /** When it last came down from a leap (performance.now()). */
  private landed = -Infinity
  private leaps = 0

  private jumpTimer = 0
  private prepTimer = 0
  /** A leap is due but there was no room: the fish is swimming to somewhere it can leap from. */
  private leapPending = false
  private jumpDue = 0
  private jumpLeft = 0
  private restTimer = 0
  private surfaceTimer = 0
  private lastClickLeap = -Infinity
  private scrollFrame = 0
  private stopLayout: () => void = () => {}
  private destroyed = false

  constructor({ root, splash, look, school }: KoiOptions) {
    this.root = root
    this.splash = splash
    this.look = look
    this.school = school
    const extra = look.className ? [look.className] : []
    this.swimEl = document.createElement('div')
    this.swimEl.classList.add('koi-swim', ...extra)
    const top = new Image()
    top.src = topUrl
    top.alt = ''
    this.swimEl.append(top)
    this.leapEl = document.createElement('div')
    this.leapEl.classList.add('koi-leap', ...extra)
    this.tailEl = new Image()
    this.tailEl.src = tailUrl
    this.tailEl.alt = ''
    this.tailEl.className = 'koi-leap__tail'
    const body = new Image()
    body.src = bodyUrl
    body.alt = ''
    this.leapEl.append(this.tailEl, body)
    this.swimEl.style.opacity = '0'
    this.leapEl.style.opacity = '0'
    this.root.append(this.swimEl, this.leapEl)
    this.setState('off')
    void this.start(top, body)
  }

  destroy() {
    this.destroyed = true
    clearTimeout(this.jumpTimer)
    clearTimeout(this.prepTimer)
    clearTimeout(this.restTimer)
    clearTimeout(this.surfaceTimer)
    cancelAnimationFrame(this.scrollFrame)
    this.stopLayout()
    window.removeEventListener('scroll', this.onScroll)
    window.removeEventListener('pointerdown', this.onPointerDown)
    document.removeEventListener('visibilitychange', this.onVisibility)
    for (const a of [this.swimAnim, ...this.leapAnims]) a?.cancel()
    for (const [a, drop] of this.drops) {
      a.cancel()
      drop.remove()
    }
    this.swimEl.remove()
    this.leapEl.remove()
  }

  // ------------------------------------------------------------------ setup

  private async start(...sprites: HTMLImageElement[]) {
    const mask = new Image()
    mask.src = maskUrl
    try {
      await Promise.all([mask.decode(), ...sprites.map((s) => s.decode())])
    } catch {
      return // no fish if its pictures can't load
    }
    if (this.destroyed) return
    // the water mask, scaled down: red marks open water
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 200
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return
    g.drawImage(mask, 0, 0, c.width, c.height)
    this.mask = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data }

    this.stopLayout = watchLayout(this.measure)
    window.addEventListener('scroll', this.onScroll, { passive: true })
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true })
    document.addEventListener('visibilitychange', this.onVisibility)
    this.setState('hidden')
    this.surface()
    this.scheduleLeap(rand(...this.look.firstLeap))
  }

  /** Where the text is, how big the fish is, where the water starts: measured when the layout changes. */
  private measure = () => {
    this.width = this.root.clientWidth
    this.height = this.root.clientHeight
    const cover = coverRect(this.width, this.height)
    this.waterTop = SCENE.horizon * cover.height - cover.offsetY
    const len = this.phone.matches ? LENGTH_PHONE : clamp((LENGTH * cover.width) / SCENE.width, LENGTH_MIN, LENGTH_MAX)
    this.len = len * this.look.size
    const topW = (this.len * TOP.w) / (TOP.nose - TOP.tailTip)
    this.swimEl.style.width = `${topW}px`
    this.swimEl.style.height = `${(topW * TOP.h) / TOP.w}px`
    const sideW = (this.len * SIDE.w) / (SIDE.nose - SIDE.tailTip)
    this.leapEl.style.width = `${sideW}px`
    this.leapEl.style.height = `${(sideW * SIDE.h) / SIDE.w}px`

    const scrollY = window.scrollY
    const boxes: Box[] = []
    const add = (r: DOMRect, dy: number, list: Box[]) => {
      if (r.width < 1 || r.height < 1) return
      list.push({ x0: r.left - MARGIN, y0: r.top + dy - MARGIN, x1: r.right + MARGIN, y1: r.bottom + dy + MARGIN })
    }
    const header = document.querySelector('.site-header')
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (!node.textContent?.trim()) continue
      const el = node.parentElement
      if (!el || el.closest('.scene, script, style, noscript, .site-header')) continue
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) add(r, scrollY, boxes)
    }
    for (const el of document.querySelectorAll(SOLID)) add(el.getBoundingClientRect(), scrollY, boxes)
    this.obstacles = boxes
    this.fixed = []
    if (header) add(header.getBoundingClientRect(), 0, this.fixed)
    this.check()
    if (this.state === 'swim') this.swimFrom(this.currentPos(), this.currentHeading())
    // dived (or was out of sight already): it comes back up once the layout settles, not on the next scroll
    else if (this.state === 'hidden') this.settleSoon()
  }

  // ------------------------------------------------------------------ where it may go

  /** The second fish keeps off phones. */
  private livesHere() {
    return this.look.phone || !this.phone.matches
  }

  private isWater(x: number, y: number) {
    if (!this.mask || y < this.waterTop) return false
    const cover = coverRect(this.width, this.height)
    const u = (x + cover.offsetX) / cover.width
    const v = (y + cover.offsetY) / cover.height
    if (u < 0 || u > 1 || v < 0 || v > 1) return false
    const px = Math.min(this.mask.w - 1, Math.floor(u * this.mask.w))
    const py = Math.min(this.mask.h - 1, Math.floor(v * this.mask.h))
    return this.mask.data[(py * this.mask.w + px) * 4] > 140
  }

  private get leapHeight() {
    return this.phone.matches ? LEAP_HEIGHT_PHONE : LEAP_HEIGHT
  }

  /** The box a swimming fish may cover, at any angle, in viewport coordinates. */
  private swimBox(p: Pt): Box {
    const r = this.len * REACH
    return { x0: p.x - r, y0: p.y - r, x1: p.x + r, y1: p.y + r }
  }
  /**
   * The box a leap (of size `s`, see HOPS) covers: the arc and the fish at its top, the splashes, the fish
   * below at both ends.
   */
  private arcBox(a: Pt, b: Pt, s: number): Box {
    const r = this.len * REACH
    return {
      x0: Math.min(a.x, b.x) - r,
      y0: Math.min(a.y, b.y) - (this.hopShape(s).rise + 0.3 * this.len),
      x1: Math.max(a.x, b.x) + r,
      y1: Math.max(a.y, b.y) + 0.45 * this.len,
    }
  }

  /** No text (at the current scroll position) inside the box. */
  private clear(box: Box) {
    for (const o of this.fixed) if (o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0) return false
    const sy = viewport.y
    for (const o of this.obstacles) {
      if (o.y0 - sy < box.y1 && o.y1 - sy > box.y0 && o.x0 < box.x1 && o.x1 > box.x0) return false
    }
    return true
  }

  /** Where this fish is and where it's headed, while it's in sight: for the others to keep clear of. */
  private places(): Pt[] {
    if (this.state === 'leap') return this.leapEnds
    if (this.state !== 'swim') return []
    const end = this.path[this.path.length - 1]
    return end ? [this.currentPos(), end] : [this.currentPos()]
  }

  /**
   * Far enough from the fish ahead of this one in the school, and from where they're headed, for this one
   * to be at `p`. The first fish goes where it likes and the others give way to it (see makeWay): with
   * little clear water, a smaller fish would otherwise take the only spot and keep the first one down.
   */
  private apart(p: Pt) {
    for (const other of this.school) {
      if (other === this) return true
      const d = (APART * (this.len + other.len)) / 2
      for (const q of other.places()) if (Math.hypot(p.x - q.x, p.y - q.y) < d) return false
    }
    return true
  }

  /** The fish behind this one move off if it's now coming their way, or sink out of sight if they can't. */
  private makeWay() {
    for (const other of this.school.slice(this.school.indexOf(this) + 1)) {
      if (other.state !== 'swim' || other.places().every((q) => other.apart(q))) continue
      if (!other.swimFrom(other.currentPos(), other.currentHeading())) {
        other.dive(true)
        other.settleSoon(2000)
      }
    }
  }

  /** Another fish is in the air, or has only just come down. */
  private othersLeaping() {
    const now = performance.now()
    return this.school.some((o) => o !== this && (o.state === 'leap' || now - o.landed < LEAP_GAP))
  }

  /** Where the fish may swim right now: the open water in view. */
  private bounds(): Box | null {
    const r = this.len * REACH
    const visible = Math.min(this.height, viewport.height)
    const box: Box = { x0: r + 4, y0: Math.max(this.waterTop + this.len * 0.45, r), x1: this.width - r - 4, y1: visible - r }
    return box.x1 - box.x0 > this.len * 0.3 && box.y1 - box.y0 > this.len * 0.2 ? box : null
  }

  /**
   * On wide screens the fish keeps to the water right of the content: right of any text beside it (in its
   * own band of height, give or take a body length), and in the right part of the screen where there's none.
   */
  private rightOfContent(p: Pt) {
    if (this.phone.matches) return true
    const r = this.len * REACH
    const sy = viewport.y
    let right = this.width * RIGHT_SIDE
    for (const o of this.obstacles) {
      if (o.y0 - sy < p.y + r + this.len && o.y1 - sy > p.y - r - this.len) right = Math.max(right, o.x1)
    }
    return p.x - r >= right
  }

  /**
   * A clear, open-water spot to swim to, near `from` if possible. Most tries also want room overhead for a
   * leap of one of `sizes` (see HOPS), so the fish doesn't settle somewhere it can't jump; with `leap`,
   * all of them do (it's swimming somewhere to leap from).
   */
  private pick(from: Pt | null, leap = false, sizes = HOPS): Pt | null {
    const b = this.bounds()
    if (!b) return null
    for (let i = 0; i < 60; i++) {
      let p: Pt
      if (from && i < 40) {
        const a = rand(0, Math.PI * 2)
        const d = (leap ? rand(0.4, 1.4 + i * 0.05) : rand(1.2, 3.2)) * this.len
        p = { x: clamp(from.x + Math.cos(a) * d, b.x0, b.x1), y: clamp(from.y + Math.sin(a) * d * 0.55, b.y0, b.y1) }
      } else {
        p = { x: rand(b.x0, b.x1), y: rand(b.y0, b.y1) }
      }
      const h = this.len * 0.45
      const ok =
        this.isWater(p.x, p.y) &&
        this.isWater(p.x - h, p.y) &&
        this.isWater(p.x + h, p.y) &&
        this.rightOfContent(p) &&
        this.clear(this.swimBox(p)) &&
        this.apart(p)
      // most tries also want room overhead for a leap, so the fish doesn't settle somewhere it can't jump
      if (ok && ((i >= 45 && !leap) || this.roomToLeap(p, sizes))) return p
    }
    return null
  }

  /**
   * Where a leap of size `s` from `p` in direction `dir` would land, if it has room (clear of text, in open
   * water).
   */
  private leapTo(p: Pt, dir: number, s: number): Pt | null {
    const b = this.bounds()
    if (!b) return null
    const p1 = { x: p.x + dir * this.hopShape(s).travel, y: p.y }
    const inside = p1.x >= b.x0 && p1.x <= b.x1 && p1.y >= b.y0 && p1.y <= b.y1
    return inside && this.isWater(p1.x, p1.y) && this.rightOfContent(p1) && this.clear(this.arcBox(p, p1, s)) && this.apart(p1)
      ? p1
      : null
  }

  /** Room at `p` for a leap of one of `sizes`, either way. */
  private roomToLeap(p: Pt, sizes: number[]) {
    return sizes.some((s) => this.leapTo(p, 1, s) || this.leapTo(p, -1, s))
  }

  /** How high (px), how far forward (px) and for how long (ms) a leap of size `s` goes. */
  private hopShape(s: number) {
    return {
      rise: this.leapHeight * s * this.len,
      travel: LEAP_TRAVEL * (0.4 + 0.6 * s) * this.len,
      ms: LEAP_MS * (0.55 + 0.45 * s),
    }
  }

  // ------------------------------------------------------------------ swimming

  /** Comes up somewhere clear (if there is anywhere) and swims. */
  private surface() {
    clearTimeout(this.surfaceTimer)
    // (off phones, the second fish waits for the layout to change rather than looking every few seconds)
    if (this.state !== 'hidden' || document.hidden || !this.livesHere()) return
    const p = this.pick(this.pos.x ? this.pos : null)
    if (!p) {
      this.surfaceTimer = window.setTimeout(() => this.surface(), 2000)
      return
    }
    this.place(p, this.heading)
    this.setState('swim')
    this.swimEl.style.transition = ''
    this.swimEl.style.opacity = ''
    this.swimFrom(p, this.heading)
  }

  /**
   * Out of sight, to wait for clear water. With text arriving over it the fish vanishes at once; giving
   * way to another fish (`fade`), it sinks out of sight where it is.
   */
  private dive(fade = false) {
    clearTimeout(this.restTimer)
    if (this.state === 'swim') {
      this.pos = this.currentPos()
      this.heading = this.currentHeading()
      this.swimEl.style.transform = this.swimTransform(this.pos.x, this.pos.y, this.heading)
    }
    this.swimAnim?.cancel()
    this.swimAnim = null
    this.path = []
    this.leapPending = false
    for (const a of this.leapAnims) a.cancel()
    this.leapAnims = []
    this.leapBox = null
    this.leapEnds = []
    this.leapEl.style.opacity = '0'
    this.swimEl.style.transition = fade ? '' : 'none'
    this.swimEl.style.opacity = '0'
    this.setState('hidden')
  }

  private place(p: Pt, a: number) {
    this.pos = p
    this.heading = a
    this.swimAnim?.cancel()
    this.swimAnim = null
    this.path = []
    this.swimEl.style.transform = this.swimTransform(p.x, p.y, a)
  }

  private swimTransform(x: number, y: number, a: number) {
    const w = (this.len * TOP.w) / (TOP.nose - TOP.tailTip)
    const h = (w * TOP.h) / TOP.w
    return `translate(${(x - w / 2).toFixed(1)}px, ${(y - h / 2).toFixed(1)}px) rotate(${a.toFixed(3)}rad)`
  }

  /**
   * Plans the next stretch of swimming: a smooth curve through a few clear spots, run by the compositor.
   * False if there was nowhere to go (it holds still and looks again shortly).
   */
  private swimFrom(from: Pt, heading: number): boolean {
    clearTimeout(this.restTimer)
    if (this.state !== 'swim') return false
    const pts: Pt[] = [from]
    let prev = from
    for (let i = 0; i < (this.leapPending ? 1 : 3); i++) {
      // heading somewhere to leap from: room for a full leap if there's any in view, else for a hop
      const p = this.leapPending
        ? (this.pick(prev, true, [1]) ?? this.pick(null, true, [1]) ?? this.pick(prev, true) ?? this.pick(null, true))
        : this.pick(prev)
      if (!p) break
      pts.push(p)
      prev = p
    }
    if (pts.length < 2) {
      // nowhere clear to go: hold still for a moment, then look again
      this.restTimer = window.setTimeout(() => this.swimFrom(this.currentPos(), this.currentHeading()), 1500)
      return false
    }
    // a point just ahead of the fish, so it sets off the way it was facing
    const lead = { x: from.x - Math.cos(heading) * this.len * 0.8, y: from.y - Math.sin(heading) * this.len * 0.8 }
    const ctrl = [lead, ...pts, pts[pts.length - 1]]
    const dense: Pt[] = []
    for (let i = 1; i < ctrl.length - 2; i++) {
      const [p0, p1, p2, p3] = [ctrl[i - 1], ctrl[i], ctrl[i + 1], ctrl[i + 2]]
      for (let k = 0; k < 24; k++) {
        const t = k / 24
        const f = (a: number, b: number, c: number, d: number) =>
          0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
        dense.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) })
      }
    }
    dense.push(pts[pts.length - 1])
    // even steps along the curve, each facing along it (no sudden spins)
    const speed = SWIM_SPEED * this.len * (this.leapPending ? 1.4 : rand(0.8, 1.2))
    const step = speed * 0.2
    const samples: Sample[] = []
    let a = heading
    let dist = 0
    let next = 0
    for (let i = 0; i < dense.length; i++) {
      if (i > 0) dist += Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y)
      if (dist < next && i < dense.length - 1) continue
      const j = Math.min(dense.length - 1, i + 2)
      const k = Math.max(0, i - 2)
      if (j !== k) {
        const want = Math.atan2(dense[j].y - dense[k].y, dense[j].x - dense[k].x)
        a += Math.atan2(Math.sin(want - a), Math.cos(want - a))
      }
      const p = dense[i]
      // the curve between two clear spots can bulge toward text: the stretch ends before it would
      if (samples.length > 0 && !(this.isWater(p.x, p.y) && this.clear(this.swimBox(p)))) break
      samples.push({ t: (dist / speed) * 1000, x: p.x, y: p.y, a })
      next = dist + step
    }
    if (samples.length < 2) {
      this.restTimer = window.setTimeout(() => this.swimFrom(this.currentPos(), this.currentHeading()), 800)
      return false
    }
    const duration = samples[samples.length - 1].t
    const anim = this.swimEl.animate(
      samples.map((s) => ({ transform: this.swimTransform(s.x, s.y, s.a), offset: s.t / duration })),
      { duration, easing: 'linear', fill: 'forwards' },
    )
    this.swimAnim?.cancel()
    this.swimAnim = anim
    this.path = samples
    anim.onfinish = () => {
      if (this.swimAnim !== anim) return
      const end = samples[samples.length - 1]
      this.pos = { x: end.x, y: end.y }
      this.heading = end.a
      // arrived somewhere to leap from, and the leap is due
      if (this.leapPending && performance.now() >= this.jumpDue - 50 && this.leap()) {
        this.scheduleLeap()
        return
      }
      // a pause now and then before the next stretch
      this.restTimer = window.setTimeout(() => this.swimFrom(this.pos, this.heading), Math.random() < 0.5 ? rand(300, 1800) : 0)
    }
    this.makeWay()
    return true
  }

  /** Where the fish is now along its current stretch. */
  private currentPos(): Pt {
    const s = this.sampleNow()
    return s ? { x: s.x, y: s.y } : this.pos
  }
  private currentHeading(): number {
    return this.sampleNow()?.a ?? this.heading
  }
  private sampleNow(): Sample | null {
    const anim = this.swimAnim
    const path = this.path
    if (!anim || path.length < 2) return null
    const t = Number(anim.currentTime ?? 0)
    let i = 1
    while (i < path.length - 1 && path[i].t < t) i++
    const a = path[i - 1]
    const b = path[i]
    const k = clamp((t - a.t) / Math.max(1, b.t - a.t), 0, 1)
    return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, a: a.a + (b.a - a.a) * k }
  }

  // ------------------------------------------------------------------ leaping

  private scheduleLeap(ms = rand(...this.look.leapEvery)) {
    clearTimeout(this.jumpTimer)
    clearTimeout(this.prepTimer)
    this.jumpDue = performance.now() + ms
    this.jumpTimer = window.setTimeout(this.onLeapTimer, ms)
    // a few seconds ahead, make sure it'll be somewhere with room to leap
    this.prepTimer = window.setTimeout(this.getReady, Math.max(0, ms - 4500))
  }

  /** Heads for somewhere with room overhead for a full leap, unless it already has room here. */
  private getReady = () => {
    if (this.state !== 'swim' || this.leapPending) return
    const p = this.currentPos()
    if (this.roomToLeap(p, [1])) return
    this.leapPending = true
    this.swimFrom(p, this.currentHeading())
  }

  private onLeapTimer = () => {
    clearTimeout(this.prepTimer)
    // the second fish skips its leaps on phones, where it isn't
    if (!this.livesHere() || this.leap()) {
      this.scheduleLeap()
      return
    }
    // out of sight, no room right here, or another fish in the air: it leaps as soon as it can
    this.getReady()
    clearTimeout(this.jumpTimer)
    this.jumpTimer = window.setTimeout(this.onLeapTimer, 500)
  }

  /**
   * Leaps out of the water (or, short of room, hops: see HOPS), if the arc has room, no text is near it,
   * and no other fish is in the air.
   */
  private leap(): boolean {
    if (this.state !== 'swim' || document.hidden || this.othersLeaping()) return false
    const p0 = this.currentPos()
    const facing = Math.cos(this.currentHeading()) >= 0 ? 1 : -1
    for (const s of HOPS) {
      for (const dir of [facing, -facing]) {
        const p1 = this.leapTo(p0, dir, s)
        if (p1) {
          this.fly(p0, p1, dir, s)
          return true
        }
      }
    }
    return false
  }

  private fly(p0: Pt, p1: Pt, dir: number, s: number) {
    clearTimeout(this.restTimer)
    this.leapPending = false
    this.swimAnim?.cancel()
    this.swimAnim = null
    this.path = []
    // the fish under the surface is the one leaping: it goes at once (it fades back in where it lands)
    this.swimEl.style.transition = 'none'
    this.swimEl.style.opacity = '0'
    this.setState('leap')
    this.leapBox = this.arcBox(p0, p1, s)
    this.leapEnds = [p0, p1]
    this.makeWay()
    this.leaps++
    this.swimEl.dataset.leaps = String(this.leaps)
    this.swimEl.dataset.hop = String(s)

    const w = (this.len * SIDE.w) / (SIDE.nose - SIDE.tailTip)
    const h = (w * SIDE.h) / SIDE.w
    const { rise, ms } = this.hopShape(s)
    const frames: Keyframe[] = []
    const N = 24
    for (let i = 0; i <= N; i++) {
      const t = i / N
      const x = p0.x + (p1.x - p0.x) * t
      const y = p0.y + (p1.y - p0.y) * t - 4 * rise * t * (1 - t)
      // nose up as it leaves the water, level at the top, nose down as it dives back in
      const tilt = Math.atan2(-4 * rise * (1 - 2 * t), Math.abs(p1.x - p0.x)) * 0.75
      frames.push({
        offset: t,
        transform: `translate(${(x - w / 2).toFixed(1)}px, ${(y - h / 2).toFixed(1)}px) rotate(${(dir * tilt).toFixed(3)}rad) scaleX(${dir})`,
        opacity: t < 0.06 ? t / 0.06 : t > 0.94 ? (1 - t) / 0.06 : 1,
      })
    }
    const body = this.leapEl.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' })
    // the tail flicks at the top of the arc
    const tail = this.tailEl.animate(
      [
        { offset: 0, transform: 'rotate(0deg)' },
        { offset: 0.12, transform: 'rotate(8deg)' },
        { offset: 0.38, transform: 'rotate(-4deg)' },
        { offset: 0.48, transform: 'rotate(-24deg)' },
        { offset: 0.56, transform: 'rotate(18deg)' },
        { offset: 0.64, transform: 'rotate(-8deg)' },
        { offset: 0.8, transform: 'rotate(4deg)' },
        { offset: 1, transform: 'rotate(0deg)' },
      ],
      { duration: ms, easing: 'ease-in-out' },
    )
    this.leapAnims = [body, tail]
    this.burst(p0, dir)
    body.onfinish = () => {
      if (!this.leapAnims.includes(body)) return
      this.burst(p1, -dir)
      this.leapAnims = []
      this.leapBox = null
      this.leapEnds = []
      this.landed = performance.now()
      body.cancel()
      this.leapEl.style.opacity = '0'
      this.setState('swim')
      this.place(p1, dir > 0 ? 0 : Math.PI)
      this.swimEl.style.transition = ''
      this.swimEl.style.opacity = ''
      this.swimFrom(p1, dir > 0 ? 0 : Math.PI)
    }
  }

  /** Droplets thrown up where the fish breaks the surface, and a strong ripple in the water. */
  private burst(p: Pt, dir: number) {
    this.splash(p.x, p.y)
    const n = 8
    for (let i = 0; i < n; i++) {
      const drop = document.createElement('span')
      drop.className = 'koi-drop'
      const size = rand(2.5, 5) * (this.len / 100)
      drop.style.width = drop.style.height = `${size.toFixed(1)}px`
      this.root.append(drop)
      const spread = rand(-1, 1)
      const dx = (spread * 0.55 + dir * 0.15) * this.len
      const up = rand(0.25, 0.6) * this.len
      const ms = rand(520, 760)
      const frames: Keyframe[] = []
      for (let k = 0; k <= 6; k++) {
        const t = k / 6
        frames.push({
          offset: t,
          transform: `translate(${(p.x + dx * t - size / 2).toFixed(1)}px, ${(p.y - 4 * up * t * (1 - t) + up * 0.35 * t * t - size / 2).toFixed(1)}px)`,
          opacity: t < 0.7 ? 1 : (1 - t) / 0.3,
        })
      }
      const anim = drop.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' })
      this.drops.set(anim, drop)
      anim.onfinish = () => {
        this.drops.delete(anim)
        drop.remove()
      }
    }
  }

  // ------------------------------------------------------------------ events

  /** (Also shown on the swimming picture as data-state, for looking at in the browser's tools.) */
  private setState(state: Koi['state']) {
    this.state = state
    this.swimEl.dataset.state = state
  }

  /** Scrolling may bring text over the fish: dive if so, and come back up once the page is still. */
  private onScroll = () => {
    if (!this.scrollFrame) this.scrollFrame = requestAnimationFrame(() => this.check())
    this.settleSoon()
  }

  /** Once the page has been still a moment: comes back up if it dived, or replans its swim around the text. */
  private settleSoon(ms = 400) {
    clearTimeout(this.surfaceTimer)
    this.surfaceTimer = window.setTimeout(() => {
      if (this.state === 'hidden') this.surface()
      else if (this.state === 'swim') this.swimFrom(this.currentPos(), this.currentHeading())
    }, ms)
  }

  private check() {
    this.scrollFrame = 0
    if (this.state === 'swim') {
      if (!this.livesHere() || !this.clear(this.swimBox(this.currentPos()))) this.dive()
    } else if (this.state === 'leap') {
      if (!this.livesHere() || (this.leapBox && !this.clear(this.leapBox))) this.dive()
    }
  }

  /** A click near the fish makes it leap straight away (at most every few seconds). */
  private onPointerDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button > 0 || this.state !== 'swim') return
    const target = e.target as Element | null
    if (target?.closest?.('a, button, input, textarea, select, label, [role="button"]')) return
    const p = this.currentPos()
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_REACH * this.len) return
    const now = performance.now()
    if (now - this.lastClickLeap < CLICK_COOLDOWN) return
    if (this.leap()) {
      this.lastClickLeap = now
      this.scheduleLeap()
    }
  }

  /** A hidden tab pauses everything; it carries on where it was when the tab comes back. */
  private onVisibility = () => {
    const all = [this.swimAnim, ...this.leapAnims, ...this.drops.keys()].filter((a): a is Animation => Boolean(a))
    if (document.hidden) {
      for (const a of all) if (a.playState === 'running') a.pause()
      this.jumpLeft = Math.max(0, this.jumpDue - performance.now())
      clearTimeout(this.jumpTimer)
      clearTimeout(this.prepTimer)
      clearTimeout(this.restTimer)
      clearTimeout(this.surfaceTimer)
    } else {
      // only what it paused: playing a finished animation would start it over from the beginning
      for (const a of all) if (a.playState === 'paused') a.play()
      this.scheduleLeap(this.jumpLeft || undefined)
      if (this.state === 'hidden') this.surface()
      // resting between stretches (its rest was cancelled with the tab hidden): off again
      else if (this.state === 'swim' && this.swimAnim?.playState !== 'running') this.swimFrom(this.currentPos(), this.currentHeading())
    }
  }
}
