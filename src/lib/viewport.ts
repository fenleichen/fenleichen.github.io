/**
 * Scroll position and layout, for code that runs on every scroll frame (the
 * evening sky, the river's ink and boat, the nav highlight).
 *
 * Asking the browser where things are (scrollY, getBoundingClientRect) when a
 * style has changed since the last frame forces it to recalculate styles there
 * and then, and again once the frame's own changes are made. With several
 * per-frame effects reading and writing in turn, phones lose frames. So the
 * scroll position is read at most once per frame, by whichever per-frame code
 * asks first (a scroll or resize event only marks it stale), and element
 * positions are measured only when the page's layout changes.
 */

let stale = true
let y = 0
let height = 0

function refresh() {
  if (!stale) return
  stale = false
  y = window.scrollY
  height = window.innerHeight
}

/** The current scroll position and viewport height, in CSS pixels. Read them from requestAnimationFrame callbacks. */
export const viewport = {
  get y() {
    refresh()
    return y
  },
  get height() {
    refresh()
    return height
  },
}

if (typeof window !== 'undefined') {
  const markStale = () => {
    stale = true
  }
  window.addEventListener('scroll', markStale, { passive: true, capture: true })
  window.addEventListener('resize', markStale, { passive: true, capture: true })
}

/** An element's top edge in page coordinates (measure only from a layout callback). */
export function pageTop(el: Element): number {
  return el.getBoundingClientRect().top + window.scrollY
}

/**
 * Calls `measure` now and whenever the layout may have moved things: the
 * page resizes (window, fonts, content), or the window does. Returns a
 * function that stops watching.
 */
export function watchLayout(measure: () => void): () => void {
  const run = () => {
    stale = true
    measure()
  }
  run()
  const observer = new ResizeObserver(run)
  observer.observe(document.body)
  window.addEventListener('resize', run, { passive: true })
  let live = true
  void document.fonts?.ready.then(() => live && run())
  return () => {
    live = false
    observer.disconnect()
    window.removeEventListener('resize', run)
  }
}
