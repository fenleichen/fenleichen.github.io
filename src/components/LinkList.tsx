import type { ComponentType, SVGProps } from 'react'
import { linkHref } from '../site.ts'
import type { LinkKind, ResolvedLink } from '../types.ts'
import { GitHubIcon, LinkedInIcon, MailIcon, ResumeIcon } from './Icons.tsx'

const ICONS: Record<LinkKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  github: GitHubIcon,
  linkedin: LinkedInIcon,
  email: MailIcon,
  resume: ResumeIcon,
}

interface Props {
  links: ResolvedLink[]
  label: string
  className?: string
}

/** Only links that passed validation at build time ever reach this list. */
export function LinkList({ links, label, className }: Props) {
  if (links.length === 0) return null
  return (
    <ul className={`link-list ${className ?? ''}`} aria-label={label}>
      {links.map((link) => {
        const Icon = ICONS[link.kind]
        return (
          <li key={link.kind}>
            <a
              className="link-pill"
              href={linkHref(link)}
              {...(link.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              <Icon />
              <span>{link.label}</span>
              {link.newTab && <span className="sr-only"> (opens in a new tab)</span>}
            </a>
          </li>
        )
      })}
    </ul>
  )
}
