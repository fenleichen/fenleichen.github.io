import type {
  LinkKind,
  ProjectEntry,
  PublishedContent,
  PublishedProject,
  PublishedWorkEntry,
  ResolvedLink,
  SiteContent,
  WorkEntry,
} from '../types.ts'
import { parsePeriod, publishPeriod, sortByPeriod } from './timeline.ts'

/**
 * Turns the editable content into what the site actually ships:
 * unpublished work entries are dropped, the rest are dated and sorted
 * newest first, and every link is validated.
 * Runs at build time (see build/site-content.ts), never in the browser.
 */

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i
const SITE_FILE = /^[\w][\w./-]*\.[a-z0-9]{2,5}$/i

const LINK_LABELS: Record<LinkKind, string> = {
  github: 'GitHub',
  linkedin: 'LinkedIn',
  email: 'Email',
  resume: 'Résumé',
}
const LINK_ORDER: LinkKind[] = ['github', 'linkedin', 'email', 'resume']

/** An absolute http(s) URL with a real hostname, optionally restricted to certain hosts. */
export function toWebUrl(value: string, hosts?: string[]): string | null {
  const raw = value.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  if (!host.includes('.') || url.username || url.password) return null
  if (hosts && !hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null
  return url.href
}

export function toMailto(value: string): string | null {
  const address = value.trim().replace(/^mailto:/i, '')
  return EMAIL.test(address) ? `mailto:${address}` : null
}

/**
 * A file served from /public, written relative to the site root so it keeps
 * working when the site lives under a repository subpath on GitHub Pages.
 */
export function toSiteFile(value: string, fileExists: (relativePath: string) => boolean): string | null {
  const path = value.trim().replace(/^\.?\//, '')
  if (!SITE_FILE.test(path) || path.includes('..')) return null
  return fileExists(path) ? path : null
}

export interface PublishOptions {
  /** Whether a path exists inside /public. */
  fileExists: (relativePath: string) => boolean
  /** Whether a file exists in src/assets/projects. Without this, project pictures are not checked. */
  projectImageExists?: (fileName: string) => boolean
}

export interface PublishResult {
  content: PublishedContent
  /** Titles of entries kept out of the build, used to verify nothing leaks. */
  hidden: string[]
  warnings: string[]
}

export function publishContent(source: SiteContent, { fileExists, projectImageExists }: PublishOptions): PublishResult {
  const warnings: string[] = []

  const resolveLink = (kind: LinkKind, value: string): ResolvedLink | null => {
    if (!value.trim()) return null
    let href: string | null = null
    switch (kind) {
      case 'github':
        href = toWebUrl(value, ['github.com'])
        break
      case 'linkedin':
        href = toWebUrl(value, ['linkedin.com'])
        break
      case 'email':
        href = toMailto(value)
        break
      case 'resume':
        href = toWebUrl(value) ?? toSiteFile(value, fileExists)
        if (!href && toSiteFile(value, () => true)) {
          warnings.push(`public/${value.trim().replace(/^\.?\//, '')} isn't there yet, so the Résumé button is hidden until you add it.`)
          return null
        }
        break
    }
    if (!href) {
      warnings.push(`links.${kind} ("${value}") is not a valid ${LINK_LABELS[kind]} link, so it is hidden.`)
      return null
    }
    const external = /^https?:/.test(href)
    return { kind, label: LINK_LABELS[kind], href, external, newTab: external || kind === 'resume' }
  }

  const links = LINK_ORDER.map((kind) => resolveLink(kind, source.links[kind] ?? '')).filter(
    (link): link is ResolvedLink => link !== null,
  )

  const hidden: string[] = []

  /** Drops unpublished entries (remembering their titles), then dates and sorts the rest, newest first. */
  const publishEntries = <T extends WorkEntry>(list: T[], where: string) => {
    const shown = list.filter((entry) => {
      if (entry.published !== false) return true
      hidden.push(entry.title)
      return false
    })
    const dated = shown.map((entry) => ({ entry, period: parsePeriod(entry) }))
    return sortByPeriod(dated, (d) => d.period).map(({ entry, period }) => {
      let url: string | null = null
      if (entry.url?.trim()) {
        url = toWebUrl(entry.url)
        if (!url) warnings.push(`${where} entry "${entry.id}" has an invalid url ("${entry.url}"), so it is not linked.`)
      }
      const published: PublishedWorkEntry = {
        id: entry.id,
        title: entry.title,
        label: entry.label,
        description: entry.description,
        tags: entry.tags.filter((tag) => tag.trim()),
        url,
        period: publishPeriod(period),
      }
      return { entry, published }
    })
  }

  const experience = publishEntries(source.experience.entries, 'experience').map((e) => e.published)

  const projects = publishEntries<ProjectEntry>(source.projects.entries, 'project').map(({ entry, published }): PublishedProject => {
    let image: PublishedProject['image'] = null
    const src = entry.image?.src.trim()
    if (src && entry.image) {
      if (!/^[\w.-]+\.(webp|png|jpe?g|avif)$/i.test(src)) {
        warnings.push(`project "${entry.id}": image "${src}" should be a file name in src/assets/projects, like 'ration.webp'.`)
      } else if (projectImageExists && !projectImageExists(src)) {
        warnings.push(`project "${entry.id}": src/assets/projects/${src} was not found, so the card has no picture.`)
      } else {
        image = { src, alt: entry.image.alt }
      }
    }
    const links = (entry.links ?? []).flatMap((link) => {
      const href = toWebUrl(link.url)
      if (!href) warnings.push(`project "${entry.id}": the "${link.label}" link ("${link.url}") is not a valid URL, so it is hidden.`)
      return href && link.label.trim() ? [{ label: link.label.trim(), href }] : []
    })
    return { ...published, image, links }
  })

  const currently = {
    title: source.currently.title,
    items: source.currently.items.map(({ link, ...item }) => {
      let published: { text: string; href: string } | null = null
      if (link) {
        const href = toWebUrl(link.url)
        if (!href) warnings.push(`currently: the link for "${link.text}" ("${link.url}") is not a valid URL.`)
        else if (!item.text.includes(link.text)) warnings.push(`currently: "${link.text}" doesn't appear in "${item.text}", so it isn't linked.`)
        else published = { text: link.text, href }
      }
      return { ...item, link: published }
    }),
  }

  let portrait: PublishedContent['about']['portrait'] = null
  const portraitSrc = source.about.portrait.src.trim()
  if (portraitSrc) {
    const src = toWebUrl(portraitSrc, undefined) ?? toSiteFile(portraitSrc, fileExists)
    if (src) portrait = { src, alt: source.about.portrait.alt }
    else warnings.push(`about.portrait.src ("${portraitSrc}") was not found in /public and is not a valid URL.`)
  }

  const email = links.find((link) => link.kind === 'email')?.href.replace(/^mailto:/, '') ?? null

  // link previews need absolute addresses, so the image is only offered once the site's address is known
  let siteUrl = ''
  let imageUrl: string | null = null
  if (source.meta.siteUrl.trim()) {
    const url = toWebUrl(source.meta.siteUrl)
    if (!url) warnings.push(`meta.siteUrl ("${source.meta.siteUrl}") is not a valid https address, so link previews have no image.`)
    else {
      siteUrl = url.endsWith('/') ? url : `${url}/`
      const image = toSiteFile(source.meta.image, fileExists)
      if (image) imageUrl = new URL(image, siteUrl).href
      else warnings.push(`meta.image ("${source.meta.image}") was not found in /public, so link previews have no image.`)
    }
  }

  return {
    content: curlApostrophes({
      name: source.name,
      meta: { ...source.meta, siteUrl, imageUrl },
      nav: source.nav,
      hero: source.hero,
      currently,
      links,
      experience: { title: source.experience.title, intro: source.experience.intro, entries: experience },
      projects: { title: source.projects.title, intro: source.projects.intro, entries: projects },
      about: {
        title: source.about.title,
        quote: source.about.quote,
        glance: source.about.glance,
        paragraphs: source.about.paragraphs,
        portrait,
      },
      contact: { ...source.contact, email },
    }),
    hidden,
    warnings,
  }
}

/** Fields that hold addresses or keys rather than visible text. */
const NOT_TEXT = new Set(['href', 'url', 'src', 'id', 'kind', 'iso', 'email', 'status', 'siteUrl', 'image', 'imageUrl'])

/** Turns straight apostrophes in visible text into curly ones (Stripe's → Stripe’s). */
export function curlApostrophes<T>(value: T, key = ''): T {
  if (typeof value === 'string') {
    return (NOT_TEXT.has(key) ? value : value.replace(/(\p{L})'/gu, '$1’')) as T
  }
  if (Array.isArray(value)) return value.map((item) => curlApostrophes(item, key)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, curlApostrophes(v, k)])) as T
  }
  return value
}
