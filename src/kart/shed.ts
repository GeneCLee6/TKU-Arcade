// 2026-12-01 (docs/KART-PERF.md §23, ROADMAP Q3 fifth round): the processor's side of keeping up.
// resolution.ts draws fewer pixels when the frames are slow, which helps a phone whose GPU is the
// limit but not one whose processor is (a mid-range phone, docs/KART-PERF.md §15): its frames are
// long because the JS of a frame is. Over each second this looks at the frames' gaps and the JS each
// took; seconds in a row of gaps too long (the 75th percentile over SLOW_GAP_MS) with the JS most of
// them take the scene a level down (SHED_LEVELS, each cheaper to draw on the processor), and a long
// run of frames on time takes it a level back up, but not past where it last had to come down for a
// while after (doubling when it seesaws). A machine that keeps up never leaves level 0: the picture
// is exactly the quality's own. Pure but for its own counters: Scene.ts applies a level.
//
// 2026-12-01 (docs/KART-PERF.md §24, ROADMAP Q3 sixth round): one level more, STEADY_LEVEL, is no
// less to draw but fewer frames: a steady 30 a second (pacer.ts), reached by the same slow seconds
// at the last level, and left only after a longer run in which a frame's JS would fit a 60 Hz frame
// with room to spare. The frame-rate setting (settings.ts `frameRate`) keeps it off ('60') or has the
// frames paced whatever the level ('30'); paced either way, a second is judged by 30's measure.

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
/** The level past the picture's last: a steady 30 frames a second (pacer.ts) */
export const STEADY_LEVEL = SHED_LEVELS + 1
/** Paced at 30, a second is on time when the JS took at most this share of it (a 60 Hz frame's half) */
export const STEADY_FINE_SHARE = 0.25
/** Seconds on time in a row before the steady 30 gives way to 60 again */
export const STEADY_RESTORE_AFTER = 30
/** A gap longer than this (the tab hidden, a stall, a load) is not counted */
const HITCH_MS = 250
/** Frames kept for a second's percentile (a 240 Hz screen) */
const MOST_FRAMES = 256

/** The frame-rate setting (settings.ts): 'auto' lets a slow processor have a steady 30 */
export type FrameRate = 'auto' | '60' | '30'

export interface Shed {
  /** 0 is the quality's own picture; up to SHED_LEVELS, then STEADY_LEVEL */
  readonly level: number
  /**
   * After a frame drawn: its gap since the last one drawn and the JS it took, ms. Returns the new
   * level when it changes, else null. `allowed` false (the setting off) goes straight back to 0 and
   * stays there; `rate` other than 'auto' never goes to STEADY_LEVEL (and leaves it at once)
   */
  frame(gapMs: number, workMs: number, allowed?: boolean, rate?: FrameRate): number | null
}

/** Whether the frames are paced at a steady 30 (pacer.ts): the setting's 30, or the last level */
export const steadyThirty = (level: number, rate: FrameRate): boolean =>
  rate === '30' || (rate === 'auto' && level >= STEADY_LEVEL)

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
    frame(gapMs, workMs, allowed = true, rate = 'auto') {
      const most = rate === 'auto' ? STEADY_LEVEL : SHED_LEVELS
      if (allowed && level > most) {
        frames = 0
        gapSum = 0
        workSum = 0
        rose = false
        return change(most)
      }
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

      // Paced, a frame is due every 33 ms: slow is falling behind that, on time is a frame's JS that
      // would fit a 60 Hz frame with room to spare
      const paced = steadyThirty(level, rate)
      if (p75 > (paced ? 2 * SLOW_GAP_MS : SLOW_GAP_MS) && busy >= BUSY_SHARE) {
        fine = 0
        slow += seconds
        if (slow < SHED_AFTER || level >= most) return null
        // The level left was too slow: not again for a while, longer if it was just come back to
        block = rose ? Math.min(MAX_BLOCK_SECONDS, block * 2) : BLOCK_SECONDS
        blocked = block
        floor = level + 1
        rose = false
        return change(level + 1)
      }
      slow = 0
      if (paced ? p75 > 2 * FINE_GAP_MS || busy > STEADY_FINE_SHARE : p75 > FINE_GAP_MS) {
        // Slow but not for the processor (the GPU: resolution.ts's), or in between: wait
        fine = 0
        return null
      }
      fine += seconds
      if (fine < (level === STEADY_LEVEL ? STEADY_RESTORE_AFTER : RESTORE_AFTER) || level === 0) return null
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
