// 2026-12-29 (docs/KART-PERF.md §80): the race behind /kart's garage, 15 a second, then not drawn
// after 30 s quiet (still stepping, no time lost), as ever once the garage closes; nothing left behind
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_FRAME_SECONDS } from '../../shared/kart/clock.ts'
import { IDLE_AFTER_MS } from '../../src/kart/lobby/lobbyPacing.ts'
import { garagePace, HOLD_STEP_MS, LOW_FRAME_MS, paceDue, type FramePace } from '../../src/kart/framePace.ts'
import { useGaragePace } from '../../src/kart/useGaragePace.ts'

/** The frames that run at `pace` over `seconds` of a screen's vsyncs every `vsync` ms */
const run = (pace: FramePace, seconds: number, vsync = 1000 / 60): number[] => {
  const ran: number[] = []
  let last: number | undefined
  for (let now = vsync; now <= seconds * 1000 + 1e-9; now += vsync) {
    if (paceDue(pace, now, last)) {
      ran.push(now)
      last = now
    }
  }
  return ran
}

describe('framePace', () => {
  it('as ever with the garage closed, however quiet', () => {
    expect(garagePace(false, 0)).toBe('full')
    expect(garagePace(false, IDLE_AFTER_MS * 10)).toBe('full')
  })

  it('the garage: low when open, held once quiet 30 s', () => {
    expect(garagePace(true, 0)).toBe('low')
    expect(garagePace(true, IDLE_AFTER_MS - 1)).toBe('low')
    expect(garagePace(true, IDLE_AFTER_MS)).toBe('hold')
  })

  it('full runs every frame; low 15 a second on a 60 Hz and a 144 Hz screen', () => {
    expect(run('full', 2)).toHaveLength(120)
    expect(run('low', 2).length).toBeGreaterThanOrEqual(29)
    expect(run('low', 2).length).toBeLessThanOrEqual(31)
    expect(run('low', 2, 1000 / 144).length).toBeGreaterThanOrEqual(27)
    expect(run('low', 2, 1000 / 144).length).toBeLessThanOrEqual(31)
    expect(LOW_FRAME_MS).toBeCloseTo(1000 / 15)
  })

  it('held, it steps about 5 times a second, never further apart than the clock takes whole', () => {
    const ran = run('hold', 4)
    expect(ran.length).toBeGreaterThanOrEqual(18)
    expect(ran.length).toBeLessThanOrEqual(21)
    const gaps = ran.slice(1).map((at, index) => at - ran[index]!)
    expect(Math.max(...gaps)).toBeLessThan(MAX_FRAME_SECONDS * 1000)
    expect(HOLD_STEP_MS).toBeLessThan(MAX_FRAME_SECONDS * 1000)
  })

  it('the first frame always runs', () => {
    expect(paceDue('low', 5, undefined)).toBe(true)
    expect(paceDue('hold', 5, undefined)).toBe(true)
  })
})

describe('useGaragePace', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

  it('as ever with the garage closed, and listens for nothing', () => {
    const { result } = renderHook(() => useGaragePace(false))
    expect(result.current.pace()).toBe('full')
    expect(vi.getTimerCount()).toBe(0)
    pass(IDLE_AFTER_MS * 2)
    expect(result.current.pace()).toBe('full')
  })

  it('opened: slow; quiet 30 s: still; an input: slow again at once; closed: as ever at once', () => {
    const { result, rerender } = renderHook(({ open }) => useGaragePace(open), { initialProps: { open: false } })
    pass(IDLE_AFTER_MS * 2)
    rerender({ open: true })
    // Opening it counts as input: the 30 s start now
    expect(result.current.pace()).toBe('low')
    pass(IDLE_AFTER_MS - 100)
    expect(result.current.pace()).toBe('low')
    pass(200)
    expect(result.current.pace()).toBe('hold')
    act(() => void window.dispatchEvent(new Event('pointermove')))
    expect(result.current.pace()).toBe('low')
    pass(IDLE_AFTER_MS + 10)
    expect(result.current.pace()).toBe('hold')
    rerender({ open: false })
    expect(result.current.pace()).toBe('full')
    // Closed, it stops listening: its gamepad timer gone
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the same pace function and watch for the page’s life (the race loop never restarts)', () => {
    const { result, rerender } = renderHook(({ open }) => useGaragePace(open), { initialProps: { open: false } })
    const first = result.current
    rerender({ open: true })
    rerender({ open: false })
    expect(result.current.pace).toBe(first.pace)
    expect(result.current.watch).toBe(first.watch)
  })

  it('taken down with the garage open, leaves no timer and hears no input', () => {
    const { result, unmount } = renderHook(() => useGaragePace(true))
    expect(vi.getTimerCount()).toBe(1)
    const woken = vi.fn()
    result.current.watch.onWake(woken)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    window.dispatchEvent(new Event('pointerdown'))
    expect(woken).not.toHaveBeenCalled()
  })
})
