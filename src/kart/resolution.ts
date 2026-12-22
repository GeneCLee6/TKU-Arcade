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
//
// 2026-12-11 (docs/KART-PERF.md §39): stepping down a second at a time took a 4K screen's whole opening
// (four steps of slow frames, and each step's new buffers a frame of 60 to 150 ms). On a canvas well over
// full HD the GPU is timed behind the loading screen (Scene.ts `gauge`), and the race opens at the
// highest step it should hold (`openingRatio`); from there on the rules above.
//
// 2026-12-11 (docs/KART-PERF.md §40): a step up could pass its trial and then sit at the GPU's limit, a few
// frames lost every second: never under 50 a second, so it stayed. Two things stop that. Above the ratio the
// race is known to hold (`base`) the frames lost are counted, and too many in a short while take it back.
// And where the GPU was timed, a step far over what it can do (`reach`) is not tried at all.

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
/**
 * The race's first moments on screen, seconds: the page puts its race screen up then, half a second of
 * uneven frames whatever the resolution. On a desktop's canvas they are not counted (a full HD one that
 * holds the top could lose a step to them)
 */
const GRACE_SECONDS = 1
/** A canvas of this many pixels or more at the top is a desktop's */
const DESKTOP_PIXELS = FULL_HD * 0.8
/** The GPU is timed before the race where the top is more pixels than this */
const GAUGE_PIXELS = FULL_HD * 1.25
/** Frames timed */
export const GAUGE_FRAMES = 4
/**
 * What a frame may take the GPU at the ratio a race opens at, ms: 60 Hz's 16.7 less room for the road,
 * whose views are dearer than the grid's the GPU is timed on
 */
const GPU_BUDGET_MS = 10.5
/** A step up the GPU would take longer than this over, as timed before the race, ms, is not tried */
const GPU_LIMIT_MS = 14
/** A frame longer than this missed a screen refresh at 60 Hz, seconds */
const LOST_SECONDS = 1.5 / 60
/** Above `base`: this many lost frames, less LOST_LEAK forgotten each second, is more than a step up is worth */
const LOST_LIMIT = 8
const LOST_LEAK = 0.5
/** Seconds a ratio taken back that way stays out of reach */
export const LOST_BLOCK_SECONDS = 120
/** A frame longer than this (the tab hidden, a stall) is not counted */
const HITCH_SECONDS = 0.25
/** A grace that skips only the next frame (any frame takes longer) */
const SKIP_ONE_FRAME = 1e-6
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
  /**
   * The ratio the failed trials in a row were at (Infinity: none): only a trial passed there or higher
   * ends them (2026-12-22, §51)
   */
  readonly failedAt: number
  /** Seconds still not counted: the race has just come on screen */
  readonly grace: number
  /** The ratio the race is known to hold: where it opened, or the lowest it has had to step down to */
  readonly base: number
  /** Frames lost lately at a ratio above `base` */
  readonly lost: number
  /** Whether the first second at this ratio is over (its new buffers cost a frame or two) */
  readonly settled: boolean
  /** The highest ratio worth trying (`reachOf`) */
  readonly reach: number
}

const round = (ratio: number) => Math.round(ratio * 100) / 100

/** The ratio a step up from `ratio` (within a hair of the top, the top itself: the steps are rounded) */
function above(ratio: number, top: number): number {
  const raised = round(ratio / STEP)
  return raised >= top - 0.03 ? top : raised
}

/** The ratio a step down from `ratio` (within a hair of the floor, the floor itself: each step is a stall) */
function below(ratio: number, floor: number): number {
  const lowered = round(ratio * STEP)
  return lowered <= floor + 0.03 ? floor : lowered
}

/**
 * The start of a race: at the quality's own ratio, or at `from` below it (`openingRatio`); the step above
 * `from` then stays out of reach as if it had just been left. The first `grace` seconds are not counted
 */
export function startResolution(
  top: number,
  { from = top, grace = 0, reach = Infinity }: { from?: number; grace?: number; reach?: number } = {},
): Resolution {
  const lower = from < top
  return {
    top,
    ratio: lower ? from : top,
    frames: 0,
    seconds: 0,
    steady: 0,
    ceiling: lower ? above(from, top) : Infinity,
    blocked: lower ? BLOCK_SECONDS : 0,
    starved: 0,
    trial: 0,
    blockFor: BLOCK_SECONDS,
    cap: Infinity,
    failedAt: Infinity,
    capped: 0,
    grace,
    base: lower ? from : top,
    lost: 0,
    settled: false,
    reach,
  }
}

