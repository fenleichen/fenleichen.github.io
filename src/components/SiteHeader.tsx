import { useEffect, useRef, useState } from 'react'
import { viewport } from '../lib/viewport.ts'
import type { RippleState } from '../hooks/useRipples.ts'
import { SECTION_IDS } from '../site.ts'
import type { PublishedContent } from '../types.ts'
import { BoatMark, RippleIcon } from './Icons.tsx'

interface Props {
  name: string
  nav: PublishedContent['nav']
  active: string
  ripples: RippleState
}

function useScrolled(threshold = 8) {
  const [scrolled, setScrolled] = useState(false)
  const last = useRef(scrolled)
  useEffect(() => {
    // checked once per frame, and React only hears about it when it changes
    let frame = 0
    const update = () => {
      frame = 0
      const now = viewport.y > threshold
      if (now !== last.current) {
        last.current = now
        setScrolled(now)
      }
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
    }
  }, [threshold])
  return scrolled
}

export function SiteHeader({ name, nav, active, ripples }: Props) {
  const scrolled = useScrolled()
  return (
    <header className="site-header" data-scrolled={scrolled || undefined}>
      <nav className="nav" aria-label="Primary">
        <a className="nav__brand" href="#home">
          <BoatMark className="nav__mark" />
          <span className="nav__name">{name}</span>
        </a>
        <ul className="nav__links">
          {SECTION_IDS.map((id) => (
            <li key={id}>
              <a className="nav__link" href={`#${id}`} aria-current={active === id ? 'true' : undefined}>
                {nav[id]}
              </a>
            </li>
          ))}
        </ul>
        <RippleToggle ripples={ripples} />
      </nav>
    </header>
  )
}

function RippleToggle({ ripples }: { ripples: RippleState }) {
  const { enabled, available, toggle } = ripples
  const on = available && enabled
  const title = !available
    ? 'The water effect needs WebGL, which isn’t available in this browser'
    : `Turn water ripples ${on ? 'off' : 'on'} (shortcut: R)`
  return (
    <button
      type="button"
      className="ripple-toggle"
      aria-label={available ? 'Water ripples' : 'Water ripples (unavailable)'}
      aria-pressed={on}
      aria-disabled={!available || undefined}
      aria-keyshortcuts="R"
      title={title}
      data-on={on || undefined}
      onClick={toggle}
    >
      <RippleIcon className="ripple-toggle__icon" />
      <span className="ripple-toggle__label" aria-hidden="true">
        Ripples <span className="ripple-toggle__state">{on ? 'on' : 'off'}</span>
      </span>
      <kbd className="ripple-toggle__kbd" aria-hidden="true">
        R
      </kbd>
    </button>
  )
}
