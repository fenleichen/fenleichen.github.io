import { SCENE } from './scene.ts'

/** Ripple lifetime in seconds, by strength. The renderer prunes with the same formula. */
export const RIPPLE_LIFE_BASE = 2.0
export const RIPPLE_LIFE_PER_STRENGTH = 0.9
export const rippleLife = (strength: number) => RIPPLE_LIFE_BASE + RIPPLE_LIFE_PER_STRENGTH * strength

const f = (n: number) => n.toFixed(5)

export const VERTEX_SHADER = /* glsl */ `
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

/**
 * Samples the painting through a displacement field built from:
 *  - expanding rings (one per ripple), fading with distance and age
 *  - a soft dent under the pointer, like a fingertip resting on water
 *  - a faint shimmer on open water (only when motion is allowed)
 * Two versions of the painting (dusk and late dusk, or late dusk and night)
 * are sampled through the same field and mixed, so ripples work at every
 * point of the evening.
 *
 * All positions are CSS pixels with a top-left origin, the same space as
 * PointerEvent.clientX/Y relative to the canvas.
 */
export function fragmentShader(maxRipples: number): string {
  return /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

#define MAX_RIPPLES ${maxRipples}

uniform sampler2D uSceneA;  // the earlier of the two versions being crossfaded
uniform sampler2D uSceneB;  // the later one
uniform float uMix;         // 0 = all A, 1 = all B
uniform sampler2D uMask;
uniform vec2 uResolution;   // drawing buffer size, device px
uniform float uPixelRatio;  // device px per CSS px
uniform vec4 uCover;        // painting size (xy) and crop offset (zw), CSS px
uniform float uTime;
uniform vec4 uRipples[MAX_RIPPLES]; // x, y, age (s), strength
uniform int uRippleCount;
uniform vec4 uPointer;      // x, y, strength (0..1), radius
uniform float uAmbient;     // 0 = still water, 1 = gentle shimmer
uniform float uNight;       // 0 until late dusk, 1 at night: dims the sunset glints, cools the ring highlights
uniform sampler2D uKoi;     // the koi under the surface, drawn into a layer of their own (premultiplied, y up)
uniform float uKoiOn;       // 1 while any are in that layer

const float HORIZON = ${f(SCENE.horizon)};
const vec2 SCENE_PX = vec2(${f(SCENE.width)}, ${f(SCENE.height)});
const vec2 LIGHT = vec2(-0.6, -0.8);
const float RING_GAIN = 17.0;  // displacement, px per unit of strength
const float RING_LIGHT = 0.2;  // how strongly ring slopes catch the light
const float KOI_SHOW = 0.9;        // how strongly a fish shows through the water
const float KOI_SATURATION = 0.82; // its colours, a little muted
const float KOI_TINT = 0.18;       // tinted this much by the water over it
const float KOI_NIGHT = 0.8;       // its brightness at night (the painting itself goes much darker)
const float KOI_SHADOW = 0.2;      // how dark its shadow is

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

vec2 toScene(vec2 p) {
  return (p + uCover.zw) / uCover.xy;
}

// a slight colour fringe along strong displacement, like light through water
vec3 sampleFringed(sampler2D tex, vec2 uv, vec2 ca) {
  return vec3(texture2D(tex, uv + ca).r, texture2D(tex, uv).g, texture2D(tex, uv - ca).b);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) / uPixelRatio;
  vec2 disp = vec2(0.0);
  vec2 slope = vec2(0.0); // the rings' surface slope, which catches the light

  // Expanding rings. Each is a short wave packet travelling outward; near
  // birth it is a lens centred on the touch point, so the painting bends
  // right under the cursor before the ring leaves it.
  for (int i = 0; i < MAX_RIPPLES; i++) {
    if (i >= uRippleCount) break;
    vec4 r = uRipples[i];
    vec2 d = p - r.xy;
    float dist = length(d);
    float age = r.z;
    float s = r.w;
    float radius = (150.0 + 80.0 * s) * age / (1.0 + 0.4 * age);
    float width = 12.0 + 18.0 * age + 7.0 * s;
    float x = dist - radius;
    if (abs(x) > width * 3.0) continue;
    float life = ${f(RIPPLE_LIFE_BASE)} + ${f(RIPPLE_LIFE_PER_STRENGTH)} * s;
    float fade = clamp(1.0 - age / life, 0.0, 1.0);
    fade *= fade * smoothstep(0.0, 0.06, age);
    float amp = s * RING_GAIN * fade / (1.0 + radius / 300.0);
    float env = exp(-(x * x) / (width * width));
    vec2 dir = d / max(dist, 0.001);
    float k = 0.24;
    disp += dir * sin(x * k) * env * amp;
    // how steeply the ring's surface rises along the radius (the derivative of the wave above)
    slope += dir * (k * cos(x * k) - 2.0 * x / (width * width) * sin(x * k)) * env * amp;
  }

  // A fingertip on the surface: a soft dent that follows the pointer.
  vec2 dent = vec2(0.0);
  if (uPointer.z > 0.001) {
    vec2 d = p - uPointer.xy;
    float dist = length(d);
    float g = exp(-(dist * dist) / (uPointer.w * uPointer.w));
    dent = (d / max(dist, 0.001)) * (dist / uPointer.w) * g * uPointer.z * 10.0;
    disp += dent;
  }

  vec2 rings = disp; // the rings and the fingertip, before the shimmer
  vec2 uv0 = toScene(p);
  vec4 mask = texture2D(uMask, uv0);
  vec2 sp = uv0 * SCENE_PX;

  // Faint shimmer on open water: finer near the far bank, broader up close.
  float water = mask.r * uAmbient;
  if (water > 0.001) {
    float depth = clamp((uv0.y - HORIZON) / (1.0 - HORIZON), 0.0, 1.0);
    float phase = sp.y * mix(0.55, 0.12, depth) + uTime * 1.3
      + vnoise(vec2(sp.x * 0.004, sp.y * 0.03) + uTime * 0.08) * 6.0;
    disp.x += sin(phase) * mix(0.35, 1.5, depth) * water;
    disp.y += cos(phase * 0.7 + 1.3) * mix(0.1, 0.5, depth) * water;
  }

  vec2 q = p + disp;
  vec2 uv = toScene(q);
  vec2 ca = disp / uCover.xy * 0.18;
  vec3 col = sampleFringed(uSceneA, uv, ca);
  if (uMix > 0.001) col = mix(col, sampleFringed(uSceneB, uv, ca), uMix);

  // The koi under the surface, seen through the water: bent by the ripples more than the riverbed is,
  // wavering a little as the surface moves over them, softened, muted and tinted by the water above,
  // with a soft shadow below. Under the reeds and banks they show only faintly. (Never above the far bank.)
  if (uKoiOn > 0.5 && uv0.y > HORIZON - 0.02) {
    vec2 css = uResolution / uPixelRatio;
    vec2 px = 1.0 / css;
    vec2 kq = p + rings * 1.6 + (disp - rings) * 0.5 + vec2(sin(p.y * 0.045 + uTime * 1.9), cos(p.x * 0.037 + uTime * 1.4)) * 1.6;
    vec2 kuv = vec2(kq.x, css.y - kq.y) * px;
    vec4 k = texture2D(uKoi, kuv) * 0.36
      + (texture2D(uKoi, kuv + px * vec2(1.4, 0.7)) + texture2D(uKoi, kuv - px * vec2(1.4, 0.7))
       + texture2D(uKoi, kuv + px * vec2(-0.7, 1.4)) + texture2D(uKoi, kuv - px * vec2(-0.7, 1.4))) * 0.16;
    float reach = mix(0.3, 1.0, smoothstep(0.08, 0.7, mask.r));
    vec2 suv = kuv + px * vec2(-6.0, -14.0);
    float shadow = (texture2D(uKoi, suv + px * 4.0).a + texture2D(uKoi, suv - px * 4.0).a
      + texture2D(uKoi, suv + px * vec2(4.0, -4.0)).a + texture2D(uKoi, suv + px * vec2(-4.0, 4.0)).a) * 0.25;
    col *= 1.0 - shadow * KOI_SHADOW * reach;
    if (k.a > 0.003) {
      vec3 fish = k.rgb / k.a;
      fish = mix(vec3(dot(fish, vec3(0.299, 0.587, 0.114))), fish, KOI_SATURATION);
      fish = mix(fish, col, KOI_TINT);
      fish *= mix(0.95, KOI_NIGHT, uNight);
      // a faint moonlit edge on the side toward the moon (up and to the right)
      float lit = texture2D(uKoi, kuv + px * vec2(2.5, 3.0)).a;
      fish += vec3(0.72, 0.8, 1.0) * clamp(k.a - lit, 0.0, 1.0) * 1.2 * uNight;
      col = mix(col, fish, clamp(k.a, 0.0, 1.0) * KOI_SHOW * reach);
    }
  }

  // Glints dancing along the amber path of the sunset (they fade with the light).
  float glint = mask.g * mask.r * uAmbient * (1.0 - 0.85 * uNight);
  if (glint > 0.01) {
    float n1 = vnoise(vec2(sp.x * 0.05 + uTime * 0.7, sp.y * 0.35));
    float n2 = vnoise(vec2(sp.x * 0.013 - uTime * 0.25, sp.y * 0.11 + 4.0));
    col += vec3(1.0, 0.86, 0.62) * smoothstep(0.55, 0.9, n1 * n2 * 1.6) * glint * 0.3;
  }

  // Light along each ring: a warm highlight on the side facing the light and a
  // cool shadow on the other, so ripples show even on the palest, least
  // detailed parts of the painting, not only where there is detail to bend.
  float shade = clamp(dot(slope, LIGHT) * RING_LIGHT, -0.34, 0.34);
  vec3 highlight = mix(vec3(1.0, 0.975, 0.93), vec3(0.8, 0.85, 1.0), uNight); // warm at dusk, moonlit at night
  col = mix(col, highlight, max(shade, 0.0) * mix(0.8, 0.5, uNight));
  col = mix(col, col * vec3(0.7, 0.74, 0.9), max(-shade, 0.0) * 1.4);
  // and a little light on the fingertip dent
  col += dot(dent, LIGHT) * 0.011 * vec3(1.0, 0.94, 0.86);

  gl_FragColor = vec4(col, 1.0);
}
`
}