/**
 * The smallest ratio as a share of the quality's own (`top`), on a screen of this devicePixelRatio with a
 * canvas of this size (CSS pixels)
 */
export function floorShare(devicePixelRatio: number, top: number, width: number, height: number): number {
  if (devicePixelRatio < HIGH_DPI) return MIN_SHARE
  const ratio = top * MIN_SHARE
  return width * height * ratio * ratio > FULL_HD ? MIN_SHARE_HIGH_DPI : MIN_SHARE
}

/** How long the race's first moments are not counted on a canvas of this size (CSS pixels), seconds */
export const openingGrace = (top: number, width: number, height: number): number =>
  width * height * top * top > DESKTOP_PIXELS ? GRACE_SECONDS : 0

/** Whether the GPU is timed before a race on a canvas of this size (CSS pixels): well over full HD only */
export const gauged = (top: number, width: number, height: number): boolean =>
  width * height * top * top > GAUGE_PIXELS

/**
 * The ratio a race opens at, from what the GPU took for a few frames at `top` (ms): the highest step whose
 * share of the pixels fits in GPU_BUDGET_MS, or the floor. The quickest frame counts, so that something
 * else busy for a moment takes nothing down
 */
export function openingRatio(top: number, times: readonly number[], share: number = MIN_SHARE): number {
  const quickest = Math.min(...times)
  if (!(quickest > 0) || quickest === Infinity) return top
  const floor = round(top * share)
  let ratio = top
  while (ratio > floor && quickest * (ratio / top) ** 2 > GPU_BUDGET_MS) ratio = below(ratio, floor)
  return ratio
}

/** The highest ratio whose share of the pixels, by the same times, fits in GPU_LIMIT_MS */
export function reachOf(top: number, times: readonly number[]): number {
  const quickest = Math.min(...times)
  if (!(quickest > 0) || quickest === Infinity) return Infinity
  return top * Math.sqrt(GPU_LIMIT_MS / quickest)
}

/** §51: frames timed when a canvas too small to time before the race has grown big enough */
export const RETIME_FRAMES = 2

/** The smallest ratio, from the quality's own and the floor's share (`floorShare`) */
export const floorRatio = (top: number, share: number): number => round(top * share)

/** GPU times taken at `ratio`, as if at `top`: the pixels go as the ratio squared */
export const asAtTop = (times: readonly number[], ratio: number, top: number): number[] =>
  times.map((time) => time * (top / ratio) ** 2)

/** A canvas this much bigger or smaller (by area) than when the GPU was timed is timed again (§49) */
export const RESIZED = 0.2

/** §49: whether a canvas `width` by `height` (CSS pixels) is more than RESIZED off `area`, where the GPU was timed (0: not yet) */
export const resizedSince = (area: number, width: number, height: number): boolean =>
  area > 0 && Math.abs((width * height) / area - 1) > RESIZED

/** The canvas's area (CSS pixels) when the GPU was timed, and the times (none: too small to time) */
export interface Gauge {
  readonly area: number
  readonly times: readonly number[]
}

/**
 * 2026-12-23 (§49, §51, taken out of Scene's `retime` as it was): the canvas changed by more than
 * RESIZED since `gauge`. The times as if at the new size, scaled by the area (so each change multiplies
 * on the last); a canvas too small to time then and big enough now is timed now, at the floor and for
 * RETIME_FRAMES only, by `timeAt(ratio, frames)`. `timed` is false when there is still nothing to go
 * by (too small then and now): the resolution is left alone
 */
export function retimed(
  state: Resolution,
  gauge: Gauge,
  view: { readonly width: number; readonly height: number; readonly devicePixelRatio: number },
  timeAt: (ratio: number, frames: number) => readonly number[],
): { state: Resolution; gauge: Gauge; timed: boolean } {
  const { width, height } = view
  const area = width * height
  const top = state.top
  const share = floorShare(view.devicePixelRatio, top, width, height)
  let times: readonly number[]
  if (gauge.times.length === 0) {
    if (!gauged(top, width, height)) return { state, gauge: { area, times: [] }, timed: false }
    const floor = floorRatio(top, share)
    times = asAtTop(timeAt(floor, RETIME_FRAMES), floor, top)
  } else {
    const scale = area / gauge.area
    times = gauge.times.map((time) => time * scale)
  }
  return {
    state: rescaled(state, times, 1, { share, grace: openingGrace(top, width, height) }),
    gauge: { area, times },
    timed: true,
  }
}

