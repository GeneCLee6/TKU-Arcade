// 2026-12-23 (docs/BOARD-PERF.md §32): a racing number drawn before Saira had come is drawn again
// once it is in; one drawn in it already is left alone, and nothing waits for the face
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventDispatcher, type CanvasTexture } from 'three'
import { repaintWithFace } from '../../src/kart/art/kartParts.ts'

const FACE = '900 italic 1em Saira'

type Face = { family: string; status: string }

function fakeFonts(faces: Face[], loads: Face[]) {
  const listeners = new Set<() => void>()
  const fonts = {
    [Symbol.iterator]: () => faces[Symbol.iterator](),
    // As the browser's: true when no face of the kind is waiting, none at all included
    check: vi.fn(() => faces.every((face) => face.status === 'loaded')),
    load: vi.fn(() => {
      for (const face of loads) face.status = 'loaded'
      return Promise.resolve(loads)
    }),
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    done: () => {
      for (const listener of [...listeners]) listener()
    },
    listeners,
  }
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
  return fonts
}

function fakeTexture() {
  const context = { setTransform: vi.fn(), clearRect: vi.fn() }
  const texture = Object.assign(new EventDispatcher<{ dispose: object }>(), {
    image: { width: 128, height: 64, getContext: () => context },
    needsUpdate: false,
  })
  return { texture: texture as unknown as CanvasTexture & { needsUpdate: boolean }, context, dispose: () => texture.dispatchEvent({ type: 'dispose' }) }
}

afterEach(() => {
  delete (document as { fonts?: unknown }).fonts
})

describe('repaintWithFace', () => {
  it('leaves a number drawn in Saira as it is', async () => {
    const fonts = fakeFonts([{ family: 'Saira', status: 'loaded' }], [])
    const { texture } = fakeTexture()
    const draw = vi.fn()
    repaintWithFace(texture, FACE, 'Saira', '07', draw)
    await Promise.resolve()
    expect(fonts.load).not.toHaveBeenCalled()
    expect(fonts.listeners.size).toBe(0)
    expect(draw).not.toHaveBeenCalled()
    expect(texture.needsUpdate).toBe(false)
  })

  it('draws it again, once, when Saira has loaded, and listens no more', async () => {
    const saira = { family: 'Saira', status: 'unloaded' }
    const fonts = fakeFonts([saira], [saira])
    const { texture, context } = fakeTexture()
    const draw = vi.fn()
    repaintWithFace(texture, FACE, 'Saira', '07', draw)
    expect(draw).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(1))
    expect(fonts.load).toHaveBeenCalledWith(FACE, '07')
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 128, 64)
    expect(draw).toHaveBeenCalledWith(context, 128, 64)
    expect(texture.needsUpdate).toBe(true)
    fonts.done()
    expect(draw).toHaveBeenCalledTimes(1)
    expect(fonts.listeners.size).toBe(0)
  })

  it('waits for the stylesheet when there is no Saira yet, and draws again when it comes', async () => {
    const faces: Face[] = []
    const fonts = fakeFonts(faces, [])
    const { texture } = fakeTexture()
    const draw = vi.fn()
    repaintWithFace(texture, FACE, 'Saira', '07', draw)
    await Promise.resolve()
    await Promise.resolve()
    expect(draw).not.toHaveBeenCalled()
    faces.push({ family: 'Saira', status: 'loading' })
    fonts.done()
    expect(draw).not.toHaveBeenCalled()
    faces[0].status = 'loaded'
    fonts.done()
    expect(draw).toHaveBeenCalledTimes(1)
    expect(texture.needsUpdate).toBe(true)
  })

  it('keeps nothing once the kart is gone, Saira never come (offline)', () => {
    const fonts = fakeFonts([], [])
    const { texture, dispose } = fakeTexture()
    repaintWithFace(texture, FACE, 'Saira', '07', vi.fn())
    expect(fonts.listeners.size).toBe(1)
    dispose()
    expect(fonts.listeners.size).toBe(0)
  })
})
