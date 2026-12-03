/*
 * River at dusk: a procedural watercolor painter for the site background.
 *
 * Open art/painter.html in Chrome or Edge, then use the buttons to repaint
 * with a new seed or download the files the site uses:
 *   src/assets/river-dusk.webp    the painting (2560 x 1600)
 *   src/assets/river-late-dusk.webp, river-night.webp
 *                                 the same scene later in the evening (they line up exactly)
 *   src/assets/paper-boat.png     the boat sprite (512 x 512, transparent)
 *   src/assets/water-mask.png     R = open water, G = amber sun path (640 x 400)
 *   src/assets/river-stroke.webp  the timeline's river, tiles vertically (40 x 960)
 *   src/assets/river-pool.webp    where the river ends, at Contact (240 x 128)
 *   src/assets/brush-underline.webp  the stroke under section headings (640 x 88)
 *   src/assets/projects/microsoft-ai-studio.webp, google-deepmind.webp,
 *   mit-iquhack.webp  painted covers for project cards (960 x 600)
 *   src/assets/koi-kohaku.webp, koi-ogon.webp  the two koi, red-and-white and gold, each an atlas
 *                                 (1024 x 1024) of the fish from above, from the side and a fin
 *                                 on its own (see KOI below)
 *
 * The watercolor look comes from stacking many low-opacity, randomly deformed
 * copies of each shape (after Tyler Hobbs' layered-polygon technique), glazing
 * them with multiply blending, then adding paper tooth and pigment granulation.
 *
 * Geometry shared with the site lives in src/water/scene.ts: keep
 * BOAT_WATERLINE and the 16:10 scene size in sync if you change them here.
 */
