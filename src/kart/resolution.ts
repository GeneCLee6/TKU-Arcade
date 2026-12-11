// 2026-11-20 (docs/KART-PERF.md): dynamic resolution. A phone that cannot keep up draws fewer pixels
// rather than fewer frames: over each second of frames, a mean below LOW_FPS takes the pixel ratio a
// step down (to no less than MIN_SHARE of the quality's own), and some seconds of a steady frame rate
// take it a step back up, but never to a ratio that was too slow for a while after (so that it
// does not seesaw). A machine that keeps up never leaves the quality's own ratio: the picture on high
// is exactly as it was. Pure: Scene.ts applies the ratio.
//
// 2026-11-23 (docs/KART-PERF.md §11): a phone still too slow at the smallest ratio for SHED_SECONDS
// in a row is `starved`: the scene then gives up the picture's own smoothing (post.ts's multisampled
// buffer, the dearest pass on a phone's GPU), once, for the rest of the race. Again never on a
// machine that keeps up.
//
// 2026-12-08 (docs/KART-PERF.md §36): a desktop whose GPU is the limit (an integrated one at full HD
// on high) settles a step below the top, and every BLOCK_SECONDS it tried the top again: a second
// or two of frames two vsyncs long each time, the race's stutter. A step up is now on trial for
// TRIAL_SECONDS: any second short of STEADY_FPS in that time takes it straight back down (not only
// one under LOW_FPS), and each failed trial in a row keeps the ratio out of reach twice as long as the
// last (up to MAX_BLOCK_SECONDS), a cap of its own that a later step down (with its own, shorter
// block) does not lift. A machine that keeps up never steps, so never tries: as before.
//
// 2026-12-11 (docs/KART-PERF.md §38): on a big high-DPI screen (a 4K one at 150 or 200 %) that smallest
// ratio was still more pixels than full HD, more than an integrated GPU draws in time: one step lower
// there (`floorShare`), a quarter fewer pixels. Phones, smaller windows and screens at 100 % keep theirs.

/** Frames a second below which the picture gets smaller */
export const LOW_FPS = 50
/** Frames a second at or above which it may grow again */
export const STEADY_FPS = 57
/** Seconds of steady frames before a step up */
const STEADY_SECONDS = 4
/** How long a ratio found too slow stays out of reach, seconds */
export const BLOCK_SECONDS = 30
/** Seconds after a step up in which a second short of STEADY_FPS takes it back down */
export const TRIAL_SECONDS = 5
/** The longest a ratio stays out of reach after failed trials in a row, seconds */
export const MAX_BLOCK_SECONDS = 480
/** A step down or up, as a share of the ratio */
const STEP = 0.85
/** The smallest ratio, as a share of the quality's own */
export const MIN_SHARE = 0.6
/** The same on a big high-DPI screen: a step (STEP) lower */
export const MIN_SHARE_HIGH_DPI = 0.51
/** A screen's devicePixelRatio from which it counts as high-DPI */
const HIGH_DPI = 1.5
/** The most pixels MIN_SHARE may still leave before a high-DPI screen goes lower: full HD's */
const FULL_HD = 1920 * 1080
/** A frame longer than this (the tab hidden, a stall) is not counted */
const HITCH_SECONDS = 0.25
/** Seconds in a row too slow at the smallest ratio before the smoothing goes */
export const SHED_SECONDS = 3

export interface Resolution {
  /** The quality's own pixel ratio, the most */
  readonly top: number
  /** The pixel ratio to draw at now */
  readonly ratio: number
  /** Frames and seconds counted towards this second */
  readonly frames: number
  readonly seconds: number
  /** Seconds in a row at a steady frame rate */
  readonly steady: number
  /** A ratio found too slow, and how many more seconds it stays out of reach */
  readonly ceiling: number
  readonly blocked: number
  /** Seconds in a row too slow at the smallest ratio */
  readonly starved: number
  /** Seconds left of a step up's trial (0: none) */
  readonly trial: number
  /** How long the next failed trial keeps its ratio out of reach, seconds */
  readonly blockFor: number
  /** The lowest ratio whose trial failed, and how many more seconds it stays out of reach */
  readonly cap: number
  readonly capped: number
}

export const startResolution = (top: number): Resolution => ({
  top,
  ratio: top,
  frames: 0,
  seconds: 0,
  steady: 0,
  ceiling: Infinity,
  blocked: 0,
  starved: 0,
  trial: 0,
  blockFor: BLOCK_SECONDS,
  cap: Infinity,
  capped: 0,
})

const round = (ratio: number) => Math.round(ratio * 100) / 100

/**
 * The smallest ratio as a share of the quality's own (`top`), on a screen of this devicePixelRatio with a
 * canvas of this size (CSS pixels)
 */
export function floorShare(devicePixelRatio: number, top: number, width: number, height: number): number {
  if (devicePixelRatio < HIGH_DPI) return MIN_SHARE
  const ratio = top * MIN_SHARE
  return width * height * ratio * ratio > FULL_HD ? MIN_SHARE_HIGH_DPI : MIN_SHARE
}

/** After a frame that took `frameSeconds`; `share` is the floor (`floorShare`) */
export function nextResolution(state: Resolution, frameSeconds: number, share: number = MIN_SHARE): Resolution {
  if (!(frameSeconds > 0) || frameSeconds > HITCH_SECONDS) return state
  const frames = state.frames + 1
  const seconds = state.seconds + frameSeconds
  if (seconds < 1) return { ...state, frames, seconds }
  const fps = frames / seconds
  const blocked = Math.max(0, state.blocked - seconds)
  const ceiling = blocked > 0 ? state.ceiling : Infinity
  const floor = round(state.top * share)
  const trial = Math.max(0, state.trial - seconds)
  const capped = Math.max(0, state.capped - seconds)
  const cap = capped > 0 ? state.cap : Infinity
  // On trial, short of steady is too slow: a step up that cannot hold 60 goes straight back
  const failed = state.trial > 0 && fps < STEADY_FPS
  // A trial passed with no failed one still in force: the failures in a row are over
  const blockFor = state.trial > 0 && trial === 0 && !failed && cap === Infinity ? BLOCK_SECONDS : state.blockFor
  const fresh = { ...state, frames: 0, seconds: 0, blocked, ceiling, starved: 0, trial, blockFor, cap, capped }
  if (fps < LOW_FPS || failed) {
    if (state.ratio <= floor) return { ...fresh, steady: 0, starved: state.starved + seconds, trial: 0 }
    const down = {
      ...fresh,
      ratio: Math.max(floor, round(state.ratio * STEP)),
      steady: 0,
      // The ratio just left was too slow: not again for a while
      ceiling: state.ratio,
      blocked: BLOCK_SECONDS,
      trial: 0,
    }
    if (!failed) return down
    // A failed trial: its ratio stays out of reach twice as long as the last failed one's
    const block = Math.min(MAX_BLOCK_SECONDS, state.blockFor * 2)
    return { ...down, blocked: block, blockFor: block, cap: Math.min(cap, state.ratio), capped: block }
  }
  if (fps < STEADY_FPS || state.ratio >= state.top) return { ...fresh, steady: 0 }
  const steady = state.steady + seconds
  if (steady < STEADY_SECONDS) return { ...fresh, steady }
  // (Within a hair of the top, the top itself: the steps are rounded)
  const raised = round(state.ratio / STEP)
  const up = raised >= state.top - 0.03 ? state.top : raised
  if (up >= Math.min(ceiling, cap) - 0.03) return { ...fresh, steady: 0 }
  return { ...fresh, ratio: up, steady: 0, trial: TRIAL_SECONDS }
}
