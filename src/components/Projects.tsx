import { type KeyboardEvent, type PointerEvent, useCallback, useRef, useState } from 'react'
import { projectImage } from '../site.ts'
import type { PublishedContent, PublishedProject } from '../types.ts'
import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon } from './Icons.tsx'
import { Period } from './Period.tsx'

/** A horizontal drag at least this long (CSS px), and mostly sideways, counts as a swipe. */
const SWIPE = 40

function ProjectCard({ project, active }: { project: PublishedProject; active: boolean }) {
  const src = project.image ? projectImage(project.image.src) : undefined
  return (
    <div className="project__card washed">
      {src && project.image && (
        <img className="project__image" src={src} alt={project.image.alt} width={960} height={600} loading="lazy" decoding="async" draggable={false} />
      )}
      <div className="project__body">
        <h3 className="project__title" id={`project-${project.id}`}>
          {project.title}
        </h3>
        <p className="project__label">{project.label}</p>
        <Period period={project.period} className="project__date" />
        <p className="project__desc">{project.description}</p>
        {project.tags.length > 0 && (
          <ul className="tags" aria-label="Tools and topics">
            {project.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
        {project.links.length > 0 && (
          <div className="project__links">
            {project.links.map((link) => (
              <a
                key={link.href}
                className="sketch-button sketch-button--small"
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={active ? undefined : -1}
              >
                <span>{link.label}</span>
                <ArrowUpRightIcon className="sketch-button__icon" />
                <span className="sr-only"> {project.title} (opens in a new tab)</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * The projects as a carousel: one large card in the middle, its neighbours
 * peeking out on each side (smaller, faded, a little blurred). Arrows, dots,
 * a click on a side card, the left and right arrow keys (while the carousel
 * has focus) and a swipe all move to another project, wrapping around at the
 * ends. With reduced motion the cards switch instantly (see global.css).
 */
export function Projects({ projects }: { projects: PublishedContent['projects'] }) {
  const { entries } = projects
  const n = entries.length
  const [active, setActive] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null)
  const swiped = useRef(false)

  const go = useCallback(
    (index: number) => {
      const next = ((index % n) + n) % n
      setActive(next)
      setAnnouncement(`${entries[next].title}, project ${next + 1} of ${n}`)
    },
    [entries, n],
  )

  if (n === 0) return null

  /** Where a card sits relative to the active one, the short way round: 0, ±1 (peeking), ±2 and beyond (hidden). */
  const offset = (i: number) => {
    let d = (((i - active) % n) + n) % n
    if (d > n / 2) d -= n
    return Math.max(-2, Math.min(2, d))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      go(active + (e.key === 'ArrowRight' ? 1 : -1))
    }
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    swiped.current = false
  }
  const onPointerUp = (e: PointerEvent) => {
    const start = swipe.current
    swipe.current = null
    if (!start || start.id !== e.pointerId) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy) * 1.2) {
      swiped.current = true
      go(active + (dx < 0 ? 1 : -1))
    }
  }

  return (
    <section id="projects" className="section" aria-labelledby="projects-title">
      <div className="container">
        <header className="section__head">
          <h2 id="projects-title" className="section__title">
            {projects.title}
          </h2>
          <p className="section__intro">{projects.intro}</p>
        </header>
        <div
          className="carousel"
          role="region"
          aria-roledescription="carousel"
          aria-label={projects.title}
          tabIndex={0}
          onKeyDown={onKeyDown}
        >
          <div className="carousel__stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => (swipe.current = null)}>
            {entries.map((project, i) => {
              const d = offset(i)
              return (
                <article
                  key={project.id}
                  className="project"
                  data-offset={d}
                  aria-roledescription="slide"
                  aria-label={`${i + 1} of ${n}: ${project.title}`}
                  aria-hidden={d !== 0 || undefined}
                  onClick={
                    d === 0
                      ? undefined
                      : () => {
                          if (swiped.current) return // the end of a swipe, not a tap
                          go(i)
                        }
                  }
                >
                  <ProjectCard project={project} active={d === 0} />
                </article>
              )
            })}
          </div>
          <div className="carousel__controls">
            <button type="button" className="carousel__arrow carousel__arrow--prev" onClick={() => go(active - 1)} aria-label="Previous project">
              <ChevronLeftIcon />
            </button>
            <div className="carousel__dots">
              {entries.map((project, i) => (
                <button
                  key={project.id}
                  type="button"
                  className="carousel__dot"
                  onClick={() => go(i)}
                  aria-label={`Show ${project.title}`}
                  aria-current={i === active ? 'true' : undefined}
                />
              ))}
            </div>
            <button type="button" className="carousel__arrow carousel__arrow--next" onClick={() => go(active + 1)} aria-label="Next project">
              <ChevronRightIcon />
            </button>
          </div>
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
        </div>
      </div>
    </section>
  )
}