/**
 * 2026-12-22 (docs/KART-PERF.md §49): the canvas changed size after the GPU was timed (a small window
 * gone full screen at the race's first key): the times as if taken at the new size, `scale` times the
 * pixels. The reach follows them; a bigger canvas also opens lower if that ratio no longer fits, with
 * `grace` seconds not counted. Never higher than now: a step up stays a step up, on trial
 */
export function rescaled(
  state: Resolution,
  times: readonly number[],
  scale: number,
  { share = MIN_SHARE, grace = 0 }: { share?: number; grace?: number } = {},
): Resolution {
  const scaled = times.map((time) => time * scale)
  const reach = reachOf(state.top, scaled)
  const from = openingRatio(state.top, scaled, share)
  if (from < state.ratio) return startResolution(state.top, { from, grace, reach })
  // 2026-12-22 (§54): kept as it was, the frame that timed it (a long one, under HITCH_SECONDS) is not
  // counted: nor in the frame rate (the next frame skipped), nor as a frame lost (not settled)
  return { ...state, reach, settled: false, grace: Math.max(state.grace, SKIP_ONE_FRAME) }
}

/** After a frame that took `frameSeconds`; `share` is the floor (`floorShare`) */
export function nextResolution(state: Resolution, frameSeconds: number, share: number = MIN_SHARE): Resolution {
  if (!(frameSeconds > 0) || frameSeconds > HITCH_SECONDS) return state
  if (state.grace > 0) return { ...state, grace: Math.max(0, state.grace - frameSeconds) }
  const frames = state.frames + 1
  const seconds = state.seconds + frameSeconds
  const counted = state.settled && state.ratio > state.base && frameSeconds > LOST_SECONDS
  const total = counted ? state.lost + 1 : state.lost
  if (seconds < 1) return { ...state, frames, seconds, lost: total }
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
  // A trial passed at the ratio the failed ones were at, or above: the failures in a row are over. Not
  // one a step lower (2026-12-22, §51: once the longer cap had run out, a pass there set blockFor back
  // to 30, and the top's next failure kept it out for a minute, not eight)
  const over = state.trial > 0 && trial === 0 && !failed && state.ratio >= state.failedAt
  const blockFor = over ? BLOCK_SECONDS : state.blockFor
  const failedAt = over ? Infinity : state.failedAt
  const lost = Math.max(0, total - LOST_LEAK * seconds)
  const held = { blocked, ceiling, starved: 0, trial, blockFor, cap, capped, failedAt, lost, settled: true }
  const fresh = { ...state, frames: 0, seconds: 0, ...held }
  if (fps < LOW_FPS || failed) {
    if (state.ratio <= floor) return { ...fresh, steady: 0, starved: state.starved + seconds, trial: 0 }
    const ratio = below(state.ratio, floor)
    const down = {
      ...fresh,
      ratio,
      base: Math.min(state.base, ratio),
      lost: 0,
      settled: false,
      steady: 0,
      // The ratio just left was too slow: not again for a while
      ceiling: state.ratio,
      blocked: BLOCK_SECONDS,
      trial: 0,
    }
    if (!failed) return down
    // A failed trial: its ratio stays out of reach twice as long as the last failed one's
    const block = Math.min(MAX_BLOCK_SECONDS, state.blockFor * 2)
    return {
      ...down,
      blocked: block,
      blockFor: block,
      cap: Math.min(cap, state.ratio),
      capped: block,
      failedAt: Math.min(state.failedAt, state.ratio),
    }
  }
  // Fast enough by the second, but at the limit: back to the step before, and not here again for long
  // (2026-12-22, §49: a failed trial's longer cap still in force stays: the lower ratio, the longer time)
  if (lost >= LOST_LIMIT) {
    const block = {
      ceiling: state.ratio,
      blocked: LOST_BLOCK_SECONDS,
      cap: Math.min(cap, state.ratio),
      capped: Math.max(capped, LOST_BLOCK_SECONDS),
    }
    const ratio = Math.max(state.base, below(state.ratio, floor))
    return { ...fresh, ...block, ratio, lost: 0, settled: false, steady: 0, trial: 0 }
  }
  if (fps < STEADY_FPS || state.ratio >= state.top) return { ...fresh, steady: 0 }
  const steady = state.steady + seconds
  if (steady < STEADY_SECONDS) return { ...fresh, steady }
  const up = above(state.ratio, state.top)
  // (Not from a step up that is losing frames itself, either)
  if (up >= Math.min(ceiling, cap) - 0.03 || up > state.reach || lost > 1) return { ...fresh, steady: 0 }
  return { ...fresh, ratio: up, lost: 0, settled: false, steady: 0, trial: TRIAL_SECONDS }
}
