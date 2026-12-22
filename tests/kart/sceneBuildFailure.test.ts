import { afterEach, describe, expect, it, vi } from 'vitest'

// 2026-12-22 (docs/KART-PERF.md §53): the race's scene is built a slice a frame (runSteps). A build
// that throws, or a graphics context lost while it is built, ends on the page's failure screen
// (onContextLost), as a context lost in the race does: not a loading screen for ever, not a black race

const build = vi.hoisted(() => ({ steps: null as null | ((container: HTMLElement) => Generator<void | Promise<unknown>, unknown, void>) }))
vi.mock('../../src/kart/Scene.ts', async (actual) => ({
  ...(await actual<typeof import('../../src/kart/Scene.ts')>()),
  kartSceneSteps: (container: HTMLElement) => build.steps!(container),
}))
vi.mock('../../src/kart/art/warm.ts', async (actual) => ({
  ...(await actual<typeof import('../../src/kart/art/warm.ts')>()),
  nextFrame: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
}))
const { startSpikeLoop } = await import('../../src/kart/spikeLoop.ts')

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

afterEach(() => {
  build.steps = null
  vi.restoreAllMocks()
})

describe('the scene built a slice a frame', () => {
  it('shows the failure when the build throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    build.steps = function* (container) {
      container.append(document.createElement('canvas'))
      yield
      throw new Error('out of memory')
    }
    const container = document.createElement('div')
    const onContextLost = vi.fn()
    const stop = startSpikeLoop(container, { onContextLost } as never)
    await settle()
    expect(onContextLost).toHaveBeenCalledTimes(1)
    // Its canvas taken away
    expect(container.querySelector('canvas')).toBeNull()
    stop()
    expect(onContextLost).toHaveBeenCalledTimes(1)
  })

  it('shows the failure when the context is lost while it is built, and lets go of the scene', async () => {
    const dispose = vi.fn()
    let canvas!: HTMLCanvasElement
    let pieces = 0
    build.steps = function* (container) {
      canvas = document.createElement('canvas')
      container.append(canvas)
      for (let piece = 0; piece < 50; piece++) {
        pieces++
        // (A piece that waits: the slice ends there)
        yield Promise.resolve()
      }
      return { dispose }
    }
    const container = document.createElement('div')
    const onContextLost = vi.fn()
    startSpikeLoop(container, { onContextLost } as never)
    await new Promise((resolve) => setTimeout(resolve, 0))
    canvas.dispatchEvent(new Event('webglcontextlost'))
    await settle()
    await settle()
    expect(onContextLost).toHaveBeenCalledTimes(1)
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(pieces).toBe(50)
  })
})
