import { afterEach, describe, expect, it, vi } from 'vitest'

// 2026-12-22 (docs/KART-PERF.md §53): a tap wakes the shared context from any state but playing or
// closed: WebKit's 'interrupted' (a call, another app's sound) as well as 'suspended'

class FakeContext {
  static made: FakeContext[] = []
  state = 'running'
  resume = vi.fn(() => Promise.resolve())
  constructor() {
    FakeContext.made.push(this)
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  FakeContext.made = []
})

async function madeContext() {
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  const audio = await import('../../src/lib/audio.ts')
  audio.wakeAudio()
  vi.runAllTimers()
  expect(FakeContext.made).toHaveLength(1)
  return { audio, context: FakeContext.made[0]! }
}

describe('the shared audio context', () => {
  it.each(['suspended', 'interrupted'])('is woken by a tap when %s', async (state) => {
    const { audio, context } = await madeContext()
    context.state = state
    audio.wakeAudio()
    expect(context.resume).toHaveBeenCalledTimes(1)
  })

  it.each(['running', 'closed'])('is left as it is when %s', async (state) => {
    const { audio, context } = await madeContext()
    context.state = state
    audio.wakeAudio()
    expect(context.resume).not.toHaveBeenCalled()
  })
})

// 2026-12-23 (docs/KART-PERF.md §58): the kart's gestures wake the shared context but never make it
describe('resumeAudio', () => {
  it('makes no context', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.stubGlobal('AudioContext', FakeContext)
    const audio = await import('../../src/lib/audio.ts')
    audio.resumeAudio()
    vi.runAllTimers()
    expect(FakeContext.made).toHaveLength(0)
  })

  it('wakes the one there is', async () => {
    const { audio, context } = await madeContext()
    context.state = 'suspended'
    audio.resumeAudio()
    expect(context.resume).toHaveBeenCalledTimes(1)
    expect(FakeContext.made).toHaveLength(1)
  })
})

// 2026-12-23 (docs/BOARD-PERF.md §16): the audio service warmed when the page is idle, no context made
describe('listening for gestures', () => {
  it('asks for the devices once, when idle, and makes no context', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.stubGlobal('AudioContext', FakeContext)
    const enumerateDevices = vi.fn(() => Promise.resolve([]))
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { enumerateDevices } })
    vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 1))
    const audio = await import('../../src/lib/audio.ts')
    audio.listenForGestures()
    expect(enumerateDevices).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(enumerateDevices).toHaveBeenCalledTimes(1)
    audio.listenForGestures()
    vi.runAllTimers()
    expect(enumerateDevices).toHaveBeenCalledTimes(1)
    expect(FakeContext.made).toHaveLength(0)
  })

  it('needs no device list to work', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.stubGlobal('AudioContext', FakeContext)
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: undefined })
    const audio = await import('../../src/lib/audio.ts')
    expect(() => {
      audio.listenForGestures()
      vi.runAllTimers()
    }).not.toThrow()
    audio.wakeAudio()
    vi.runAllTimers()
    expect(FakeContext.made).toHaveLength(1)
  })
})

describe('warming soon', () => {
  it('asks for the devices at once', async () => {
    vi.resetModules()
    vi.stubGlobal('AudioContext', FakeContext)
    const enumerateDevices = vi.fn(() => Promise.resolve([]))
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { enumerateDevices } })
    const audio = await import('../../src/lib/audio.ts')
    audio.warmAudio(true)
    expect(enumerateDevices).toHaveBeenCalledTimes(1)
    audio.warmAudio(true)
    expect(enumerateDevices).toHaveBeenCalledTimes(1)
    expect(FakeContext.made).toHaveLength(0)
  })
})
