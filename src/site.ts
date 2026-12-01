import published from 'virtual:site-content'
import type { PublishedContent, ResolvedLink } from './types.ts'

/** Page sections, in order; each is also a nav link. */
export const SECTION_IDS = ['home', 'experience', 'projects', 'about', 'contact'] as const

/** Validated site content (see src/content.ts and build/site-content.ts). */
export const site = published as PublishedContent

/** Files from /public are resolved against the deploy base, so subpaths work. */
export function linkHref(link: ResolvedLink): string {
  return link.external || link.href.startsWith('mailto:') ? link.href : `${import.meta.env.BASE_URL}${link.href}`
}

export function assetHref(src: string): string {
  return /^https?:/.test(src) ? src : `${import.meta.env.BASE_URL}${src}`
}

/** Project pictures live in src/assets/projects; content.ts names them by file name. */
const PROJECT_IMAGES = import.meta.glob<string>('./assets/projects/*.{webp,png,jpg,jpeg,avif}', { eager: true, import: 'default' })

export function projectImage(fileName: string): string | undefined {
  return PROJECT_IMAGES[`./assets/projects/${fileName}`]
}