/**
 * The koi (see koi.ts): strips of triangles in CSS px with atlas coordinates and an alpha, drawn under the
 * surface into the koi layer, or in the air straight onto the canvas. Droplets use the same vertices, with
 * u and v running -1..1 across each drop.
 */
export const KOI_VERTEX_SHADER = /* glsl */ `
attribute vec2 aPos;
attribute vec2 aUV;
attribute float aAlpha;
uniform vec2 uCss;  // canvas size, CSS px
varying vec2 vUV;
varying float vAlpha;
varying vec2 vPos;
void main() {
  vUV = aUV;
  vAlpha = aAlpha;
  vPos = aPos;
  gl_Position = vec4(aPos.x / uCss.x * 2.0 - 1.0, 1.0 - aPos.y / uCss.y * 2.0, 0.0, 1.0);
}
`

/** Where a fish passes behind the page's text (a wash, a card: see veils.ts), it shows only this strongly. */
export const KOI_FAINT = 0.38

export function koiFragmentShader(maxVeils: number): string {
  return /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

#define MAX_VEILS ${maxVeils}

uniform sampler2D uAtlas;  // the fish's painting (premultiplied)
uniform float uMode;       // 0 under the surface, 1 in the air, 2 a droplet
uniform float uNight;
uniform float uWaterline;  // in the air: below this (CSS px) the fish is still under water
uniform vec4 uVeils[MAX_VEILS]; // boxes behind the page's text (CSS px: left, top, right, bottom)
uniform int uVeilCount;
varying vec2 vUV;
varying float vAlpha;
varying vec2 vPos;

const float FAINT = ${f(KOI_FAINT)};
const float FEATHER = 28.0;

// 1 well inside any of the boxes behind the text, easing to 0 across their edges
float veiled() {
  float v = 0.0;
  for (int i = 0; i < MAX_VEILS; i++) {
    if (i >= uVeilCount) break;
    vec4 r = uVeils[i];
    vec2 q = max(r.xy - vPos, vPos - r.zw);
    v = max(v, 1.0 - smoothstep(-FEATHER, 0.0, max(q.x, q.y)));
  }
  return v;
}

void main() {
  float faint = mix(1.0, FAINT, veiled());
  if (uMode > 1.5) {
    // a droplet: white (moonlit at night) with a fine darker rim, like a drop in a painting
    float r = length(vUV);
    float a = (1.0 - smoothstep(0.8, 1.0, r)) * vAlpha * faint;
    vec3 c = mix(vec3(0.98, 0.99, 1.0), vec3(0.84, 0.89, 1.0), uNight);
    c = mix(c, vec3(0.38, 0.44, 0.58), smoothstep(0.55, 0.9, r) * 0.55);
    gl_FragColor = vec4(c * a, a);
    return;
  }
  vec4 t = texture2D(uAtlas, vUV);
  float a = vAlpha * faint;
  if (uMode > 0.5) {
    a *= 1.0 - smoothstep(uWaterline - 1.5, uWaterline + 1.5, vPos.y);
    // at night a little dimmer, with a moonlit edge along its back (up, in the painting)
    float above = texture2D(uAtlas, vUV - vec2(0.0, 3.0 / 1024.0)).a;
    t.rgb = t.rgb * mix(1.0, 0.8, uNight) + vec3(0.78, 0.85, 1.0) * clamp(t.a - above, 0.0, 1.0) * 0.85 * uNight;
  }
  gl_FragColor = t * a;
}
`
}
