// 2026-12-01 (docs/KART-PERF.md §23, ROADMAP Q3 fifth round): the processor's side of keeping up.
// resolution.ts draws fewer pixels when the frames are slow, which helps a phone whose GPU is the
// limit but not one whose processor is (a mid-range phone, docs/KART-PERF.md §15): its frames are
// long because the JS of a frame is. Over each second this looks at the frames' gaps and the JS each
// took; seconds in a row of gaps too long (the 75th percentile over SLOW_GAP_MS) with the JS most of
// them take the scene a level down (SHED_LEVELS, each cheaper to draw on the processor), and a long
// run of frames on time takes it a level back up, but not past where it last had to come down for a
// while after (doubling when it seesaws). A machine that keeps up never leaves level 0: the picture
// is exactly the quality's own. Pure but for its own counters: Scene.ts applies a level.

/** The most levels down (Scene.ts's `shedding`: what each takes away) */
export const SHED_LEVELS = 5
/** A second whose frames' 75th-percentile gap is over this is slow, if the JS took most of it */
export const SLOW_GAP_MS = 20
/** ... and the JS took at least this share of the time */
export const BUSY_SHARE = 0.5
/** A second whose 75th-percentile gap is at most this is on time */
export const FINE_GAP_MS = 18
/** Slow seconds in a row before a level down */
export const SHED_AFTER = 3
/** Seconds on time in a row before a level up */
export const RESTORE_AFTER = 15
/** After any change, seconds not counted either way: the new level's own frames are measured */
export const COOL_SECONDS = 3
/** How long the level just fled from stays out of reach; doubled each time it is fled again */
export const BLOCK_SECONDS = 45
const MAX_BLOCK_SECONDS = 360
/** A gap longer than this (the tab hidden, a stall, a load) is not counted */
const HITCH_MS = 250
/** Frames kept for a second's percentile (a 240 Hz screen) */
const MOST_FRAMES = 256

export interface Shed {
  /** 0 is the quality's own picture; up to SHED_LEVELS */
  readonly level: number
  /**
   * After a frame: its gap since the last one and the JS it took, ms. Returns the new level when it
   * changes, else null. `allowed` false (the setting off) goes straight back to 0 and stays there
   */
  frame(gapMs: number, workMs: number, allowed?: boolean): number | null
}

export function createShed(): Shed {
  const gaps = new Float64Array(MOST_FRAMES)
  let frames = 0
  let gapSum = 0
  let workSum = 0
  let level = 0
  let slow = 0
  let fine = 0
  let cool = 0
  /** While `blocked` runs, no level up above `floor` */
  let floor = 0
  let blocked = 0
  let block = BLOCK_SECONDS
  /** Whether the last change was a level up (a level down right after is a seesaw) */
  let rose = false

  const change = (to: number) => {
    level = to
    slow = 0
    fine = 0
    cool = COOL_SECONDS
    return level
  }

  return {
    get level() {
      return level
    },
    frame(gapMs, workMs, allowed = true) {
      if (!allowed) {
        frames = 0
        gapSum = 0
        workSum = 0
        if (level === 0) return null
        blocked = 0
        rose = false
        return change(0)
      }
      if (!(gapMs > 0) || gapMs > HITCH_MS) return null
      if (frames < MOST_FRAMES) gaps[frames] = gapMs
      frames++
      gapSum += gapMs
      workSum += Math.max(0, workMs)
      if (gapSum < 1000) return null

      const seconds = gapSum / 1000
      const counted = Math.min(frames, MOST_FRAMES)
      const sorted = gaps.subarray(0, counted).sort()
      const p75 = sorted[Math.min(counted - 1, Math.floor(counted * 0.75))]!
      const busy = workSum / gapSum
      frames = 0
      gapSum = 0
      workSum = 0
      blocked = Math.max(0, blocked - seconds)
      if (cool > 0) {
        cool = Math.max(0, cool - seconds)
        return null
      }

      if (p75 > SLOW_GAP_MS && busy >= BUSY_SHARE) {
        fine = 0
        slow += seconds
        if (slow < SHED_AFTER || level >= SHED_LEVELS) return null
        // The level left was too slow: not again for a while, longer if it was just come back to
        block = rose ? Math.min(MAX_BLOCK_SECONDS, block * 2) : BLOCK_SECONDS
        blocked = block
        floor = level + 1
        rose = false
        return change(level + 1)
      }
      slow = 0
      if (p75 > FINE_GAP_MS) {
        // Slow but not for the processor (the GPU: resolution.ts's), or in between: wait
        fine = 0
        return null
      }
      fine += seconds
      if (fine < RESTORE_AFTER || level === 0) return null
      if (blocked > 0 && level - 1 < floor) {
        fine = 0
        return null
      }
      rose = true
      return change(level - 1)
    },
  }
}

/** What each level takes away (Scene.ts applies it); every one a switch or a number, no new shader */
export interface Shedding {
  /** The shadow map drawn every this many frames (1: every frame) */
  readonly shadowEvery: number
  /** The share of the particles laid, times the effects level's own */
  readonly particles: number
  /** The far kart's distance, as a share of the quality's own */
  readonly farKart: number
  /** The bloom's passes drawn (post.ts) */
  readonly bloom: boolean
}

export const SHEDDING: readonly Shedding[] = [
  { shadowEvery: 1, particles: 1, farKart: 1, bloom: true },
  // 1: the shadow map every other frame (the shadow pass: the track's casters and the kart again)
  { shadowEvery: 2, particles: 1, farKart: 1, bloom: true },
  // 2: half the smoke, sparks and boost fire
  { shadowEvery: 2, particles: 0.5, farKart: 1, bloom: true },
  // 3: the other karts drawn as their far version from nearer (a few draws each instead of 10–15)
  { shadowEvery: 2, particles: 0.5, farKart: 0.6, bloom: true },
  // 4: no bloom (its seven passes)
  { shadowEvery: 2, particles: 0.5, farKart: 0.6, bloom: false },
  // 5: as near to low as can be had without building anything again
  { shadowEvery: 4, particles: 0.25, farKart: 0.4, bloom: false },
]
