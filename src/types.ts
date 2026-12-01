/** Shapes for src/content.ts and for what the build hands to the app. */

export type LinkKind = 'github' | 'linkedin' | 'email' | 'resume'

export interface WorkEntry {
  /** Stable key; letters, numbers and dashes. */
  id: string
  /** Company or project name, shown as the entry title. */
  title: string
  /** Role or project label shown under the title. */
  label: string
  description: string
  /** A few relevant technologies or topics. */
  tags: string[]
  /** When it started: 'YYYY-MM' (e.g. '2026-08') or just a year ('2026'). */
  start: string
  /**
   * When it ended, in the same format; 'present' if it is ongoing, 'incoming'
   * if it hasn't started yet. Leave it out for a one-off, like a hackathon.
   */
  end?: string
  /** Optional link for the entry title. Rendered only when it is a valid http(s) URL. */
  url?: string
  /**
   * Set to false to keep an entry out of the published site entirely: it is
   * removed at build time, so it never reaches the HTML or JavaScript bundle.
   * Defaults to true.
   */
  published?: boolean
}

/** A project: a work entry with a picture and buttons, shown in the Projects carousel. */
export interface ProjectEntry extends WorkEntry {
  /** A file in src/assets/projects (e.g. 'ration.webp'), and a description of it for screen readers. */
  image?: { src: string; alt: string }
  /** Buttons on the card, e.g. { label: 'Code', url: 'https://github.com/…' }. Only valid http(s) URLs are shown. */
  links?: { label: string; url: string }[]
}

export type CurrentlyIcon = 'building' | 'interests' | 'listening'

export interface CurrentlyItem {
  icon: CurrentlyIcon
  label: string
  text: string
  /** Turns `link.text` (which must appear in `text`) into a link. */
  link?: { text: string; url: string }
}

export interface SiteContent {
  name: string
  meta: {
    /** Browser tab and search result title. */
    title: string
    /** Search result and link preview description. */
    description: string
    /** The site's full address (https://…/), needed for link preview images. Empty until it's deployed. */
    siteUrl: string
    /** Link preview image: a file in /public, and a description of it. */
    image: string
    imageAlt: string
  }
  nav: { home: string; experience: string; projects: string; about: string; contact: string }
  hero: {
    /** Text before your name in the heading, e.g. "Hi, I’m". */
    greeting: string
    intro: string
  }
  currently: {
    title: string
    items: CurrentlyItem[]
  }
  /** Leave a value empty ('') until you have it; empty or invalid links are not rendered. */
  links: Record<LinkKind, string>
  experience: {
    title: string
    intro: string
    entries: WorkEntry[]
  }
  projects: {
    title: string
    intro: string
    entries: ProjectEntry[]
  }
  about: {
    title: string
    /** Shown large, in the serif face. */
    quote: string
    /** A short list next to the quote: a small label and a line of text each. */
    glance: { title: string; items: { label: string; text: string }[] }
    paragraphs: string[]
    /** `src` is a file in /public (e.g. 'portrait.jpg') or an https URL. Empty = no portrait. */
    portrait: { src: string; alt: string }
  }
  contact: {
    title: string
    text: string
    /** Label of the button that copies your email address, and the note it shows. */
    copyEmail: string
    copied: string
  }
}

// ---- What the app receives after the build step has validated everything.

export interface ResolvedLink {
  kind: LinkKind
  label: string
  href: string
  external: boolean
  /** Opens in a new tab: other sites, and the résumé. */
  newTab: boolean
}

/** A date as shown on the timeline; `iso` (e.g. '2026-08') feeds <time datetime>, null for "Present". */
export interface PublishedDate {
  iso: string | null
  text: string
}

export interface PublishedWorkEntry {
  id: string
  title: string
  label: string
  description: string
  tags: string[]
  url: string | null
  /** `end` is null for a one-off (a single month or year); `status` is set when it reads Present or Incoming. */
  period: { start: PublishedDate; end: PublishedDate | null; status: 'present' | 'incoming' | null }
}

export interface PublishedProject extends PublishedWorkEntry {
  /** `src` is a file name in src/assets/projects (resolved by the app), or null without a picture. */
  image: { src: string; alt: string } | null
  links: { label: string; href: string }[]
}

export interface PublishedCurrentlyItem extends Omit<CurrentlyItem, 'link'> {
  link: { text: string; href: string } | null
}

export interface PublishedContent {
  name: string
  /** `siteUrl` normalized to end in a slash (or ''); `imageUrl` absolute, or null until the address is known. */
  meta: SiteContent['meta'] & { imageUrl: string | null }
  nav: SiteContent['nav']
  hero: SiteContent['hero']
  currently: { title: string; items: PublishedCurrentlyItem[] }
  links: ResolvedLink[]
  experience: { title: string; intro: string; entries: PublishedWorkEntry[] }
  projects: { title: string; intro: string; entries: PublishedProject[] }
  about: Omit<SiteContent['about'], 'portrait'> & { portrait: { src: string; alt: string } | null }
  /** `email` is the validated address for the copy button, or null without one. */
  contact: SiteContent['contact'] & { email: string | null }
}
