// 2026-12-01 (docs/KART-PERF.md §24, ROADMAP Q3 sixth round): a steady 30 frames a second. A phone
// whose processor cannot keep up at 60 even with the picture shed to its last level (shed.ts) draws
// some frames in one vsync, some in two, some in three: gaps of 16, 33 and 50 ms in turn, which looks
// more halting than an even, lower rate. Paced, the race loop draws only once every so many vsyncs
// (every second one at 60 Hz, every fourth at 120 Hz) and does nothing at all in the frames between:
// the physics steps by the time that has passed (fixed steps, shared/kart/clock.ts, the same steps
// as ever), and everything drawn moves by the time that has passed, so the race looks and handles
// the same, only with fewer, evenly spaced pictures. Pure but for its own counters: spikeLoop.ts asks
// it at every requestAnimationFrame.

/** The paced rate's frame, ms */
export const STEADY_MS = 1000 / 30
/** Gaps kept to tell the screen's vsync from (two seconds at 60 Hz) */
const KEPT = 120
/** The vsync is told again every this many frames (a sort of KEPT gaps) */
const TELL_EVERY = 30
/** The shortest and longest vsync believed, ms (a 240 Hz screen; anything slower than 30 Hz) */
const SHORTEST_VSYNC = 4
const LONGEST_VSYNC = STEADY_MS
/** Before any gap is seen: a 60 Hz screen */
const FIRST_VSYNC = 1000 / 60

/**
 * Vsyncs to a paced frame on a screen of this vsync: as near 30 a second as whole vsyncs allow, not
 * much under it (60 Hz: 2, 90 Hz: 3, 120 Hz: 4, 144 Hz: 5; 75 Hz: 2, 37.5 a second, rather than 25)
 */
export function vsyncsPerFrame(vsyncMs: number): number {
  return Math.max(1, Math.floor(STEADY_MS / vsyncMs + 0.25))
}

export interface Pacer {
  /** The screen's vsync as told from the gaps between frames, ms */
  readonly vsyncMs: number
  /** Vsyncs to a frame while paced (1: every frame) */
  readonly every: number
  /**
   * At every requestAnimationFrame, its time stamp: whether this frame is to be drawn. `paced` false
   * draws every frame. Paced, a frame is drawn once the vsyncs since the last one drawn, counted from
   * the time stamps and rounded (half a vsync's leeway either way for a time stamp's jitter), reach
   * `every`; a frame drawn late (its work ran over) is followed by the next one in time, not by one
   * at once to catch up, and never by a run of skipped ones
   */
  frame(now: number, paced: boolean): boolean
}

export function createPacer(): Pacer {
  const gaps = new Float64Array(KEPT)
  let kept = 0
  let next = 0
  let last: number | null = null
  let drawnAt: number | null = null
  let vsyncMs = FIRST_VSYNC
  let every = vsyncsPerFrame(vsyncMs)
  let untilTell = TELL_EVERY

  /**
   * The shortest gaps' mean: a 60 Hz screen running behind still has a good few one vsync long, and
   * a time stamp's jitter would make the very shortest too short
   */
  const tell = () => {
    if (kept < 8) return
    const sorted = Float64Array.from(gaps.subarray(0, kept)).sort()
    const low = sorted[Math.floor(kept * 0.1)]!
    let sum = 0
    let count = 0
    for (const gap of sorted) {
      if (gap > low * 1.4) break
      sum += gap
      count++
    }
    // Only ever down: a screen told faster than it is still paces at 30 (the frame is drawn once
    // `every` of the shorter vsyncs, a little under 33 ms, have passed, which on the real screen is
    // its next vsync at or after that), while one told slower would not pace at all; and a machine
    // too slow for 60 has frames of two and three vsyncs that would tell it so
    vsyncMs = Math.min(vsyncMs, LONGEST_VSYNC, Math.max(SHORTEST_VSYNC, sum / count))
    every = vsyncsPerFrame(vsyncMs)
  }

  return {
    get vsyncMs() {
      return vsyncMs
    },
    get every() {
      return every
    },
    frame(now, paced) {
      if (last !== null) {
        const gap = now - last
        // A stall or a hidden tab says nothing of the screen
        if (gap > 0 && gap <= 100) {
          gaps[next] = gap
          next = (next + 1) % KEPT
          kept = Math.min(KEPT, kept + 1)
          if (--untilTell <= 0) {
            untilTell = TELL_EVERY
            tell()
          }
        }
      }
      last = now
      if (!paced || drawnAt === null || every <= 1) {
        drawnAt = now
        return true
      }
      const vsyncs = Math.round((now - drawnAt) / vsyncMs)
      if (vsyncs < every) return false
      drawnAt = now
      return true
    },
  }
}
