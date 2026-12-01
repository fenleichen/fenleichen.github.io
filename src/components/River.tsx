import { useLayoutEffect, useRef } from 'react'
import boatUrl from '../assets/paper-boat.png'
import { useMediaQuery } from '../hooks/useMediaQuery.ts'
import { viewport, watchLayout } from '../lib/viewport.ts'

/** How far into the pool image (CSS px) the line runs, so the join is hidden under the painted inflow. */
const POOL_JOIN = 10
/** The ink front sits this far up from the bottom of the viewport. */
const INK_FRONT = 0.88
/** How quickly the ink catches up with the front (per second): settles in about a second and a half. */
const INK_EASE = 2.8
/** The boat follows this point of the viewport (fraction of its height) down the river. */
const BOAT_FOLLOWS = 0.5
/** How much the boat slows as it passes each dot (1 would stop it dead for a moment). */
const LINGER = 0.85
/** ...though on long stretches it never drifts more than this far (px) from the middle of the screen. */
const MAX_LAG = 180
/** A dot lights up while the boat is this close to it (px). */
const LIGHT_RANGE = 26

interface Geometry {
  /** Where the line runs, in .river-course coordinates. */
  x: number
  top: number
  length: number
  /** The line's top edge in page coordinates, so per-frame code needn't ask the browser where it is. */
  pageTop: number
  /** Each timeline dot, as a distance down the line. */
  dots: { y: number; el: Element }[]
  /** With reduced motion the boat sits at the nearest of these: the dots, the Projects and About headings, the pool. */
  anchors: number[]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const TAU = Math.PI * 2

/**
 * One painted river from the first timeline dot, down past Projects and
 * About, into the pool at Contact, with the paper boat floating on it. The
 * line is a single element, so the painted texture never shows a seam; its
 * ends are measured from the first dot and the pool, which CSS places on the
 * same rail. With motion allowed, the ink spreads down the line as the page
 * scrolls (the dots ink in on their own, see useInkReveal).
 *
 * Render it as the first child of the .river-course element that holds the
 * timeline and the pool. (It finds that element itself: a parent's ref is not
 * attached yet when a child's layout effect runs.)
 */
export function River() {
  const lineRef = useRef<HTMLDivElement>(null)
  const boatRef = useRef<HTMLDivElement>(null)
  const geo = useRef<Geometry>({ x: 0, top: 0, length: 0, pageTop: 0, dots: [], anchors: [] })
  const nudgeBoat = useRef<() => void>(() => {})
  const nudgeInk = useRef<() => void>(() => {})
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  // place the line between the first dot and the pool, and note where everything sits along it
  useLayoutEffect(() => {
    const line = lineRef.current
    const course = line?.closest<HTMLElement>('.river-course')
    if (!course || !line) return
    const measure = () => {
      const dots = [...course.querySelectorAll('.timeline__dot')]
      const pool = course.querySelector<HTMLElement>('.river__pool')
      const poolParent = pool?.offsetParent
      if (!dots.length || !pool || !poolParent) return
      const base = course.getBoundingClientRect()
      // the dots scale about their centres as they ink in, so the centres are stable
      const centre = (el: Element) => {
        const r = el.getBoundingClientRect()
        return r.top + r.height / 2 - base.top
      }
      const first = dots[0].getBoundingClientRect()
      // the pool scales in when the ink arrives: use its layout position, which ignores that
      const poolTop = poolParent.getBoundingClientRect().top + pool.offsetTop
      const top = centre(dots[0])
      const length = Math.max(0, poolTop - base.top + POOL_JOIN - top)
      const x = first.left + first.width / 2 - base.left
      line.style.left = `${x}px`
      line.style.top = `${top}px`
      line.style.height = `${length}px`
      const along = dots.map((el) => ({ el, y: centre(el) - top }))
      const headings = [...course.querySelectorAll('#projects .section__title, #about .section__title')].map((el) => centre(el) - top)
      const pageTop = base.top + window.scrollY + top
      geo.current = { x, top, length, pageTop, dots: along, anchors: [...along.map((d) => d.y), ...headings, length].sort((a, b) => a - b) }
      nudgeBoat.current()
      nudgeInk.current()
    }
    // the course can change size without the page changing size (and vice versa), so watch both
    const observer = new ResizeObserver(measure)
    observer.observe(course)
    const stopWatching = watchLayout(measure)
    return () => {
      observer.disconnect()
      stopWatching()
    }
  }, [])

  // let the ink spread down the line as it scrolls into view
  useLayoutEffect(() => {
    const line = lineRef.current
    if (!line || reducedMotion) return
    const pool = () => line.closest('.river-course')?.querySelector('.river__pool')
    line.classList.add('river__line--ink')
    // the ink eases after the front in this loop rather than with a CSS transition: restarting a transition
    // on every frame makes the browser fire (and the page handle) a burst of transition events each time
    let target = 0
    let shown = 0
    let written = -1
    let pending = 0
    let lastFrame = 0
    let done = false
    const update = (ms: number) => {
      pending = 0
      const g = geo.current
      target = Math.max(target, viewport.height * INK_FRONT - (g.pageTop - viewport.y))
      const dt = lastFrame ? Math.min(0.1, (ms - lastFrame) / 1000) : 1 / 60
      lastFrame = ms
      shown += (target - shown) * (1 - Math.exp(-dt * INK_EASE))
      if (target - shown < 0.5) shown = target
      const px = Math.round(shown)
      if (px !== written) {
        written = px
        line.style.setProperty('--ink-depth', `${px}px`)
      }
      if (!done && g.length > 0 && shown > g.length) {
        // the ink has reached the end: let the pool fill, stop listening, and run the soft front
        // (the mask's last 90px) on past the end so the whole line shows
        done = true
        pool()?.classList.add('is-filled')
        window.removeEventListener('scroll', onScroll)
        target = Math.max(target, g.length + 120)
      }
      if (shown < target) pending = requestAnimationFrame(update)
      else lastFrame = 0
    }
    const onScroll = () => {
      if (!pending && !done) pending = requestAnimationFrame(update)
    }
    onScroll()
    nudgeInk.current = onScroll
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(pending)
      nudgeInk.current = () => {}
      window.removeEventListener('scroll', onScroll)
      line.classList.remove('river__line--ink')
      line.style.removeProperty('--ink-depth')
      pool()?.classList.remove('is-filled')
    }
  }, [reducedMotion])

