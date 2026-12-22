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
