// 2026-12-29 (docs/BOARD-PERF.md §42): the waiting room's one judgement of quiet, for its 3D and its CSS
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQuietWatch, IDLE_AFTER_MS } from '../../src/kart/lobby/lobbyPacing.ts'
import { useLobbyQuiet } from '../../src/kart/lobby/useLobbyQuiet.ts'

describe('createQuietWatch', () => {
  it('counts from its making, and from each wake', () => {
    let now = 1000
    const watch = createQuietWatch(() => now)
    now = 6000
    expect(watch.quietMs(now)).toBe(5000)
    watch.wake()
    expect(watch.quietMs(now + 10)).toBe(10)
  })
})

describe('useLobbyQuiet', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

  it('is quiet after 30 s with nothing, and the watch agrees', () => {
    const { result } = renderHook(({ key }) => useLobbyQuiet(key), { initialProps: { key: 'a' } })
    pass(IDLE_AFTER_MS - 100)
    expect(result.current.quiet).toBe(false)
    pass(200)
    expect(result.current.quiet).toBe(true)
    expect(result.current.watch.quietMs(performance.now())).toBeGreaterThanOrEqual(IDLE_AFTER_MS)
  })

  it('an input wakes it at once, and it waits the whole 30 s again', () => {
    const { result } = renderHook(() => useLobbyQuiet('a'))
    pass(IDLE_AFTER_MS + 10)
    expect(result.current.quiet).toBe(true)
    act(() => void window.dispatchEvent(new Event('pointerdown')))
    expect(result.current.quiet).toBe(false)
    pass(IDLE_AFTER_MS - 100)
    expect(result.current.quiet).toBe(false)
    pass(200)
    expect(result.current.quiet).toBe(true)
  })

  it('an input before the 30 s are up puts the quiet off', () => {
    const { result } = renderHook(() => useLobbyQuiet('a'))
    pass(20_000)
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown')))
    pass(20_000)
    expect(result.current.quiet).toBe(false)
    pass(10_100)
    expect(result.current.quiet).toBe(true)
  })

  it('a change in the room wakes it', () => {
    const { result, rerender } = renderHook(({ key }) => useLobbyQuiet(key), { initialProps: { key: 'a' } })
    pass(IDLE_AFTER_MS + 10)
    expect(result.current.quiet).toBe(true)
    rerender({ key: 'b' })
    expect(result.current.quiet).toBe(false)
  })

  it('coming back to the tab wakes it', () => {
    const { result } = renderHook(() => useLobbyQuiet('a'))
    pass(IDLE_AFTER_MS + 10)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current.quiet).toBe(false)
  })

  it('lets go of its listeners and timers when the waiting room goes', () => {
    const { unmount } = renderHook(() => useLobbyQuiet('a'))
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
