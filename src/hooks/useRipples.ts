import { useCallback, useEffect, useState } from 'react'
import type { WaterStatus } from '../water/WaterRenderer.ts'
import { useMediaQuery } from './useMediaQuery.ts'

const STORAGE_KEY = 'fenlei:ripples'
type Choice = 'on' | 'off'

function readChoice(): Choice | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'on' || v === 'off' ? v : null
  } catch {
    return null
  }
}

function saveChoice(choice: Choice) {
  try {
    localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // private mode or storage disabled: the choice just won't persist
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
}

export interface RippleState {
  /** Whether pointer ripples are switched on (ignoring WebGL support). */
  enabled: boolean
  status: WaterStatus
  available: boolean
  reducedMotion: boolean
  announcement: string
  toggle: () => void
  setStatus: (status: WaterStatus) => void
}

/**
 * Ripple on/off state. Defaults to on, or off when the visitor prefers
 * reduced motion; an explicit choice (button or R key) is remembered.
 */
export function useRipples(): RippleState {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [choice, setChoice] = useState<Choice | null>(readChoice)
  const [status, setStatus] = useState<WaterStatus>('loading')
  const [announcement, setAnnouncement] = useState('')

  const enabled = choice ? choice === 'on' : !reducedMotion
  const available = status !== 'unsupported'

  const toggle = useCallback(() => {
    if (!available) return
    const next: Choice = enabled ? 'off' : 'on'
    setChoice(next)
    saveChoice(next)
    setAnnouncement(next === 'on' ? 'Water ripples on' : 'Water ripples off')
  }, [available, enabled])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'r' && e.key !== 'R') return
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
      if (isTypingTarget(e.target)) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  return { enabled, status, available, reducedMotion, announcement, toggle, setStatus }
}
