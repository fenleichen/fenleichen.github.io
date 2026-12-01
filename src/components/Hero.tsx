import type { ComponentType, SVGProps } from 'react'
import type { RippleState } from '../hooks/useRipples.ts'
import type { CurrentlyIcon, PublishedContent, PublishedCurrentlyItem } from '../types.ts'
import { ArrowDownIcon, BuildingIcon, InterestsIcon, ListeningIcon } from './Icons.tsx'
import { LinkList } from './LinkList.tsx'

const CURRENTLY_ICONS: Record<CurrentlyIcon, ComponentType<SVGProps<SVGSVGElement>>> = {
  building: BuildingIcon,
  interests: InterestsIcon,
  listening: ListeningIcon,
}

interface Props {
  content: PublishedContent
  ripples: RippleState
}

export function Hero({ content, ripples }: Props) {
  const { hero, name, currently, links, nav } = content
  return (
    <section id="home" className="hero" aria-labelledby="home-title">
      <div className="container hero__grid">
        <div className="hero__intro">
          <h1 id="home-title" className="hero__title">
            <span className="hero__greeting">{hero.greeting}</span> <span className="hero__name">{name}</span>.
          </h1>
          <p className="hero__lede">{hero.intro}</p>
          <LinkList links={links} label="Find me elsewhere" className="hero__links" />
          <RippleHint ripples={ripples} />
        </div>

        <aside className="card currently" aria-labelledby="currently-title">
          <h2 id="currently-title" className="currently__title">
            <span className="currently__dot" aria-hidden="true" />
            {currently.title}
          </h2>
          <ul className="currently__list">
            {currently.items.map((item) => {
              const Icon = CURRENTLY_ICONS[item.icon]
              return (
                <li className="currently__item" key={item.label}>
                  <span className="currently__icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <p className="currently__text">
                    <span className="currently__label">{item.label}</span>
                    <CurrentlyText text={item.text} link={item.link} />
                  </p>
                </li>
              )
            })}
          </ul>
        </aside>
      </div>

      <a className="hero__cue" href="#experience">
        <span>{nav.experience}</span>
        <ArrowDownIcon />
      </a>
    </section>
  )
}

/** The item's text, with `link.text` (when there is a link) turned into a link that opens in a new tab. */
function CurrentlyText({ text, link }: { text: string; link: PublishedCurrentlyItem['link'] }) {
  if (!link) return <>{text}</>
  const at = text.indexOf(link.text)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <a className="currently__link" href={link.href} target="_blank" rel="noopener noreferrer">
        {link.text}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      {text.slice(at + link.text.length)}
    </>
  )
}

function RippleHint({ ripples }: { ripples: RippleState }) {
  if (!ripples.available) return null
  return (
    <p className="hero__hint">
      {ripples.enabled ? (
        <>
          <span className="only-fine">
            Move across the water to stir it; click for a bigger ripple. Press <kbd>R</kbd> to switch ripples off.
          </span>
          <span className="only-touch">Tap or drag on the water to make ripples.</span>
        </>
      ) : (
        <>
          <span className="only-fine">
            Ripples are off. Press <kbd>R</kbd> or use the toggle above to turn them on.
          </span>
          <span className="only-touch">Ripples are off. Use the toggle above to turn them on.</span>
        </>
      )}
    </p>
  )
}
