/**
 * Geometry of the painted scene, shared by the WebGL renderer and the static
 * fallback. Keep these numbers in sync with art/painter.js if you repaint the
 * artwork. (The dusk, late dusk and night paintings share the same geometry.)
 */

export const SCENE = {
  width: 2560,
  height: 1600,
  /** Scene-space y (0..1) of the far bank, where open water begins. */
  horizon: 0.555,
} as const

/** How the painting is scaled and cropped to cover a viewport, like CSS `background-size: cover`. */
export interface Cover {
  width: number
  height: number
  offsetX: number
  offsetY: number
}

export function coverRect(viewportW: number, viewportH: number): Cover {
  const scale = Math.max(viewportW / SCENE.width, viewportH / SCENE.height)
  const width = SCENE.width * scale
  const height = SCENE.height * scale
  return { width, height, offsetX: (width - viewportW) / 2, offsetY: (height - viewportH) / 2 }
}
