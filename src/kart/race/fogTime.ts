// 2026-12-11 (docs/KART-PERF.md §41): how thick the sea fog's veil is at each moment, the same as its CSS
// animation (HitHud.tsx), for the scene to blur the picture under it by (fogBlur.ts). No three.js here: the
// race screen reads it before the engine is loaded.

/** The fog's veil over time, its share of `ms` gone and how thick it is (HitHud.tsx's `thin`) */
const THICKNESS = [
  [0, 0],
  [0.12, 1],
  [0.6, 0.75],
  [1, 0],
] as const
/** ... and with no motion asked for: a steady veil */
export const STILL_FOG = 0.7

/** CSS's `ease-out`, cubic-bezier(0, 0, 0.58, 1), at this share of the time */
function easeOut(share: number): number {
  let from = 0
  let to = 1
  for (let i = 0; i < 20; i++) {
    const t = (from + to) / 2
    if (3 * (1 - t) * t * t * 0.58 + t * t * t < share) from = t
    else to = t
  }
  const t = (from + to) / 2
  return 3 * (1 - t) * t * t + t * t * t
}

/** How thick the fog's veil is `since` ms after it closed in, of the `ms` it lasts: the CSS animation's own */
export function fogThickness(since: number, ms: number): number {
  const share = since / ms
  if (!(share > 0) || share >= 1) return 0
  const next = THICKNESS.findIndex(([at]) => at > share)
  const [fromAt, from] = THICKNESS[next - 1]!
  const [toAt, to] = THICKNESS[next]!
  return from + (to - from) * easeOut((share - fromAt) / (toAt - fromAt))
}
