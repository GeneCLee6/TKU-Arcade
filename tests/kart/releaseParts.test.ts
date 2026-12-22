import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RELEASE_AFTER_MS, RELEASE_EVERY_MS, releaseInParts } from '../../src/kart/releaseParts.ts'

// docs/KART-PERF.md §50: a scene's GPU memory given back a part at a time
describe('releaseInParts', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('runs nothing at once, then one part at a time, in order, flushing after each but the last', () => {
    const log: string[] = []
    releaseInParts(['a', 'b', 'c'].map((name) => () => log.push(name)), () => log.push('flush'))
    expect(log).toEqual([])
    vi.advanceTimersByTime(RELEASE_AFTER_MS - 1)
    expect(log).toEqual([])
    vi.advanceTimersByTime(1)
    expect(log).toEqual(['a', 'flush'])
    vi.advanceTimersByTime(RELEASE_EVERY_MS)
    expect(log).toEqual(['a', 'flush', 'b', 'flush'])
    vi.advanceTimersByTime(RELEASE_EVERY_MS)
    expect(log).toEqual(['a', 'flush', 'b', 'flush', 'c'])
    vi.advanceTimersByTime(10 * RELEASE_EVERY_MS)
    expect(log).toHaveLength(5)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does nothing with nothing to release', () => {
    const sent = vi.fn()
    releaseInParts([], sent)
    vi.advanceTimersByTime(RELEASE_AFTER_MS + RELEASE_EVERY_MS)
    expect(sent).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
