# Fenlei Chen: personal site

A static Vite + React + TypeScript site. The background is an original watercolor
of a river at dusk, rendered through a WebGL shader so the water ripples under
the cursor. Dusk deepens into night as you scroll down, and a paper boat floats
down the painted river line beside the timeline.

```bash
npm install
npm run dev       # local development at http://localhost:5173
npm run build     # type-check and build to dist/
npm run preview   # serve the production build at http://localhost:4173
npm run lint
```

## Editing content

Everything the site says lives in **`src/content.ts`**: the intro, the
"Currently" panel, links, the Experience timeline, the Projects carousel, the
About quote, "at a glance" list and paragraph, and the contact note and button
labels.

- **Links**: fill in `links.github`, `links.linkedin`, `links.email`,
  `links.resume`. Empty or invalid values are not rendered (the build prints
  a warning for invalid ones). GitHub and LinkedIn links must point at
  github.com and linkedin.com. For the résumé, either use an https URL or
  put the PDF in `public/` (e.g. `public/resume.pdf`) and write `'resume.pdf'`.
  `links.resume` is already set to `'Fenlei-Chen-Resume.pdf'`: drop that file
  into `public/` and the Résumé button appears (it opens in a new tab). Until
  then the build prints a reminder.
  Valid links appear under the intro and as the buttons in Contact; a valid
  email also gets a **Copy email** button.
- **Experience and Projects**: give each entry a `start` (`'2026-08'`, or
  just `'2026'`) and, unless it was a one-off, an `end`: a date, `'present'`
  or `'incoming'`. The build sorts both lists for you: incoming first, then
  ongoing, then past entries, each newest first. Entries that start in the
  same month keep the order they're listed in. A malformed date stops the
  build with a message naming the entry.
- **Unpublished entries**: an entry with `published: false` is removed at
  build time and never reaches the published HTML or JavaScript. To keep a
  draft off GitHub entirely, put it in `src/drafts.local.json` instead (listed
  in `.gitignore`; same fields, inside a `"work"` list). The build fails if
  the title of any unpublished entry, from either place, appears anywhere in
  the output (in any letter case), so a stray mention can't leak. To publish
  one, move it into `src/content.ts`, fill in its details and dates, and set
  `published: true`.
- **Project pictures**: put an image in `src/assets/projects/` and name it
  in the project's `image.src` (e.g. `'ration.webp'`), with an `alt`
  describing it. 16:10 works best (the covers are 960 x 600). Project
  `links` become buttons on the card, e.g. `{ label: 'Code', url: … }`.
- **"Currently" links**: an item's `link: { text, url }` turns that text into
  a link.
- **Portrait**: put an image in `public/` (e.g. `public/portrait.jpg`) and set
  `about.portrait.src` to `'portrait.jpg'`. It appears above the "at a
  glance" list.
- **Apostrophes**: write them curly (’). Any straight ones in visible text are
  curled at build time.

The dev server restarts automatically when `content.ts` changes.

### Link previews

`meta.siteUrl` in `src/content.ts` is the site's full address. It's empty for
now. Once GitHub Pages gives you the address, put it there, e.g.
`siteUrl: 'https://you.github.io/personal-site/'`. The build then adds the
preview image (`public/og-image.jpg`, 1200 x 630) and the page address to the
Open Graph and Twitter tags, so links shared in Slack, LinkedIn, iMessage and
elsewhere show the card. Until it's set, the build prints a reminder, and
previews show the title and description without the image. `meta.image` and
`meta.imageAlt` name the image and describe it.

## The water

- `src/water/WaterRenderer.ts` owns the WebGL canvas: pointer input,
  the ripple trail, the evening crossfade, and the render loop.
- `src/water/shaders.ts` is the fragment shader: it samples the painting with
  a displacement field made of expanding rings (fading with distance and age),
  a soft dent under the pointer, and a faint shimmer on open water.
- `src/water/WaterBackground.tsx` mounts the canvas, the still copies
  underneath it, and the fireflies, and works out how far into the evening the
  page is.
- `src/water/scene.ts` holds the scene geometry shared with the static fallback.

Behaviour:

- Move the pointer to bend the water under it and leave a dense trail of
  rings; click or tap for a stronger ripple. A resting pointer keeps sending
  rings from under it (at about 80% of an easy move's strength, one every
  0.3 to 0.4 s) until it leaves the window, the tab is hidden, or ripples are
  turned off. On touch screens that stops when the finger lifts. Each ring
  catches the light, with a highlight on one side and a soft shadow on the
  other, so ripples show even on the palest parts of the painting.
  `RING_GAIN` and `RING_LIGHT` in `src/water/shaders.ts` set how strongly
  rings bend the painting and catch the light.
