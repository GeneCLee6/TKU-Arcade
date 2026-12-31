// 2026-12-29 (docs/KART-PERF.md §80, §82): how often /kart's race is drawn. A panel or the results:
// 15 a second, then not drawn after 30 s quiet (still stepping, no time lost); the plain page as ever,
// 15 a second once the kart has stood 30 s with nobody at the keys; the race's clock the same at every
// pace; nothing left behind
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advanceClock, MAX_FRAME_SECONDS } from '../../shared/kart/clock.ts'
import { IDLE_AFTER_MS } from '../../src/kart/lobby/lobbyPacing.ts'
import { HOLD_STEP_MS, LOW_FRAME_MS, menuPace, paceDue, type FramePace, type MenuScreen } from '../../src/kart/framePace.ts'
import { useMenuPace } from '../../src/kart/useMenuPace.ts'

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

describe('paceDue', () => {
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

  it("the race's clock takes the same steps at every pace, and a change of pace loses none", () => {
    // The race loop's own sum (spikeLoop.ts): each frame that runs steps by the time since the last
    const steps = (paces: (now: number) => FramePace, seconds: number) => {
      let accumulator = 0
      let total = 0
      let last: number | undefined
      const at = new Map<number, number>()
      for (let frame = 1; frame <= seconds * 60; frame++) {
        const now = (frame * 1000) / 60
        if (!paceDue(paces(now), now, last)) continue
        const clock = advanceClock(accumulator, last === undefined ? 0 : (now - last) / 1000)
        accumulator = clock.accumulator
        total += clock.steps
        last = now
        at.set(frame, total)
      }
      return at
    }
    const full = steps(() => 'full', 20)
    for (const paces of [
      () => 'low' as const,
      () => 'hold' as const,
      (now: number) => (now < 5000 ? 'full' : now < 9000 ? 'low' : now < 15000 ? 'hold' : 'full'),
    ]) {
      const other = steps(paces, 20)
      expect(other.size).toBeLessThan(full.size)
      // Wherever a frame runs, the race has taken exactly the steps it would have every frame
      for (const [frame, total] of other) expect(total).toBe(full.get(frame))
    }
  })
})

describe('menuPace', () => {
  it('a panel or the results: low, held once quiet 30 s, moving or not', () => {
    for (const screen of ['panel', 'results'] as MenuScreen[]) {
      for (const moving of [false, true]) {
        expect(menuPace(screen, 0, moving)).toBe('low')
        expect(menuPace(screen, IDLE_AFTER_MS - 1, moving)).toBe('low')
        expect(menuPace(screen, IDLE_AFTER_MS, moving)).toBe('hold')
      }
    }
  })

  it('the plain page: as ever while anyone is at the keys or the kart moves; standing, quiet 30 s, low', () => {
    expect(menuPace('plain', 0, false)).toBe('full')
    expect(menuPace('plain', IDLE_AFTER_MS - 1, false)).toBe('full')
    expect(menuPace('plain', IDLE_AFTER_MS, false)).toBe('low')
    // Driving is never slowed, however long since the last key
    expect(menuPace('plain', 0, true)).toBe('full')
    expect(menuPace('plain', IDLE_AFTER_MS * 10, true)).toBe('full')
  })
})

describe('useMenuPace', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
  const hudAt = (speed: number) => ({ get: () => ({ speed }) })

  it('the plain page: low after 30 s standing, as ever at once at an input', () => {
    const { result } = renderHook(() => useMenuPace('plain', hudAt(0)))
    expect(result.current.pace()).toBe('full')
    pass(IDLE_AFTER_MS - 100)
    expect(result.current.pace()).toBe('full')
    pass(200)
    expect(result.current.pace()).toBe('low')
    act(() => void window.dispatchEvent(new Event('keydown')))
    expect(result.current.pace()).toBe('full')
  })

  it('the plain page with the kart moving: as ever', () => {
    let speed = 80
    const { result } = renderHook(() => useMenuPace('plain', { get: () => ({ speed }) }))
    pass(IDLE_AFTER_MS * 3)
    expect(result.current.pace()).toBe('full')
    speed = 0
    expect(result.current.pace()).toBe('low')
  })

  it('a panel: low, held after 30 s, low again at an input, as ever at once when it closes', () => {
    const { result, rerender } = renderHook(({ screen }) => useMenuPace(screen, hudAt(0)), {
      initialProps: { screen: 'plain' as MenuScreen },
    })
    pass(IDLE_AFTER_MS * 2)
    rerender({ screen: 'panel' })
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
    rerender({ screen: 'plain' })
    expect(result.current.pace()).toBe('full')
  })

  it('the results: low, then held after 30 s', () => {
    const { result, rerender } = renderHook(({ screen }) => useMenuPace(screen, hudAt(12)), {
      initialProps: { screen: 'plain' as MenuScreen },
    })
    rerender({ screen: 'results' })
    expect(result.current.pace()).toBe('low')
    pass(IDLE_AFTER_MS + 10)
    expect(result.current.pace()).toBe('hold')
  })

  it('the same pace function and watch for the page’s life (the race loop never restarts)', () => {
    const { result, rerender } = renderHook(({ screen }) => useMenuPace(screen, hudAt(0)), {
      initialProps: { screen: 'plain' as MenuScreen },
    })
    const first = result.current
    rerender({ screen: 'panel' })
    rerender({ screen: 'results' })
    expect(result.current.pace).toBe(first.pace)
    expect(result.current.watch).toBe(first.watch)
  })

  it('taken down, leaves no timer and hears no input', () => {
    const { result, unmount } = renderHook(() => useMenuPace('panel', hudAt(0)))
    expect(vi.getTimerCount()).toBe(1)
    const woken = vi.fn()
    result.current.watch.onWake(woken)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    window.dispatchEvent(new Event('pointerdown'))
    expect(woken).not.toHaveBeenCalled()
  })
})
