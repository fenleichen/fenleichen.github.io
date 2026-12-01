import { useEffect, useRef, useState } from 'react'
import { pageTop, viewport, watchLayout } from '../lib/viewport.ts'

/**
 * The id of the section crossing the upper-middle of the viewport, for
 * highlighting the matching nav link. At the very bottom of the page the
 * last section wins, even if it is too short to reach that line.
 */
export function useActiveSection(ids: readonly string[]): string {
  const [active, setActive] = useState(ids[0] ?? '')
  // what was last set, so scrolling doesn't ask React for a render on every frame
  const last = useRef(active)

  useEffect(() => {
    let frame = 0
    // where each section starts, and how tall the page is, measured when the layout changes
    let tops: { id: string; top: number }[] = []
    let pageHeight = 0
    const update = () => {
      frame = 0
      const line = viewport.y + viewport.height * 0.35
      const atBottom = viewport.y + viewport.height >= pageHeight - 4
      let current = ids[0] ?? ''
      if (atBottom) {
        current = ids[ids.length - 1] ?? current
      } else {
        for (const { id, top } of tops) if (top <= line) current = id
      }
      if (current !== last.current) {
        last.current = current
        setActive(current)
      }
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const stopWatching = watchLayout(() => {
      tops = ids.flatMap((id) => {
        const el = document.getElementById(id)
        return el ? [{ id, top: pageTop(el) }] : []
      })
      pageHeight = document.documentElement.scrollHeight
      update()
    })
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      stopWatching()
      window.removeEventListener('scroll', schedule)
    }
  }, [ids])

  return active
}
