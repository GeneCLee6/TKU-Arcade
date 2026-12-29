import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TABLE_QUIET, useTableQuiet } from '../../src/components/table/useTableQuiet.ts'

// 2026-12-29 (docs/BOARD-PERF.md §47): the turn's glow stops after 30 s with nothing happening
const quiet = () => document.documentElement.hasAttribute(TABLE_QUIET)

describe('useTableQuiet', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.documentElement.removeAttribute(TABLE_QUIET)
  })

  it('marks the page quiet after 30 s of nothing, and an input brings it back', () => {
    renderHook(() => useTableQuiet(true, 'state'))
    act(() => void vi.advanceTimersByTime(29_000))
    expect(quiet()).toBe(false)
    act(() => void vi.advanceTimersByTime(1_500))
    expect(quiet()).toBe(true)
    act(() => void window.dispatchEvent(new Event('pointerdown')))
    expect(quiet()).toBe(false)
    // And counts the 30 s again from there
    act(() => void vi.advanceTimersByTime(29_000))
    expect(quiet()).toBe(false)
    act(() => void vi.advanceTimersByTime(1_500))
    expect(quiet()).toBe(true)
  })

  it('an input before the 30 s are up puts it off', () => {
    renderHook(() => useTableQuiet(true, 'state'))
    act(() => void vi.advanceTimersByTime(20_000))
    act(() => void window.dispatchEvent(new Event('keydown')))
    act(() => void vi.advanceTimersByTime(20_000))
    expect(quiet()).toBe(false)
    act(() => void vi.advanceTimersByTime(11_000))
    expect(quiet()).toBe(true)
  })

  it('a change in the game (a move, the next one to act) wakes it', () => {
    const { rerender } = renderHook(({ state }) => useTableQuiet(true, state), { initialProps: { state: 'a' } })
    act(() => void vi.advanceTimersByTime(31_000))
    expect(quiet()).toBe(true)
    rerender({ state: 'b' })
    expect(quiet()).toBe(false)
    act(() => void vi.advanceTimersByTime(31_000))
    expect(quiet()).toBe(true)
  })

  it('off (no game under way, or the room left), never quiet, and the mark taken away', () => {
    const { rerender, unmount } = renderHook(({ on }) => useTableQuiet(on, 'state'), { initialProps: { on: true } })
    act(() => void vi.advanceTimersByTime(31_000))
    expect(quiet()).toBe(true)
    rerender({ on: false })
    expect(quiet()).toBe(false)
    act(() => void vi.advanceTimersByTime(60_000))
    expect(quiet()).toBe(false)
    unmount()
    expect(quiet()).toBe(false)
  })
})
