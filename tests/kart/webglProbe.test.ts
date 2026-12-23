// docs/KART-PERF.md §67: WebGL asked once a page, and the race's frame waited for before its build
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runStepsNextFrame, type Steps } from '../../src/kart/art/steps.ts'

/** A canvas whose WebGL 2 context reports `renderer` (null: no WebGL 2); counts the contexts asked for */
function fakeCanvases(renderer: string | null) {
  const made = { contexts: 0 }
  const real = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    const element = real(tag)
    if (tag !== 'canvas') return element
    ;(element as HTMLCanvasElement).getContext = (() => {
      made.contexts += 1
      if (renderer === null) return null
      return {
        getExtension: (name: string) =>
          name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : { loseContext() {} },
        getParameter: () => renderer,
      }
    }) as unknown as HTMLCanvasElement['getContext']
    return element
  }) as typeof document.createElement)
  return made
}

async function freshWebgl() {
  vi.resetModules()
  return import('../../src/kart/webgl.ts')
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('webgl probe (§67)', () => {
  it('asks one context a page for both questions', async () => {
    const made = fakeCanvases('ANGLE (Intel, UHD 770)')
    const webgl = await freshWebgl()
    expect(webgl.supportsWebGL2()).toBe(true)
    expect(webgl.softwareRenderer()).toBe(false)
    expect(webgl.supportsWebGL2()).toBe(true)
    expect(webgl.softwareRenderer()).toBe(false)
    expect(made.contexts).toBe(1)
  })

  it('tells a processor-drawn WebGL, and asks again next time (§70)', async () => {
    const made = fakeCanvases('Google SwiftShader')
    const webgl = await freshWebgl()
    expect(webgl.softwareRenderer()).toBe(true)
    expect(webgl.softwareRenderer()).toBe(true)
    expect(made.contexts).toBe(2)
  })

  it('asks again after no WebGL 2 (§70)', async () => {
    const made = fakeCanvases(null)
    const webgl = await freshWebgl()
    expect(webgl.supportsWebGL2()).toBe(false)
    expect(webgl.softwareRenderer()).toBe(false)
    expect(made.contexts).toBe(2)
  })

  it('hears a graphics card that comes back after a reset (§70)', async () => {
    const answers: (string | null)[] = [null, 'Google SwiftShader', 'ANGLE (Intel, UHD 770)']
    let asked = 0
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const element = real(tag)
      if (tag !== 'canvas') return element
      ;(element as HTMLCanvasElement).getContext = (() => {
        const renderer = answers[Math.min(asked++, answers.length - 1)]
        if (renderer === null) return null
        return {
          getExtension: (name: string) =>
            name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : { loseContext() {} },
          getParameter: () => renderer,
        }
      }) as unknown as HTMLCanvasElement['getContext']
      return element
    }) as typeof document.createElement)
    const webgl = await freshWebgl()
    // Blocked, then the processor, then the card: and the card is kept
    expect(webgl.supportsWebGL2()).toBe(false)
    expect(webgl.softwareRenderer()).toBe(true)
    expect(webgl.softwareRenderer()).toBe(false)
    expect(webgl.supportsWebGL2()).toBe(true)
    expect(asked).toBe(3)
  })

  it('asks while idle, and not again after', async () => {
    vi.useFakeTimers()
    try {
      const made = fakeCanvases('ANGLE (Intel, UHD 770)')
      const webgl = await freshWebgl()
      webgl.probeWebGLWhenIdle()
      expect(made.contexts).toBe(0)
      vi.runAllTimers()
      expect(made.contexts).toBe(1)
      webgl.probeWebGLWhenIdle()
      vi.runAllTimers()
      expect(webgl.softwareRenderer()).toBe(false)
      expect(made.contexts).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('an idle probe called off asks nothing', async () => {
    vi.useFakeTimers()
    try {
      const made = fakeCanvases('ANGLE (Intel, UHD 770)')
      const webgl = await freshWebgl()
      webgl.probeWebGLWhenIdle()()
      vi.runAllTimers()
      expect(made.contexts).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('runStepsNextFrame (§67)', () => {
  function* counted(log: string[]): Steps<string> {
    log.push('piece 1')
    yield
    log.push('piece 2')
    return 'built'
  }

  it('runs no piece before the first frame', async () => {
    const log: string[] = []
    let release: () => void = () => {}
    const frame = new Promise<void>((resolve) => (release = resolve))
    const done = runStepsNextFrame(counted(log), 40, () => frame, () => false)
    await Promise.resolve()
    expect(log).toEqual([])
    release()
    await expect(done).resolves.toEqual({ value: 'built' })
    expect(log).toEqual(['piece 1', 'piece 2'])
  })

  it('stopped during that frame: nothing run', async () => {
    const log: string[] = []
    await expect(runStepsNextFrame(counted(log), 40, async () => {}, () => true)).resolves.toBeNull()
    expect(log).toEqual([])
  })
})
