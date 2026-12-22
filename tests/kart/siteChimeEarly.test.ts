import { afterEach, describe, expect, it, vi } from 'vitest'

// 2026-12-23 (docs/KART-PERF.md §58): the race being built makes the site's shared context (the one a
// badge's chime plays on), just after that frame, where the page may start sound; the race's own
// gestures only wake it

vi.mock('../../src/kart/audio/bus.ts', () => ({
  madeKartBus: () => null,
  onKartBusChange: () => () => {},
  unlockKartAudio: () => {},
}))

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

async function load(active: boolean) {
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('navigator', { userActivation: { hasBeenActive: active } })
  const unlock = await import('../../src/kart/audio/unlock.ts')
  const audio = await import('../../src/lib/audio.ts')
  return { unlock, audio }
}

describe("the site's shared context on the way into a race", () => {
  it('is made just after the frame the race is built in, on a page already touched', async () => {
    const { unlock, audio } = await load(true)
    unlock.startKartAudio()
    // Not in that frame
    expect(FakeContext.made).toHaveLength(0)
    vi.runAllTimers()
    expect(FakeContext.made).toHaveLength(1)
    expect(audio.runningAudio()).toBe(FakeContext.made[0])
  })

  it('is not made on a page nobody has touched yet', async () => {
    const { unlock } = await load(false)
    unlock.startKartAudio()
    vi.runAllTimers()
    expect(FakeContext.made).toHaveLength(0)
  })
})
