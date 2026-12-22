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
  rescaled,
  resizedSince,
  retimed,
  RESIZED,
  RETIME_FRAMES,
  asAtTop,
  floorRatio,
  SHED_SECONDS,
  startResolution,
  TRIAL_SECONDS,
  type Resolution,
} from '../../src/kart/resolution.ts'

/** STEADY_SECONDS and a frame: the steady time a step up waits for */
const STEADY = 4

/** A second at 60 with `lost` of its frames two refreshes long */
function lossy(state: Resolution, lost: number): Resolution {
  let next = state
  for (let frame = 0; frame < 60 - 2 * lost; frame++) next = nextResolution(next, 1 / 60)
  for (let frame = 0; frame < lost; frame++) next = nextResolution(next, 2 / 60)
  return next
}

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

    // §49: the step back for lost frames used to set the cap to its own ratio for its own 120 s,
    // dropping a failed trial's longer one; a later trial then passed with no cap and reset blockFor
    it('keeps a failed trial\'s longer cap through a step back for lost frames', () => {
      let state = startResolution(top)
      // Three failed trials at the top: its cap, out of reach for 240 s
      state = run(state, 40, 1.05)
      for (let tries = 0; tries < 3; tries++) {
        // (Up as soon as its block is over, then a slow second on trial)
        for (let second = 0; second < 600 && state.ratio < top; second++) state = run(state, 60, 1)
        expect(state.trial).toBeGreaterThan(0)
        state = run(state, 54, 1.05)
        expect(state.ratio).toBe(below)
      }
      expect(state.blockFor).toBe(8 * BLOCK_SECONDS)
      expect(state.capped).toBeGreaterThan(7 * BLOCK_SECONDS)
      // A slow spell a step lower, then back up to `below`, its trial passed (the top's cap still on)
      state = run(state, 40, 1.05)
      expect(state.ratio).toBeLessThan(below)
      state = run(state, 60, BLOCK_SECONDS + STEADY + TRIAL_SECONDS + 1)
      expect(state.ratio).toBe(below)
      expect(state.blockFor).toBe(8 * BLOCK_SECONDS)
      // At `below`, two frames a second lost: back down for lost frames
      const ratio = state.ratio
      for (let second = 0; second < 10 && state.ratio === ratio; second++) state = lossy(state, 2)
      expect(state.ratio).toBeLessThan(below)
      // The cap keeps the lower ratio for the longer time: neither is tried sooner than its own
      const capped = state.capped
      expect(capped).toBeGreaterThan(LOST_BLOCK_SECONDS)
      // Past the 120 s, not yet back, and the failed run not forgotten
      state = run(state, 60, LOST_BLOCK_SECONDS + STEADY + TRIAL_SECONDS)
      expect(state.ratio).toBeLessThan(below)
      expect(state.blockFor).toBe(8 * BLOCK_SECONDS)
      // Back to `below` only once the longer cap is over
      let waited = LOST_BLOCK_SECONDS + STEADY + TRIAL_SECONDS
      for (; waited < 600 && state.ratio < below; waited++) state = run(state, 60, 1)
      expect(state.ratio).toBe(below)
      expect(waited).toBeGreaterThanOrEqual(capped)
      // §51: its trial passes there, a step below the failed ones (a frame lost now and then keeps it
      // from going on up meanwhile): the failed ones are not forgotten
      expect(state.trial).toBeGreaterThan(0)
      for (let second = 0; second < 10 && state.trial > 0; second++) state = lossy(state, 1)
      expect(state.ratio).toBe(below)
      expect(state.trial).toBe(0)
      expect(state.cap).toBe(Infinity)
      expect(state.blockFor).toBe(8 * BLOCK_SECONDS)
      expect(state.failedAt).toBe(top)
      // Then the top, tried again
      for (let second = 0; second < 900 && state.ratio < top; second++) state = run(state, 60, 1)
      expect(state.trial).toBeGreaterThan(0)
      // It fails again: out of reach for the longest, not a minute
      state = run(state, 54, 1.05)
      expect(state.ratio).toBe(below)
      expect(state.blocked).toBe(MAX_BLOCK_SECONDS)
      expect(state.blockFor).toBe(MAX_BLOCK_SECONDS)
    })

    it('forgets the failed trials once one passes where they failed', () => {
      let state = run(startResolution(top), 40, 1.05)
      for (let second = 0; second < 600 && state.ratio < top; second++) state = run(state, 60, 1)
      state = run(state, 54, 1.05)
      expect(state.failedAt).toBe(top)
      expect(state.blockFor).toBe(2 * BLOCK_SECONDS)
      // Cooler now: the top holds its trial
      for (let second = 0; second < 600 && state.ratio < top; second++) state = run(state, 60, 1)
      state = run(state, 60, TRIAL_SECONDS + 1)
      expect(state.ratio).toBe(top)
      expect(state.blockFor).toBe(BLOCK_SECONDS)
      expect(state.failedAt).toBe(Infinity)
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

  // 2026-12-22 (docs/KART-PERF.md §49): the GPU timed in a small window, the race then full screen
  describe('a canvas resized after the gauge', () => {
    const top = 1.5
    // 9 ms at 1600x900@1.5: fits at the top there; 2.56 times the pixels full screen at 2560x1440
    const times = [9, 9.4, 9.2, 9.1]
    const scale = (2560 * 1440) / (1600 * 900)

    it('opens lower when the canvas has grown, and reaches no higher than the bigger canvas allows', () => {
      const small = startResolution(top, { from: openingRatio(top, times), reach: reachOf(top, times) })
      expect(small.ratio).toBe(top)
      const big = rescaled(small, times, scale, { grace: 2 })
      expect(big.ratio).toBe(openingRatio(top, times.map((time) => time * scale)))
      expect(big.ratio).toBeLessThan(top)
      expect(big.reach).toBeCloseTo(small.reach / Math.sqrt(scale), 5)
      expect(big.grace).toBe(2)
      // The step above stays out of reach, as at any opening below the top
      expect(big.ceiling).toBeGreaterThan(big.ratio)
    })

    // §51: a canvas too small to time before the race, timed at the floor once it has grown
    it('takes times at the floor as if at the top, by the pixels', () => {
      const floor = floorRatio(top, MIN_SHARE_HIGH_DPI)
      expect(floor).toBe(0.77)
      const atTop = asAtTop([14, 15], floor, top)
      expect(atTop[0]).toBeCloseTo(14 * (1.5 / 0.77) ** 2, 6)
      // An integrated GPU's 14 ms at 0.77 on 4K: the race opens at the floor, and reaches no higher
      // than the GPU allows
      const grown = rescaled(startResolution(top), atTop, 1, { share: MIN_SHARE_HIGH_DPI })
      expect(grown.ratio).toBe(floor)
      expect(grown.reach).toBeLessThan(top)
    })

    it('never raises the ratio for a smaller canvas, only the reach', () => {
      const down = run(startResolution(top, { reach: reachOf(top, times) }), 40, 1.05)
      const smaller = rescaled(down, times, 1 / scale)
      expect(smaller.ratio).toBe(down.ratio)
      expect(smaller.reach).toBeGreaterThan(down.reach)
      expect(smaller.blocked).toBe(down.blocked)
    })

    // §54: kept as it was, the frame that timed it again counts for nothing: nor in the frame rate,
    // nor as a frame lost
    it('does not count the frame that timed it again when it keeps the ratio', () => {
      const settled = run(startResolution(top, { reach: reachOf(top, times) }), 60, 1.05)
      expect(settled.settled).toBe(true)
      const kept = rescaled(settled, times, 1)
      expect(kept.ratio).toBe(settled.ratio)
      // The timing's frame: 220 ms (under the hitch that is never counted)
      const after = nextResolution(kept, 0.22)
      expect(after.frames).toBe(settled.frames)
      expect(after.seconds).toBe(settled.seconds)
      expect(after.lost).toBe(settled.lost)
      // The frames after it count again, and a long one among them as lost only once it has settled
      const next = nextResolution(after, 1 / 60)
      expect(next.frames).toBe(settled.frames + 1)
    })
  })

  // 2026-12-23: Scene's `retime`, taken out as it was (§49, §51, §54)
  describe('timing again after the canvas changes size', () => {
    const top = 1.5
    const times = [9, 9.4, 9.2, 9.1]
    const area = 1600 * 900
    const view = (width: number, height: number, devicePixelRatio = top) => ({ width, height, devicePixelRatio })
    const never = (): number[] => {
      throw new Error('timed the GPU')
    }

    it('times again only past RESIZED (20 %) by area, either way, and never before the first gauge', () => {
      expect(RESIZED).toBe(0.2)
      expect(resizedSince(0, 3840, 2160)).toBe(false)
      expect(resizedSince(area, 1600, 900)).toBe(false)
      // 19.9 % and 20 %: not yet
      expect(resizedSince(area, 1600, 900 * 1.199)).toBe(false)
      expect(resizedSince(area, 1600, 900 * 1.2)).toBe(false)
      expect(resizedSince(area, 1600, 900 * 0.801)).toBe(false)
      // 20.1 % bigger or smaller
      expect(resizedSince(area, 1600, 900 * 1.201)).toBe(true)
      expect(resizedSince(area, 1600, 900 * 0.799)).toBe(true)
      expect(resizedSince(area, 2560, 1440)).toBe(true)
    })

    it('scales the times by the area, one change on top of the last, without timing the GPU', () => {
      const start = startResolution(top, { from: openingRatio(top, times), reach: reachOf(top, times) })
      const big = retimed(start, { area, times }, view(2560, 1440), never)
      expect(big.timed).toBe(true)
      expect(big.gauge.area).toBe(2560 * 1440)
      big.gauge.times.forEach((time, i) => expect(time).toBeCloseTo(times[i]! * 2.56, 9))
      // Then down to 1920x1080: from the last, so as if 1600x900 had gone straight to it
      const mid = retimed(big.state, big.gauge, view(1920, 1080), never)
      const straight = (1920 * 1080) / area
      mid.gauge.times.forEach((time, i) => expect(time).toBeCloseTo(times[i]! * straight, 9))
      expect(mid.gauge.area).toBe(1920 * 1080)
      // The bigger canvas opened lower; the smaller one after does not raise it, only the reach
      expect(big.state.ratio).toBeLessThan(top)
      expect(mid.state.ratio).toBe(big.state.ratio)
      expect(mid.state.reach).toBeGreaterThan(big.state.reach)
    })

    // §51: too small to time before the race (gauged), big enough once grown: timed then, in the race
    it('times a canvas not timed before once it has grown big enough, at the floor and for RETIME_FRAMES', () => {
      const start = startResolution(top)
      const asked: [number, number][] = []
      const timeAt = (ratio: number, frames: number) => {
        asked.push([ratio, frames])
        return [14, 15]
      }
      // Grown, still too small: nothing timed, nothing changed, the size noted
      expect(gauged(top, 1200, 800)).toBe(false)
      const still = retimed(start, { area: 800 * 600, times: [] }, view(1200, 800, 2), timeAt)
      expect(still).toEqual({ state: start, gauge: { area: 1200 * 800, times: [] }, timed: false })
      expect(asked).toEqual([])
      // Full screen on 4K: timed now
      const floor = floorRatio(top, floorShare(2, top, 3840, 2160))
      const grown = retimed(start, still.gauge, view(3840, 2160, 2), timeAt)
      expect(asked).toEqual([[floor, RETIME_FRAMES]])
      expect(grown.timed).toBe(true)
      expect(grown.gauge).toEqual({ area: 3840 * 2160, times: asAtTop([14, 15], floor, top) })
      // An integrated GPU's 14 ms at the floor: the race goes down to it, with the big canvas's grace
      expect(grown.state.ratio).toBe(floor)
      expect(grown.state.grace).toBe(openingGrace(top, 3840, 2160))
      // And from then on, scaled like any other
      const back = retimed(grown.state, grown.gauge, view(1920, 1080, 2), never)
      expect(back.gauge.times[0]).toBeCloseTo(grown.gauge.times[0]! / 4, 9)
    })

    // §54: the frame the timing held up is not counted, nor as a frame lost
    it('does not count the frame that timed it again', () => {
      const settled = run(startResolution(top, { reach: reachOf(top, times) }), 60, 1.05)
      expect(settled.settled).toBe(true)
      // Down by a little over 20 %: the ratio is kept
      const kept = retimed(settled, { area, times }, view(1600, 700), never)
      expect(kept.state.ratio).toBe(settled.ratio)
      const after = nextResolution(kept.state, 0.22)
      expect([after.frames, after.seconds, after.lost]).toEqual([settled.frames, settled.seconds, settled.lost])
      expect(nextResolution(after, 1 / 60).frames).toBe(settled.frames + 1)
      // A small canvas grown and timed: that frame neither
      const timedNow = retimed(settled, { area: 800 * 600, times: [] }, view(3840, 2160, 2), () => [3, 3])
      expect(timedNow.timed).toBe(true)
      const later = nextResolution(timedNow.state, 0.2)
      expect(later.frames).toBe(timedNow.state.frames)
      expect(later.lost).toBe(timedNow.state.lost)
    })
  })
})
