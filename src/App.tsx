import { Hero } from './components/Hero.tsx'
import { River } from './components/River.tsx'
import { Projects } from './components/Projects.tsx'
import { About, Contact, Experience, Footer, SketchFilter } from './components/Sections.tsx'
import { SiteHeader } from './components/SiteHeader.tsx'
import { useActiveSection } from './hooks/useActiveSection.ts'
import { useRipples } from './hooks/useRipples.ts'
import { SECTION_IDS, site } from './site.ts'
import { WaterBackground } from './water/WaterBackground.tsx'

export default function App() {
  const ripples = useRipples()
  const active = useActiveSection(SECTION_IDS)

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <WaterBackground
        enabled={ripples.enabled && ripples.available}
        motion={!ripples.reducedMotion}
        onStatus={ripples.setStatus}
      />
      <SketchFilter />
      <SiteHeader name={site.name} nav={site.nav} active={active} ripples={ripples} />
      <main id="main" tabIndex={-1}>
        <Hero content={site} ripples={ripples} />
        {/* one painted river runs from the first job, past Projects and About, to a pool at Contact */}
        <div className="river-course">
          <River />
          <Experience experience={site.experience} />
          <Projects projects={site.projects} />
          <About about={site.about} />
          <Contact contact={site.contact} links={site.links} />
        </div>
      </main>
      <Footer name={site.name} />
      <p className="sr-only" aria-live="polite">
        {ripples.announcement}
      </p>
    </>
  )
}