- When nothing is rippling or scrolling, the water sleeps: nothing is drawn
  at all. The shimmer pauses and carries on from the same spot when the water
  wakes.
- **Dusk to night.** There are three versions of the painting: dusk, late
  dusk and night (deep indigo sky, stars, a crescent moon with its reflection
  on the water). Mountains, reeds and water are in exactly the same places in
  all three. As the page scrolls from the top down to Contact, the water
  crossfades dusk → late dusk → night (`skyFromScroll` in
  `WaterBackground.tsx`). Ripples work on every version; at night their
  highlights turn cool and the sunset glints fade. While the sky is changing
  the canvas redraws at up to 30 frames a second, then sleeps again.
- **Fireflies.** At night about ten fireflies drift slowly near the reeds. They
  are CSS animations, paused unless it's night (`FIREFLIES` in
  `WaterBackground.tsx` sets where they hover and which of the four drift
  paths each follows). Phones don't show them.
- **Text at night.** About, Contact and the footer, which are seen over the
  night painting, switch to pale text on faint washes of dark ink (the
  `.night` rules in `src/styles/global.css`); Projects, seen over late dusk,
  keeps paper washes, slightly stronger. All text keeps at least 4.5:1
  contrast at every scroll position.
- The toggle in the nav bar or the **R** key turns ripples on and off; the
  choice is remembered.
- With `prefers-reduced-motion`, ripples start off, and the shimmer, resting
  rings, fireflies and boat stay still (the evening still follows the scroll).
  The river's ink-spreading entrance is skipped too. Without WebGL (or on slow
  software rendering), still copies of the three paintings crossfade the same
  way instead.

### Keeping it smooth

Scrolling drives several things at once (the sky, the river's ink, the boat,
the nav highlight), so a few rules keep phones from dropping frames:

- Per-frame code reads the scroll position and element positions from
  `src/lib/viewport.ts` (the scroll position read at most once per frame,
  element positions measured again only when the layout changes), never from
  `getBoundingClientRect` or `scrollY` directly.
- Only tell React about a change when the value actually changed.
- Animate only `transform` and `opacity`, written out in the keyframes (not
  through CSS variables), so the compositor runs them. Animating
  `box-shadow`, an SVG's inner shapes, or the separate `translate` property
  makes the browser restyle (and sometimes relayout) every frame, even while
  the page sits idle.
- Don't restart a CSS transition on every frame (the river's ink eases in a
  `requestAnimationFrame` loop instead): each restart fires a burst of
  transition events for the page to handle.
- The river line has its own compositor layer, so its ink mask doesn't
  repaint the watercolor washes under it.
- The watercolor washes are pre-painted images, not live SVG filters (see
  The artwork), and on phones the nav bar has a plain, slightly more solid
  wash instead of a frosted blur, which would have to be redone on every
  scroll frame.

On a phone-sized screen, scrolling itself stays smooth even on a slow CPU,
because the browser's compositor scrolls the page; the main thread (the boat,
the sky and the ink) is what slows down first.

## The paper boat

The boat rides the painted river line (`src/components/River.tsx`). As you
scroll it floats down the line, slowing as it passes each timeline dot, and the
dot it's passing lights up amber. When scrolling stops it bobs gently in place.
It's small (46 px wide, 30 px on phones) and sits on the line, in the gutter left
of the text, so it never covers anything. `BOAT_FOLLOWS` sets which point of
the screen it tracks, and `LINGER` how much it slows at the dots. With
`prefers-reduced-motion` it doesn't glide or bob: it sits still beside the
section in view (its dot, the Projects or About heading, or the pool at
Contact).

## The koi

Watercolor koi live in the river (`src/water/koi.ts`): a coral one, and on
wide screens a smaller golden one. Between leaps each swims slowly under the
surface, softly blurred, turning now and then. Every 8 to 14 seconds (the
golden one every 12 to 20) it leaps out in an arc, flicks its tail at the top
and dives back in, about 1.2 seconds in all, with droplets and a strong ripple
where it leaves the water and where it lands. The coral one's first leap comes
4 to 8 seconds after the page opens. Clicking or tapping near one makes it leap
straight away (at most once every 3 seconds).

- **Size.** On wide screens the fish grow with the painting: the coral one is
  about 115 px long on a 1440 px wide screen, 155 px at 1920, never under 100
  or over 160 (`LENGTH`, `LENGTH_MIN`, `LENGTH_MAX`); on phones it's 80 px.
  Much bigger, and there's no clear water left for a leap: at 130 px on a
  1440 x 900 screen, or 90 px on a phone, it never leapt.
