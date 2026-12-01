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

const float HORIZON = ${f(SCENE.horizon)};
const vec2 SCENE_PX = vec2(${f(SCENE.width)}, ${f(SCENE.height)});
const vec2 LIGHT = vec2(-0.6, -0.8);
const float RING_GAIN = 17.0;  // displacement, px per unit of strength
const float RING_LIGHT = 0.2;  // how strongly ring slopes catch the light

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
