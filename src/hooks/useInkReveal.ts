import { type RefObject, useLayoutEffect } from 'react'

/**
 * Marks each `itemSelector` child of `ref` with `is-inked` as it scrolls into
 * view, so CSS can let its dot spread in like ink. (The river line inks down
 * on its own, see River.tsx.)
 *
 * The container gets `ink-reveal` only while this is active, and the hidden
 * starting state is scoped to that class, so content is fully visible with
 * reduced motion, without IntersectionObserver, or before this effect runs.
 */
export function useInkReveal(ref: RefObject<HTMLElement | null>, itemSelector: string, enabled: boolean) {
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || !enabled || typeof IntersectionObserver === 'undefined') return
    const items = Array.from(root.querySelectorAll<HTMLElement>(itemSelector))
    root.classList.add('ink-reveal')
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('is-inked')
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    )
    for (const item of items) observer.observe(item)
    return () => {
      observer.disconnect()
      root.classList.remove('ink-reveal')
      for (const item of items) item.classList.remove('is-inked')
    }
  }, [ref, itemSelector, enabled])
}
