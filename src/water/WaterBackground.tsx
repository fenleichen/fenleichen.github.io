import { type CSSProperties, useEffect, useRef, useState } from 'react'
import duskUrl from '../assets/river-dusk.webp'
import lateUrl from '../assets/river-late-dusk.webp'
import nightUrl from '../assets/river-night.webp'
import maskUrl from '../assets/water-mask.png'
import { pageTop, viewport, watchLayout } from '../lib/viewport.ts'
import { startKoi } from './koi.ts'
import { WaterRenderer, type WaterStatus } from './WaterRenderer.ts'

interface Props {
  /** Pointer ripples on or off. */
  enabled: boolean
  /** False when the visitor prefers reduced motion: no shimmer, and the fireflies hold still. */
  motion: boolean
  onStatus: (status: WaterStatus) => void
}

/**
 * Where fireflies hover, in % of the painting (most near the reeds at the edges, a couple mid-river for
 * narrow screens), which way each drifts (the firefly-* keyframes), and how slowly.
 */
const FIREFLIES = [
  { x: 6, y: 71, path: 'ne', d: 13, delay: -2 },
  { x: 13, y: 79, path: 'nw', d: 16, delay: -9 },
  { x: 4, y: 86, path: 'ne', d: 11, delay: -5 },
  { x: 18, y: 67, path: 'sw', d: 15, delay: -12 },
  { x: 81, y: 73, path: 'ne', d: 14, delay: -7 },
  { x: 89, y: 66, path: 'sw', d: 17, delay: -3 },
  { x: 76, y: 82, path: 'ne', d: 12, delay: -10 },
  { x: 94, y: 79, path: 'nw', d: 15, delay: -6 },
  { x: 43, y: 84, path: 'se', d: 18, delay: -4 },
  { x: 57, y: 77, path: 'nw', d: 16, delay: -11 },
]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Where Contact starts and how tall the page is (page coordinates), measured when the layout changes. */
const layout = { contactTop: Number.NaN, pageHeight: 0 }

function measureLayout() {
  const contact = document.getElementById('contact')
  layout.contactTop = contact ? pageTop(contact) : Number.NaN
  layout.pageHeight = document.documentElement.scrollHeight
}

/**
 * How far into the evening, from the page's scroll position: dusk at the top
 * (0), late dusk (1), and night (2) once Contact is in view.
 */
function skyFromScroll(): number {
  if (Number.isNaN(layout.contactTop)) return 0
  const { y, height: vh } = viewport
  const start = vh * 0.3 // the first screen stays at dusk for a moment
  // night once Contact is a third of the way up the screen, or at the very bottom if the page is too short for that
  const contactAt = layout.contactTop - vh * 0.35
  const bottom = layout.pageHeight - vh
  if (y >= bottom - 2) return 2 // the scroll height can be a fraction of a pixel more than scrollY ever reaches
  const end = Math.min(contactAt, bottom)
  return 2 * clamp((y - start) / Math.max(1, end - start), 0, 1)
}

/**
 * The painted river behind the page. A still copy (CSS backgrounds, crossfaded
 * the same way) is always underneath; when WebGL is available the canvas fades
 * in over it and takes over, so there is never a blank background.
 */
export function WaterBackground({ enabled, motion, onStatus }: Props) {
  const sceneRef = useRef<HTMLDivElement>(null)
  const glRef = useRef<HTMLDivElement>(null)
  const koiRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<WaterRenderer | null>(null)
  const [ready, setReady] = useState(false)
  const statusRef = useRef(onStatus)
  const initial = useRef({ enabled, motion })

  useEffect(() => {
    statusRef.current = onStatus
  }, [onStatus])

  useEffect(() => {
    const container = glRef.current
    if (!container) return
    const report = (status: WaterStatus) => {
      setReady(status === 'ready')
      statusRef.current(status)
    }
    measureLayout()
    const renderer = WaterRenderer.create(container, {
      images: { dusk: duskUrl, mask: maskUrl, late: lateUrl, night: nightUrl },
      enabled: initial.current.enabled,
      motion: initial.current.motion,
      sky: skyFromScroll(),
      onStatus: report,
    })
    if (!renderer) {
      report('unsupported')
      return
    }
    rendererRef.current = renderer
    return () => {
      renderer.destroy()
      rendererRef.current = null
    }
  }, [])

  useEffect(() => {
    initial.current.enabled = enabled
    rendererRef.current?.setEnabled(enabled)
  }, [enabled])

  useEffect(() => {
    initial.current.motion = motion
    rendererRef.current?.setMotion(motion)
  }, [motion])

  // the koi (not with reduced motion)
  useEffect(() => {
    const root = koiRef.current
    if (!root || !motion) return
    return startKoi(root, (x, y) => rendererRef.current?.splash(x, y))
  }, [motion])

  // Dusk turns to night as the page scrolls. The value goes to the renderer, and
  // fades the still copies and the fireflies (as inline opacities on just those
  // three elements: a variable inherited by the whole scene would restyle the
  // fireflies too, and restarting their animations is slow).
  useEffect(() => {
    const scene = sceneRef.current
    const late = scene?.querySelector<HTMLElement>('.scene__still--late')
    const night = scene?.querySelector<HTMLElement>('.scene__still--night')
    const fireflies = scene?.querySelector<HTMLElement>('.scene__fireflies')
    if (!scene || !late || !night || !fireflies) return
    let pending = 0
    let last = -1
    let lastCss = -1
    const update = () => {
      pending = 0
      const sky = skyFromScroll()
      if (Math.abs(sky - last) < 0.001) return
      last = sky
      rendererRef.current?.setSky(sky)
      // the still paintings and fireflies fade in steps of 0.02: too small to see, and it spares the
      // browser a restyle on every scroll frame
      const step = Math.round(sky * 50) / 50
      if (step === lastCss) return
      lastCss = step
      scene.dataset.sky = step.toFixed(3) // for tests and debugging; no style depends on it
      late.style.opacity = String(clamp(step, 0, 1))
      night.style.opacity = String(clamp(step - 1, 0, 1))
      fireflies.style.opacity = String(clamp((step - 1.35) / 0.5, 0, 1))
      scene.toggleAttribute('data-night', step > 1.3)
    }
    const onScroll = () => {
      if (!pending) pending = requestAnimationFrame(update)
    }
    const stopWatching = watchLayout(() => {
      measureLayout()
      update()
    })
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(pending)
      stopWatching()
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  return (
    <div className="scene" ref={sceneRef} aria-hidden="true" data-gl-ready={ready || undefined}>
      <div className="scene__still scene__still--dusk" />
      <div className="scene__still scene__still--late" />
      <div className="scene__still scene__still--night" />
      <div className="scene__gl" ref={glRef} />
      <div className="scene__koi" ref={koiRef} />
      <div className="scene__fireflies">
        {FIREFLIES.map((f, i) => (
          <span
            key={i}
            className="firefly"
            style={
              {
                '--x': `${f.x}%`,
                '--y': `${f.y}%`,
                '--path': `firefly-${f.path}`,
                '--d': `${f.d}s`,
                '--delay': `${f.delay}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </div>
  )
}
