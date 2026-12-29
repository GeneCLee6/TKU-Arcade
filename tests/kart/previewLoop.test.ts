// 2026-12-29 (docs/KART-PERF.md §78): the garage's 3D preview, 30 frames a second turning by itself,
// every frame dragged, stopped after 30 s quiet until the next wake, and nothing left behind
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQuietWatch, IDLE_AFTER_MS } from '../../src/kart/lobby/lobbyPacing.ts'
import { wakeOnInput } from '../../src/kart/lobby/quietInputs.ts'
import { createPreviewLoop, PREVIEW_FRAME_MS } from '../../src/kart/roster/previewLoop.ts'

/** A screen's frames by hand: `vsync` runs the frame asked for, at `now` */
function screen() {
  let now = 0
  let next = 1
  let asked: { id: number; step: (now: number) => void } | null = null
  return {
    clock: () => now,
    requestFrame: (step: (now: number) => void) => {
      asked = { id: next++, step }
      return asked.id
    },
    cancelFrame: (id: number) => {
      if (asked?.id === id) asked = null
    },
    /** Frames every `ms` for `count` of them */
    run(count: number, ms = 1000 / 60) {
      for (let index = 0; index < count; index++) {
        now += ms
        const frame = asked
        asked = null
        frame?.step(now)
      }
    },
    pass(ms: number) {
      now += ms
    },
    get waiting() {
      return asked !== null
    },
  }
}

const makeLoop = (screenNow: ReturnType<typeof screen>, extra: { held?: () => boolean; pending?: () => boolean } = {}) => {
  const watch = createQuietWatch(screenNow.clock)
  const drawn: number[] = []
  const chores = vi.fn()
  const loop = createPreviewLoop({
    watch,
    draw: (seconds) => drawn.push(seconds),
    chores,
    held: extra.held ?? (() => false),
    pending: extra.pending ?? (() => false),
    requestFrame: screenNow.requestFrame,
    cancelFrame: screenNow.cancelFrame,
    clock: screenNow.clock,
  })
  return { watch, drawn, chores, loop }
}

describe('the garage preview loop', () => {
  it('turning by itself, draws 30 frames a second on a 60 Hz screen, by the time between them', () => {
    const at = screen()
    const { drawn, chores } = makeLoop(at)
    at.run(120)
    expect(drawn.length).toBeGreaterThanOrEqual(59)
    expect(drawn.length).toBeLessThanOrEqual(61)
    // The work handed to the next frame runs every frame
    expect(chores).toHaveBeenCalledTimes(120)
    // Each drawn frame is told the time since the last drawn, so it turns as fast as before
    for (const seconds of drawn.slice(1)) expect(seconds).toBeCloseTo(2 / 60, 5)
    expect(PREVIEW_FRAME_MS).toBeCloseTo(1000 / 30)
  })

  it('on a 144 Hz screen too, about 30 a second', () => {
    const at = screen()
    const { drawn } = makeLoop(at)
    at.run(144, 1000 / 144)
    expect(drawn.length).toBeGreaterThanOrEqual(27)
    expect(drawn.length).toBeLessThanOrEqual(33)
  })

  it('dragged, draws every frame the screen shows', () => {
    const at = screen()
    let held = false
    const { drawn } = makeLoop(at, { held: () => held })
    at.run(60)
    const before = drawn.length
    held = true
    at.run(60)
    expect(drawn.length - before).toBe(60)
  })

  it('stops after 30 s with nothing, and asks for no more frames', () => {
    const at = screen()
    const { drawn, loop } = makeLoop(at)
    at.run(60 * 29)
    expect(loop.running).toBe(true)
    at.run(60 * 2)
    expect(loop.running).toBe(false)
    expect(at.waiting).toBe(false)
    const stopped = drawn.length
    at.pass(60_000)
    at.run(10)
    expect(drawn.length).toBe(stopped)
  })

  it('a wake starts it again at once, without a jump, and it waits the whole 30 s again', () => {
    const at = screen()
    const { watch, drawn, loop } = makeLoop(at)
    at.run(60 * 31)
    expect(loop.running).toBe(false)
    at.pass(45_000)
    const stopped = drawn.length
    watch.wake()
    expect(loop.running).toBe(true)
    at.run(1)
    // Woken: drawn at once, as from where it stopped (no 45 s turn in one frame)
    expect(drawn.length).toBe(stopped + 1)
    expect(drawn.at(-1)).toBe(0)
    at.run(60 * 29)
    expect(loop.running).toBe(true)
    at.run(60 * 2)
    expect(loop.running).toBe(false)
  })

  it('held or with work waiting, it does not stop; a kick starts it for the work', () => {
    const at = screen()
    let held = true
    let pending = false
    const { loop } = makeLoop(at, { held: () => held, pending: () => pending })
    at.run(60 * 40)
    expect(loop.running).toBe(true)
    held = false
    at.run(2)
    expect(loop.running).toBe(false)
    pending = true
    loop.kick()
    at.run(5)
    expect(loop.running).toBe(true)
    pending = false
    at.run(2)
    expect(loop.running).toBe(false)
  })

  it('taken down, asks for no frame and hears no wake', () => {
    const at = screen()
    const { watch, drawn, loop } = makeLoop(at)
    at.run(10)
    loop.dispose()
    expect(at.waiting).toBe(false)
    const before = drawn.length
    watch.wake()
    loop.kick()
    at.run(10)
    expect(at.waiting).toBe(false)
    expect(drawn.length).toBe(before)
  })
})

describe('wakeOnInput', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('wakes the watch at an input or coming back to the tab, and leaves no timer or listener once stopped', () => {
    vi.useFakeTimers()
    const watch = createQuietWatch()
    const woken = vi.fn()
    watch.onWake(woken)
    const stop = wakeOnInput(watch)
    expect(vi.getTimerCount()).toBe(1)
    window.dispatchEvent(new Event('pointerdown'))
    window.dispatchEvent(new Event('keydown'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(woken).toHaveBeenCalledTimes(3)
    stop()
    expect(vi.getTimerCount()).toBe(0)
    window.dispatchEvent(new Event('pointerdown'))
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(IDLE_AFTER_MS)
    expect(woken).toHaveBeenCalledTimes(3)
  })
})
