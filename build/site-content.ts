import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { content } from '../src/content.ts'
import { publishContent, type PublishResult } from '../src/lib/publish.ts'

const VIRTUAL_ID = 'virtual:site-content'
const RESOLVED_ID = `\0${VIRTUAL_ID}`

/** Optional, gitignored: unpublished entries kept off GitHub entirely. */
const DRAFTS_FILE = 'src/drafts.local.json'

const TEXT_FILE = /\.(html|css|js|mjs|json|svg|txt|xml|webmanifest|md)$/i

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface Hidden {
  title: string
  /** Where it is marked unpublished, for the error message. */
  source: string
}

/** Titles from the local drafts file. Every entry there counts as unpublished. */
function readDrafts(root: string): Hidden[] {
  const file = path.resolve(root, DRAFTS_FILE)
  if (!existsSync(file)) return []
  let data: unknown
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    // Fail rather than build without the leak check those drafts rely on.
    throw new Error(`[site-content] ${DRAFTS_FILE} is not valid JSON: ${(error as Error).message}`)
  }
  const work = (data as { work?: unknown })?.work
  if (!Array.isArray(work)) throw new Error(`[site-content] ${DRAFTS_FILE} should have a "work" list.`)
  return work.flatMap((entry) => {
    const title = typeof entry?.title === 'string' ? entry.title.trim() : ''
    return title ? [{ title, source: DRAFTS_FILE }] : []
  })
}

/**
 * Link preview tags (Open Graph for LinkedIn, iMessage, Slack...; Twitter/X
 * cards). The image and canonical address need the site's full address, so
 * they are only added once meta.siteUrl is set in src/content.ts.
 */
function socialTags({ meta, name }: PublishResult['content']): string {
  const tags: [string, string, string][] = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', name],
    ['property', 'og:title', meta.title],
    ['property', 'og:description', meta.description],
    ['name', 'twitter:card', meta.imageUrl ? 'summary_large_image' : 'summary'],
    ['name', 'twitter:title', meta.title],
    ['name', 'twitter:description', meta.description],
  ]
  if (meta.siteUrl) tags.push(['property', 'og:url', meta.siteUrl])
  if (meta.imageUrl) {
    tags.push(
      ['property', 'og:image', meta.imageUrl],
      ['property', 'og:image:width', '1200'],
      ['property', 'og:image:height', '630'],
      ['property', 'og:image:alt', meta.imageAlt],
      ['name', 'twitter:image', meta.imageUrl],
      ['name', 'twitter:image:alt', meta.imageAlt],
    )
  }
  const lines = tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`)
  if (meta.siteUrl) lines.push(`<link rel="canonical" href="${escapeHtml(meta.siteUrl)}" />`)
  return lines.join('\n    ')
}

/** Text files in /public, which Vite copies into the build as they are. */
function publicTextFiles(dir: string | false): { fileName: string; text: string }[] {
  if (!dir || !existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && TEXT_FILE.test(entry.name))
    .map((entry) => {
      const full = path.join(entry.parentPath, entry.name)
      return { fileName: path.relative(dir, full).split(path.sep).join('/'), text: readFileSync(full, 'utf8') }
    })
}

/**
 * Serves src/content.ts to the app as `virtual:site-content`, after
 * publishContent() has removed unpublished entries, sorted the timeline and
 * dropped invalid links.
 *
 * Because the app never imports content.ts directly, anything marked
 * `published: false` cannot end up in the bundle. As a second line of
 * defence the build fails if the title of any unpublished entry (from
 * content.ts or the local drafts file) appears in an output file, in any case.
 *
 * Vite restarts the dev server when content.ts changes (it is a config
 * dependency), so edits show up on the next reload.
 */
export function siteContent(): Plugin {
  let result: PublishResult
  let hidden: Hidden[] = []
  let publicDir: string | false = false

  return {
    name: 'site-content',

    configResolved(config) {
      publicDir = config.publicDir
      result = publishContent(content, {
        fileExists: (rel) => {
          if (!config.publicDir) return false
          const file = path.resolve(config.publicDir, rel)
          return file.startsWith(path.resolve(config.publicDir)) && existsSync(file) && statSync(file).isFile()
        },
        projectImageExists: (name) => existsSync(path.resolve(config.root, 'src/assets/projects', name)),
      })
      hidden = [...result.hidden.map((title) => ({ title, source: 'src/content.ts' })), ...readDrafts(config.root)]
      for (const warning of result.warnings) config.logger.warn(`[site-content] ${warning}`)
      // (an address that isn't valid already got its own warning above)
      if (!content.meta.siteUrl.trim()) {
        config.logger.info('[site-content] meta.siteUrl in src/content.ts is empty, so link previews have no image yet.')
      }
      if (config.command === 'serve') {
        const missing = (['github', 'linkedin', 'email', 'resume'] as const).filter(
          (kind) => !result.content.links.some((link) => link.kind === kind),
        )
        if (missing.length) config.logger.info(`[site-content] links not shown yet: ${missing.join(', ')}`)
      }
    },

    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },

    load(id) {
      return id === RESOLVED_ID ? `export default ${JSON.stringify(result.content)}` : undefined
    },

    transformIndexHtml(html) {
      const { meta, name, hero } = result.content
      return html
        .replaceAll('%SITE_SOCIAL%', socialTags(result.content))
        .replaceAll('%SITE_TITLE%', escapeHtml(meta.title))
        .replaceAll('%SITE_DESCRIPTION%', escapeHtml(meta.description))
        .replaceAll('%SITE_NAME%', escapeHtml(name))
        .replaceAll('%SITE_INTRO%', escapeHtml(hero.intro))
    },

    generateBundle(_options, bundle) {
      if (!hidden.length) return
      const outputs = [
        ...Object.values(bundle).map((file) => ({
          fileName: file.fileName,
          text:
            file.type === 'chunk'
              ? file.code
              : typeof file.source === 'string'
                ? file.source
                : TEXT_FILE.test(file.fileName)
                  ? new TextDecoder().decode(file.source)
                  : '',
        })),
        ...publicTextFiles(publicDir),
      ]
      for (const file of outputs) {
        const haystack = file.text.toLowerCase()
        for (const { title, source } of hidden) {
          if (haystack.includes(title.toLowerCase())) {
            this.error(
              `"${title}" is marked unpublished in ${source} but appears in ${file.fileName}. ` +
                'Remove the mention, or publish the entry from src/content.ts.',
            )
          }
        }
      }
    },
  }
}
