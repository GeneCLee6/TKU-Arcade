import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fitZoom } from '../../src/components/fitZoom.ts'

/**
 * A stage and the game in it, sized by hand (jsdom lays nothing out): the game is `content` px tall
 * at full size and as much smaller as its zoom. Each `set` is one layout, after which the
 * ResizeObserver calls back, as the browser's does
 */
function scene(width: number, height: number, content: number) {
  const stage = document.createElement('div')
  const box = document.createElement('div')
  stage.append(box)
  document.body.append(stage)
  const now = { width, height, content }
  const zoom = () => Number(box.style.zoom || '1')
  const tall = () => now.content * zoom()
  Object.defineProperty(stage, 'clientWidth', { get: () => now.width })
  Object.defineProperty(stage, 'clientHeight', { get: () => now.height })
  Object.defineProperty(stage, 'scrollHeight', { get: () => Math.max(now.height, tall()) })
  box.getBoundingClientRect = () => ({ height: tall() }) as DOMRect
  const zooms: number[] = []
  new MutationObserver(() => zooms.push(zoom())).observe(box, { attributes: true, attributeFilter: ['style'] })
  return { stage, box, now, zoom, zooms }
}

let callbacks: (() => void)[] = []

/** One layout: the observer's callbacks, then the zoom they set (a microtask) */
async function layout() {
  for (const callback of callbacks) callback()
  await Promise.resolve()
}

beforeEach(() => {
  callbacks = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        callbacks.push(callback)
      }
      observe() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('fitZoom', () => {
  it('draws a game that fits at full size, and shrinks one that does not at once', async () => {
    const { stage, box, now, zoom } = scene(892, 895, 845)
    fitZoom(stage, box, true)
    await layout()
    expect(zoom()).toBe(1)
    now.content = 940
    await layout()
    expect(zoom()).toBe(0.95)
  })

  it('does not grow and shrink back while a phase change moves the dock and the game in two renders', async () => {
    // Spectrum at 1920×1080 (BOARD-PERF §36, §42): the game 940 px tall at full size, drawn at 0.95.
    // The next phase: first the dock grows (the stage 877 px) and the game comes out short (845 px),
    // then the dock is back and the rest of the game is in (940 px again)
    const { stage, box, now, zoom, zooms } = scene(892, 895, 940)
    fitZoom(stage, box, true)
    await layout()
    expect(zoom()).toBe(0.95)
    now.height = 877
    now.content = 845
    await layout()
    now.height = 895
    now.content = 940
    await layout()
    // It was 0.95 → 1 → 0.95, each a layout of the whole game
    expect(zooms).toEqual([0.95])
    expect(zoom()).toBe(0.95)
  })

  it('still grows when the stage has room to spare', async () => {
    const { stage, box, now, zoom } = scene(892, 895, 940)
    fitZoom(stage, box, true)
    await layout()
    expect(zoom()).toBe(0.95)
    // A phase that is much shorter (odd-word's, spectrum's reveal) in a stage that changed
    now.height = 877
    now.content = 661
    await layout()
    expect(zoom()).toBe(1)
  })

  it('grows only as far as leaves the room to spare', async () => {
    const { stage, box, now, zoom } = scene(1280, 600, 800)
    fitZoom(stage, box, true)
    await layout()
    expect(zoom()).toBe(0.75)
    // The screen taller: 800 px fits in 760 at 0.95, but grows to 0.87 (8% to spare)
    now.height = 760
    await layout()
    expect(zoom()).toBe(0.87)
  })

  it('grows only when the stage changes, not on the game’s own changes', async () => {
    const { stage, box, now, zoom } = scene(892, 895, 940)
    fitZoom(stage, box, true)
    await layout()
    now.content = 600
    await layout()
    expect(zoom()).toBe(0.95)
  })
})
