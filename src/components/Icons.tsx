import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function Stroke({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  )
}

export function GitHubIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

export function LinkedInIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3" y="3" width="18" height="18" rx="4.5" />
      <path d="M8 10.5V16M8 7.75v.01M11.75 16v-5.5M11.75 13.1c0-1.55 1-2.6 2.3-2.6 1.35 0 2.2.95 2.2 2.6V16" />
    </Stroke>
  )
}

export function MailIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7.5 8 5.5 8-5.5" />
    </Stroke>
  )
}

export function ResumeIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M14 3H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7z" />
      <path d="M14 3v4h4M9.5 12h5M9.5 15.5h5" />
    </Stroke>
  )
}

export function CopyIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="8.5" y="8.5" width="12" height="12" rx="3" />
      <path d="M15.5 5.5A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5" />
    </Stroke>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Stroke>
  )
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M14.5 5.5 8 12l6.5 6.5" />
    </Stroke>
  )
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
    </Stroke>
  )
}

export function ArrowUpRightIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M7 17 17 7M9 7h8v8" />
    </Stroke>
  )
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />
    </Stroke>
  )
}

/**
 * A drop and two rings, as three stacked SVGs: the rings pulse while ripples are on, and a whole <svg>
 * can be animated on the compositor, where circles inside one would restyle and relayout the page every frame.
 */
export function RippleIcon({ className, ...props }: IconProps) {
  return (
    <span className={`ripple-icon${className ? ` ${className}` : ''}`} aria-hidden="true">
      <Stroke {...props}>
        <circle cx="12" cy="12" r="1.8" />
      </Stroke>
      <Stroke {...props} className="ring ring--1">
        <circle cx="12" cy="12" r="5.5" />
      </Stroke>
      <Stroke {...props} className="ring ring--2">
        <circle cx="12" cy="12" r="9.5" />
      </Stroke>
    </span>
  )
}

/** Artwork finder: a framed picture under a magnifying glass. */
export function BuildingIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3" y="4" width="13" height="11" rx="2" />
      <path d="m3.5 13 3.5-3.5 2.5 2.5 1.5-1.5 2.5 2.5" />
      <circle cx="16.5" cy="16.5" r="3.2" fill="var(--icon-fill, #fff)" />
      <path d="m18.9 18.9 2.3 2.3" />
    </Stroke>
  )
}

/** Distributed systems: a small network of nodes. */
export function InterestsIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="5.5" cy="12" r="2.2" />
      <circle cx="18.5" cy="5.5" r="2.2" />
      <circle cx="18.5" cy="18.5" r="2.2" />
      <path d="m7.5 11 9-4.5M7.5 13l9 4.5M18.5 7.7v8.6" />
    </Stroke>
  )
}

export function ListeningIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 15.5V12a8 8 0 0 1 16 0v3.5" />
      <rect x="3" y="14" width="4.5" height="6.5" rx="1.8" />
      <rect x="16.5" y="14" width="4.5" height="6.5" rx="1.8" />
    </Stroke>
  )
}

/** The site mark: a little paper boat. */
export function BoatMark(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false" {...props}>
      <path d="M3 17.5 10 19h12l7-1.5-5 7.5H8z" fill="#f4efe8" stroke="#3b4372" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M10 19 16 5l6 14z" fill="#f6e2c4" />
      <path d="M10 19 16 5v14z" fill="#d6d3ea" />
      <path d="M10 19 16 5l6 14z" fill="none" stroke="#3b4372" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M16 5v14" stroke="#3b4372" strokeWidth="1" opacity=".55" />
      <path d="M4 27.5c2.2 0 2.2-1.2 4.4-1.2s2.2 1.2 4.4 1.2 2.2-1.2 4.4-1.2 2.2 1.2 4.4 1.2 2.2-1.2 4.4-1.2 2.2 1.2 2.6 1.2" fill="none" stroke="#3f7c80" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}
