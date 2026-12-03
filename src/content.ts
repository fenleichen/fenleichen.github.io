import type { SiteContent } from './types.ts'

/**
 * Everything the site says lives in this file.
 *
 * Links
 *   Leave a link as '' until you have it. Only valid values are rendered:
 *   - github:   https://github.com/<you>
 *   - linkedin: https://www.linkedin.com/in/<you>
 *   - email:    you@example.com (or mailto:you@example.com)
 *   - resume:   an https URL, or a PDF you put in /public, e.g. 'resume.pdf'
 *               (it opens in a new tab; the button stays hidden until the file exists)
 *
 * Experience and projects
 *   Both are sorted by date when the site is built: incoming first, then
 *   ongoing, then past entries, each newest first. Entries that start in the
 *   same month keep the order they're listed in here.
 *   - start: 'YYYY-MM' (e.g. '2026-08') or just a year ('2026')
 *   - end:   the same format, 'present' if ongoing, 'incoming' if it hasn't
 *            started yet; leave it out for a one-off like a hackathon
 *   Entries with `published: false` are removed when the site is built, so they
 *   never reach the published HTML or JavaScript. Drafts you'd rather keep off
 *   GitHub entirely can live in src/drafts.local.json (gitignored; see README).
 *   Projects also take an image (a file in src/assets/projects) and links,
 *   each shown as a button on the project's card.
 *
 * Portrait
 *   Put an image in /public (e.g. public/portrait.jpg) and set about.portrait.src
 *   to 'portrait.jpg'.
 *
 * Apostrophes
 *   Write them curly (’). Straight ones in visible text are curled at build time.
 */
