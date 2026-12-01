import { type ComponentType, type SVGProps, useEffect, useRef, useState } from 'react'
import { linkHref } from '../site.ts'
import type { LinkKind, ResolvedLink } from '../types.ts'
import { CheckIcon, CopyIcon, GitHubIcon, LinkedInIcon, MailIcon, ResumeIcon } from './Icons.tsx'

const ICONS: Record<LinkKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  github: GitHubIcon,
  linkedin: LinkedInIcon,
  email: MailIcon,
  resume: ResumeIcon,
}

/** For browsers (or insecure pages) without the async clipboard API. */
function copyWithSelection(text: string): boolean {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  area.remove()
  return ok
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyWithSelection(text)
  }
}

interface Props {
  links: ResolvedLink[]
  email: string | null
  copyLabel: string
  copiedLabel: string
}

/**
 * Contact links as large hand-drawn buttons, plus one that copies the email
 * address and shows a small note (also announced to screen readers).
 * Only links that passed validation at build time ever reach this list.
 */
export function ContactActions({ links, email, copyLabel, copiedLabel }: Props) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])

  if (links.length === 0 && !email) return null

  const copy = async () => {
    if (!email) return
    const ok = await copyText(email)
    setState(ok ? 'copied' : 'failed')
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), ok ? 2200 : 6000)
  }

  return (
    <ul className="contact__actions" aria-label="Ways to reach me">
      {links.map((link) => {
        const Icon = ICONS[link.kind]
        return (
          <li key={link.kind}>
            <a
              className="sketch-button"
              href={linkHref(link)}
              {...(link.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              <Icon className="sketch-button__icon" />
              <span>{link.label}</span>
              {link.newTab && <span className="sr-only"> (opens in a new tab)</span>}
            </a>
          </li>
        )
      })}
      {email && (
        <li className="contact__copy">
          <button type="button" className="sketch-button" onClick={copy} data-copied={state === 'copied' || undefined}>
            {state === 'copied' ? <CheckIcon className="sketch-button__icon" /> : <CopyIcon className="sketch-button__icon" />}
            <span>{copyLabel}</span>
          </button>
          <span className="copy-note" role="status" data-show={state !== 'idle' || undefined}>
            {state === 'copied' ? copiedLabel : state === 'failed' ? `Couldn’t copy. The address is ${email}` : ''}
          </span>
        </li>
      )}
    </ul>
  )
}
