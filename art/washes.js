/*
 * The watercolor washes behind the site's text, painted once into images.
 *
 * Each wash is the same SVG filter the site used to run live on every box:
 * the box's shape, blurred, roughened with fractal noise into a ragged edge,
 * filled with paper (or, at night, ink) and a darker pooled rim. Painting it
 * live cost phones a lot of frames, so it's drawn here onto a canvas and saved
 * as a 9-slice image: the corners and edges keep their painted feather, and
 * only the flat middle stretches to fit each box (CSS border-image).
 */

/** Reference box size, the filter's settings, and how far into the box the painted edge reaches. */
const KINDS = {
  a: { seed: 3, blur: [14, 10], freq: '0.018 0.03', region: [12, 30], box: [600, 280], radius: 18, inner: [42, 34] },
  b: { seed: 11, blur: [14, 10], freq: '0.018 0.03', region: [12, 30], box: [600, 280], radius: 18, inner: [42, 34] },
  c: { seed: 23, blur: [14, 10], freq: '0.018 0.03', region: [12, 30], box: [600, 280], radius: 18, inner: [42, 34] },
  sm: { seed: 5, blur: [9, 8], freq: '0.024 0.034', region: [14, 16], box: [340, 300], radius: 20, inner: [30, 28] },
  date: { seed: 17, blur: [8, 6], freq: '0.03 0.05', region: [28, 70], box: [170, 40], radius: 12, inner: [26, 12] },
}

const TONES = {
  paper: { wash: '#faf8f6', rim: '#d3c8bc' },
  night: { wash: '#141a3d', rim: '#090c22' },
}

/** Every image the site uses: all kinds on paper, and the ones the night sections use in ink. */
export const WASHES = [
  ...Object.keys(KINDS).map((kind) => ({ kind, tone: 'paper' })),
  ...['a', 'b', 'c', 'date'].map((kind) => ({ kind, tone: 'night' })),
]

const SCALE = 2

function filterSvg({ seed, blur, freq, region, box, radius }, tone, pad) {
  const [w, h] = box
  const vw = w + 2 * pad[0]
  const vh = h + 2 * pad[1]
  const t = TONES[tone]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${vw * SCALE}" height="${vh * SCALE}" viewBox="0 0 ${vw} ${vh}">
  <defs>
    <filter id="f" x="-${region[0]}%" y="-${region[1]}%" width="${100 + 2 * region[0]}%" height="${100 + 2 * region[1]}%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation="${blur.join(' ')}" result="soft" />
      <feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="3" seed="${seed}" result="noise" />
      <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0" result="grain" />
      <feComposite in="soft" in2="grain" operator="arithmetic" k1="0" k2="2.4" k3="1.3" k4="-1.15" result="edge" />
      <feGaussianBlur in="edge" stdDeviation="1.6" result="mask" />
      <feFlood flood-color="${t.wash}" />
      <feComposite in2="mask" operator="in" result="paper" />
      <feComponentTransfer in="mask" result="rim"><feFuncA type="table" tableValues="0 0.4 0.5 0.15 0 0" /></feComponentTransfer>
      <feFlood flood-color="${t.rim}" />
      <feComposite in2="rim" operator="in" result="pooled" />
      <feMerge><feMergeNode in="paper" /><feMergeNode in="pooled" /></feMerge>
    </filter>
  </defs>
  <rect x="${pad[0]}" y="${pad[1]}" width="${w}" height="${h}" rx="${radius}" fill="#000" filter="url(#f)" />
</svg>`
}

/**
 * Paints one wash and crops it to where the paint reaches. Returns the canvas, its file name, and the
 * border-image numbers: slice (image px), width and outset (CSS px).
 */
export async function paintWash({ kind, tone }) {
  const k = KINDS[kind]
  const [w, h] = k.box
  // room for the whole filter region around the box
  const pad = [Math.ceil((w * k.region[0]) / 100), Math.ceil((h * k.region[1]) / 100)]
  const url = URL.createObjectURL(new Blob([filterSvg(k, tone, pad)], { type: 'image/svg+xml' }))
  const img = new Image()
  img.src = url
  await img.decode()
  const full = document.createElement('canvas')
  full.width = img.naturalWidth
  full.height = img.naturalHeight
  const g = full.getContext('2d', { willReadFrequently: true })
  g.drawImage(img, 0, 0)
  URL.revokeObjectURL(url)

  // how far past the box the paint reaches, on the furthest side (so the image stays centred on the box);
  // the noise leaves the odd isolated speck far from the edge, too faint to see, so a row or column only
  // counts once it holds a few painted pixels
  const { data } = g.getImageData(0, 0, full.width, full.height)
  const rows = new Array(full.height).fill(0)
  const cols = new Array(full.width).fill(0)
  for (let y = 0; y < full.height; y++)
    for (let x = 0; x < full.width; x++)
      if (data[(y * full.width + x) * 4 + 3] > 4) {
        rows[y]++
        cols[x]++
      }
  const MIN = 24
  const x0 = cols.findIndex((n) => n >= MIN)
  const x1 = cols.findLastIndex((n) => n >= MIN)
  const y0 = rows.findIndex((n) => n >= MIN)
  const y1 = rows.findLastIndex((n) => n >= MIN)
  const bx0 = pad[0] * SCALE
  const by0 = pad[1] * SCALE
  const outset = [
    Math.ceil(Math.max(by0 - y0, y1 + 1 - (by0 + h * SCALE), 0) / SCALE),
    Math.ceil(Math.max(bx0 - x0, x1 + 1 - (bx0 + w * SCALE), 0) / SCALE),
  ]
  const canvas = document.createElement('canvas')
  canvas.width = (w + 2 * outset[1]) * SCALE
  canvas.height = (h + 2 * outset[0]) * SCALE
  canvas.getContext('2d').drawImage(full, bx0 - outset[1] * SCALE, by0 - outset[0] * SCALE, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)

  const width = [outset[0] + k.inner[1], outset[1] + k.inner[0]] // vertical, horizontal (CSS px)
  const slice = width.map((v) => v * SCALE)
  const file = `wash-${kind}${tone === 'night' ? '-night' : ''}.webp`
  // the edges must leave a middle to stretch: with none, browsers fill the gap from a single edge row (a line)
  if (2 * width[0] >= h + 2 * outset[0] || 2 * width[1] >= w + 2 * outset[1]) {
    throw new Error(`${file}: the edges fill the whole image; make inner smaller or the box bigger`)
  }
  const css = `url('../assets/washes/${file}') ${slice[0]} ${slice[1]} fill / ${width[0]}px ${width[1]}px / ${outset[0]}px ${outset[1]}px stretch`
  return { file, canvas, outset, slice, width, css }
}
