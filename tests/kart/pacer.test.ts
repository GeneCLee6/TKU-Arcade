import { describe, expect, it } from 'vitest'
import { createPacer, STEADY_MS, vsyncsPerFrame } from '../../src/kart/pacer.ts'

/**
 * `frames` requestAnimationFrame time stamps `vsyncMs` apart, each nudged by up to `jitter` ms
 * either way; which were drawn. A seeded walk, so the test is the same every run
 */
function drive(vsyncMs: number, frames: number, paced: (n: number) => boolean, jitter = 0) {
  const pacer = createPacer()
  const drawn: number[] = []
  let seed = 7
  const noise = () => {
    seed = (seed * 16807) % 2147483647
    return (seed / 2147483647 - 0.5) * 2 * jitter
  }
  for (let n = 0; n < frames; n++) {
    if (pacer.frame(1000 + n * vsyncMs + noise(), paced(n))) drawn.push(n)
  }
  return { pacer, drawn }
}

const gapsOf = (drawn: readonly number[]) => drawn.slice(1).map((n, i) => n - drawn[i]!)

describe('a steady 30 frames a second (pacer.ts)', () => {
  it('as near 30 as whole vsyncs allow on any screen', () => {
    expect(vsyncsPerFrame(1000 / 60)).toBe(2)
    expect(vsyncsPerFrame(1000 / 90)).toBe(3)
    expect(vsyncsPerFrame(1000 / 120)).toBe(4)
    expect(vsyncsPerFrame(1000 / 144)).toBe(5)
    expect(vsyncsPerFrame(1000 / 75)).toBe(2)
    expect(vsyncsPerFrame(1000 / 30)).toBe(1)
    expect(vsyncsPerFrame(STEADY_MS * 2)).toBe(1)
  })

  it('unpaced, draws every frame', () => {
    const { drawn } = drive(1000 / 60, 300, () => false)
    expect(drawn).toHaveLength(300)
  })

  it('every second vsync at 60 Hz, every fourth at 120 Hz, evenly, after telling the screen', () => {
    for (const [hz, every] of [
      [60, 2],
      [120, 4],
      [90, 3],
    ] as const) {
      const { pacer, drawn } = drive(1000 / hz, 600, () => true)
      expect(pacer.every).toBe(every)
      // Once the vsync is told (a few dozen frames), every gap is the same
      const late = drawn.filter((n) => n >= 60)
      expect(new Set(gapsOf(late))).toEqual(new Set([every]))
    }
  })

  it('a time stamp a few ms off its vsync moves no frame', () => {
    const { drawn } = drive(1000 / 60, 1200, () => true, 2)
    expect(new Set(gapsOf(drawn.filter((n) => n >= 60)))).toEqual(new Set([2]))
    const fast = drive(1000 / 120, 1200, () => true, 1)
    expect(new Set(gapsOf(fast.drawn.filter((n) => n >= 60)))).toEqual(new Set([4]))
  })

  it('a frame drawn late is followed by the next in its time, not by a burst to catch up', () => {
    const pacer = createPacer()
    const vsync = 1000 / 60
    let at = 1000
    const drawn: number[] = []
    for (let n = 0; n < 120; n++) {
      if (pacer.frame(at, true)) drawn.push(at)
      at += vsync
    }
    // A drawn frame's work ran over: the next time stamp is three vsyncs on
    const last = drawn.at(-1)!
    at = last + 3 * vsync
    expect(pacer.frame(at, true)).toBe(true)
    expect(pacer.frame(at + vsync, true)).toBe(false)
    expect(pacer.frame(at + 2 * vsync, true)).toBe(true)
  })

  it('switching pacing on and off: every frame unpaced, every second one paced', () => {
    const { drawn } = drive(1000 / 60, 400, (n) => n >= 200)
    expect(drawn.filter((n) => n < 200)).toHaveLength(200)
    expect(new Set(gapsOf(drawn.filter((n) => n >= 200)))).toEqual(new Set([2]))
    const back = drive(1000 / 60, 400, (n) => n < 200)
    expect(new Set(gapsOf(back.drawn.filter((n) => n >= 200)))).toEqual(new Set([1]))
  })

  it('a long stall or a hidden tab is not taken for the vsync', () => {
    const pacer = createPacer()
    let at = 0
    for (let n = 0; n < 100; n++) pacer.frame((at += 1000 / 60), true)
    pacer.frame((at += 5000), true)
    for (let n = 0; n < 40; n++) pacer.frame((at += 1000 / 60), true)
    expect(pacer.every).toBe(2)
  })

  it('a 60 Hz screen running behind (most gaps two or three vsyncs) is still told as 60 Hz', () => {
    const pacer = createPacer()
    const vsync = 1000 / 60
    let at = 0
    // One in five frames on time, the rest 33 or 50 ms (CPU-bound, §15)
    for (let n = 0; n < 200; n++) pacer.frame((at += vsync * (n % 5 === 0 ? 1 : 2 + (n % 2))), false)
    expect(pacer.every).toBe(2)
  })

  it('a machine too slow for 60 (every gap two vsyncs or more) still paces at 30, not every frame', () => {
    const pacer = createPacer()
    const vsync = 1000 / 60
    let at = 0
    for (let n = 0; n < 300; n++) pacer.frame((at += vsync * (2 + (n % 3 === 0 ? 1 : 0))), false)
    expect(pacer.every).toBe(2)
    // Paced: the skipped frames come one vsync apart again, and every second one is drawn
    const drawn: number[] = []
    for (let n = 0; n < 200; n++) if (pacer.frame((at += vsync), true)) drawn.push(n)
    expect(new Set(gapsOf(drawn))).toEqual(new Set([2]))
  })

  it('told faster than the screen is (a 120 Hz screen gone to 60), still a frame every 33 ms', () => {
    const pacer = createPacer()
    let at = 0
    for (let n = 0; n < 200; n++) pacer.frame((at += 1000 / 120), false)
    expect(pacer.every).toBe(4)
    const drawn: number[] = []
    for (let n = 0; n < 200; n++) if (pacer.frame((at += 1000 / 60), true)) drawn.push(n)
    expect(new Set(gapsOf(drawn))).toEqual(new Set([2]))
  })
})
