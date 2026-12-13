import { describe, expect, it } from 'vitest'
import {
  BLOCK_SECONDS,
  floorShare,
  gauged,
  LOST_BLOCK_SECONDS,
  MAX_BLOCK_SECONDS,
  MIN_SHARE,
  MIN_SHARE_HIGH_DPI,
  nextResolution,
  openingGrace,
  openingRatio,
  reachOf,
  SHED_SECONDS,
  startResolution,
  TRIAL_LOST_LIMIT,
  TRIAL_SECONDS,
  type Resolution,
} from '../../src/kart/resolution.ts'

/** `seconds` of frames at `fps` */
function run(state: Resolution, fps: number, seconds: number): Resolution {
  let next = state
  for (let frame = 0; frame < Math.round(fps * seconds); frame++) next = nextResolution(next, 1 / fps)
  return next
}

describe('dynamic resolution (docs/KART-PERF.md)', () => {
  it('never leaves the quality’s own ratio while the frames keep up', () => {
    expect(run(startResolution(2), 60, 30).ratio).toBe(2)
    expect(run(startResolution(1.5), 120, 30).ratio).toBe(1.5)
  })

  it('steps down while the frames are slow, to no less than its floor', () => {
    const slower = run(startResolution(1.5), 40, 1.05)
    expect(slower.ratio).toBeLessThan(1.5)
    const floor = run(startResolution(1.5), 20, 60)
    expect(floor.ratio).toBe(Math.round(1.5 * MIN_SHARE * 100) / 100)
  })

  it('steps back up after steady seconds, but not to a ratio just found too slow', () => {
    const down = run(startResolution(1.5), 40, 1.05)
    // Steady at once: the ratio that was too slow stays out of reach for a while
    expect(run(down, 60, 10).ratio).toBe(down.ratio)
    // Long after, it is tried again
    expect(run(down, 60, 40).ratio).toBe(1.5)
  })

  // 2026-11-23 (docs/KART-PERF.md §11): the scene gives up the edges' smoothing past SHED_SECONDS
  it('counts the seconds too slow at the floor, and only there', () => {
    expect(run(startResolution(2), 60, 60).starved).toBe(0)
    // On the way down it is not starved yet: there were fewer pixels still to give up
    expect(run(startResolution(1.5), 40, 1.05).starved).toBe(0)
    const floor = run(startResolution(1.5), 20, 60)
    expect(floor.starved).toBeGreaterThanOrEqual(SHED_SECONDS)
    // A good second at the floor starts the count again
    expect(run(floor, 55, 1.05).starved).toBe(0)
  })

  // 2026-12-08 (docs/KART-PERF.md §36): a GPU that holds 60 only a step below the top
  describe('a step up on trial', () => {
    /** `seconds` of frames whose rate the ratio decides; the ratios stepped up to, by second */
    function race(state: Resolution, fpsAt: (ratio: number) => number, seconds: number) {
      let next = state
      let time = 0
      const raises: number[] = []
      while (time < seconds) {
        const fps = fpsAt(next.ratio)
        const before = next.ratio
        next = nextResolution(next, 1 / fps)
        time += 1 / fps
        if (next.ratio > before) raises.push(Math.round(time))
      }
      return { state: next, raises }
    }
    const top = 1
    const below = Math.round(top * 0.85 * 100) / 100

    it('tries the top less and less often when it fails each time', () => {
      // 45 a second at the top (an integrated GPU at full HD on high), 60 a step below
      const { state, raises } = race(startResolution(top), (ratio) => (ratio > below ? 45 : 60), 600)
      expect(state.ratio).toBe(below)
      // Before §36: every BLOCK_SECONDS and a few, some 17 times in ten minutes
      expect(raises.length).toBeLessThanOrEqual(5)
      const waits = raises.slice(1).map((at, index) => at - raises[index]!)
      for (let index = 1; index < waits.length; index++) expect(waits[index]!).toBeGreaterThan(waits[index - 1]!)
      expect(state.blockFor).toBeLessThanOrEqual(MAX_BLOCK_SECONDS)
    })

    it('takes a failed step up straight back down, within its first slow second', () => {
      const down = run(startResolution(top), 40, 1.05)
      // Long enough for the block to pass and the steady seconds to count
      let state = run(down, 60, BLOCK_SECONDS + 5)
      expect(state.ratio).toBe(top)
      expect(state.trial).toBeGreaterThan(0)
      state = run(state, 54, 1.05)
      expect(state.ratio).toBe(down.ratio)
      expect(state.blocked).toBe(2 * BLOCK_SECONDS)
    })

    it('keeps a failed ratio out of reach through a later, ordinary step down', () => {
      const down = run(startResolution(top), 40, 1.05)
      let state = run(down, 60, BLOCK_SECONDS + 5)
      state = run(state, 54, 1.05)
      expect(state.ratio).toBe(below)
      // A slow spell a step lower: its own block is the ordinary one
      state = run(state, 40, 1.05)
      expect(state.ratio).toBeLessThan(below)
      // Back up to `below` once its block is over, but not to the top until the failed trial's is
      state = run(state, 60, BLOCK_SECONDS + 6)
      expect(state.ratio).toBe(below)
      state = run(state, 60, 2 * BLOCK_SECONDS)
      expect(state.ratio).toBe(top)
    })

    it('keeps a step up that holds, and forgets the failed ones after it', () => {
      const down = run(startResolution(top), 40, 1.05)
      let state = run(down, 60, BLOCK_SECONDS + 5)
      expect(state.ratio).toBe(top)
      state = run(state, 60, TRIAL_SECONDS + 2)
      expect(state.ratio).toBe(top)
      expect(state.trial).toBe(0)
      expect(state.blockFor).toBe(BLOCK_SECONDS)
    })
  })

  // 2026-12-11 (docs/KART-PERF.md §38): a 4K screen at 150 or 200 % with an integrated GPU
  it('goes a step lower on a big high-DPI screen, and only there', () => {
    expect(floorShare(1.5, 1.5, 2560, 1440)).toBe(MIN_SHARE_HIGH_DPI)
    expect(floorShare(2, 2, 1920, 1080)).toBe(MIN_SHARE_HIGH_DPI)
    // At 100 % never, however big the screen
    expect(floorShare(1, 1, 3840, 2160)).toBe(MIN_SHARE)
    expect(floorShare(1, 1, 1920, 1080)).toBe(MIN_SHARE)
    // A phone, a tablet, a laptop's full HD at 150 %, a small window: the floor is few pixels already
    expect(floorShare(3, 2, 844, 390)).toBe(MIN_SHARE)
    expect(floorShare(2, 2, 1180, 820)).toBe(MIN_SHARE)
    expect(floorShare(1.5, 1.5, 1280, 720)).toBe(MIN_SHARE)

    let state = startResolution(2)
    for (let frame = 0; frame < 40 * 60; frame++) state = nextResolution(state, 1 / 40, MIN_SHARE_HIGH_DPI)
    expect(state.ratio).toBe(1.02)
  })

  // 2026-12-11 (docs/KART-PERF.md §39): the GPU timed behind the loading screen
  describe('the ratio a race opens at', () => {
    it('is asked only on a canvas well over full HD', () => {
      expect(gauged(1, 1920, 1080)).toBe(false)
      expect(gauged(1.25, 1536, 864)).toBe(false)
      expect(gauged(1, 1920, 1200)).toBe(false)
      expect(gauged(2, 844, 390)).toBe(false)
      expect(gauged(1, 2560, 1440)).toBe(true)
      expect(gauged(1.5, 2560, 1440)).toBe(true)
      expect(gauged(2, 1920, 1080)).toBe(true)
    })

    it('is the top where the GPU has room, and the highest step that fits where it has not', () => {
      expect(openingRatio(2, [6, 7, 6, 6], MIN_SHARE_HIGH_DPI)).toBe(2)
      expect(openingRatio(1, [14, 15, 14, 16])).toBe(0.85)
      expect(openingRatio(1, [16, 17, 16, 18])).toBe(0.72)
      expect(openingRatio(1, [20, 21, 22, 20])).toBe(0.72)
      // Never under the floor, however slow
      expect(openingRatio(1.5, [35, 36, 34, 35], MIN_SHARE_HIGH_DPI)).toBe(0.77)
      expect(openingRatio(1, [200, 210])).toBe(MIN_SHARE)
    })

    it('goes by the quickest frame: one spike, or several, take nothing down', () => {
      expect(openingRatio(2, [90, 6, 120, 80], MIN_SHARE_HIGH_DPI)).toBe(2)
      expect(openingRatio(2, [])).toBe(2)
    })

    it('does not count the first second on a desktop, and then does', () => {
      expect(openingGrace(1, 1920, 1080)).toBe(1)
      expect(openingGrace(1, 1920, 940)).toBe(1)
      expect(openingGrace(2, 844, 390)).toBe(0)
      const opened = startResolution(1, { grace: 1 })
      expect(run(run(opened, 25, 0.96), 60, 10).ratio).toBe(1)
      expect(run(opened, 25, 2.2).ratio).toBe(0.85)
    })

    it('tries the step above only after a while, as if it had just been left', () => {
      const opened = startResolution(1, { from: 0.72 })
      expect(opened.ratio).toBe(0.72)
      expect(run(opened, 60, BLOCK_SECONDS - 2).ratio).toBe(0.72)
      expect(run(opened, 60, BLOCK_SECONDS + 3).ratio).toBe(0.85)
    })
  })

  // 2026-12-11 (docs/KART-PERF.md §40): a step up that holds by the second but loses a few frames in each
  describe('a step up at the limit', () => {
    /** `seconds` at 60 Hz with `lost(ratio)` frames a second taking two refreshes; every ratio it had */
    function drive(state: Resolution, lost: (ratio: number) => number, seconds: number) {
      let next = state
      const ratios = [state.ratio]
      for (let second = 0; second < seconds; second++) {
        const slow = lost(next.ratio)
        for (let frame = 0; frame < 60 - slow; frame++) {
          next = nextResolution(next, frame < slow ? 2 / 60 : 1 / 60)
          if (next.ratio !== ratios.at(-1)) ratios.push(next.ratio)
        }
      }
      return { state: next, ratios }
    }
    const opened = startResolution(1, { from: 0.72 })

    it('goes back to the step before within seconds, and stays there', () => {
      const { state, ratios } = drive(opened, (ratio) => (ratio > 0.8 ? 2 : 0), BLOCK_SECONDS + 20)
      expect(ratios).toEqual([0.72, 0.85, 0.72])
      expect(drive(state, (ratio) => (ratio > 0.8 ? 2 : 0), LOST_BLOCK_SECONDS - 30).ratios).toEqual([0.72])
    })

    it('is kept when it loses only a frame now and then', () => {
      let second = 0
      const { state } = drive(opened, (ratio) => (ratio > 0.8 && second++ % 4 === 0 ? 1 : 0), BLOCK_SECONDS + 60)
      expect(state.ratio).toBeGreaterThanOrEqual(0.85)
    })

    it('never takes the ratio the race opened at lower', () => {
      expect(drive(startResolution(1), () => 2, 120).ratios).toEqual([1])
      expect(drive(opened, () => 2, 120).ratios[0]).toBe(0.72)
      expect(Math.min(...drive(opened, () => 2, 120).ratios)).toBe(0.72)
    })

    it('is not tried where the GPU, as timed before the race, is far from holding it', () => {
      expect(reachOf(2, [35, 36])).toBeCloseTo(1.265, 2)
      expect(reachOf(1, [])).toBe(Infinity)
      const gauge = startResolution(2, { from: 1.02, reach: reachOf(2, [35, 36]) })
      expect(drive(gauge, () => 0, 120).state.ratio).toBe(1.2)
    })
  })

  // 2026-12-13 (docs/KART-PERF.md §44): a step up that cannot hold goes back within frames, not a second
  describe('a step up that fails its trial', () => {
    /** A step up on trial, from 0.72 to 0.85 of 1 */
    const onTrial = (): Resolution => ({ ...startResolution(1, { from: 0.72 }), ratio: 0.85, trial: TRIAL_SECONDS, settled: false })
    /** Frames of `ms` each until the ratio changes; how many were drawn at the step */
    function until(state: Resolution, ms: (frame: number) => number) {
      let next = state
      for (let frame = 0; frame < 120; frame++) {
        next = nextResolution(next, ms(frame) / 1000)
        if (next.ratio !== state.ratio) return { frames: frame + 1, state: next }
      }
      return { frames: 120, state: next }
    }

    it('goes back as soon as it has lost a few frames, as a failed trial', () => {
      // Every frame two refreshes long from the start (it was 17 lost frames: the whole second)
      const { frames, state } = until(onTrial(), () => 33.4)
      expect(frames).toBe(3 + TRIAL_LOST_LIMIT)
      expect(state.ratio).toBe(0.72)
      expect(state.trial).toBe(0)
      expect(state.cap).toBe(0.85)
      expect(state.blocked).toBe(BLOCK_SECONDS * 2)
    })

    it('does not count the step’s own first frames (its new buffers)', () => {
      // Six slow frames from the step: the first three are its own
      let next = onTrial()
      for (let frame = 0; frame < 6; frame++) next = nextResolution(next, 0.026)
      expect(next.ratio).toBe(0.85)
      expect(next.trialLost).toBe(3)
    })

    it('keeps a step that loses fewer in a second, and counts each second afresh', () => {
      // Three lost a second, every second: short of the limit each time (the second itself, as before, says
      // whether the trial holds)
      let next = onTrial()
      let lostAt = 0
      for (let frame = 0; frame < 60 * 3; frame++) {
        const slow = frame > 10 && frame % 60 < 3
        if (slow) lostAt++
        next = nextResolution(next, slow ? 0.026 : 1 / 60)
        if (next.ratio !== 0.85) break
      }
      expect(lostAt).toBe(6)
      expect(next.ratio).toBe(0.85)
      expect(next.trialLost ?? 0).toBeLessThan(TRIAL_LOST_LIMIT)
    })

    it('does nothing off trial', () => {
      const held = { ...startResolution(1, { from: 0.72 }), settled: true }
      expect(until(held, (frame) => (frame % 10 === 0 ? 26 : 16.7)).frames).toBe(120)
    })
  })

  it('steps straight to the floor from within a hair of it', () => {
    // 0.92 * 0.85 = 0.78, and the floor 0.77: one step, not two
    const next = run({ ...startResolution(1.5), ratio: 0.92 }, 40, 0.1)
    let state = next
    for (let frame = 0; frame < 40; frame++) state = nextResolution(state, 1 / 40, MIN_SHARE_HIGH_DPI)
    expect(state.ratio).toBe(0.77)
  })

  it('does not count a hitch (a hidden tab, a stall)', () => {
    let state = startResolution(1)
    for (let i = 0; i < 20; i++) state = nextResolution(state, 2)
    expect(state.ratio).toBe(1)
    expect(state.frames).toBe(0)
  })
})
