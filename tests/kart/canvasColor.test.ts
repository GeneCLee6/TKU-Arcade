import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNameTags } from '../../src/kart/art/nameTags.ts'
import { canvasColor, lookVersion, onLookChange } from '../../src/kart/ui/canvasColor.ts'
import { color } from '../../src/styles/tokens.ts'

// 2026-12-22 (docs/KART-PERF.md §52): the page's colours for a canvas, worked out once a look, and
// the name tags drawn again when the look or the screen's pixels change (and only then)

afterEach(() => {
  vi.restoreAllMocks()
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.gameHue
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a colour for a canvas', () => {
  it('works a token out once, and again after the theme or the room changes', async () => {
    const asked = vi.spyOn(window, 'getComputedStyle')
    canvasColor(color.accent)
    const first = asked.mock.calls.length
    canvasColor(color.accent)
    expect(asked.mock.calls.length).toBe(first)
    const heard = vi.fn()
    const stop = onLookChange(heard)
    const before = lookVersion()
    document.documentElement.dataset.theme = 'light'
    await flush()
    expect(heard).toHaveBeenCalledTimes(1)
    expect(lookVersion()).toBe(before + 1)
    canvasColor(color.accent)
    expect(asked.mock.calls.length).toBe(first + 1)
    document.documentElement.dataset.gameHue = 'kart'
    await flush()
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    // Other changes to <html> are not the look's
    document.documentElement.dataset.somethingElse = '1'
    await flush()
    delete document.documentElement.dataset.somethingElse
    expect(lookVersion()).toBe(before + 2)
  })
})

describe('the name tags', () => {
  it('are drawn again when the look or the pixel ratio changes, not every frame', async () => {
    const painted = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const tags = createNameTags()
    const labels = [{ id: 1, text: 'Ann', look: 'race' as const, edge: color.teamRed }]
    tags.label(labels)
    const once = painted.mock.calls.length
    expect(once).toBeGreaterThan(0)
    for (let frame = 0; frame < 10; frame++) tags.label(labels)
    expect(painted.mock.calls.length).toBe(once)
    document.documentElement.dataset.theme = 'light'
    await flush()
    tags.label(labels)
    expect(painted.mock.calls.length).toBe(once * 2)
    tags.label(labels)
    const ratio = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    try {
      tags.label(labels)
      expect(painted.mock.calls.length).toBe(once * 3)
      tags.label(labels)
      expect(painted.mock.calls.length).toBe(once * 3)
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: ratio })
    }
    tags.dispose()
  })
})
