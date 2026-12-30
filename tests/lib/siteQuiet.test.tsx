// 2026-12-29 (docs/BOARD-PERF.md §48): the whole site's judgement of quiet, on <html> for the CSS
import { act, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_AFTER_MS } from '../../src/kart/lobby/lobbyPacing.ts'
import { SiteQuiet, useSiteQuiet } from '../../src/lib/useSiteQuiet.ts'

describe('useSiteQuiet', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
  const idle = () => document.documentElement.hasAttribute('data-idle')

  it('marks <html> after 30 s with nothing, and an input takes the mark off at once', () => {
    renderHook(() => useSiteQuiet())
    pass(IDLE_AFTER_MS - 100)
    expect(idle()).toBe(false)
    pass(200)
    expect(idle()).toBe(true)
    // The race room's waiting room has its own, which this must not set
    expect(document.documentElement.hasAttribute('data-quiet')).toBe(false)
    act(() => void window.dispatchEvent(new Event('keydown')))
    expect(idle()).toBe(false)
  })

  it('takes the mark off when it goes', () => {
    const { unmount } = renderHook(() => useSiteQuiet())
    pass(IDLE_AFTER_MS + 10)
    expect(idle()).toBe(true)
    unmount()
    expect(idle()).toBe(false)
  })

  it('does the same as the component App loads after its first screen, drawing nothing', () => {
    const { container, unmount } = render(<SiteQuiet />)
    expect(container.innerHTML).toBe('')
    pass(IDLE_AFTER_MS + 10)
    expect(idle()).toBe(true)
    act(() => void window.dispatchEvent(new Event('pointerdown')))
    expect(idle()).toBe(false)
    unmount()
  })
})