export const content: SiteContent = {
  name: 'Fenlei Chen',

  meta: {
    title: 'Fenlei Chen',
    description:
      'Fenlei Chen studies Electrical Engineering & Computer Science and Mathematics at Yale, and likes building systems and figuring out how to prove they work.',
    /**
     * The site's full web address, e.g. 'https://chenfenlei.github.io/personal-website/'.
     * Link previews (LinkedIn, iMessage, Slack) need it to find the preview
     * image, so the image tags are only added once this is filled in.
     */
    siteUrl: 'https://fenleichen.github.io/',
    /** The preview image in /public (1200 x 630; made from art/og-card.html), and what it shows. */
    image: 'og-image.jpg',
    imageAlt: 'Fenlei Chen: software engineer, AI infrastructure, Yale. A watercolor river at dusk.',
  },

  nav: { home: 'Home', experience: 'Experience', projects: 'Projects', about: 'About', contact: 'Contact' },

  hero: {
    greeting: 'Hi, I’m',
    intro:
      'I study Electrical Engineering & Computer Science and Mathematics at Yale. I like building systems and figuring out how to prove they work.',
  },

  currently: {
    title: 'Currently',
    items: [
      {
        icon: 'building',
        label: 'Building',
        text: 'Ration, which makes sure a defense company’s most important AI work runs first when computing power runs short.',
        link: { text: 'Ration', url: 'https://ration-ecru.vercel.app' },
      },
      {
        icon: 'interests',
        label: 'Interested in',
        text: 'ML infrastructure and distributed systems',
      },
      {
        icon: 'listening',
        label: 'Listening to',
        text: 'Keshi, Jay Chou, or K-pop',
      },
    ],
  },

  links: {
    github: 'https://github.com/chenfenlei',
    linkedin: 'https://www.linkedin.com/in/fenlei-chen-199398270/',
    email: 'fenlei.chen@yale.edu',
    resume: 'Fenlei-Chen-Resume.pdf',
  },

  experience: {
    title: 'Experience',
    intro: 'Selected experience.',
    entries: [
      {
        id: 'stripe',
        title: 'Stripe',
        label: 'AI infrastructure',
        description: 'Incoming software engineering intern on Stripe’s AI infrastructure team in Seattle, starting January 2027.',
        tags: ['AI infrastructure'],
        start: '2027-01',
        end: 'incoming',
        published: true,
      },
      {
        id: 'mercor',
        title: 'Mercor',
        label: 'Machine learning engineer',
        description:
          'Designing blind benchmarks that compare coding agents head to head on software-engineering tasks, and automating parts of the judging workflow.',
        tags: ['AI agents', 'Model evaluation', 'Automation'],
        start: '2026-08',
        end: 'present',
      },
      {
        id: 'intersystems',
        title: 'InterSystems',
        label: 'AI review agent',
        description:
          'Built an AI agent that reviews engineers’ change documents before human review, now used by about 10,000 people. Built a 10,000-case evaluation set to tune its feedback.',
        tags: ['LLMs', 'Retrieval', 'Evaluation', 'Developer tools'],
        start: '2026-05',
        end: '2026-08',
      },
      {
        id: 'yale-ta',
        title: 'Yale University',
        label: 'Teaching assistant, computer science',
        description:
          'Teaching assistant for CPSC 2010, Introduction to Computer Science: held office hours and helped students work through problem sets.',
        tags: ['Teaching', 'Computer science'],
        start: '2025-08',
        end: '2026-01',
      },
    ],
  },

  projects: {
    title: 'Projects',
    intro: 'Selected projects.',
    entries: [
      {
        id: 'ration',
        title: 'Ration',
        label: 'Founder · In progress',
        description:
          'Building a self-hosted layer that makes sure a defense company’s most important AI work runs first when computing power or budget runs short, keeps each team on budget, and keeps a record of who used what. Running on real models, with early feedback from five small defense companies.',
        tags: ['AI infrastructure', 'Compute efficiency', 'Defense tech'],
        start: '2026-11',
        end: 'present',
        image: { src: 'ration.webp', alt: 'The Ration website, headed “AI capacity is limited. Spend it where it matters.”' },
        links: [{ label: 'Visit site', url: 'https://ration-ecru.vercel.app/' }],
      },
      {
        id: 'microsoft-ai-studio',
        title: 'Microsoft AI Studio',
        label: 'ML + data pipeline',
        description:
          'Training an interpretable model that predicts which GitHub repositories coding agents can trust, and built the project’s shared data pipeline.',
        tags: ['Machine learning', 'Data engineering', 'GitHub data'],
        start: '2026-08',
        end: 'present',
        image: { src: 'microsoft-ai-studio.webp', alt: 'A watercolor network of linked dots' },
      },
      {
        id: 'architect',
        title: 'Architect',
        label: 'Planning tool',
        description:
          'Built a planning tool that compares human, AI, and hybrid staffing scenarios using project backlogs, costs, and deadlines.',
        tags: ['Scenario modeling', 'Workforce planning', 'Cost analysis'],
        start: '2026',
        end: 'present',
        image: { src: 'architect.webp', alt: 'The Architect website, headed “The Architecture of Efficiency.”' },
        links: [{ label: 'Visit site', url: 'https://architectai.pro' }],
      },
      {
        id: 'google-deepmind',
        title: 'Google DeepMind',
        label: 'Model evaluation',
        description:
          'Evaluated Imagen 3 on geometry, lighting, and 3D consistency and summarized findings by category.',
        tags: ['Imagen 3', 'Generative models', 'Evaluation'],
        start: '2025-12',
        end: '2026-02',
        image: { src: 'google-deepmind.webp', alt: 'A watercolor sphere, cone and cube catching the light' },
      },
      {
        id: 'mit-iquhack',
        title: 'MIT iQuHack',
        label: 'First place overall',
        description:
          'Won first place overall with a team that used D-Wave to tackle the Quadratic Assignment Problem.',
        tags: ['Quantum annealing', 'D-Wave', 'Optimization'],
        start: '2025-02',
        image: { src: 'mit-iquhack.webp', alt: 'A watercolor grid of glowing dots' },
        links: [{ label: 'Code', url: 'https://github.com/Clash-RoYALIES/iquack_website' }],
      },
    ],
  },

  about: {
    title: 'About',
    quote: 'Designing systems, then reasoning carefully about why they work.',
    glance: {
      title: 'At a glance',
      items: [
        { label: 'Yale, Class of 2028', text: 'Electrical Engineering & Computer Science and Mathematics' },
        { label: 'Next', text: 'Stripe, Seattle, January 2027' },
        { label: 'Interested in', text: 'AI infrastructure, machine learning, quantitative finance' },
        { label: 'Off the desk', text: 'tennis, badminton, working out, long walks' },
      ],
    },
    paragraphs: ['I was born in Fuzhou, China, and I’m happiest where engineering and mathematics meet.'],
    portrait: { src: '', alt: 'Portrait of Fenlei Chen' },
  },

  contact: {
    title: 'Contact',
    text: 'Whether it’s a project, a research idea, or a good song recommendation, I’d love to hear from you. Reach out anytime.',
    copyEmail: 'Copy email',
    copied: 'Copied',
  },
}