  // The paper boat floats down the line with the page, easing past each dot
  // (which lights up), and bobs in place once scrolling stops (CSS). With
  // reduced motion it sits still beside the section in view.
  useLayoutEffect(() => {
    const boat = boatRef.current
    if (!boat) return
    let current = Number.NaN
    let raf = 0
    let lastFrame = 0
    let lastScroll = 0
    const lit = new Set<Element>()

    /** Where the boat should be: a distance down the line. */
    const targetFor = () => {
      const g = geo.current
      if (g.length <= 0) return 0
      const s = clamp(viewport.height * BOAT_FOLLOWS - (g.pageTop - viewport.y), 0, g.length)
      if (reducedMotion) {
        return g.anchors.reduce((best, a) => (Math.abs(a - s) < Math.abs(best - s) ? a : best), g.anchors[0] ?? 0)
      }
      // ease in and out of each stretch between stops, so the boat slows at every dot
      const stops = [...g.dots.map((d) => d.y), g.length]
      for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i]
        const b = stops[i + 1]
        if (s > b && i < stops.length - 2) continue
        const len = b - a
        if (len <= 0) return a
        const u = clamp((s - a) / len, 0, 1)
        const k = Math.min(LINGER, (TAU * MAX_LAG) / len)
        return a + (u - (k * Math.sin(TAU * u)) / TAU) * len
      }
      return s
    }

    const place = () => {
      const g = geo.current
      boat.style.transform = `translate3d(${g.x}px, ${g.top + current}px, 0)`
      for (const d of g.dots) {
        const on = Math.abs(current - d.y) < LIGHT_RANGE
        if (on === lit.has(d.el)) continue
        d.el.classList.toggle('is-lit', on)
        if (on) lit.add(d.el)
        else lit.delete(d.el)
      }
    }

    const tick = (ms: number) => {
      raf = 0
      const dt = lastFrame ? Math.min(0.1, (ms - lastFrame) / 1000) : 1 / 60
      lastFrame = ms
      const target = targetFor()
      if (Number.isNaN(current) || reducedMotion) current = target
      else current += (target - current) * (1 - Math.exp(-dt * 7))
      if (Math.abs(target - current) < 0.3) current = target
      place()
      boat.toggleAttribute('data-placed', true)
      const moving = current !== target || performance.now() - lastScroll < 180
      boat.toggleAttribute('data-moving', moving && !reducedMotion)
      if (moving && !reducedMotion) raf = requestAnimationFrame(tick)
      else lastFrame = 0
    }
    const nudge = () => {
      lastScroll = performance.now()
      if (!raf) raf = requestAnimationFrame(tick)
    }
    nudgeBoat.current = nudge
    nudge()
    window.addEventListener('scroll', nudge, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', nudge)
      nudgeBoat.current = () => {}
      for (const el of lit) el.classList.remove('is-lit')
    }
  }, [reducedMotion])

  return (
    <div className="river" aria-hidden="true">
      <div className="river__line" ref={lineRef} />
      <div className="river-boat" ref={boatRef}>
        <img className="river-boat__body" src={boatUrl} alt="" width={512} height={512} draggable={false} />
      </div>
    </div>
  )
}
