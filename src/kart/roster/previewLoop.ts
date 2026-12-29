// 2026-12-29 (docs/KART-PERF.md §78, owner approved): how often the garage's 3D preview
// (previewStage.ts) is drawn. Turning by itself, 30 frames a second, like the waiting room's
// pictures (lobbyPacing.ts); dragged by hand, every frame the screen shows, so that it stays under
// the finger. Nobody has touched anything for 30 s (the waiting room's own judgement when it is
// open there, its own otherwise): it stops where it is, turning and drawing nothing, until the next
// input, a new pick, or coming back to the tab. Work handed to the next frame (a vehicle compiled
// for, stageWarm.ts) keeps it going until it is done. No DOM of its own, so that a test can drive it.
import { IDLE_AFTER_MS, type QuietWatch } from '../lobby/lobbyPacing.ts'

/** A frame at most this often while it turns by itself, ms */
export const PREVIEW_FRAME_MS = 1000 / 30

/**
 * A frame this much sooner than due is drawn anyway: on a 60 Hz screen every other frame, not now
 * and then two in a row skipped when a frame comes a little early
 */
const EARLY_MS = 4

export interface PreviewLoopParts {
  /** The judgement of quiet: the waiting room's, or the preview's own */
  readonly watch: QuietWatch
  /** Moves and draws the picture, `seconds` since the last drawn (0 when waking from a stop) */
  draw(seconds: number): void
  /** Every animation frame, drawn or not: the work handed to the next frame */
  chores(): void
  /** Being dragged: every frame, never stopped */
  held(): boolean
  /** Work waiting for a frame: not stopped */
  pending(): boolean
  readonly requestFrame?: (step: (now: number) => void) => number
  readonly cancelFrame?: (id: number) => void
  readonly clock?: () => number
}

export interface PreviewLoop {
  /** A frame soon, if it has stopped (work handed to the next frame) */
  kick(): void
  /** Whether a frame is asked for */
  readonly running: boolean
  dispose(): void
}

export function createPreviewLoop(parts: PreviewLoopParts): PreviewLoop {
  const requestFrame = parts.requestFrame ?? ((step) => requestAnimationFrame(step))
  const cancelFrame = parts.cancelFrame ?? ((id) => cancelAnimationFrame(id))
  const clock = parts.clock ?? (() => performance.now())
  let frame = 0
  let disposed = false
  /** When the last picture was drawn; null after a stop, so that waking does not jump */
  let drawnAt: number | null = null

  const step = (now: number) => {
    frame = 0
    if (disposed) return
    parts.chores()
    const held = parts.held()
    if (!held && !parts.pending() && parts.watch.quietMs(clock()) >= IDLE_AFTER_MS) {
      drawnAt = null
      return
    }
    if (held || drawnAt === null || now - drawnAt >= PREVIEW_FRAME_MS - EARLY_MS) {
      const seconds = drawnAt === null ? 0 : Math.min(0.1, (now - drawnAt) / 1000)
      drawnAt = now
      parts.draw(seconds)
    }
    frame = requestFrame(step)
  }
  const kick = () => {
    if (!disposed && frame === 0) frame = requestFrame(step)
  }
  const stopHearing = parts.watch.onWake(kick)
  kick()

  return {
    kick,
    get running() {
      return frame !== 0
    },
    dispose() {
      disposed = true
      stopHearing()
      if (frame !== 0) cancelFrame(frame)
      frame = 0
    },
  }
}