- **Hops.** Where there isn't room for a full leap, a fish makes a smaller hop
  instead (0.7 or 0.45 as high, a little shorter and quicker; `HOPS` in
  `koi.ts`). On a 1280 x 800 screen, for instance, the clear water beside the
  content is a strip about 60 px tall, so the fish hops there. It still heads
  for room for a full leap when one is due, and hops only if it finds none.
- **Two fish.** They keep a little apart and take turns to leap. The coral one
  has right of way: the golden one keeps clear of it, and swims off (or sinks
  out of sight) when the coral one comes its way, since otherwise, with so
  little clear water, it would take the only spot and keep the coral one down.
  The golden one is the same painting, hue-shifted, its markings mirrored when
  seen from above (the `.koi--gold` rules in `src/styles/global.css`). Phones
  get only the coral one (`SCHOOL` in `koi.ts`).
- **Never under text.** Text positions are measured when the layout changes;
  the fish only swim to (and leap over) water that's clear of text. If
  scrolling or resizing brings text over one, it dives out of sight and comes
  back up somewhere clear once the page is still. On wide screens they keep to
  the water right of the content; on phones the fish shows only in the gaps
  between the text. Those gaps are too short for a full leap, so on phones it
  leaps 1.1 body lengths high instead of 1.5 (`LEAP_HEIGHT_PHONE`).
- **Cheap.** Each stretch of swimming is planned once and handed to the browser
  as a transform animation that the compositor runs, so swimming costs no
  JavaScript and no redraw of the water; the water wakes only for the splashes
  (`splash()` in `WaterRenderer.ts`).
- With ripples off they still leap, with only the droplets. With
  `prefers-reduced-motion` there are no fish. A hidden tab pauses them.
- At night they have a faint moonlit edge (the `.scene[data-night] .koi-*` rules
  in `src/styles/global.css`).
- The constants at the top of `koi.ts` set their speed, the leap's height and
  reach, and how close a click must be. Their pictures come from `art/painter.js`
  (`paintKoi`): `koi-body.png` and `koi-tail.png` (seen from the side, the tail
  separate so it can flick) and `koi-top.png` (seen from above).

## The artwork

The three paintings (`river-dusk.webp`, `river-late-dusk.webp`,
`river-night.webp`), the boat sprite, the koi, the water mask, the river
stroke and pool, and the brushstroke under the section headings in
`src/assets/` are generated by `art/painter.js`. The late dusk and night versions are regraded
from the dusk painting, so they always line up with it. To repaint, open
`art/painter.html` in Chrome or Edge, try a seed, click **Download all files**,
and copy them into `src/assets/`. The wobble of the hand-drawn buttons is an
SVG filter (`SketchFilter` in `src/components/Sections.tsx`).

The soft washes behind the text (paper by day, dark ink at night) are
pre-painted images in `src/assets/washes/`, made by `art/washes.html` from the
same watercolor filter the site used to run live. Each is a 9-slice image
(CSS `border-image`): the corners and edges keep their painted feather and
only the flat middle stretches, so a wash looks the same on any size of box.
To change them, edit the settings in `art/washes.js`, open `art/washes.html`
from a local web server (for example `npx vite` in the project folder, then
`/art/washes.html`), click **Download all files** into `src/assets/washes/`,
and copy the numbers it prints into the `--wash-*` properties at the top of
`src/styles/global.css` if they changed.

The project covers
for Microsoft AI Studio, Google DeepMind and MIT iQuHack are painted by the
same painter; the Ration and Architect pictures are screenshots of their sites.

The link-preview card is `art/og-card.html`: the dusk painting, the name in
the site's serif and the one-line description, at 1200 x 630. To regenerate
`public/og-image.jpg` after changing it (or the painting), open the file in
Chrome, turn on the DevTools device toolbar at 1200 x 630 and 100%, and run
**Capture screenshot** from the DevTools command menu (Ctrl+Shift+P). Chrome
saves a PNG: either convert it to `public/og-image.jpg`, or save it as
`public/og-image.png` and change `meta.image` to match.

The river is one painted line from the first timeline dot to the pool at
Contact (`src/components/River.tsx` measures both ends). Everything in
Experience, Projects, About and Contact sits to the right of it; the column widths are the
`--date-w`, `--rail-w` and `--course-w` variables in `src/styles/global.css`.
If you change the composition, keep `src/water/scene.ts` in sync
(waterline, horizon).

## Deploying to GitHub Pages

The build uses relative asset paths, so it works at `you.github.io` and at a
repository subpath like `you.github.io/personal-site/` with no configuration.

1. Push this project to a GitHub repository (default branch `main`).
2. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`, which builds and
   publishes `dist/`.

To use absolute paths instead, build with `BASE_PATH=/your-repo/ npm run build`.
