import { type CSSProperties, useRef } from 'react'
import { useInkReveal } from '../hooks/useInkReveal.ts'
import { useMediaQuery } from '../hooks/useMediaQuery.ts'
import { assetHref } from '../site.ts'
import type { PublishedContent } from '../types.ts'
import poolUrl from '../assets/river-pool.webp'
import { ContactActions } from './ContactActions.tsx'
import { ArrowUpRightIcon } from './Icons.tsx'
import { Period } from './Period.tsx'

/**
 * The wobble filter for the hand-drawn contact buttons. (The watercolor washes
 * behind the text are pre-painted images now: see art/washes.html.)
 */
export function SketchFilter() {
  return (
    <svg className="svg-filters" width="0" height="0" aria-hidden="true" focusable="false">
      {/* a pen line that wobbles, for the hand-drawn buttons */}
      <filter id="sketch" x="-4%" y="-20%" width="108%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={8} result="wobble" />
        <feDisplacementMap in="SourceGraphic" in2="wobble" scale={3.5} xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  )
}

/**
 * Experience as a river timeline: a painted stroke runs down the left
 * with an ink-drop dot per entry. Entries arrive sorted newest first (see
 * src/lib/timeline.ts). Each entry is focusable so keyboard users get the
 * same highlight as hover; an entry with a link uses the link instead.
 */
export function Experience({ experience }: { experience: PublishedContent['experience'] }) {
  const listRef = useRef<HTMLOListElement>(null)
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  useInkReveal(listRef, '.timeline__item', !reducedMotion)

  return (
    <section id="experience" className="section" aria-labelledby="experience-title">
      <div className="container">
        <header className="section__head">
          <h2 id="experience-title" className="section__title">
            {experience.title}
          </h2>
          <p className="section__intro">{experience.intro}</p>
        </header>
        <ol className="timeline" ref={listRef}>
          {experience.entries.map((entry, index) => (
            <li key={entry.id} className="timeline__item" style={{ '--i': index } as CSSProperties}>
              <article
                className="timeline__entry"
                aria-labelledby={`experience-${entry.id}`}
                tabIndex={entry.url ? undefined : 0}
              >
                <Period period={entry.period} className="timeline__date" />
                <span className="timeline__rail" aria-hidden="true">
                  <span className="timeline__dot" />
                </span>
                <div className="timeline__body">
                  <h3 id={`experience-${entry.id}`} className="timeline__title">
                    {entry.url ? (
                      <a href={entry.url} target="_blank" rel="noopener noreferrer">
                        {entry.title}
                        <ArrowUpRightIcon className="timeline__arrow" />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      entry.title
                    )}
                  </h3>
                  <p className="timeline__label">{entry.label}</p>
                  <p className="timeline__desc">{entry.description}</p>
                  {entry.tags.length > 0 && (
                    <ul className="tags" aria-label="Tools and topics">
                      {entry.tags.map((tag) => (
                        <li key={tag}>{tag}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export function About({ about }: { about: PublishedContent['about'] }) {
  const { portrait, glance } = about
  return (
    <section id="about" className="section night" aria-labelledby="about-title">
      <div className="container">
        <header className="section__head">
          <h2 id="about-title" className="section__title">
            {about.title}
          </h2>
        </header>
        <div className="about">
          <figure className="about__quote washed">
            <blockquote>
              <p>{about.quote}</p>
            </blockquote>
          </figure>
          <div className="about__glance washed">
            {portrait && (
              <img
                className="about__portrait"
                src={assetHref(portrait.src)}
                alt={portrait.alt}
                width={480}
                height={600}
                loading="lazy"
                decoding="async"
              />
            )}
            <h3 className="about__glance-title">{glance.title}</h3>
            <dl className="glance">
              {glance.items.map((item) => (
                <div key={item.label} className="glance__item">
                  <dt>{item.label}</dt>
                  <dd>{item.text}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="about__text washed">
            {about.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

export function Contact({ contact, links }: Pick<PublishedContent, 'contact' | 'links'>) {
  return (
    <section id="contact" className="section section--contact night" aria-labelledby="contact-title">
      <div className="container contact">
        {/* where the river ends: a small painted pool on the timeline's rail */}
        <img className="river__pool" src={poolUrl} alt="" aria-hidden="true" width={120} height={64} draggable={false} />
        <header className="section__head">
          <h2 id="contact-title" className="section__title">
            {contact.title}
          </h2>
        </header>
        <p className="contact__text washed">{contact.text}</p>
        <ContactActions links={links} email={contact.email} copyLabel={contact.copyEmail} copiedLabel={contact.copied} />
      </div>
    </section>
  )
}

const YEAR = new Date().getFullYear()

export function Footer({ name }: { name: string }) {
  return (
    <footer className="site-footer night">
      <div className="site-footer__inner washed">
        <p>
          © {YEAR} {name}
        </p>
        <p>
          River at dusk, painted in code for this site.
          <span className="only-fine">
            {' '}
            Press <kbd>R</kbd> to toggle ripples.
          </span>
        </p>
      </div>
    </footer>
  )
}
