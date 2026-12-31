// 2026-12-29 (docs/KART-PERF.md §80): how often /kart's race is drawn, one switch for whatever the
// page decides (spikeLoop.ts's `pace`, asked every frame): as ever; low, 15 a second; or held, not
// drawn at all. The race itself runs the same at every pace (its clock, its music, the computer's
// karts): the frames left out are left like the steady pacer's (pacer.ts), the next frame run steps
// by all the time that has passed, in the same fixed steps. Pure, so that a test can read it.
//
// The page decides by what it shows (`menuPace`, useMenuPace.ts): §80 the garage, §82 every panel, the
// results and the menu left alone (owner approved).
import { IDLE_AFTER_MS } from './lobby/lobbyPacing.ts'

/** How the race is drawn: as ever, 15 a second, or not at all (it still runs) */
export type FramePace = 'full' | 'low' | 'hold'

/** A frame at most this often while low, ms */
export const LOW_FRAME_MS = 1000 / 15

/**
 * While held, the race steps this often, ms, drawing nothing: under the clock's longest frame
 * (shared/kart/clock.ts, 250 ms), so that no time is lost and the race is where it would be
 */
export const HOLD_STEP_MS = 200

/** A frame this much sooner than due runs anyway: every fourth on a 60 Hz screen, not now and then a fifth */
const EARLY_MS = 4

/** Whether a frame at `now` runs at `pace`, the last one having run at `lastRun` (undefined: none yet) */
export function paceDue(pace: FramePace, now: number, lastRun: number | undefined): boolean {
  if (pace === 'full' || lastRun === undefined) return true
  return now - lastRun >= (pace === 'low' ? LOW_FRAME_MS : HOLD_STEP_MS) - EARLY_MS
}

/**
 * What /kart shows over its race (2026-12-29, §82, owner approved): a panel open (the garage, the
 * settings, the race against the computer, the Grand Prix, the tuning, the controls, the touch
 * buttons), the results of a finished run, or the plain page (the race itself, or the menu with
 * nobody driving)
 */
export type MenuScreen = 'panel' | 'results' | 'plain'

/**
 * The race's pace on /kart, quiet for `quietMs`, the kart `moving` or not:
 * - a panel or the results: low, held once quiet 30 s;
 * - the plain page: as ever while the kart moves or anyone is at the keys; standing, quiet 30 s, low
 *   (the race is never touched while it is driven: any input, any speed, and it is as ever)
 */
export function menuPace(screen: MenuScreen, quietMs: number, moving: boolean): FramePace {
  const quiet = quietMs >= IDLE_AFTER_MS
  if (screen === 'plain') return moving || !quiet ? 'full' : 'low'
  return quiet ? 'hold' : 'low'
}
