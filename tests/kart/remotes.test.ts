// 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): the other karts are drawn behind by what their
// frames' lateness calls for, and never jump along their path from one drawn frame to the next
import { describe, expect, it } from 'vitest'
import type { KartFrame } from '../../shared/kart/net.ts'
import {
  createRemotes,
  delayFor,
  INTERP_DELAY,
  MAX_DELAY,
  MIN_DELAY,
} from '../../src/kart/race/remotes.ts'

const SPEED = 30

const frameAt = (tick: number, extra: Partial<KartFrame> = {}): KartFrame => ({
  tick,
  x: (tick / 60) * SPEED,
  z: 0,
  heading: 0,
  vx: SPEED,
  vz: 0,
  reset: false,
  drifting: false,
  boosting: false,
  skidding: false,
  finished: false,
  driftDirection: 0,
  steer: 0,
  body: 0,
  crossings: 0,
  nextGate: 0,
  seq: tick / 3,
  ...extra,
})

/** A seeded random, 0..1 */
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2 ** 31
  return seed / 2 ** 31
}

/**
 * A kart driving straight at SPEED for `seconds`, its frames every 3 steps arriving `base` + up to
 * `jitter` seconds later (in order, as TCP keeps them; `stall` holds them back for a while), drawn at
 * 60 fps. Says the largest move off its path from one drawn frame to the next, how far behind it was
 * drawn (in the kart's own seconds) at the end, and the frames it was drawn past its newest
 */
function drive(options: {
  seconds: number
  base?: number
  jitter?: number
  stall?: { from: number; seconds: number }
  seed?: number
}) {
  const { seconds, base = 0.02, jitter = 0, stall, seed = 1 } = options
  const remotes = createRemotes()
  const next = random(seed)
  const arrivals: { at: number; frame: KartFrame }[] = []
  let last = 0
  for (let tick = 0; tick / 60 < seconds; tick += 3) {
    let at = Math.max(last, tick / 60 + base + next() * jitter)
    if (stall && tick / 60 >= stall.from && tick / 60 < stall.from + stall.seconds) {
      at = Math.max(at, stall.from + stall.seconds + base)
    }
    last = at
    arrivals.push({ at, frame: frameAt(tick) })
  }
  let i = 0
  let worst = 0
  let ahead = 0
  let previous: { x: number; at: number } | null = null
  let behind = 0
  let newest = -Infinity
  for (let at = 0.5; at < seconds; at += 1 / 60) {
    while (i < arrivals.length && arrivals[i]!.at <= at) {
      remotes.add(7, arrivals[i]!.frame, arrivals[i]!.at)
      newest = arrivals[i]!.frame.tick / 60
      i++
    }
    const pose = remotes.poses(at)[0]
    if (!pose) continue
    if (previous) worst = Math.max(worst, Math.abs(pose.x - previous.x - SPEED * (at - previous.at)))
    previous = { x: pose.x, at }
    behind = at - (pose.time ?? 0)
    if (pose.time !== undefined && pose.time > newest + 1e-9) ahead++
  }
  return { worst, behind, ahead }
}

describe('remotes', () => {
  it('holds back by the spacing and the lateness of most frames, within bounds', () => {
    expect(delayFor([1, 1, 1, 1], 4)).toBeCloseTo(MIN_DELAY)
    // Half the frames 30 ms late: 50 ms spacing, 30 ms late, 10 ms over
    expect(delayFor([1, 1.03, 1, 1.03], 4)).toBeCloseTo(0.09)
    expect(delayFor([1, 2, 3, 4], 4)).toBe(MAX_DELAY)
    expect(delayFor([], 0)).toBe(INTERP_DELAY)
  })

  it('draws a kart with steady frames closer than the old 100 ms, and never jumps', () => {
    const { worst, behind, ahead } = drive({ seconds: 10 })
    // 20 ms on the way, then the least hold-back: 50 ms spacing and 10 ms over it
    expect(behind).toBeCloseTo(0.02 + MIN_DELAY, 2)
    expect(behind).toBeLessThan(0.02 + INTERP_DELAY)
    expect(ahead).toBe(0)
    expect(worst).toBeLessThan(0.05)
  })

  it('learns a jittery network and moves along it smoothly', () => {
    const { worst, behind, ahead } = drive({ seconds: 20, base: 0.05, jitter: 0.04, seed: 7 })
    expect(behind).toBeGreaterThan(0.05 + MIN_DELAY)
    expect(behind).toBeLessThan(0.05 + MAX_DELAY)
    // Most of the time between two frames, and no frame-to-frame jump the eye sees
    expect(ahead).toBeLessThan(20 * 60 * 0.05)
    // A frame's move off its path: at most the easing's few per cent of the speed, never a jump
    expect(worst).toBeLessThan(0.15)
  })

  it('eases a kart back onto its path after its frames stall', () => {
    const { worst } = drive({ seconds: 8, stall: { from: 4, seconds: 0.15 } })
    // Carried on, then put back: no one-frame jump of half a metre (the frames say it went on
    // straight, so the carrying on was right; the easing keeps any difference small)
    expect(worst).toBeLessThan(0.5)
  })

  // 2026-12-23 (docs/KART-PERF.md §61): frames that stop for longer than the carrying on covers
  it('slows a kart whose frames stopped to a stop, not all at once', () => {
    const remotes = createRemotes()
    // Frames every 3 steps up to 4 s, then none
    for (let tick = 0; tick / 60 <= 4; tick += 3) remotes.add(7, frameAt(tick), tick / 60 + 0.02)
    let worstStepChange = 0
    let step: number | null = null
    let x: number | null = null
    let still = 0
    for (let at = 3.5; at < 5; at += 1 / 60) {
      const pose = remotes.poses(at)[0]!
      if (x !== null) {
        const now = pose.x - x
        if (step !== null) worstStepChange = Math.max(worstStepChange, Math.abs(now - step))
        step = now
        if (Math.abs(now) < 1e-9) still++
      }
      x = pose.x
    }
    // One drawn step at full speed is 0.5 m: it never changes by half of that from one to the next
    expect(worstStepChange).toBeLessThan(0.1)
    // And it does come to a stop
    expect(still).toBeGreaterThan(10)
  })

  it('jumps on a reset, never drawing the way in between', () => {
    const remotes = createRemotes()
    for (let tick = 0; tick <= 60; tick += 3) remotes.add(1, frameAt(tick), tick / 60 + 0.02)
    remotes.poses(1.1)
    remotes.add(1, frameAt(63, { reset: true, x: 500 }), 63 / 60 + 0.02)
    const pose = remotes.poses(1.3)[0]!
    // There (carried on along its speed from there), not on the way from 30 m
    expect(pose.x).toBeGreaterThanOrEqual(500)
    expect(pose.x).toBeLessThan(500 + SPEED * 0.25)
  })
})
