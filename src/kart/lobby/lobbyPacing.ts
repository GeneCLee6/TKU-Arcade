// 2026-11-23 (docs/ARCHITECTURE.md §4.91, owner: "a phone's 3D in the race room is a still picture
// with CSS swaying it, not live"): how often each 3D picture in the race room is drawn. A computer
// draws every picture at 30 a second. A phone draws them live too, but cheaply: at most 18 frames a
// second, each picture at a lower resolution (lobbyStage.ts), the one that matters most (the big
// picture of your own racer held upright, a racer who has just pressed Ready) every frame, the
// others every other frame; and if the drawing takes too long on this phone, the others less often
// still, until it keeps up. Pure, so that a test can read it.

/** A frame at most this often, ms: a computer, a phone */
export const FRAME_MS = { fast: 33, slow: 1000 / 18 } as const

/** On a phone, the drawing's own time a frame this pacing aims under, ms (a mid-range phone's share) */
export const SLOW_BUDGET_MS = 9

/** How much less often than every frame the quiet pictures are drawn at most */
export const MAX_STRIDE = 4

export interface Pacing {
  /** The quiet pictures are drawn every this many frames (1 to MAX_STRIDE, may be fractional) */
  readonly stride: number
  /** The drawing's time a frame, ms, averaged */
  readonly cost: number
}

export const START_PACING: Pacing = { stride: 2, cost: 0 }

/**
 * After a frame whose drawing took `ms`: the average, and the stride eased out when over the budget
 * and back in when well under it
 */
export function nextPacing(pacing: Pacing, ms: number, budget = SLOW_BUDGET_MS): Pacing {
  const cost = pacing.cost === 0 ? ms : pacing.cost * 0.85 + ms * 0.15
  let stride = pacing.stride
  if (cost > budget) stride = Math.min(MAX_STRIDE, stride * 1.04)
  else if (cost < budget * 0.5) stride = Math.max(2, stride * 0.98)
  return { stride, cost }
}

/**
 * Whether a picture is due this frame: a busy one (the big picture, a cheer) every frame; a quiet one
 * once every `stride` frames, the places taking turns so that the work is spread
 */
export function isDue(frame: number, slot: number, busy: boolean, stride: number): boolean {
  if (busy) return true
  const every = Math.max(1, Math.round(stride))
  return (frame + slot) % every === 0
}

// 2026-12-28 (docs/BOARD-PERF.md §41, owner: "do as you suggest"): nobody has touched the keyboard,
// the mouse, the screen or a gamepad for half a minute and nothing in the room has changed: the
// pictures go on at 15 frames a second, and at their own rate again at the next input or change. A
// waiting room left open was the site's busiest screen at rest (§32: the 3D alone about 54 ms of the
// main thread a second, 8.5 % of the 3D engine)

/** Quiet this long, ms, and the pictures slow down */
export const IDLE_AFTER_MS = 30_000

/** A frame at most this often while quiet, ms */
export const IDLE_FRAME_MS = 1000 / 15

/** How often a frame is drawn at most, ms: a computer or a phone, quiet for `quietMs` */
export function frameMs(slow: boolean, quietMs: number): number {
  const busy = slow ? FRAME_MS.slow : FRAME_MS.fast
  return quietMs >= IDLE_AFTER_MS ? Math.max(busy, IDLE_FRAME_MS) : busy
}

/** What `padsStirred` reads of a gamepad (the Gamepad API's own shape) */
export interface PadState {
  readonly connected: boolean
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[]
  readonly axes: readonly number[]
}

/** An axis moved this far since it was last looked at counts as input */
export const PAD_AXIS_MOVE = 0.3

/**
 * Whether anyone is using a gamepad: a button held, or an axis moved since the last look (`last`,
 * kept up to date here, by the pad's place). Moved, not away from the middle: a pad without the
 * standard layout may report a trigger at rest as an axis at -1, which is not someone playing
 */
export function padsStirred(pads: readonly (PadState | null)[], last: Map<number, readonly number[]>): boolean {
  let stirred = false
  pads.forEach((pad, index) => {
    if (!pad?.connected) {
      last.delete(index)
      return
    }
    if (pad.buttons.some((button) => button.pressed || button.value > 0.5)) stirred = true
    const before = last.get(index)
    if (before && pad.axes.some((axis, at) => Math.abs(axis - (before[at] ?? axis)) > PAD_AXIS_MOVE)) stirred = true
    last.set(index, [...pad.axes])
  })
  return stirred
}

/**
 * 2026-12-29 (docs/BOARD-PERF.md §42): the waiting room's one judgement of quiet, read by the 3D
 * (its frame rate) and the page's own CSS (its animations stop, KartLobby.tsx): woken by any input,
 * a change in the room, or coming back to the tab (useLobbyQuiet.ts)
 */
export interface QuietWatch {
  /** Something happened: not quiet from now */
  wake(): void
  /** How long it has been quiet at `now`, ms (performance.now()) */
  quietMs(now: number): number
  /**
   * 2026-12-29 (docs/BOARD-PERF.md §44): told of every wake, whoever woke it (the 3D's `set` too),
   * so that the page's CSS comes back with the 3D. Returns how to stop being told
   */
  onWake(listener: () => void): () => void
}

export function createQuietWatch(clock: () => number = () => performance.now()): QuietWatch {
  let activeAt = clock()
  const listeners = new Set<() => void>()
  return {
    wake() {
      activeAt = clock()
      for (const listener of listeners) listener()
    },
    quietMs: (now) => now - activeAt,
    onWake(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
