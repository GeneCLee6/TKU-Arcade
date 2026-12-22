// 2026-12-22 (docs/KART-PERF.md §52): a canvas does not know the page's CSS variables. A fillStyle of
// `var(--color-teamRed)` is ignored and the last colour stays, so the minimap's team dots all came out
// the same. A colour for a canvas is the page's own, worked out once and kept until the look changes:
// the theme (<html data-theme>, or the system's when it follows the system) or the room's accent
// (<html data-game-hue>).

const resolved = new Map<string, string>()
const listeners = new Set<() => void>()
let look = 0
let watching = false

function changed(): void {
  look++
  resolved.clear()
  for (const listener of listeners) listener()
}

function watch(): void {
  if (watching || typeof document === 'undefined') return
  watching = true
  if (typeof MutationObserver === 'function') {
    new MutationObserver(changed).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-game-hue'],
    })
  }
  window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', changed)
}

/** A CSS colour (a token's variable, a color-mix) as the page works it out now, for a canvas */
export function canvasColor(value: string): string {
  watch()
  const known = resolved.get(value)
  if (known !== undefined) return known
  const probe = document.createElement('span')
  probe.style.color = value
  probe.style.display = 'none'
  document.body.append(probe)
  const color = getComputedStyle(probe).color || value
  probe.remove()
  resolved.set(value, color)
  return color
}

/** A number that changes when the colours `canvasColor` gives may have changed */
export function lookVersion(): number {
  watch()
  return look
}

/** Called after the colours may have changed; returns the call that stops it */
export function onLookChange(listener: () => void): () => void {
  watch()
  listeners.add(listener)
  return () => listeners.delete(listener)
}
