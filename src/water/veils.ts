/**
 * Where the page's text sits on something of its own: a watercolor wash, a card, a pill, the frosted nav.
 * The koi swim behind all of it, and show through there only faintly (see WaterRenderer), so the text
 * keeps its contrast whatever passes behind. Nothing here steers the fish.
 *
 * Measured when the layout changes. Boxes are in page coordinates, or for fixed elements (the nav) in
 * viewport coordinates, and reach a little past the element, as its wash's feathered edge does.
 */

export interface Veil {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Fixed to the viewport (doesn't scroll). */
  fixed: boolean
}

/** How far past its box a wash reaches, CSS px (the washes' --wash-x/--wash-y, plus a little). */
const REACH = 20
const CLEAR = 'rgba(0, 0, 0, 0)'

export function measureVeils(): Veil[] {
  const paints = new Map<Element, boolean>()
  const fixed = new Map<Element, boolean>()
  const boxes = new Set<Element>()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.textContent?.trim()) continue
    const el = node.parentElement
    if (!el || el.closest('.scene, script, style, noscript, .sr-only, [aria-hidden="true"]')) continue
    // the nearest box that paints something behind this text, or failing that the text's own element
    let box: Element = el
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      if (paintsBehind(a, paints)) {
        box = a
        break
      }
    }
    // a project carousel slides its cards with transforms the layout never hears about: take all of its stage
    boxes.add(box.closest('.carousel__stage') ?? box)
  }
  const out: Veil[] = []
  for (const box of boxes) {
    const r = box.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    const isFixed = isFixedBox(box, fixed)
    const dy = isFixed ? 0 : window.scrollY
    const dx = isFixed ? 0 : window.scrollX
    out.push({ x0: r.left + dx - REACH, y0: r.top + dy - REACH, x1: r.right + dx + REACH, y1: r.bottom + dy + REACH, fixed: isFixed })
  }
  return out
}

/** A background, a wash (a ::before with an image or colour), or frosted glass. */
function paintsBehind(el: Element, cache: Map<Element, boolean>): boolean {
  let v = cache.get(el)
  if (v !== undefined) return v
  const cs = getComputedStyle(el)
  v = cs.backgroundColor !== CLEAR || cs.backgroundImage !== 'none' || cs.borderImageSource !== 'none' || (cs.backdropFilter ?? 'none') !== 'none'
  if (!v) {
    const before = getComputedStyle(el, '::before')
    v = before.content !== 'none' && (before.backgroundImage !== 'none' || before.borderImageSource !== 'none' || before.backgroundColor !== CLEAR)
  }
  cache.set(el, v)
  return v
}

function isFixedBox(el: Element, cache: Map<Element, boolean>): boolean {
  let v = cache.get(el)
  if (v !== undefined) return v
  v = getComputedStyle(el).position === 'fixed' || (el.parentElement !== null && el.parentElement !== document.body && isFixedBox(el.parentElement, cache))
  cache.set(el, v)
  return v
}