;(() => {
  'use strict'

  const SCENE_W = 2560
  const SCENE_H = 1600
  const BOAT_SIZE = 512
  /** Sprite-space y (0..1) of the boat's waterline. Mirrors BOAT_SPRITE.waterline. */
  const BOAT_WATERLINE = 330 / 512

  // ---------------------------------------------------------------- random
  let R = Math.random
  function mulberry32(a) {
    return function () {
      a |= 0
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const rand = (a = 0, b = 1) => a + (b - a) * R()
  const pick = (arr) => arr[Math.floor(R() * arr.length)]
  function gauss() {
    let u = 0
    let v = 0
    while (u === 0) u = R()
    while (v === 0) v = R()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }

  // ---------------------------------------------------------------- math
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
  const lerp = (a, b, t) => a + (b - a) * t
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  function rgbToHex([r, g, b]) {
    return '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')
  }
  function mixHex(a, b, t) {
    const x = hexToRgb(a)
    const y = hexToRgb(b)
    return rgbToHex([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)])
  }
  function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex)
    return `rgba(${r},${g},${b},${a})`
  }
  /** Piecewise-linear color ramp: stops = [[t, '#hex'], ...] sorted by t. */
  function ramp(stops) {
    return (t) => {
      t = clamp(t, 0, 1)
      for (let i = 1; i < stops.length; i++) {
        if (t <= stops[i][0]) {
          const [t0, c0] = stops[i - 1]
          const [t1, c1] = stops[i]
          return mixHex(c0, c1, (t - t0) / (t1 - t0 || 1))
        }
      }
      return stops[stops.length - 1][1]
    }
  }

  function valueNoise1D() {
    const N = 1024
    const v = new Float32Array(N)
    for (let i = 0; i < N; i++) v[i] = R()
    return (x) => {
      const i = Math.floor(x)
      const t = x - i
      const s = t * t * (3 - 2 * t)
      const a = v[((i % N) + N) % N]
      const b = v[(((i + 1) % N) + N) % N]
      return a + (b - a) * s
    }
  }
  function fbm1(noise, x, oct = 4) {
    let sum = 0
    let amp = 1
    let f = 1
    let norm = 0
    for (let o = 0; o < oct; o++) {
      sum += amp * noise(x * f + o * 17.3)
      norm += amp
      amp *= 0.5
      f *= 2.1
    }
    return sum / norm
  }
  function valueNoise2D() {
    const N = 256
    const v = new Float32Array(N * N)
    for (let i = 0; i < v.length; i++) v[i] = R()
    return (x, y) => {
      const xi = Math.floor(x)
      const yi = Math.floor(y)
      const tx = x - xi
      const ty = y - yi
      const sx = tx * tx * (3 - 2 * tx)
      const sy = ty * ty * (3 - 2 * ty)
      const i0 = xi & (N - 1)
      const j0 = yi & (N - 1)
      const i1 = (i0 + 1) & (N - 1)
      const j1 = (j0 + 1) & (N - 1)
      const a = v[j0 * N + i0]
      const b = v[j0 * N + i1]
      const c = v[j1 * N + i0]
      const d = v[j1 * N + i1]
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
    }
  }

  // ---------------------------------------------------------------- polygons
  const P = (x, y, v = 1) => ({ x, y, v })
  function makeCanvas(w, h) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  function subdivide(poly, maxLen) {
    const out = []
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      out.push(a)
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      const k = Math.floor(len / maxLen)
      for (let j = 1; j <= k; j++) {
        const t = j / (k + 1)
        out.push(P(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.v, b.v, t)))
      }
    }
    return out
  }
  /** Recursive midpoint displacement; each point carries its own variance. */
  function deform(poly, iters, variance, vx = 1, vy = 1) {
    let pts = poly
    for (let k = 0; k < iters; k++) {
      const out = []
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]
        const b = pts[(i + 1) % pts.length]
        out.push(a)
        const len = Math.hypot(b.x - a.x, b.y - a.y)
        const v = (a.v + b.v) * 0.5
        out.push(
          P(
            (a.x + b.x) / 2 + gauss() * len * variance * v * vx,
            (a.y + b.y) / 2 + gauss() * len * variance * v * vy,
            v * rand(0.75, 1.25),
          ),
        )
      }
      pts = out
    }
    return pts
  }
  function tracePoly(ctx, pts) {
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
    ctx.closePath()
  }
  function ellipsePoly(cx, cy, rx, ry, n = 24) {
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2
      return P(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry)
    })
  }
  const rectPoly = (x0, y0, x1, y1) => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]
  /** A horizontal sliver that tapers to points at both ends (water streaks). */
  function lensPoly(x0, y, len, th, n = 10) {
    const top = []
    const bottom = []
    for (let i = 0; i <= n; i++) {
      const u = i / n
      const w = Math.pow(Math.sin(Math.PI * u), 0.7) * th * 0.5
      top.push(P(x0 + u * len, y - w))
      bottom.push(P(x0 + u * len, y + w))
    }
    return top.concat(bottom.reverse())
  }

  // ---------------------------------------------------------------- washes
  function bounds(pts) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const p of pts) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
    return { minX, minY, maxX, maxY }
  }

  let BLOTCH = null
  function blotchTexture() {
    if (BLOTCH) return BLOTCH
    const w = 640
    const h = 400
    const c = makeCanvas(w, h)
    const x = c.getContext('2d')
    const img = x.createImageData(w, h)
    const n = valueNoise2D()
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        let v = 0
        let a = 1
        let f = 1 / 34
        let norm = 0
        for (let o = 0; o < 4; o++) {
          v += a * n(i * f + o * 13.1, j * f - o * 7.7)
          norm += a
          a *= 0.5
          f *= 2
        }
        img.data[(j * w + i) * 4 + 3] = smooth(0.4, 0.78, v / norm) * 255
      }
    }
    x.putImageData(img, 0, 0)
    BLOTCH = c
    return c
  }

  /**
   * Paint a watercolor wash: many low-alpha deformed copies of `poly`,
   * built on a scratch layer and then glazed onto `ctx` in one composite.
   */
  function wash(ctx, poly, color, o = {}) {
    const {
      layers = 30,
      alpha = 0.045,
      variance = 0.1,
      maxLen = 90,
      baseIters = 2,
      layerIters = 3,
      vx = 1,
      vy = 1,
      blur = 0,
      comp = 'source-over',
      opacity = 1,
      edge = 0,
      edgeColor = null,
      blotch = 0,
    } = o
    const w = ctx.canvas.width
    const h = ctx.canvas.height
    const base = deform(subdivide(poly, maxLen), baseIters, variance, vx, vy)
    // Work on a scratch layer cropped to the wash (plus room for blur).
    const bb = bounds(base)
    const pad = 70 + blur * 3
    const x0 = Math.floor(Math.max(bb.minX - pad, -pad))
    const y0 = Math.floor(Math.max(bb.minY - pad, -pad))
    const x1 = Math.ceil(Math.min(bb.maxX + pad, w + pad))
    const y1 = Math.ceil(Math.min(bb.maxY + pad, h + pad))
    if (x1 <= x0 || y1 <= y0) return
    const layer = makeCanvas(x1 - x0, y1 - y0)
    const lc = layer.getContext('2d')
    lc.translate(-x0, -y0)
    lc.fillStyle = color
    lc.globalAlpha = alpha
    for (let i = 0; i < layers; i++) {
      tracePoly(lc, deform(base, layerIters, variance * rand(0.5, 1.1), vx, vy))
      lc.fill()
    }
    if (edge > 0) {
      // pigment pools along the drying edge of the wash
      lc.globalAlpha = edge
      lc.strokeStyle = edgeColor || color
      lc.lineWidth = 2.4
      lc.lineJoin = 'round'
      tracePoly(lc, deform(base, 2, variance * 0.35, vx, vy))
      lc.stroke()
    }
    if (blotch > 0) {
      lc.globalCompositeOperation = 'destination-out'
      lc.globalAlpha = blotch
      lc.drawImage(blotchTexture(), rand(-w * 0.3, 0), rand(-h * 0.3, 0), w * 1.4, h * 1.4)
    }
    ctx.save()
    ctx.globalCompositeOperation = comp
    ctx.globalAlpha = opacity
    if (blur) ctx.filter = `blur(${blur}px)`
    ctx.drawImage(layer, x0, y0)
    ctx.restore()
  }

  function paperTexture(ctx, w, h, { tooth = 0.06, granulation = 0.09, relief = 16, grain = 4, alphaOnly = false } = {}) {
    const img = ctx.getImageData(0, 0, w, h)
    const d = img.data
    const n = valueNoise2D()
    const n2 = valueNoise2D()
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        if (alphaOnly && d[i + 3] === 0) continue
        const r = d[i]
        const g = d[i + 1]
        const b = d[i + 2]
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
        const pig = clamp((0.96 - lum) * 1.7, 0, 1)
        const t = n(x * 0.21, y * 0.21)
        const emb = (n(x * 0.21 - 0.32, y * 0.21 - 0.32) - t) * relief
        const gr = n2(x * 0.055, y * 0.055)
        const f = 1 - (t - 0.5) * tooth * (0.35 + pig) - (gr - 0.5) * granulation * pig
        const e = emb + (R() - 0.5) * grain
        d[i] = clamp(r * f + e, 0, 255)
        d[i + 1] = clamp(g * f + e, 0, 255)
        d[i + 2] = clamp(b * f + e, 0, 255)
      }
    }
    ctx.putImageData(img, 0, 0)
  }

  // ---------------------------------------------------------------- scene
  function paintScene(seed) {
    R = mulberry32(seed)
    const W = SCENE_W
    const H = SCENE_H
    const c = makeCanvas(W, H)
    const ctx = c.getContext('2d')

    // Quarter-resolution mask: red = open water, green = amber sun path.
    const MS = 0.25
    const mask = makeCanvas(W * MS, H * MS)
    const mctx = mask.getContext('2d')
    mctx.fillStyle = '#000'
    mctx.fillRect(0, 0, mask.width, mask.height)

    const HY = H * 0.555 // far-bank waterline
    const GX = W * 0.56 // where the sun went down
    const noise = valueNoise1D()
    const dGlow = (x) => Math.abs(x - GX) / W

    // 1. paper
    ctx.fillStyle = '#f5f0e8'
    ctx.fillRect(0, 0, W, H)

    // 2. sky: a pale indigo-to-amber gradient, then wet-in-wet bands over it
    const skyAt = ramp([
      [0.0, '#b6bbe0'],
      [0.3, '#c4c4e4'],
      [0.58, '#d6cce2'],
      [0.8, '#e7d0d2'],
      [0.92, '#efd4bd'],
      [1.0, '#f3d9b4'],
    ])
    const skyGrad = ctx.createLinearGradient(0, 0, 0, HY + 20)
    for (let i = 0; i <= 10; i++) skyGrad.addColorStop(i / 10, skyAt(i / 10))
    ctx.fillStyle = skyGrad
    ctx.fillRect(0, 0, W, HY + 40)

    for (let i = 0; i < 16; i++) {
      const y = (i / 15) * HY
      const hh = rand(0.05, 0.11) * H
      const tint = pick(['#aab0dc', '#cac0e1', '#e8cfca', '#b8c4dd'])
      const col = mixHex(skyAt(y / (HY + 20)), tint, rand(0.15, 0.4))
      wash(ctx, rectPoly(-200, y - hh / 2, W + 200, y + hh / 2), col, {
        layers: 16,
        alpha: 0.05,
        maxLen: 220,
        variance: 0.16,
        vy: 0.55,
        blur: 26,
      })
    }

    // deeper indigo in the upper corners frames the page
    wash(ctx, ellipsePoly(W * 0.04, -H * 0.06, W * 0.5, H * 0.26, 30), '#b4b6de', {
      layers: 20,
      alpha: 0.05,
      blur: 50,
      comp: 'multiply',
      maxLen: 160,
    })
    wash(ctx, ellipsePoly(W * 0.97, -H * 0.03, W * 0.44, H * 0.3, 30), '#b1b6dc', {
      layers: 20,
      alpha: 0.05,
      blur: 50,
      comp: 'multiply',
      maxLen: 160,
    })

    wash(ctx, ellipsePoly(W * 0.5, -H * 0.08, W * 0.3, H * 0.16, 26), '#c3c4e4', {
      layers: 16,
      alpha: 0.045,
      blur: 50,
      comp: 'multiply',
      maxLen: 160,
    })

    // afterglow: rose band, wide amber bloom, small bright core
    wash(ctx, ellipsePoly(GX - W * 0.05, HY - H * 0.1, W * 0.6, H * 0.065, 30), '#e8c6cb', {
      layers: 18,
      alpha: 0.04,
      blur: 40,
      comp: 'multiply',
      maxLen: 160,
    })
    wash(ctx, ellipsePoly(GX, HY - H * 0.02, W * 0.3, H * 0.13, 28), '#f5c992', {
      layers: 26,
      alpha: 0.045,
      maxLen: 120,
      variance: 0.12,
      blur: 46,
    })
    wash(ctx, ellipsePoly(GX, HY - H * 0.012, W * 0.11, H * 0.045, 24), '#f9dfb2', {
      layers: 22,
      alpha: 0.06,
      variance: 0.12,
      blur: 30,
    })

    // clouds: loose banks of thin streaks, warmer and lit from below near the horizon
    const clouds = [
      [0.2, 0.16, 0.3, 0.04],
      [0.5, 0.09, 0.2, 0.026],
      [0.8, 0.24, 0.34, 0.05],
      [0.66, 0.36, 0.28, 0.024],
      [0.28, 0.4, 0.34, 0.022],
      [0.92, 0.44, 0.2, 0.018],
      [0.06, 0.46, 0.18, 0.016],
    ]
    for (const [cx, cy, cw, ch] of clouds) {
      const w = cw * W
      const h = ch * H
      const warm = smooth(0.1, 0.45, cy)
      const n = 4 + Math.floor(R() * 4)
      for (let i = 0; i < n; i++) {
        const len = w * rand(0.3, 0.75)
        const th = h * rand(0.45, 1.05)
        const x = cx * W + gauss() * w * 0.2
        const y = cy * H + gauss() * h * 0.55
        const body = mixHex(mixHex('#bcbbdf', '#d2bccb', warm * 0.75), '#c6c9e6', R() * 0.4)
        wash(ctx, lensPoly(x - len / 2, y, len, th, 16), body, {
          layers: 18,
          alpha: 0.032,
          maxLen: 48,
          variance: 0.17,
          vy: 0.6,
          blur: rand(5, 12),
          comp: 'multiply',
        })
        if (R() < 0.75) {
          wash(ctx, lensPoly(x - len * 0.4, y + th * 0.32, len * 0.8, th * 0.35, 12), mixHex('#f2c697', '#f8dcb0', R()), {
            layers: 14,
            alpha: 0.02 + warm * 0.05,
            maxLen: 44,
            variance: 0.14,
            vy: 0.5,
            blur: 5,
          })
        }
      }
    }

    // a thin crescent moon
    {
      const r = 24
      const m = makeCanvas(r * 6, r * 6)
      const mc = m.getContext('2d')
      mc.fillStyle = '#fcf6e8'
      mc.beginPath()
      mc.arc(r * 3, r * 3, r, 0, Math.PI * 2)
      mc.fill()
      mc.globalCompositeOperation = 'destination-out'
      mc.beginPath()
      mc.arc(r * 3 + r * 0.42, r * 3 - r * 0.2, r * 0.93, 0, Math.PI * 2)
      mc.fill()
      const mx = W * 0.845 - r * 3
      const my = H * 0.13 - r * 3
      ctx.save()
      ctx.filter = 'blur(12px)'
      ctx.globalAlpha = 0.45
      ctx.drawImage(m, mx, my)
      ctx.filter = 'blur(0.7px)'
      ctx.globalAlpha = 0.9
      ctx.drawImage(m, mx, my)
      ctx.restore()
    }

    // 3. distant hills: three ranges, hazier with distance
    const ridge = (base, amp, freq, sideFn) => {
      const pts = []
      for (let x = -160; x <= W + 160; x += 24) {
        pts.push(P(x, base - amp * fbm1(noise, x * freq + base * 0.01, 5) * sideFn(x)))
      }
      pts.push(P(W + 160, HY + 40), P(-160, HY + 40))
      return pts
    }
    const mist = (h, color, a) => {
      const g = ctx.createLinearGradient(0, HY + 4, 0, HY - h)
      g.addColorStop(0, rgba(color, a))
      g.addColorStop(1, rgba(color, 0))
      ctx.save()
      ctx.fillStyle = g
      ctx.fillRect(0, HY - h, W, h + 8)
      ctx.restore()
      wash(ctx, rectPoly(-200, HY - h * 0.45, W + 200, HY + 4), color, {
        layers: 12,
        alpha: 0.05 * a,
        maxLen: 200,
        variance: 0.14,
        vy: 0.4,
        blur: 18,
      })
    }

    wash(ctx, ridge(HY - H * 0.03, H * 0.14, 1 / 700, () => 1), '#b3b3d7', {
      layers: 28,
      alpha: 0.05,
      maxLen: 50,
      variance: 0.06,
      comp: 'multiply',
      blur: 1.5,
    })
    mist(H * 0.11, skyAt(0.96), 0.8)
    wash(
      ctx,
      ridge(HY - H * 0.012, H * 0.095, 1 / 430, (x) => 0.35 + 0.65 * smooth(0.04, 0.3, dGlow(x))),
      '#a0aac8',
      { layers: 28, alpha: 0.05, maxLen: 44, variance: 0.06, comp: 'multiply', blur: 1.2 },
    )
    mist(H * 0.065, skyAt(0.98), 0.55)
    wash(
      ctx,
      ridge(HY - H * 0.002, H * 0.11, 1 / 330, (x) => Math.pow(smooth(0.1, 0.42, dGlow(x)), 1.4)),
      '#88a3ab',
      { layers: 28, alpha: 0.05, maxLen: 40, variance: 0.06, comp: 'multiply', blur: 1, blotch: 0.35 },
    )
    mist(H * 0.025, skyAt(1), 0.3)

    // 4. tree line along the far bank (thinner where the glow is)
    {
      const bumps = []
      for (let x = -40; x < W + 40; ) {
        const side = 0.25 + 0.75 * smooth(0.02, 0.22, dGlow(x))
        const r = rand(10, 30) * (0.6 + side * 0.6)
        if (R() < 0.07 * side) {
          // the odd slim poplar
          bumps.push({ x: x + rand(-4, 4), r: r * 0.45, h: rand(1.4, 2.1) * r })
        }
        bumps.push({ x, r, h: rand(0.6, 1.3) * r * side + 3 })
        x += r * rand(0.7, 1.4)
      }
      const top = []
      for (let x = -60; x <= W + 60; x += 5) {
        let hmax = 3 + 2 * noise(x * 0.05)
        for (const b of bumps) {
          const dx = (x - b.x) / b.r
          if (Math.abs(dx) < 1) hmax = Math.max(hmax, b.h * Math.sqrt(1 - dx * dx))
        }
        top.push(P(x, HY + 2 - hmax))
      }
      const trees = [...top, P(W + 60, HY + 6), P(-60, HY + 6)]
      wash(ctx, trees, '#7c999b', { layers: 20, alpha: 0.07, maxLen: 30, variance: 0.03, comp: 'multiply', blur: 0.8 })
      wash(ctx, trees, '#76839f', {
        layers: 12,
        alpha: 0.05,
        maxLen: 30,
        variance: 0.035,
        comp: 'multiply',
        blur: 1.2,
        blotch: 0.5,
      })
      wash(ctx, rectPoly(-60, HY - 3, W + 60, HY + 3), '#6f8893', {
        layers: 10,
        alpha: 0.08,
        maxLen: 60,
        variance: 0.04,
        vy: 0.3,
        comp: 'multiply',
        blur: 0.8,
      })
    }

    // keep a copy of the land to mirror into the river
    const reflH = Math.round(H * 0.17)
    const refl = makeCanvas(W, reflH)
    {
      const rc = refl.getContext('2d')
      rc.drawImage(c, 0, HY - reflH, W, reflH, 0, 0, W, reflH)
      rc.globalCompositeOperation = 'destination-out'
      const g = rc.createLinearGradient(0, 0, 0, reflH)
      g.addColorStop(0, 'rgba(0,0,0,1)')
      g.addColorStop(0.75, 'rgba(0,0,0,0)')
      rc.fillStyle = g
      rc.fillRect(0, 0, W, reflH)
    }

    // A low spit of land reaching in from the left turns the water into a
    // river bending away toward the afterglow.
    const tipX = W * 0.41
    const spitU = (x) => clamp((x + 80) / (tipX + 80), 0, 1)
    const spitFront = (x) => HY + H * lerp(0.062, 0.017, Math.pow(spitU(x), 0.8)) + (noise(x * 0.01 + 9) - 0.5) * 4
    const spitBack = (x) => HY + H * lerp(0.012, 0.016, spitU(x))
    const spitPoly = (() => {
      const bumps = []
      for (let x = -60; x < tipX * 0.94; ) {
        const u = spitU(x)
        const r = rand(8, 26) * (1 - u * 0.6)
        bumps.push({ x, r, h: rand(0.7, 1.4) * r * (1 - u * 0.7) + 2 })
        x += r * rand(0.7, 1.3)
      }
      const top = []
      for (let x = -80; x <= tipX; x += 5) {
        let hmax = 1.5
        for (const b of bumps) {
          const dx = (x - b.x) / b.r
          if (Math.abs(dx) < 1) hmax = Math.max(hmax, b.h * Math.sqrt(1 - dx * dx))
        }
        top.push(P(x, Math.min(spitBack(x) - hmax, spitFront(x) - 1)))
      }
      const front = []
      for (let x = tipX; x >= -80; x -= 12) front.push(P(x, spitFront(x)))
      return top.concat(front)
    })()

    // 5. the river
    const waterAt = ramp([
      [0.0, '#efd6b8'],
      [0.05, '#e9d0c2'],
      [0.16, '#d9c9d9'],
      [0.34, '#c3c5df'],
      [0.56, '#a9bccb'],
      [0.8, '#91b0b2'],
      [1.0, '#83a6a6'],
    ])
    {
      const g = ctx.createLinearGradient(0, HY, 0, H)
      for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, waterAt(i / 12))
      ctx.fillStyle = g
      ctx.fillRect(0, HY, W, H - HY)
    }
    for (let i = 0; i < 18; i++) {
      const t = i / 17
      const y = HY + Math.pow(t, 1.3) * (H - HY)
      const hh = (6 + t * 70) * rand(0.6, 1.2)
      const col = mixHex(waterAt(t), pick(['#f2dcc4', '#b6bfdd', '#90aab5', '#cac1da']), rand(0.2, 0.45))
      wash(ctx, rectPoly(-200, y - hh / 2, W + 200, y + hh / 2), col, {
        layers: 12,
        alpha: 0.06,
        maxLen: 260,
        variance: 0.12,
        vy: 0.25,
        blur: 8,
      })
    }

    // mirrored hills and trees, softened
    ctx.save()
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = 0.55
    ctx.filter = 'blur(3px)'
    ctx.translate(0, HY + 1)
    ctx.scale(1, -0.85)
    ctx.drawImage(refl, 0, -reflH)
    ctx.restore()

    // warm glow spilling onto the water
    wash(ctx, ellipsePoly(GX, HY + H * 0.05, W * 0.22, H * 0.055, 24), '#f3c996', {
      layers: 20,
      alpha: 0.05,
      blur: 30,
      vy: 0.4,
      maxLen: 120,
    })

    // the spit's reflection: its silhouette flipped about its own shoreline
    {
      const pts = []
      for (const p of spitPoly) {
        if (p.x > tipX - 1 && p.y > spitFront(tipX) - 2) continue
        const f = spitFront(p.x)
        pts.push(P(p.x, f + Math.max(0, f - p.y) * 0.8))
      }
      wash(ctx, pts, '#94a7b4', {
        layers: 16,
        alpha: 0.035,
        maxLen: 30,
        variance: 0.04,
        vy: 0.5,
        comp: 'multiply',
        blur: 4,
      })
    }

    // horizontal streaks: lighter sky reflections and darker wavelets
    {
      const light = makeCanvas(W, H)
      const lc = light.getContext('2d')
      const dark = makeCanvas(W, H)
      const dc = dark.getContext('2d')
      for (let y = HY + 5; y < H; ) {
        const t = (y - HY) / (H - HY)
        const n = 1 + Math.floor(R() * 3)
        for (let k = 0; k < n; k++) {
          const len = rand(120, 900) * (0.5 + t)
          const x0 = rand(-200, W)
          const th = (0.9 + t * 5) * rand(0.6, 1.4)
          const poly = deform(subdivide(lensPoly(x0, y, len, th), 40), 2, 0.04, 1, 0.3)
          if (R() < 0.55) {
            lc.fillStyle = rgba(pick(['#f6e9e4', '#f3e1cd', '#e9e6f4']), rand(0.18, 0.42) * (1 - t * 0.4))
            tracePoly(lc, poly)
            lc.fill()
          } else {
            dc.fillStyle = rgba(pick(['#7f95ae', '#7a9aa2', '#8a8fb4']), rand(0.1, 0.24))
            tracePoly(dc, poly)
            dc.fill()
          }
        }
        y += (3 + t * 26) * rand(0.7, 1.3)
      }
      for (const sc of [lc, dc]) {
        sc.globalCompositeOperation = 'destination-out'
        tracePoly(sc, spitPoly)
        sc.fill()
      }
      ctx.save()
      ctx.filter = 'blur(1.4px)'
      ctx.globalCompositeOperation = 'multiply'
      ctx.drawImage(dark, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.drawImage(light, 0, 0)
      ctx.restore()
    }

    // the spit itself: low grassy land with a fringe of trees
    wash(ctx, spitPoly, '#9cb3b0', {
      layers: 22,
      alpha: 0.055,
      maxLen: 26,
      variance: 0.03,
      comp: 'multiply',
      blur: 0.8,
      edge: 0.12,
      edgeColor: '#6f8a92',
    })
    wash(ctx, spitPoly, '#8e9cb6', {
      layers: 12,
      alpha: 0.04,
      maxLen: 26,
      variance: 0.035,
      comp: 'multiply',
      blur: 1.2,
      blotch: 0.5,
    })

    // open water in the mask (the land, bank and reeds are cut out below)
    mctx.fillStyle = '#f00'
    mctx.fillRect(0, (HY + 3) * MS, mask.width, mask.height)
    mctx.fillStyle = '#000'
    tracePoly(
      mctx,
      spitPoly.map((p) => P(p.x * MS, p.y * MS)),
    )
    mctx.fill()

    // the amber path of the vanished sun, broken into dashes
    {
      const sun = makeCanvas(W, H)
      const sc = sun.getContext('2d')
      const yEnd = H * 0.9
      const dash = (x, y, len, th, col, a) => {
        sc.fillStyle = rgba(col, a)
        tracePoly(sc, deform(lensPoly(x - len / 2, y, len, th, 8), 1, 0.03, 1, 0.3))
        sc.fill()
      }
      for (let y = HY + 2; y < yEnd; ) {
        const t = (y - HY) / (yEnd - HY)
        const spread = 40 + t * 340
        const n = Math.round(rand(3, 6) + (1 - t) * 4)
        for (let k = 0; k < n; k++) {
          const col = t < 0.25 && R() < 0.6 ? '#fbe4b8' : pick(['#f0b56f', '#f3c283', '#eaa35c', '#f2bd78'])
          dash(
            GX + gauss() * spread * 0.45,
            y,
            rand(18, 120) * (0.5 + t * 1.2),
            (1 + t * 4.5) * rand(0.6, 1.3),
            col,
            Math.pow(1 - t, 1.05) * rand(0.45, 0.95),
          )
        }
        y += (2.5 + t * 16) * rand(0.6, 1.4)
      }
      // scattered glints where the amber horizon catches the water
      for (let i = 0; i < 320; i++) {
        const t = Math.pow(R(), 1.8) * 0.5
        const x = rand(-40, W + 40)
        const near = clamp(1 - dGlow(x) * 2.2, 0.15, 1)
        dash(
          x,
          HY + 4 + t * (yEnd - HY),
          rand(10, 70) * (0.5 + t),
          (1 + t * 3) * rand(0.6, 1.2),
          pick(['#f3c283', '#f0b56f', '#f6d39f']),
          (1 - t / 0.5) * rand(0.12, 0.42) * near,
        )
      }
      sc.globalCompositeOperation = 'destination-out'
      tracePoly(sc, spitPoly)
      sc.fill()

      ctx.save()
      ctx.filter = 'blur(9px)'
      ctx.globalAlpha = 0.7
      ctx.globalCompositeOperation = 'screen'
      ctx.drawImage(sun, 0, 0)
      ctx.restore()
      ctx.save()
      ctx.filter = 'blur(0.8px)'
      ctx.drawImage(sun, 0, 0)
      ctx.restore()

      // green channel of the mask: where the sun path glints
      const sm = makeCanvas(mask.width, mask.height)
      const smc = sm.getContext('2d')
      smc.filter = 'blur(6px)'
      smc.drawImage(sun, 0, 0, sm.width, sm.height)
      smc.filter = 'none'
      smc.globalCompositeOperation = 'source-in'
      smc.fillStyle = '#0f0'
      smc.fillRect(0, 0, sm.width, sm.height)
      mctx.save()
      mctx.globalCompositeOperation = 'lighter'
      mctx.drawImage(sm, 0, 0)
      mctx.drawImage(sm, 0, 0)
      mctx.restore()
    }

    // 6. the near bank, lower in the middle so the river stays open
    const bankY = (x) => {
      const t = Math.abs(x - W * 0.5) / (W * 0.5)
      return H * (0.958 - 0.115 * Math.pow(t, 1.7)) + (noise(x * 0.004 + 50) - 0.5) * 22
    }
    {
      const bank = []
      for (let x = -100; x <= W + 100; x += 30) bank.push(P(x, bankY(x)))
      bank.push(P(W + 100, H + 100), P(-100, H + 100))
      wash(ctx, bank, '#8ca4a4', {
        layers: 26,
        alpha: 0.06,
        maxLen: 40,
        variance: 0.05,
        comp: 'multiply',
        blur: 1,
        edge: 0.15,
        edgeColor: '#62808a',
      })
      const lower = []
      for (let x = -100; x <= W + 100; x += 30) lower.push(P(x, bankY(x) + 26 + (H - bankY(x)) * 0.35))
      lower.push(P(W + 100, H + 100), P(-100, H + 100))
      wash(ctx, lower, '#7d90a8', {
        layers: 18,
        alpha: 0.05,
        maxLen: 40,
        variance: 0.06,
        comp: 'multiply',
        blur: 1.5,
        blotch: 0.4,
      })
      mctx.fillStyle = '#000'
      mctx.beginPath()
      mctx.moveTo(-100 * MS, (H + 100) * MS)
      for (let x = -100; x <= W + 100; x += 20) mctx.lineTo(x * MS, (bankY(x) - 6) * MS)
      mctx.lineTo((W + 100) * MS, (H + 100) * MS)
      mctx.closePath()
      mctx.fill()
    }

    // 7. reeds and grasses, gathered in the corners
    {
      const lay = makeCanvas(W, H)
      const rc = lay.getContext('2d')
      const cols = ['#6e8f8c', '#668181', '#7a86a8', '#5f7b81', '#879c95']
      const blade = (bx, by, h, lean, w0, fill) => {
        const tip = { x: bx + lean, y: by - h }
        const ctl = { x: bx + lean * 0.15, y: by - h * 0.55 }
        const left = []
        const right = []
        const N = 14
        for (let i = 0; i <= N; i++) {
          const t = i / N
          const x = (1 - t) * (1 - t) * bx + 2 * (1 - t) * t * ctl.x + t * t * tip.x
          const y = (1 - t) * (1 - t) * by + 2 * (1 - t) * t * ctl.y + t * t * tip.y
          const dx = 2 * (1 - t) * (ctl.x - bx) + 2 * t * (tip.x - ctl.x)
          const dy = 2 * (1 - t) * (ctl.y - by) + 2 * t * (tip.y - ctl.y)
          const len = Math.hypot(dx, dy) || 1
          const w = w0 * (1 - t) * 0.5 + 0.25
          left.push([x - (dy / len) * w, y + (dx / len) * w])
          right.push([x + (dy / len) * w, y - (dx / len) * w])
        }
        const pts = left.concat(right.reverse())
        rc.fillStyle = fill
        rc.beginPath()
        rc.moveTo(pts[0][0], pts[0][1])
        for (const [x, y] of pts) rc.lineTo(x, y)
        rc.closePath()
        rc.fill()
        mctx.fillStyle = '#000'
        mctx.beginPath()
        mctx.moveTo(pts[0][0] * MS, pts[0][1] * MS)
        for (const [x, y] of pts) mctx.lineTo(x * MS, y * MS)
        mctx.closePath()
        // generous cut-out: thin blades must survive the mask's low resolution and blur
        mctx.lineWidth = 5
        mctx.lineJoin = 'round'
        mctx.strokeStyle = '#000'
        mctx.fill()
        mctx.stroke()
        return tip
      }
      const cattail = (x, y, ang, s) => {
        rc.save()
        rc.translate(x, y)
        rc.rotate(ang)
        rc.fillStyle = rgba('#6d6886', 0.6)
        rc.beginPath()
        rc.ellipse(0, 12 * s, 4.5 * s, 18 * s, 0, 0, Math.PI * 2)
        rc.fill()
        rc.restore()
        mctx.fillStyle = '#000'
        mctx.beginPath()
        mctx.arc(x * MS, (y + 12 * s) * MS, 12 * s * MS + 2, 0, Math.PI * 2)
        mctx.fill()
      }
      const clump = (xFrom, xTo, count, scaleFn, hMin, hMax) => {
        for (let i = 0; i < count; i++) {
          const bx = rand(xFrom, xTo)
          const by = bankY(bx) + rand(-4, 26)
          const s = scaleFn(bx)
          const h = rand(hMin, hMax) * s
          const lean = (gauss() * 0.18 + 0.07) * h
          const tip = blade(bx, by, h, lean, rand(2.5, 6.5) * Math.sqrt(s), rgba(pick(cols), rand(0.45, 0.85)))
          if (h > 200 * s && R() < 0.3) cattail(tip.x, tip.y + h * 0.08, Math.atan2(lean, h) * 0.6, Math.sqrt(s))
        }
      }
      const corner = (x) => 0.55 + 0.9 * Math.pow(Math.abs(x - W / 2) / (W / 2), 1.5)
      clump(-40, W * 0.3, 120, corner, 60, 330)
      clump(W * 0.71, W + 40, 120, corner, 60, 330)
      clump(W * 0.3, W * 0.71, 46, () => 0.3, 40, 160)
      ctx.save()
      ctx.globalCompositeOperation = 'multiply'
      ctx.filter = 'blur(0.6px)'
      ctx.drawImage(lay, 0, 0)
      ctx.restore()
    }

    // 8. vignette, then paper tooth and pigment granulation
    {
      const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.38, W * 0.5, H * 0.5, W * 0.62)
      vg.addColorStop(0, 'rgba(255,255,255,0)')
      vg.addColorStop(1, 'rgba(200,198,224,0.32)')
      ctx.save()
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = vg
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }
    paperTexture(ctx, W, H)

    // soften the mask so the shader's shimmer fades in and out
    const softMask = makeCanvas(mask.width, mask.height)
    const smx = softMask.getContext('2d')
    smx.filter = 'blur(1.5px)'
    smx.drawImage(mask, 0, 0)

    return { scene: c, mask: softMask }
  }

  // ---------------------------------------------------------------- boat
  function paintBoat(seed) {
    R = mulberry32(seed)
    const S = BOAT_SIZE
    const c = makeCanvas(S, S)
    const ctx = c.getContext('2d')
    const k = S / 512
    const p = (x, y) => P(x * k, y * k)
    const Lt = p(34, 214)
    const Rt = p(478, 214)
    const sL = p(160, 254)
    const sR = p(352, 254)
    const sM = p(256, 254)
    const ap = p(258, 48)
    const bL = p(124, BOAT_WATERLINE * 512 + 6)
    const bR = p(388, BOAT_WATERLINE * 512 + 6)

    const face = (pts, col, a = 0.2) => {
      ctx.save()
      ctx.fillStyle = col
      ctx.globalAlpha = a
      const base = subdivide(pts, 24 * k)
      for (let i = 0; i < 9; i++) {
        tracePoly(ctx, deform(base, 2, 0.01))
        ctx.fill()
      }
      ctx.globalAlpha = 1
      tracePoly(ctx, pts)
      ctx.globalAlpha = 0.55
      ctx.fill()
      ctx.restore()
    }
    const line = (a, b, col, alpha, width) => {
      ctx.save()
      ctx.strokeStyle = col
      ctx.globalAlpha = alpha
      ctx.lineWidth = width * k
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      const mx = (a.x + b.x) / 2 + gauss() * 1.2 * k
      const my = (a.y + b.y) / 2 + gauss() * 1.2 * k
      ctx.quadraticCurveTo(mx, my, b.x, b.y)
      ctx.stroke()
      ctx.restore()
    }

    face([Lt, sL, bL], '#dcd8ea') // left wing, in shade
    face([sL, sR, bR, bL], '#f5f0e9') // front of the hull
    face([sR, Rt, bR], '#f6e5cd') // right wing, catching the glow
    face([ap, sM, sL], '#d4d1e7') // sail, shaded side
    face([ap, sR, sM], '#f8e9d2') // sail, lit side

    // cool shadow toward the waterline
    ctx.save()
    tracePoly(ctx, [Lt, sL, sR, Rt, bR, bL])
    ctx.clip()
    const g = ctx.createLinearGradient(0, 240 * k, 0, bL.y)
    g.addColorStop(0, 'rgba(150,152,200,0)')
    g.addColorStop(1, 'rgba(120,128,180,0.42)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, S, S)
    ctx.restore()

    // warm rim light and paper folds
    line(sR, Rt, '#eeb46e', 0.7, 4)
    line(ap, sR, '#efb978', 0.55, 3.5)
    line(sL, bL, '#8a8db4', 0.4, 2)
    line(sR, bR, '#8a8db4', 0.4, 2)
    line(ap, sM, '#8a8db4', 0.35, 2)

    // ink outline
    const outline = [Lt, sL, ap, sR, Rt, bR, bL]
    ctx.save()
    ctx.strokeStyle = '#4a5381'
    ctx.globalAlpha = 0.72
    ctx.lineWidth = 3 * k
    ctx.lineJoin = 'round'
    tracePoly(ctx, deform(subdivide(outline, 30 * k), 2, 0.006))
    ctx.stroke()
    ctx.restore()

    paperTexture(ctx, S, S, { tooth: 0.05, granulation: 0.06, relief: 10, grain: 5, alphaOnly: true })
    return c
  }

  // ---------------------------------------------------------------- koi
  /**
   * Two lucky koi (锦鲤) in the manner of a Chinese gongbi painting: fine ink outlines, soft washes of
   * colour laid in layers inside them, a few delicate scale marks, and long, flowing, see-through fins and
   * veil tails. One is red and white (bright vermilion patches on white), the other gold.
   *
   * Each fish is one square atlas, laid out so the site can bend it along its spine (ATLAS in
   * src/water/koi.ts mirrors KOI below):
   *   top band     the fish seen from above, straight and facing right, for swimming under the surface
   *   side band    the fish seen from the side, the same way, for its leaps
   *   fin band     a long pectoral fin on its own (root at the left), so it can flutter; the site uses it
   *                for the pelvic fins too, smaller
   * In the top and side bands the fish lies along the band's middle line, nose at x = nose, tail tip at
   * x = tailTip.
   */
  const KOI = {
    size: 1024,
    nose: 1000,
    tailTip: 24,
    /** Where the body ends and the veil tail begins. */
    joint: 380,
    top: { y: 0, h: 320 },
    side: { y: 320, h: 384 },
    fin: { y: 704, h: 160, w: 512, root: 18, tip: 498 },
  }
  const KOI_LOOKS = {
    kohaku: {
      body: '#fbf7ef',
      shade: '#8b93b3',
      patch: '#e8412a',
      patchDeep: '#c62c1c',
      patchLight: '#f4704a',
      scale: '#a99c9a',
      fin: '#fbf6f0',
      finTint: '#ef5a3a',
      ray: '#8a7c78',
      ink: '#231f20',
    },
    ogon: {
      body: '#f2c95c',
      shade: '#b07a22',
      patch: '#dda032',
      patchDeep: '#bf7f18',
      patchLight: '#fde7a2',
      scale: '#b98a3a',
      fin: '#fbecbf',
      finTint: '#eebc4c',
      ray: '#a07a36',
      ink: '#3b2a17',
    },
  }

  function paintKoi(seed) {
    return { kohaku: paintKoiAtlas('kohaku', seed), ogon: paintKoiAtlas('ogon', seed + 1) }
  }

  function paintKoiAtlas(kind, seed) {
    R = mulberry32(seed)
    const look = KOI_LOOKS[kind]
    const gold = kind === 'ogon'
    const noise = valueNoise1D()
    let strokeAt = 0

    /** A smooth curve through `pts` (Catmull-Rom), as a dense polyline; closed unless `open`. */
    const curve = (pts, per = 10, open = false) => {
      const out = []
      const n = pts.length
      const at = (i) => (open ? pts[clamp(i, 0, n - 1)] : pts[(i + n) % n])
      const last = open ? n - 1 : n
      for (let i = 0; i < last; i++) {
        const p0 = at(i - 1)
        const p1 = at(i)
        const p2 = at(i + 1)
        const p3 = at(i + 2)
        for (let j = 0; j < per; j++) {
          const t = j / per
          const t2 = t * t
          const t3 = t2 * t
          const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
          out.push(P(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)))
        }
      }
      if (open) out.push(P(pts[n - 1].x, pts[n - 1].y))
      return out
    }
    /** Watercolor glaze: faint, slightly deformed copies stacked up, so the edge stays soft. */
    const glaze = (ctx, poly, col, alpha, layers = 9, spread = 0.02) => {
      ctx.save()
      ctx.fillStyle = col
      ctx.globalAlpha = alpha
      for (let i = 0; i < layers; i++) {
        tracePoly(ctx, deform(poly, 1, spread))
        ctx.fill()
      }
      ctx.restore()
    }
    const clipTo = (ctx, poly, draw) => {
      ctx.save()
      tracePoly(ctx, poly)
      ctx.clip()
      draw()
      ctx.restore()
    }
    /** Draws on a scratch layer at full strength, then lays it on with `alpha`: overlapping strokes don't build up. */
    const layer = (ctx, alpha, draw, comp = 'source-over') => {
      const l = makeCanvas(ctx.canvas.width, ctx.canvas.height)
      draw(l.getContext('2d'))
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.globalCompositeOperation = comp
      ctx.drawImage(l, 0, 0)
      ctx.restore()
    }
    /**
     * One stroke of a fine brush along `pts`: it swells from a point, wavers a little and lifts off to a
     * point again, like a gongbi outline (drawn at full strength; use `layer` for a faint one).
     */
    const stroke = (ctx, pts, width, color = look.ink, taper = 0.22) => {
      const s0 = (strokeAt += 41.3)
      let total = 0
      const lens = [0]
      for (let i = 1; i < pts.length; i++) {
        total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
        lens.push(total)
      }
      ctx.save()
      ctx.fillStyle = color
      for (let i = 0; i < pts.length; i++) {
        const t = lens[i] / (total || 1)
        const end = clamp(Math.min(t, 1 - t) / taper, 0, 1)
        const w = width * (0.25 + 0.75 * Math.sqrt(end)) * (0.72 + 0.56 * noise(s0 + lens[i] * 0.025))
        // dabs along the line, close enough to read as one stroke
        const next = pts[Math.min(i + 1, pts.length - 1)]
        const seg = Math.hypot(next.x - pts[i].x, next.y - pts[i].y)
        const steps = Math.max(1, Math.ceil(seg / Math.max(0.6, w * 0.35)))
        for (let k = 0; k < steps; k++) {
          const x = lerp(pts[i].x, next.x, k / steps)
          const y = lerp(pts[i].y, next.y, k / steps)
          ctx.beginPath()
          ctx.arc(x, y, Math.max(0.3, w / 2), 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.restore()
    }
    /** A closed outline in a few strokes, each starting and lifting where the last one ended, with small gaps. */
    const outline = (ctx, poly, width, color = look.ink, pieces = 4) => {
      const n = poly.length
      const start = Math.floor(rand(0, n))
      for (let k = 0; k < pieces; k++) {
        const a = start + Math.floor((k / pieces) * n) + 1
        const b = start + Math.floor(((k + 1) / pieces) * n) - 1
        const pts = []
        for (let i = a; i <= b; i++) pts.push(poly[i % n])
        if (pts.length > 2) stroke(ctx, pts, width * rand(0.85, 1.1), color)
      }
    }
    /** A soft rounded blob of colour (control points round an ellipse, wobbled), as a polygon. */
    const blob = (cx, cy, rx, ry, rot = 0, wobble = 0.18, n = 10) => {
      const ph = rand(0, 6)
      const ctrl = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2
        const w = 1 + wobble * Math.sin(a * 3 + ph) + wobble * 0.6 * gauss()
        const x = Math.cos(a) * rx * w
        const y = Math.sin(a) * ry * w
        return P(cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot))
      })
      return curve(ctrl, 8)
    }
    /** Vermilion (or deeper gold) laid in layers: an even coat, a deeper heart, pigment pooled at the edge. */
    const patch = (ctx, inside, poly) => {
      clipTo(ctx, inside, () => {
        glaze(ctx, poly, look.patch, 0.2, 12, 0.008)
        const b = bounds(poly)
        const cx = (b.minX + b.maxX) / 2
        const cy = (b.minY + b.maxY) / 2
        const heart = poly.map((p) => P(cx + (p.x - cx) * 0.62, cy + (p.y - cy) * 0.62))
        ctx.save()
        ctx.filter = 'blur(6px)'
        glaze(ctx, heart, look.patchDeep, 0.1, 6, 0.03)
        ctx.restore()
        layer(ctx, 0.28, (l) => outline(l, poly, 2.2, look.patchDeep, 3))
      })
    }
    /**
     * Fine scale marks: rows of small arcs, open toward the head, strongest along the middle of the back and
     * fading out toward the edges and the head (`weight` gives their strength at a point, 0..1). Multiplied
     * on, so they read pale grey on white and a deeper red on vermilion.
     */
    const scales = (ctx, inside, x0, x1, yAt, halfAt, r, weight, alpha) => {
      layer(
        ctx,
        alpha,
        (l) => {
          tracePoly(l, inside)
          l.clip()
          l.strokeStyle = look.scale
          l.lineCap = 'round'
          const dx = r * 1.15
          let col = 0
          for (let x = x1; x > x0; x -= dx, col++) {
            const half = halfAt(x)
            const dy = r * 1.2
            for (let y = -half; y <= half; y += dy) {
              const yy = yAt(x) + y + (col % 2 ? dy / 2 : 0)
              const w = weight(x, (yy - yAt(x)) / Math.max(half, 1))
              if (w <= 0.02 || R() > 0.35 + 0.65 * w) continue
              l.globalAlpha = w
              l.lineWidth = 0.9 + 0.5 * w
              l.beginPath()
              l.arc(x + r * 0.35, yy, r, Math.PI * 0.62, Math.PI * 1.38)
              l.stroke()
            }
          }
        },
        'multiply',
      )
    }
    /** Inside an outline, a soft shading of light ink along its edge, for roundness (分染). */
    const edgeShade = (ctx, poly, color, width, alpha, blur) => {
      clipTo(ctx, poly, () => {
        ctx.save()
        ctx.filter = `blur(${blur}px)`
        ctx.globalAlpha = alpha
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.lineJoin = 'round'
        tracePoly(ctx, poly)
        ctx.stroke()
        ctx.restore()
      })
    }
    /** An open outline (a polyline) in a few overlapping strokes. */
    const outlineOpen = (ctx, pts, width, color = look.ink, pieces = 3) => {
      const n = pts.length
      for (let k = 0; k < pieces; k++) {
        const a = Math.max(0, Math.floor((k / pieces) * n) - 2)
        const b = Math.min(n - 1, Math.floor(((k + 1) / pieces) * n) + 2)
        stroke(ctx, pts.slice(a, b + 1), width * rand(0.85, 1.1), color)
      }
    }
    /** Points between a and b (exclusive), rippling to either side of the straight line: a silky, wavering edge. */
    const ripple = (a, b, waves, amp, steps = 10) => {
      const out = []
      const dx = b.x - a.x
      const dy = b.y - a.y
      const l = Math.hypot(dx, dy) || 1
      for (let i = 1; i < steps; i++) {
        const t = i / steps
        const o = Math.sin(t * Math.PI * 2 * waves + 0.4) * amp * Math.sin(t * Math.PI)
        out.push(P(a.x + dx * t + (-dy / l) * o, a.y + dy * t + (dx / l) * o))
      }
      return out
    }
    /**
     * A long veil tail flowing back from the root at x = `j`: two long lobes `span` above and below the middle
     * line, a shallow fork at `forkX`, the trailing edges rippling.
     */
    const veil = (j, cy, span, forkX) => {
      const t = KOI.tailTip
      const up = P(t + 2, cy - span)
      const lo = P(t, cy + span + 6)
      const fork = P(forkX, cy + 3)
      return [
        P(j + 16, cy - 18),
        P(j - 60, cy - 0.28 * span),
        P(j - 160, cy - 0.58 * span),
        P(j - 260, cy - 0.86 * span),
        P(t + 48, cy - span - 10),
        up,
        ...ripple(up, fork, 2.5, 10, 12),
        fork,
        ...ripple(fork, lo, 2.5, 10, 12),
        lo,
        P(t + 54, cy + span + 14),
        P(j - 270, cy + 0.9 * span),
        P(j - 160, cy + 0.6 * span),
        P(j - 60, cy + 0.3 * span),
        P(j + 16, cy + 18),
      ]
    }
    /**
     * A fin or veil tail, like silk: a thin wash (`alpha` is its total strength), a blush of colour near the
     * root, fine rays fanning out from the root to the far edge, thinning toward that edge, and a faint,
     * broken ink edge.
     */
    const fin = (ctx, ctrl, root, { alpha = 0.4, rays = 12, blush = 70, edge = 0.45, rayAlpha = 0.38, fadeTo = 0.5, per = 10 } = {}) => {
      const poly = curve(ctrl, per)
      const b = bounds(poly)
      const reach = poly.reduce((m, p) => Math.max(m, Math.hypot(p.x - root.x, p.y - root.y)), 1)
      layer(ctx, 1, (l) => {
        glaze(l, poly, look.fin, 1 - Math.pow(1 - alpha, 1 / 10), 10, 0.006)
        clipTo(l, poly, () => {
          const g = l.createRadialGradient(root.x, root.y, 0, root.x, root.y, blush)
          g.addColorStop(0, rgba(look.finTint, gold ? 0.6 : 0.5))
          g.addColorStop(1, rgba(look.finTint, 0))
          l.fillStyle = g
          l.fillRect(root.x - blush, root.y - blush, blush * 2, blush * 2)
          // the far edge: the outline points furthest from the root, in order round it
          const far = poly
            .map((p) => ({ p, d: Math.hypot(p.x - root.x, p.y - root.y) }))
            .sort((p, q) => q.d - p.d)
            .slice(0, Math.floor(poly.length * 0.55))
            .map((e) => e.p)
            .sort((p, q) => Math.atan2(p.y - root.y, p.x - root.x) - Math.atan2(q.y - root.y, q.x - root.x))
          layer(l, rayAlpha, (r) => {
            for (let i = 0; i < rays; i++) {
              const end = far[Math.floor(((i + 0.5) / rays) * far.length)]
              const nx = -(end.y - root.y)
              const ny = end.x - root.x
              const bend = rand(-0.04, 0.04)
              const ctrlPts = [root, P(lerp(root.x, end.x, 0.35) + nx * bend, lerp(root.y, end.y, 0.35) + ny * bend), P(lerp(root.x, end.x, 0.7) - nx * bend * 0.6, lerp(root.y, end.y, 0.7) - ny * bend * 0.6), P(lerp(root.x, end.x, 1.03), lerp(root.y, end.y, 1.03))]
              stroke(r, curve(ctrlPts, 12, true), 0.9, look.ray, 0.5)
            }
          })
        })
        // thinner toward the far edge
        l.save()
        l.globalCompositeOperation = 'destination-out'
        const g = l.createRadialGradient(root.x, root.y, reach * 0.12, root.x, root.y, reach)
        g.addColorStop(0, 'rgba(0,0,0,0)')
        g.addColorStop(1, `rgba(0,0,0,${fadeTo})`)
        l.fillStyle = g
        l.fillRect(b.minX - 10, b.minY - 10, b.maxX - b.minX + 20, b.maxY - b.minY + 20)
        l.restore()
        layer(l, edge, (e) => outline(e, poly, 1.05, look.ink, 6))
      })
      return poly
    }
    /** Fades out the end of a body layer across the root of the tail, so the body melts into the fin. */
    const fadeEnd = (ctx, h) => {
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      const g = ctx.createLinearGradient(KOI.joint + 26, 0, KOI.joint - 36, 0)
      g.addColorStop(0, 'rgba(0,0,0,0)')
      g.addColorStop(1, 'rgba(0,0,0,1)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, KOI.joint + 26, h)
      ctx.restore()
    }
    /** Eye: an ink ring, a dark pupil and a speck of light. */
    const eye = (ctx, x, y, r) => {
      ctx.save()
      ctx.fillStyle = gold ? '#f7e3a0' : '#f3ece0'
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      layer(ctx, 0.9, (l) => stroke(l, curve(ellipsePoly(x, y, r, r, 10), 4), 1.3))
      ctx.save()
      ctx.fillStyle = look.ink
      ctx.beginPath()
      ctx.arc(x + r * 0.12, y, r * 0.62, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#fffaf0'
      ctx.beginPath()
      ctx.arc(x + r * 0.32, y - r * 0.25, r * 0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    const W = KOI.size
    const len = KOI.nose - KOI.joint
    const X = (u) => KOI.nose - u * len

    // ---- seen from above
    const top = makeCanvas(W, KOI.top.h)
    {
      const c = top.getContext('2d')
      const H = KOI.top.h
      const cy = H / 2
      const half = (u) => 70 * (u < 0.3 ? Math.pow(Math.sin(((Math.PI / 2) * Math.max(u, 0.012)) / 0.3), 0.6) : 1 - 0.72 * Math.pow(smooth(0.3, 1, u), 1.15))
      const N = 60
      const upper = []
      const lower = []
      for (let i = 0; i <= N; i++) {
        upper.push(P(X(i / N), cy - half(i / N)))
        lower.push(P(X(i / N), cy + half(i / N)))
      }
      const noseTip = P(KOI.nose + 4, cy)
      // the body runs on a little under the tail's root, where it fades out
      const body = [...upper, P(KOI.joint - 22, cy - half(1) * 0.85), P(KOI.joint - 36, cy), P(KOI.joint - 22, cy + half(1) * 0.85), ...lower.slice().reverse(), noseTip]
      const edge = [...upper.slice().reverse(), noseTip, ...lower]

      // the veil tail, behind the body
      fin(c, veil(KOI.joint, cy, 126, KOI.tailTip + 170), P(KOI.joint + 6, cy), { alpha: 0.5, rays: 26, blush: 130, edge: 0.45, fadeTo: 0.5 })

      const bodyLayer = makeCanvas(W, H)
      const b = bodyLayer.getContext('2d')
      b.fillStyle = look.body
      tracePoly(b, body)
      b.fill()
      if (gold) {
        clipTo(b, body, () => {
          // deeper gold down the spine, paler toward the flanks, a shine along the back, the head brighter
          b.save()
          b.filter = 'blur(14px)'
          b.fillStyle = rgba(look.patchDeep, 0.6)
          tracePoly(b, curve([P(X(0.12), cy - 10), P(X(0.5), cy - 24), P(X(1.02), cy - 8), P(X(1.02), cy + 8), P(X(0.5), cy + 24), P(X(0.12), cy + 10)], 8))
          b.fill()
          b.filter = 'blur(9px)'
          b.fillStyle = rgba(look.patchLight, 0.75)
          tracePoly(b, curve([P(X(0.05), cy - 4), P(X(0.3), cy - 12), P(X(0.7), cy - 8), P(X(0.7), cy - 2), P(X(0.3), cy - 3), P(X(0.05), cy + 2)], 8))
          b.fill()
          b.filter = 'blur(10px)'
          glaze(b, blob(X(0.09), cy, 58, 50, 0, 0.08), look.patchLight, 0.12, 6, 0.02)
          b.restore()
        })
      } else {
        // kohaku: a patch on the head (the snout left white), two broad ones along the back, one near the tail
        patch(b, body, blob(X(0.115), cy - 2, 58, 50, 0.08, 0.14))
        patch(b, body, blob(X(0.42), cy + 6, 118, 84, -0.06, 0.2, 12))
        patch(b, body, blob(X(0.72), cy - 14, 66, 70, 0.12, 0.2))
        patch(b, body, blob(X(0.93), cy + 4, 26, 26, 0, 0.18))
      }
      edgeShade(b, body, look.shade, 20, gold ? 0.35 : 0.42, 7)
      scales(
        b,
        body,
        X(0.97),
        X(0.22),
        () => cy,
        (x) => half((KOI.nose - x) / len) * 0.92,
        11,
        (x, v) => smooth(0.22, 0.4, (KOI.nose - x) / len) * (1 - smooth(0.4, 0.95, Math.abs(v))) * (0.55 + 0.45 * noise(x * 0.03)),
        gold ? 0.6 : 0.4,
      )
      // the dorsal fin, seen edge-on: a faint translucent ridge and a fine line down the back
      layer(b, 0.32, (l) => glaze(l, curve([P(X(0.3), cy), P(X(0.45), cy - 6), P(X(0.7), cy - 5), P(X(0.84), cy), P(X(0.7), cy + 5), P(X(0.45), cy + 6)], 8), look.fin, 0.6, 4, 0.01))
      layer(b, 0.45, (l) => stroke(l, curve([P(X(0.3), cy + 1), P(X(0.55), cy), P(X(0.84), cy - 1)], 20, true), 1.3, look.ink, 0.4))
      fadeEnd(b, H)
      c.drawImage(bodyLayer, 0, 0)
      // head: gill covers, eyes, nostrils and the barbels at the corners of the mouth
      for (const s of [-1, 1]) {
        layer(c, 0.55, (l) => stroke(l, curve([P(X(0.165), cy + s * half(0.165) * 0.92), P(X(0.205), cy + s * half(0.2) * 0.55), P(X(0.215), cy + s * half(0.21) * 0.15)], 12, true), 1.5))
        eye(c, X(0.08), cy + s * half(0.08) * 0.74, 6.5)
        c.save()
        c.fillStyle = look.ink
        c.globalAlpha = 0.6
        c.beginPath()
        c.arc(X(0.035), cy + s * half(0.035) * 0.35, 1.8, 0, Math.PI * 2)
        c.fill()
        c.restore()
        layer(c, 0.7, (l) => stroke(l, curve([P(X(0.012), cy + s * half(0.02) * 0.7), P(X(-0.006), cy + s * 30), P(X(-0.012), cy + s * 40)], 10, true), 1.2, look.ink, 0.5))
      }
      outlineOpen(c, edge, 2.1, look.ink, 3)
      paperTexture(c, W, H, { tooth: 0.04, granulation: 0.05, relief: 5, grain: 3, alphaOnly: true })
    }

    // ---- seen from the side
    const side = makeCanvas(W, KOI.side.h)
    {
      const c = side.getContext('2d')
      const H = KOI.side.h
      const cy = H / 2
      const ft = (u) => (u < 0.38 ? Math.pow(Math.sin(((Math.PI / 2) * u) / 0.38), 0.75) : 1 - 0.82 * smooth(0.38, 1, u))
      const fb = (u) => (u < 0.42 ? Math.pow(Math.sin(((Math.PI / 2) * u) / 0.42), 0.6) : 1 - 0.8 * smooth(0.42, 1, u))
      const topAt = (u) => cy - (8 + 88 * ft(u))
      const botAt = (u) => cy + (8 + 70 * fb(u))
      const N = 60
      const upper = []
      const lower = []
      for (let i = 0; i <= N; i++) {
        upper.push(P(X(i / N), topAt(i / N)))
        lower.push(P(X(i / N), botAt(i / N)))
      }
      const noseTip = P(KOI.nose + 3, cy + 2)
      const body = [...upper, P(KOI.joint - 22, topAt(1) + 3), P(KOI.joint - 36, cy), P(KOI.joint - 22, botAt(1) - 3), ...lower.slice().reverse(), noseTip]
      const edge = [...upper.slice().reverse(), noseTip, ...lower]

      // behind the body: the far pectoral fin, the dorsal fin and the veil tail
      fin(c, [P(X(0.2), cy + 26), P(X(0.27), cy + 64), P(X(0.35), cy + 112), P(X(0.4), cy + 118), P(X(0.33), cy + 72), P(X(0.25), cy + 34)], P(X(0.21), cy + 28), { alpha: 0.22, rays: 7, blush: 40, edge: 0.25 })
      fin(
        c,
        [
          P(X(0.3), topAt(0.3) + 10),
          P(X(0.33), topAt(0.33) - 30),
          P(X(0.37), topAt(0.37) - 60),
          P(X(0.42), topAt(0.42) - 66),
          ...ripple(P(X(0.42), topAt(0.42) - 66), P(X(0.8), topAt(0.8) - 14), 2, 6, 10),
          P(X(0.8), topAt(0.8) - 14),
          P(X(0.84), topAt(0.84) + 6),
          P(X(0.55), topAt(0.55) + 12),
        ],
        P(X(0.36), topAt(0.36) + 6),
        { alpha: 0.45, rays: 16, blush: 80, edge: 0.45 },
      )
      fin(c, veil(KOI.joint, cy, 158, KOI.tailTip + 180), P(KOI.joint + 6, cy), { alpha: 0.5, rays: 28, blush: 140, edge: 0.45, fadeTo: 0.5 })

      const bodyLayer = makeCanvas(W, H)
      const b = bodyLayer.getContext('2d')
      b.fillStyle = look.body
      tracePoly(b, body)
      b.fill()
      if (gold) {
        clipTo(b, body, () => {
          b.save()
          // deeper gold along the back, a pale belly, a shine along the flank
          const g = b.createLinearGradient(0, cy - 90, 0, cy + 80)
          g.addColorStop(0, rgba(look.patchDeep, 0.8))
          g.addColorStop(0.45, rgba(look.patch, 0.25))
          g.addColorStop(1, rgba('#fff3cf', 0.85))
          b.fillStyle = g
          b.fillRect(0, 0, W, H)
          b.filter = 'blur(10px)'
          b.fillStyle = rgba(look.patchLight, 0.8)
          tracePoly(b, curve([P(X(0.1), cy - 30), P(X(0.4), cy - 44), P(X(0.8), cy - 22), P(X(0.8), cy - 12), P(X(0.4), cy - 26), P(X(0.1), cy - 18)], 8))
          b.fill()
          b.restore()
        })
      } else {
        // the same patches, seen from the side: over the head and down the back to about the lateral line
        patch(b, body, blob(X(0.12), topAt(0.12) + 16, 56, 40, 0.15, 0.14))
        patch(b, body, blob(X(0.42), topAt(0.42) + 40, 116, 62, 0.02, 0.2, 12))
        patch(b, body, blob(X(0.72), topAt(0.72) + 22, 62, 40, 0.1, 0.2))
        patch(b, body, blob(X(0.93), topAt(0.93) + 10, 24, 16, 0, 0.18))
        // a cool shade toward the belly
        clipTo(b, body, () => {
          const g = b.createLinearGradient(0, cy + 10, 0, cy + 80)
          g.addColorStop(0, rgba(look.shade, 0))
          g.addColorStop(1, rgba(look.shade, 0.3))
          b.fillStyle = g
          b.fillRect(0, 0, W, H)
        })
      }
      edgeShade(b, body, look.shade, 18, gold ? 0.3 : 0.36, 6)
      scales(
        b,
        body,
        X(0.97),
        X(0.22),
        (x) => (topAt((KOI.nose - x) / len) + botAt((KOI.nose - x) / len)) / 2,
        (x) => ((botAt((KOI.nose - x) / len) - topAt((KOI.nose - x) / len)) / 2) * 0.95,
        11,
        (x, v) => smooth(0.22, 0.38, (KOI.nose - x) / len) * (1 - smooth(0.2, 0.95, v)) * (0.55 + 0.45 * noise(x * 0.03 + 9)),
        gold ? 0.6 : 0.4,
      )
      // the lateral line: a row of fine dots from the gill to the tail
      layer(b, 0.4, (l) => {
        l.fillStyle = look.ink
        for (let u = 0.24; u < 0.97; u += 0.022) {
          l.beginPath()
          l.arc(X(u), lerp(topAt(u), botAt(u), 0.47), 1.3, 0, Math.PI * 2)
          l.fill()
        }
      })
      fadeEnd(b, H)
      c.drawImage(bodyLayer, 0, 0)
      // head: gill cover, eye, mouth, barbels
      layer(c, 0.6, (l) => stroke(l, curve([P(X(0.175), topAt(0.175) + 14), P(X(0.205), cy - 8), P(X(0.2), cy + 30), P(X(0.18), botAt(0.18) - 6)], 12, true), 1.8))
      eye(c, X(0.085), cy - 16, 8.5)
      layer(c, 0.75, (l) => stroke(l, curve([P(KOI.nose + 1, cy + 4), P(KOI.nose - 8, cy + 9), P(KOI.nose - 16, cy + 8)], 8, true), 1.6))
      layer(c, 0.7, (l) => {
        stroke(l, curve([P(KOI.nose - 10, cy + 10), P(KOI.nose - 6, cy + 26), P(KOI.nose - 14, cy + 44), P(KOI.nose - 8, cy + 56)], 10, true), 1.2, look.ink, 0.5)
        stroke(l, curve([P(KOI.nose - 4, cy + 6), P(KOI.nose + 4, cy + 16), P(KOI.nose + 2, cy + 26)], 10, true), 1, look.ink, 0.5)
      })
      outlineOpen(c, edge, 2.2, look.ink, 3)
      // in front of the body: the near pectoral, pelvic and anal fins, long and flowing
      const pec = [P(X(0.19), cy + 24), P(X(0.24), cy + 64), P(X(0.3), cy + 112), P(X(0.38), cy + 156), P(X(0.43), cy + 172)]
      fin(c, [...pec, ...ripple(P(X(0.43), cy + 172), P(X(0.26), cy + 40), 1.5, 5, 8), P(X(0.26), cy + 40), P(X(0.22), cy + 30)], P(X(0.2), cy + 26), { alpha: 0.45, rays: 12, blush: 60 })
      fin(c, [P(X(0.5), botAt(0.5) - 8), P(X(0.54), botAt(0.55) + 30), P(X(0.6), botAt(0.6) + 72), P(X(0.66), botAt(0.62) + 92), ...ripple(P(X(0.66), botAt(0.62) + 92), P(X(0.6), botAt(0.56) + 12), 1.5, 4, 7), P(X(0.6), botAt(0.56) + 12)], P(X(0.51), botAt(0.51) - 6), { alpha: 0.42, rays: 9, blush: 46 })
      fin(c, [P(X(0.78), botAt(0.78) - 6), P(X(0.82), botAt(0.82) + 20), P(X(0.88), botAt(0.86) + 44), P(X(0.93), botAt(0.88) + 46), P(X(0.9), botAt(0.86) + 14)], P(X(0.79), botAt(0.79) - 4), { alpha: 0.4, rays: 7, blush: 36 })
      paperTexture(c, W, H, { tooth: 0.04, granulation: 0.05, relief: 5, grain: 3, alphaOnly: true })
    }

    // ---- a pectoral fin on its own: root at the left, long and flowing, the trailing edge scalloped
    const F = KOI.fin
    const finCanvas = makeCanvas(F.w, F.h)
    {
      const c = finCanvas.getContext('2d')
      const cy = F.h / 2
      const r = F.root
      fin(
        c,
        [
          P(r, cy - 9),
          P(r + 90, cy - 24),
          P(r + 220, cy - 40),
          P(r + 360, cy - 50),
          P(F.tip - 30, cy - 46),
          P(F.tip, cy - 24),
          P(F.tip - 12, cy + 6),
          P(F.tip - 50, cy + 30),
          P(F.tip - 96, cy + 48),
          P(F.tip - 150, cy + 50),
          P(F.tip - 200, cy + 60),
          P(F.tip - 260, cy + 52),
          P(r + 150, cy + 30),
          P(r + 60, cy + 14),
          P(r, cy + 9),
        ],
        P(r + 4, cy),
        { alpha: 0.5, rays: 15, blush: 110, edge: 0.45, rayAlpha: 0.42, fadeTo: 0.45 },
      )
      paperTexture(c, F.w, F.h, { tooth: 0.04, granulation: 0.04, relief: 4, grain: 3, alphaOnly: true })
    }

    const atlas = makeCanvas(W, W)
    const a = atlas.getContext('2d')
    a.drawImage(top, 0, KOI.top.y)
    a.drawImage(side, 0, KOI.side.y)
    a.drawImage(finCanvas, 0, F.y)
    return atlas
  }

  // ---------------------------------------------------------------- later in the evening
  /**
   * Late dusk and night versions of the same painting. They start from the
   * dusk canvas itself, so every hill, reed and ripple stays exactly where it
   * is and the versions line up when the site crossfades between them. Each
   * region (sky, afterglow, water, the glow's reflection, deep water) is
   * re-toned with its own colour gains, then the evening is painted in:
   * stars, a brighter moon and, at night, its reflection on the water.
   */
  function paintLater(dusk, waterMask, kind, seed) {
    R = mulberry32(seed)
    const W = SCENE_W
    const H = SCENE_H
    const HY = H * 0.555
    const GX = W * 0.56
    const MX = W * 0.845
    const MY = H * 0.13
    const night = kind === 'night'
    const c = makeCanvas(W, H)
    const ctx = c.getContext('2d')
    ctx.drawImage(dusk, 0, 0)

    // colour gains per region: [r, g, b] multipliers, plus a little added base so night isn't crushed
    const G = night
      ? {
          skyTop: [0.15, 0.17, 0.31],
          skyLow: [0.21, 0.23, 0.44],
          glow: [0.24, 0.22, 0.41],
          bank: [0.19, 0.22, 0.4],
          bankGlow: [0.21, 0.21, 0.38],
          deep: [0.15, 0.21, 0.29],
          base: [4, 5, 12],
        }
      : {
          skyTop: [0.58, 0.56, 0.72],
          skyLow: [0.8, 0.7, 0.78],
          glow: [1.02, 0.74, 0.62],
          bank: [0.76, 0.68, 0.78],
          bankGlow: [0.98, 0.72, 0.64],
          deep: [0.52, 0.55, 0.66],
          base: [0, 0, 0],
        }
    const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
    const img = ctx.getImageData(0, 0, W, H)
    const d = img.data
    for (let y = 0; y < H; y++) {
      const t = Math.pow(clamp(y / HY, 0, 1), 1.4)
      const skyRow = mix3(G.skyTop, G.skyLow, t)
      const glowRow = smooth(0.45, 1, y / HY)
      const depth = clamp((y - HY) / (H - HY), 0, 1)
      const waterRow = mix3(G.bank, G.deep, smooth(0, 0.7, depth))
      const waterGlowRow = 1 - smooth(0, 0.6, depth)
      // blend sky into water across the bank so the land along it gets no seam
      const toWater = smooth(HY - 12, HY + 12, y)
      for (let x = 0; x < W; x++) {
        const dx = (x - GX) / W
        const sky = mix3(skyRow, G.glow, Math.exp(-(dx * dx) / (0.32 * 0.32)) * glowRow)
        const water = mix3(waterRow, G.bankGlow, Math.exp(-(dx * dx) / (0.18 * 0.18)) * waterGlowRow)
        const m = toWater <= 0 ? sky : toWater >= 1 ? water : mix3(sky, water, toWater)
        const i = (y * W + x) * 4
        d[i] = clamp(d[i] * m[0] + G.base[0], 0, 255)
        d[i + 1] = clamp(d[i + 1] * m[1] + G.base[1], 0, 255)
        d[i + 2] = clamp(d[i + 2] * m[2] + G.base[2], 0, 255)
      }
    }
    ctx.putImageData(img, 0, 0)

    // stars: a few, above the far hills, more toward the top
    ctx.save()
    const stars = night ? 40 : 9
    for (let i = 0; i < stars; i++) {
      const x = rand(0.02, 0.98) * W
      const y = Math.pow(R(), 1.6) * H * (night ? 0.32 : 0.2) + H * 0.02
      if (Math.hypot(x - MX, y - MY) < 140) continue
      const big = night && R() < 0.18
      const r = big ? rand(2.2, 3) : rand(1.1, 2)
      const a = (night ? rand(0.55, 1) : rand(0.25, 0.55)) * (big ? 1 : 0.85)
      if (big) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 6)
        g.addColorStop(0, `rgba(255, 246, 225, ${a * 0.45})`)
        g.addColorStop(1, 'rgba(255, 246, 225, 0)')
        ctx.fillStyle = g
        ctx.fillRect(x - r * 6, y - r * 6, r * 12, r * 12)
      }
      ctx.fillStyle = `rgba(255, 249, 232, ${a})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()

    // the moon: the same crescent, brighter, in a soft halo
    {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      for (const [rad, a] of night
        ? [
            [260, 0.22],
            [95, 0.32],
          ]
        : [[110, 0.14]]) {
        const g = ctx.createRadialGradient(MX, MY, 0, MX, MY, rad)
        g.addColorStop(0, `rgba(250, 238, 208, ${a})`)
        g.addColorStop(1, 'rgba(250, 238, 208, 0)')
        ctx.fillStyle = g
        ctx.fillRect(MX - rad, MY - rad, rad * 2, rad * 2)
      }
      ctx.restore()
      const r = 24
      const m = makeCanvas(r * 6, r * 6)
      const mc = m.getContext('2d')
      mc.fillStyle = '#fffaf0'
      mc.beginPath()
      mc.arc(r * 3, r * 3, r, 0, Math.PI * 2)
      mc.fill()
      mc.globalCompositeOperation = 'destination-out'
      mc.beginPath()
      mc.arc(r * 3 + r * 0.42, r * 3 - r * 0.2, r * 0.93, 0, Math.PI * 2)
      mc.fill()
      ctx.save()
      ctx.globalAlpha = night ? 1 : 0.9
      ctx.filter = 'blur(0.6px)'
      ctx.drawImage(m, MX - r * 3, MY - r * 3)
      ctx.restore()
    }

    // its reflection: a broken column of soft light on the water below it
    {
      const layer = makeCanvas(W, H)
      const lc = layer.getContext('2d')
      // a soft glow under the streaks, an ellipse stretched down the water
      lc.save()
      lc.translate(MX, HY + (H * 0.88 - HY) * 0.38)
      lc.scale(1, 4.2)
      const g = lc.createRadialGradient(0, 0, 0, 0, 0, 80)
      g.addColorStop(0, 'rgba(240, 232, 212, 0.2)')
      g.addColorStop(1, 'rgba(240, 232, 212, 0)')
      lc.fillStyle = g
      lc.fillRect(-80, -80, 160, 160)
      lc.restore()
      for (let k = 0; k < 54; k++) {
        const u = k / 53
        const depth = Math.pow(u, 1.25)
        const y = HY + 6 + depth * (H * 0.88 - HY)
        const len = (26 + 170 * depth) * rand(0.45, 1.05)
        const th = 2 + 5 * depth
        const x = MX + gauss() * (8 + 46 * depth) - len / 2
        lc.globalAlpha = (0.62 - 0.45 * depth) * rand(0.45, 1)
        lc.fillStyle = '#f5ecd6'
        tracePoly(lc, lensPoly(x, y, len, th, 8))
        lc.fill()
      }
      // only on open water: the mask's red channel leaves out the land and the reeds
      const open = makeCanvas(waterMask.width, waterMask.height)
      const oc = open.getContext('2d')
      const md = waterMask.getContext('2d').getImageData(0, 0, waterMask.width, waterMask.height)
      for (let i = 0; i < md.data.length; i += 4) {
        md.data[i + 3] = md.data[i]
        md.data[i] = md.data[i + 1] = md.data[i + 2] = 255
      }
      oc.putImageData(md, 0, 0)
      lc.globalAlpha = 1
      lc.globalCompositeOperation = 'destination-in'
      lc.drawImage(open, 0, 0, W, H)
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = night ? 0.85 : 0.22
      ctx.filter = 'blur(1.4px)'
      ctx.drawImage(layer, 0, 0)
      ctx.restore()
    }
    return c
  }

  // ---------------------------------------------------------------- timeline
  /** Value noise on a lattice that wraps every gx by gy cells, so it tiles. */
  function tileNoise2D(gx, gy) {
    const v = new Float32Array(gx * gy)
    for (let i = 0; i < v.length; i++) v[i] = R()
    const mod = (a, n) => ((a % n) + n) % n
    return (x, y) => {
      const xi = Math.floor(x)
      const yi = Math.floor(y)
      const sx = smooth(0, 1, x - xi)
      const sy = smooth(0, 1, y - yi)
      const i0 = mod(xi, gx)
      const i1 = mod(xi + 1, gx)
      const j0 = mod(yi, gy) * gx
      const j1 = mod(yi + 1, gy) * gx
      const a = v[j0 + i0]
      const b = v[j0 + i1]
      const c = v[j1 + i0]
      const d = v[j1 + i1]
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
    }
  }
  /** A smooth wobble in -1..1 that repeats every `period` pixels. */
  function periodicWobble(period, freqs) {
    const terms = freqs.map((k) => ({ k, a: rand(0.6, 1) / Math.sqrt(k), ph: rand(0, Math.PI * 2) }))
    const norm = terms.reduce((s, t) => s + t.a, 0)
    return (y) => terms.reduce((s, t) => s + t.a * Math.sin((Math.PI * 2 * t.k * y) / period + t.ph), 0) / norm
  }

  /**
   * The thin river that runs down the work timeline: a vertical watercolor
   * stroke, muted teal drifting into indigo, with an uneven width, pooled
   * pigment along its edges and soft borders. It tiles vertically, so CSS can
   * repeat it down a line of any length. Drawn at 2x: 20 x 480 CSS px.
   */
  function paintStroke(seed) {
    R = mulberry32(seed)
    const S = 2
    const W = 20 * S
    const H = 480 * S
    const c = makeCanvas(W, H)
    const ctx = c.getContext('2d')
    const img = ctx.createImageData(W, H)
    const d = img.data
    const meander = periodicWobble(H, [1, 2, 3, 5])
    const width = periodicWobble(H, [2, 3, 5, 7, 11, 17])
    const hue = periodicWobble(H, [1, 2, 4])
    const edge = tileNoise2D(Math.ceil(W / 3), H / 3)
    const fine = tileNoise2D(Math.ceil(W / 1.5), H / 1.5)
    const coarse = tileNoise2D(Math.ceil(W / 6), H / 6)
    const teal = hexToRgb('#3d7479')
    const indigo = hexToRgb('#3a4279')
    for (let y = 0; y < H; y++) {
      const cx = W / 2 + meander(y) * 1.1 * S
      const hw = (3.3 + 0.8 * width(y)) * S
      const tY = 0.5 + 0.5 * hue(y)
      for (let x = 0; x < W; x++) {
        const wob = (edge(x / 3, y / 3) - 0.5) * 1.1 * S
        const r = (Math.abs(x + 0.5 - cx) + wob) / hw
        if (r > 1.6) continue
        // lighter in the middle, pigment pooled at the drying edge, then a soft falloff
        const body = 0.6 + 0.32 * smooth(0.4, 0.9, r)
        const fall = 1 - smooth(0.86, 1.3, r)
        const gran = 1 - 0.3 * (fine(x / 1.5, y / 1.5) - 0.5) - 0.2 * (coarse(x / 6, y / 6) - 0.5)
        const a = clamp(body * fall * gran, 0, 1)
        const t = clamp(tY * 0.85 + smooth(0.55, 1.05, r) * 0.3, 0, 1)
        const dark = 1 - 0.12 * smooth(0.6, 1, r)
        const i = (y * W + x) * 4
        d[i] = lerp(teal[0], indigo[0], t) * dark
        d[i + 1] = lerp(teal[1], indigo[1], t) * dark
        d[i + 2] = lerp(teal[2], indigo[2], t) * dark
        d[i + 3] = a * 0.94 * 255
      }
    }
    ctx.putImageData(img, 0, 0)
    // soften by drawing three stacked copies (top, middle, bottom) so the blur wraps and the tile stays seamless
    const tall = makeCanvas(W, H * 3)
    const tc = tall.getContext('2d')
    for (let k = 0; k < 3; k++) tc.drawImage(c, 0, k * H)
    const out = makeCanvas(W, H)
    const oc = out.getContext('2d')
    oc.filter = 'blur(0.7px)'
    oc.drawImage(tall, 0, -H)
    return out
  }

  /**
   * The brushstroke under each section heading: one loose amber stroke with a
   * blunt start and a dry, tapering tail where the brush runs out of paint.
   * The site stretches it to the heading's width. Drawn at 2x: 320 x 44 CSS px.
   */
  function paintUnderline(seed) {
    R = mulberry32(seed)
    const W = 640
    const H = 88
    const c = makeCanvas(W, H)
    const ctx = c.getContext('2d')
    const n = valueNoise1D()
    const top = []
    const bottom = []
    const steps = 48
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const x = 18 + t * (W - 36)
      const y = H * 0.56 - t * 7 + Math.sin(t * Math.PI) * -4
      const th = 30 * smooth(0, 0.07, t) * (1 - 0.8 * smooth(0.55, 1, t)) * (0.9 + 0.2 * n(t * 9))
      top.push(P(x, y - th / 2 - (n(t * 13 + 3) - 0.5) * 3))
      bottom.push(P(x, y + th / 2 + (n(t * 11 + 7) - 0.5) * 3))
    }
    const poly = top.concat(bottom.reverse())
    wash(ctx, poly, '#e6a157', { layers: 22, alpha: 0.09, variance: 0.03, maxLen: 18, baseIters: 1, layerIters: 2, edge: 0.32, edgeColor: '#c47a33' })
    // dry-brush streaks: bristles lift off, more so toward the tail
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineCap = 'round'
    for (let i = 0; i < 70; i++) {
      const y = H * 0.56 + gauss() * 7
      const x0 = W * rand(0.25, 0.85)
      const len = W * rand(0.08, 0.3)
      ctx.globalAlpha = rand(0.25, 0.75) * smooth(0.2, 0.9, (x0 + len / 2) / W)
      ctx.lineWidth = rand(0.8, 2.4)
      ctx.beginPath()
      ctx.moveTo(x0, y - (x0 / W) * 7)
      ctx.lineTo(x0 + len, y - ((x0 + len) / W) * 7 + gauss())
      ctx.stroke()
    }
    ctx.restore()
    paperTexture(ctx, W, H, { tooth: 0.08, granulation: 0.12, relief: 8, grain: 4, alphaOnly: true })
    return c
  }

  /**
   * Where the timeline's river ends, at Contact: the stroke flows into a small
   * pool, darker at its pooled rim, paler in the middle, with a ring or two of
   * still water. Drawn at 2x: 120 x 64 CSS px; the stroke enters at the top centre.
   */
  function paintPool(seed) {
    R = mulberry32(seed)
    const W = 240
    const H = 128
    const c = makeCanvas(W, H)
    const ctx = c.getContext('2d')
    const cx = W / 2
    const cy = 84
    // the river arriving from above, widening as it meets the pool
    const inflow = []
    for (let i = 0; i <= 10; i++) {
      const t = i / 10
      inflow.push(P(cx - (6.5 + t * t * 14) + Math.sin(t * 5) * 0.8, t * 62))
    }
    for (let i = 10; i >= 0; i--) {
      const t = i / 10
      inflow.push(P(cx + (6.5 + t * t * 14) + Math.sin(t * 4 + 1) * 0.8, t * 62))
    }
    wash(ctx, inflow, '#3d6f78', { layers: 14, alpha: 0.12, variance: 0.02, maxLen: 10, baseIters: 1, layerIters: 2, edge: 0.3, edgeColor: '#36407a' })
    // the pool
    const pool = ellipsePoly(cx, cy, 98, 32, 36)
    wash(ctx, pool, '#4b8189', { layers: 30, alpha: 0.07, variance: 0.06, maxLen: 16, edge: 0.45, edgeColor: '#34407a', blotch: 0.18 })
    wash(ctx, ellipsePoly(cx, cy + 2, 70, 21, 30), '#3a5f86', { layers: 16, alpha: 0.05, variance: 0.07, maxLen: 14 })
    // paper showing through in the middle, and rings of still water
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    const g = ctx.createRadialGradient(cx - 8, cy - 4, 2, cx - 8, cy - 4, 46)
    g.addColorStop(0, 'rgba(0,0,0,0.5)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(cx - 8, cy - 4, 52, 17, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    ctx.save()
    ctx.strokeStyle = '#dbe7e6'
    ctx.lineWidth = 1.6
    for (const [rx, ry, a] of [
      [36, 10, 0.55],
      [60, 17, 0.35],
    ]) {
      ctx.globalAlpha = a
      tracePoly(ctx, deform(subdivide(ellipsePoly(cx, cy + 1, rx, ry, 28), 10), 1, 0.012))
      ctx.stroke()
    }
    ctx.restore()
    paperTexture(ctx, W, H, { tooth: 0.07, granulation: 0.12, relief: 8, grain: 4, alphaOnly: true })
    return c
  }

  // ---------------------------------------------------------------- project covers
  /**
   * Small watercolor covers for the project cards (960 x 600), in the site's
   * dusk palette. Each has one simple picture:
   *   network  linked dots           (Microsoft AI Studio)
   *   shapes   soft lit 3D shapes    (Google DeepMind)
   *   grid     a grid of glowing dots (MIT iQuHack)
   */
  function paintCover(kind, seed) {
    R = mulberry32(seed)
    const W = 960
    const H = 600
    const c = makeCanvas(W, H)
    const ctx = c.getContext('2d')
    const night = kind === 'grid'
    ctx.fillStyle = night ? '#2c3260' : '#f2ede6'
    ctx.fillRect(0, 0, W, H)
    // a loose wash of sky and water behind the picture
    const sky = night ? ['#3a3f78', '#2f5961', '#4a3f6e'] : ['#c9c8e6', '#b9d2d0', '#efd2b4']
    wash(ctx, rectPoly(-60, -60, W + 60, H * 0.62), sky[0], { layers: 26, alpha: 0.06, variance: 0.06, blur: 6 })
    wash(ctx, rectPoly(-60, H * 0.48, W + 60, H + 60), sky[1], { layers: 26, alpha: 0.06, variance: 0.06, blur: 6 })
    wash(ctx, ellipsePoly(W * rand(0.6, 0.8), H * 0.35, 260, 150), sky[2], { layers: 20, alpha: 0.05, variance: 0.1, blur: 10 })

    if (kind === 'network') {
      const nodes = []
      for (let gy = 0; gy < 4; gy++) {
        for (let gx = 0; gx < 6; gx++) {
          if (R() < 0.18) continue
          nodes.push({ x: 110 + gx * 148 + gauss() * 26, y: 110 + gy * 128 + gauss() * 22, r: rand(11, 22), warm: R() < 0.2 })
        }
      }
      ctx.save()
      ctx.lineCap = 'round'
      for (const a of nodes) {
        const near = nodes
          .filter((b) => b !== a)
          .map((b) => ({ b, d: Math.hypot(a.x - b.x, a.y - b.y) }))
          .sort((p, q) => p.d - q.d)
          .slice(0, 3)
        for (const { b, d } of near) {
          if (d > 230) continue
          ctx.strokeStyle = rgba('#3a4279', 0.42)
          ctx.lineWidth = 2.4
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.quadraticCurveTo((a.x + b.x) / 2 + gauss() * 6, (a.y + b.y) / 2 + gauss() * 6, b.x, b.y)
          ctx.stroke()
        }
      }
      ctx.restore()
      for (const n of nodes) {
        const col = n.warm ? '#e0964a' : R() < 0.5 ? '#3d7479' : '#3a4279'
        wash(ctx, ellipsePoly(n.x, n.y, n.r, n.r), col, { layers: 14, alpha: 0.13, variance: 0.08, maxLen: 8, edge: 0.4, edgeColor: '#2c3360' })
      }
    } else if (kind === 'shapes') {
      // light from the upper left; shadows fall to the lower right
      const ground = H * 0.74
      const shadow = (x, y, rx, ry) =>
        wash(ctx, ellipsePoly(x, y, rx, ry), '#4b4f86', { layers: 18, alpha: 0.05, variance: 0.08, blur: 9 })
      shadow(330, ground + 6, 150, 26)
      shadow(640, ground + 8, 140, 24)
      // a sphere
      const sx = 290
      const sy = ground - 118
      const sr = 118
      const g = ctx.createRadialGradient(sx - sr * 0.45, sy - sr * 0.5, sr * 0.08, sx, sy, sr)
      g.addColorStop(0, '#fbe6c8')
      g.addColorStop(0.35, '#d9c9e2')
      g.addColorStop(0.75, '#8a8fbf')
      g.addColorStop(1, '#4d5390')
      ctx.save()
      ctx.beginPath()
      ctx.arc(sx, sy, sr, 0, Math.PI * 2)
      ctx.fillStyle = g
      ctx.globalAlpha = 0.92
      ctx.fill()
      ctx.restore()
      wash(ctx, ellipsePoly(sx, sy, sr, sr, 36), '#6c70a6', { layers: 8, alpha: 0.05, variance: 0.03, maxLen: 14, edge: 0.35, edgeColor: '#3a4279' })
      // a cube
      const cx = 640
      const cy = ground - 20
      const s = 120
      const top = [P(cx, cy - s * 1.45), P(cx + s, cy - s * 0.95), P(cx, cy - s * 0.45), P(cx - s, cy - s * 0.95)]
      const left = [P(cx - s, cy - s * 0.95), P(cx, cy - s * 0.45), P(cx, cy + s * 0.55), P(cx - s, cy + 0.05 * s)]
      const right = [P(cx, cy - s * 0.45), P(cx + s, cy - s * 0.95), P(cx + s, cy + 0.05 * s), P(cx, cy + s * 0.55)]
      wash(ctx, top, '#f3d9b5', { layers: 16, alpha: 0.12, variance: 0.02, maxLen: 20, edge: 0.3, edgeColor: '#b9874f' })
      wash(ctx, left, '#9fa6cf', { layers: 16, alpha: 0.12, variance: 0.02, maxLen: 20, edge: 0.3, edgeColor: '#4d5390' })
      wash(ctx, right, '#5d6399', { layers: 16, alpha: 0.13, variance: 0.02, maxLen: 20, edge: 0.3, edgeColor: '#2f3568' })
      // a small cone behind, between them
      const kx = 470
      const ky = ground - 40
      const cone = [P(kx, ky - 150), P(kx + 62, ky), P(kx - 62, ky)]
      wash(ctx, cone, '#b8b3d8', { layers: 14, alpha: 0.1, variance: 0.02, maxLen: 18 })
      wash(ctx, [P(kx, ky - 150), P(kx + 62, ky), P(kx + 8, ky)], '#5f6599', { layers: 12, alpha: 0.1, variance: 0.02, maxLen: 18 })
    } else if (kind === 'grid') {
      const cols = 8
      const rows = 5
      const pts = []
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) pts.push({ x: 150 + i * 94 + gauss() * 2, y: 120 + j * 92 + gauss() * 2, on: R() })
      }
      // faint couplers between neighbours
      ctx.save()
      ctx.strokeStyle = 'rgba(160, 200, 205, 0.22)'
      ctx.lineWidth = 2
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const p = pts[j * cols + i]
          if (i < cols - 1) {
            const q = pts[j * cols + i + 1]
            ctx.beginPath()
            ctx.moveTo(p.x, p.y)
            ctx.lineTo(q.x, q.y)
            ctx.stroke()
          }
          if (j < rows - 1) {
            const q = pts[(j + 1) * cols + i]
            ctx.beginPath()
            ctx.moveTo(p.x, p.y)
            ctx.lineTo(q.x, q.y)
            ctx.stroke()
          }
        }
      }
      ctx.restore()
      // glowing dots
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const p of pts) {
        const warm = p.on > 0.62
        const r = warm ? rand(34, 48) : rand(20, 30)
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r)
        g.addColorStop(0, warm ? 'rgba(255, 214, 150, 0.95)' : 'rgba(170, 225, 225, 0.75)')
        g.addColorStop(0.25, warm ? 'rgba(236, 160, 80, 0.55)' : 'rgba(90, 170, 175, 0.4)')
        g.addColorStop(1, 'rgba(0, 0, 0, 0)')
        ctx.fillStyle = g
        ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2)
      }
      ctx.restore()
      for (const p of pts) {
        ctx.fillStyle = p.on > 0.62 ? '#fff1d8' : '#dff3f1'
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.on > 0.62 ? 5 : 3.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    paperTexture(ctx, W, H, { tooth: 0.05, granulation: 0.07, relief: 9, grain: 4 })
    return c
  }

  // ---------------------------------------------------------------- entry
  window.paintAll = (seed = 20261130) => {
    const t0 = performance.now()
    const { scene, mask } = paintScene(seed)
    const late = paintLater(scene, mask, 'late', seed + 8)
    const night = paintLater(scene, mask, 'night', seed + 9)
    const boat = paintBoat(seed + 1)
    const stroke = paintStroke(seed + 2)
    const underline = paintUnderline(seed + 3)
    const pool = paintPool(seed + 4)
    const covers = { network: paintCover('network', seed + 5), shapes: paintCover('shapes', seed + 6), grid: paintCover('grid', seed + 7) }
    const koi = paintKoi(seed + 10)
    return { scene, late, night, mask, boat, stroke, underline, pool, covers, koi, ms: Math.round(performance.now() - t0) }
  }
  window.paintKoi = paintKoi
  window.ART_CONFIG = { SCENE_W, SCENE_H, BOAT_SIZE, BOAT_WATERLINE, KOI }
})()
